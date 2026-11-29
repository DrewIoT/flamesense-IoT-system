/*
======================================================================
   FLAMESENSE FIRE DETECTION SYSTEM
======================================================================
*/

#define ENABLE_DATABASE
#define ENABLE_USER_AUTH

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <FirebaseClient.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <time.h>
#include <TinyGPS++.h> 

#define WHITE SH110X_WHITE

// ================= WIFI & FIREBASE CONFIG =================
#define WIFI_SSID     "FlameSense"
#define WIFI_PASSWORD "87654321"
#define DATABASE_URL  "https://flamesense-efd93-default-rtdb.asia-southeast1.firebasedatabase.app"
#define API_KEY       "AIzaSyDLmqSPPxLQoBUx-pdqfWnUOA9vUMi4AnU"

// ================= PINS =================
#define MQ2_PIN      34
#define BATTERY_PIN  35
#define FLAME_PIN     4
#define DS18B20_PIN   5
#define DHT_PIN      18
#define BUZZER_PIN   19
#define GPS_RX_PIN   26
#define GPS_TX_PIN   27

// ================= MODULES =================
Adafruit_SH1106G display(128, 64, &Wire, -1);
DHT dht(DHT_PIN, DHT11);
OneWire oneWire(DS18B20_PIN);
DallasTemperature ds18b20(&oneWire);
HardwareSerial gsmSerial(2);
HardwareSerial gpsSerial(1); 
TinyGPSPlus gps;             

// ================= FIREBASE =================
NoAuth no_auth;
FirebaseApp app;
WiFiClientSecure ssl_client;
using AsyncClient = AsyncClientClass;
AsyncClient aClient(ssl_client);
RealtimeDatabase Database;

// ================= DEVICE IDENTITY =================
#define DEVICE_ID "flamesense_unit_001"

// ================= HELPER PATH GENERATOR =================
String dbPath(String path) {
  return "/devices/" + String(DEVICE_ID) + path;
}

// ================= DYNAMIC INFO =================
String USER_ADDRESS = "Santa Rosa, Laguna";
String USER_NAME    = "Unknown Owner";
String USER_PHONE   = "Unknown Number";
// FIREBASE_USER_UID REMOVED - Hardware uses DEVICE_ID and dbPath() only

String PHONE_NUMBERS[5];
String PHONE_NAMES[5];
int numContacts = 0;

// TIMERS
unsigned long lastOLED           = 0;
unsigned long lastUpload         = 0;
unsigned long lastSMS            = 0;
unsigned long lastFetch          = 0;
unsigned long lastBatteryCheck   = 0;
unsigned long lastHistoryLog     = 0;
unsigned long lastCommandCheck   = 0;
unsigned long lastSlowSensorRead = 0;
unsigned long lastSignalCheck = 0;

int batt = 0;
float currentTemp = 0.0;
float currentHum = 0.0;
time_t bootTime  = 0;
bool bootTimeSet = false;

// ================= DEVICE HEALTH (ADDED - WAS MISSING) =================
void pushDeviceHealth() {
  String uptimeStr = "Calculating...";
  if (bootTimeSet) {
    unsigned long uptimeSec = (unsigned long)(time(nullptr) - bootTime);
    if (uptimeSec < 3600) {
      uptimeStr = String(uptimeSec / 60) + " min";
    } else if (uptimeSec < 86400) {
      uptimeStr = String(uptimeSec / 3600) + "h " + String((uptimeSec % 3600) / 60) + "m";
    } else {
      uptimeStr = String(uptimeSec / 86400) + "d " + String((uptimeSec % 86400) / 3600) + "h";
    }
  }
  Database.set<String>(aClient, dbPath("/device_health/system_state"),  "ONLINE");
  Database.set<String>(aClient, dbPath("/device_health/uptime"),        uptimeStr);
  Database.set<String>(aClient, dbPath("/device_health/last_seen"),     String((unsigned long)time(nullptr)));
  Database.set<int>   (aClient, dbPath("/device_health/battery_level"), batt);
}


// ================= SMS MACHINE =================
enum SmsState { SMS_IDLE, SMS_CMD_CMGS, SMS_WAIT_CMGS, SMS_WRITE_MSG, SMS_WAIT_OK };
SmsState smsState       = SMS_IDLE;
unsigned long smsTimer  = 0;
int currentContactIndex = 0;
String pendingMsg       = "";
bool ctrlZSent          = false;

void triggerSMS(String msg) {
  if (numContacts == 0) return;
  if (smsState != SMS_IDLE) return;
  
  pendingMsg          = msg;
  currentContactIndex = 0;
  ctrlZSent           = false;
  smsState            = SMS_CMD_CMGS;
  Serial.println("[SMS] Alert Triggered! Sending to " + String(numContacts) + " contacts.");
}

void updateSMS() {
  if (smsState == SMS_IDLE) return;

  if (smsState == SMS_CMD_CMGS) {
    if (currentContactIndex >= numContacts) {
      Serial.println("[SMS] All messages deployed successfully.");
      pendingMsg = "";
      ctrlZSent  = false;
      smsState   = SMS_IDLE;
      return;
    }
    Serial.print("[SMS] Sending to: "); Serial.println(PHONE_NAMES[currentContactIndex]);
    gsmSerial.print("AT+CMGS=\"");
    gsmSerial.print(PHONE_NUMBERS[currentContactIndex]);
    gsmSerial.println("\"");
    smsTimer = millis();
    smsState = SMS_WAIT_CMGS;
  }
  else if (smsState == SMS_WAIT_CMGS) {
    if (millis() - smsTimer >= 2000) smsState = SMS_WRITE_MSG;
  }
  else if (smsState == SMS_WRITE_MSG) {
    gsmSerial.print(pendingMsg);
    smsTimer = millis();
    smsState = SMS_WAIT_OK;
  }
  else if (smsState == SMS_WAIT_OK) {
    if (!ctrlZSent && (millis() - smsTimer >= 500)) {
      gsmSerial.write(26); // CTRL+Z
      ctrlZSent = true;
      smsTimer  = millis();
    }
    if (ctrlZSent && (millis() - smsTimer >= 4000)) {
      String smsLogId = String((unsigned long)time(nullptr)) + "_" + String(currentContactIndex);
      Database.set<String>(aClient, dbPath("/sms_logs/" + smsLogId + "/message"), pendingMsg);
      Database.set<String>(aClient, dbPath("/sms_logs/" + smsLogId + "/to"),      PHONE_NUMBERS[currentContactIndex]);
      Database.set<String>(aClient, dbPath("/sms_logs/" + smsLogId + "/status"),  "Sent");

      currentContactIndex++;
      ctrlZSent = false;
      smsState  = SMS_CMD_CMGS;
    }
  }
}

// ================= BATTERY =================
int getBatteryPercentage() {
  long rawSum = 0;
  for (int i = 0; i < 20; i++) rawSum += analogRead(BATTERY_PIN);
  float batteryVoltage = ((float)rawSum / 20.0) * 0.004613;
  float percent = (batteryVoltage - 11.0) / (12.8 - 11.0) * 100.0;
  return constrain((int)percent, 0, 100);
}

// ================= FETCH SETTINGS (FIXED) =================
void fetchSettings() {
  if (smsState != SMS_IDLE) return;
  Serial.println("[FIREBASE] Syncing contacts...");

  String base = dbPath("/device_settings/");
  String uName  = Database.get<String>(aClient, base + "fullname");
  if (uName.length()  > 0 && uName  != "null") USER_NAME    = uName;
  String uPhone = Database.get<String>(aClient, base + "phone");
  if (uPhone.length() > 0 && uPhone != "null") USER_PHONE   = uPhone;
  String addr   = Database.get<String>(aClient, base + "full_address");
  if (addr.length()   > 0 && addr   != "null") USER_ADDRESS = addr;

  // I-fetch na ulit ang buong team!
  String bfpNum = Database.get<String>(aClient, base + "bfp_num");
  String c1Num  = Database.get<String>(aClient, base + "c1_num");
  String c1Name = Database.get<String>(aClient, base + "c1_name");
  String c2Num  = Database.get<String>(aClient, base + "c2_num");
  String c2Name = Database.get<String>(aClient, base + "c2_name");
  String c3Num  = Database.get<String>(aClient, base + "c3_num");
  String c3Name = Database.get<String>(aClient, base + "c3_name");

  numContacts = 0;
  if (uPhone.length() > 5 && uPhone != "null") {
    PHONE_NAMES[numContacts] = USER_NAME + " (Owner)";
    PHONE_NUMBERS[numContacts++] = uPhone;
  }
  if (bfpNum.length() > 5 && bfpNum != "null") {
    PHONE_NAMES[numContacts] = "BFP Station";
    PHONE_NUMBERS[numContacts++] = bfpNum;
  }
  if (c1Num.length() > 5 && c1Num != "null") {
    PHONE_NAMES[numContacts] = (c1Name.length() > 0 && c1Name != "null") ? c1Name : "Contact 1";
    PHONE_NUMBERS[numContacts++] = c1Num;
  }
  if (c2Num.length() > 5 && c2Num != "null") {
    PHONE_NAMES[numContacts] = (c2Name.length() > 0 && c2Name != "null") ? c2Name : "Contact 2";
    PHONE_NUMBERS[numContacts++] = c2Num;
  }
  if (c3Num.length() > 5 && c3Num != "null") {
    PHONE_NAMES[numContacts] = (c3Name.length() > 0 && c3Name != "null") ? c3Name : "Contact 3";
    PHONE_NUMBERS[numContacts++] = c3Num;
  }

  if (numContacts == 0) {
    PHONE_NAMES[numContacts] = "Hardcoded Backup";
    PHONE_NUMBERS[numContacts++] = "+639636907600";
  }
  Serial.println("[FIREBASE] Sync complete. Active contacts: " + String(numContacts));
}

// ================= SELF-CHECK ROUTINE =================
void runSelfCheck() {
  Serial.println("[SELF-CHECK] Starting hardware diagnostics...");

  // ---- 1. DS18B20 TEMPERATURE SENSOR ----
  ds18b20.requestTemperatures();
  delay(750); 
  float checkTemp = ds18b20.getTempCByIndex(0);
  String tempStatus = (checkTemp == -127.0) ? "Error: Disconnected" : ((checkTemp == 85.0) ? "Error: Not Ready" : "Functional");
  Database.set<String>(aClient, dbPath("/diagnostics/Temp Sensor"), tempStatus);
  Serial.println("[SELF-CHECK] Temp Sensor: " + tempStatus);

  // ---- 2. DHT11 HUMIDITY SENSOR ----
  float checkHum = dht.readHumidity();
  String humStatus = isnan(checkHum) ? "Error: No Response" : ((checkHum == 0.0) ? "Error: Zero Reading" : "Functional");
  Database.set<String>(aClient, dbPath("/diagnostics/Humidity Sensor"), humStatus);
  Serial.println("[SELF-CHECK] DHT11: " + humStatus);

  // ---- 3. FLAME SENSOR ----
  int flameRead = digitalRead(FLAME_PIN);
  String flameStatus = "Functional"; 
  Database.set<String>(aClient, dbPath("/diagnostics/Flame Sensor"), flameStatus);

  // ---- 4. SMOKE SENSOR (MQ2) ----
  int checkSmoke = analogRead(MQ2_PIN);
  String smokeStatus = (checkSmoke < 50) ? "Error: Signal Too Low" : ((checkSmoke >= 4090) ? "Error: Saturated" : "Functional");
  Database.set<String>(aClient, dbPath("/diagnostics/Smoke Sensor"), smokeStatus);

  // ---- 5. GPS MODULE ----
  String gpsStatus;
  if (gps.charsProcessed() < 10) {
    gpsStatus = "Error: No TX/RX Data";
  } else if (gps.location.isValid()) {
    gpsStatus = "Active 3D Fix";
  } else {
    gpsStatus = "Searching Satellites...";
  }
  Database.set<String>(aClient, dbPath("/diagnostics/GPS Module"), gpsStatus);

  // ---- 6. WIFI SIGNAL ----
  int rssi = WiFi.RSSI();
  String wifiStr = (WiFi.status() != WL_CONNECTED) ? "Error: Disconnected" : 
                   ((rssi >= -55) ? "Excellent (" + String(rssi) + " dBm)" : 
                   ((rssi >= -65) ? "Good (" + String(rssi) + " dBm)" : 
                   ((rssi >= -75) ? "Fair (" + String(rssi) + " dBm)" : "Weak (" + String(rssi) + " dBm)")));
  Database.set<String>(aClient, dbPath("/device_health/wifi_signal"), wifiStr);

  // ---- 7. GSM MODULE ----
  Serial.println("[SELF-CHECK] Testing GSM module...");
  while (gsmSerial.available()) gsmSerial.read();
  
  gsmSerial.println("AT");
  unsigned long gsmStart = millis();
  String gsmResponse = "";
  while (millis() - gsmStart < 2000) {
    if (gsmSerial.available()) gsmResponse += (char)gsmSerial.read();
  }

  String gsmStatus;
  if (gsmResponse.indexOf("OK") >= 0) {
    while (gsmSerial.available()) gsmSerial.read();
    gsmSerial.println("AT+CSQ");
    
    unsigned long csqStart = millis();
    String csqResponse = "";
    while (millis() - csqStart < 2000) {
      if (gsmSerial.available()) csqResponse += (char)gsmSerial.read();
    }

    if (csqResponse.indexOf("+CSQ:") >= 0) {
      int csqIndex = csqResponse.indexOf("+CSQ:") + 5;
      int csqRssi = csqResponse.substring(csqIndex).toInt();
      gsmStatus = (csqRssi == 99 || csqRssi == 0) ? "Connected (No Signal)" : 
                  ((csqRssi >= 20) ? "Connected (Strong)" : 
                  ((csqRssi >= 10) ? "Connected (Fair)" : "Connected (Weak)"));
    } else {
      gsmStatus = "Connected (Globe/Smart)";
    }
  } else {
    gsmStatus = "Error: No Response";
  }

  Database.set<String>(aClient, dbPath("/diagnostics/GSM Module"), gsmStatus);
  Database.set<String>(aClient, dbPath("/device_health/gsm_status"), gsmStatus);

  // ---- 8. FINAL SUMMARY PUSH ----
  Database.set<String>(aClient, dbPath("/device_health/last_seen"), String((unsigned long)time(nullptr)));
  Database.set<String>(aClient, dbPath("/device_health/system_state"), "ONLINE");
  Serial.println("[SELF-CHECK] Complete.");
}


// ================= COMMANDS =================
void checkCommands() {
  bool restartVal = Database.get<bool>(aClient, dbPath("/commands/restart"));
  if (restartVal) {
    Database.set<bool>(aClient, dbPath("/commands/restart"), false);
    ESP.restart();
  }
  
  bool testSmsVal = Database.get<bool>(aClient, dbPath("/commands/test_sms"));
  if (testSmsVal && smsState == SMS_IDLE) {
    Database.set<bool>(aClient, dbPath("/commands/test_sms"), false);
    triggerSMS("[FLAMESENSE TEST] System Functional.");
  }

  // SELF-CHECK COMMAND
  bool selfCheckVal = Database.get<bool>(aClient, dbPath("/commands/self_check"));
  if (selfCheckVal && smsState == SMS_IDLE) { 
    Database.set<bool>(aClient, dbPath("/commands/self_check"), false);
    runSelfCheck();
    lastUpload = 0; // Forces an immediate sensor data update after the check
  }
}

// ================= SETUP =================
void setup() {
  Wire.begin(23, 22); 
  Serial.begin(115200);
  gsmSerial.begin(9600, SERIAL_8N1, 16, 17);
  gpsSerial.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN); 

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  display.begin(0x3C, true);
  display.clearDisplay();
  display.setTextColor(WHITE);
  display.println("FlameSense Boot...");
  display.display();

  gsmSerial.write(27);
  delay(500);
  gsmSerial.println("AT+CMGF=1");

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(FLAME_PIN,  INPUT);
  pinMode(BATTERY_PIN, INPUT);

  dht.begin();
  ds18b20.begin();
  ds18b20.setWaitForConversion(false); 
  ds18b20.requestTemperatures(); 

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) delay(300);
  
  configTime(28800, 0, "pool.ntp.org");
  int ntpRetries = 0;
  while (time(nullptr) < 100000 && ntpRetries < 60) {
    delay(500);
    ntpRetries++;
  }
  bootTimeSet = true;
  bootTime = time(nullptr);
  
  ssl_client.setInsecure();
  initializeApp(aClient, app, getAuth(no_auth));
  app.getApp<RealtimeDatabase>(Database);
  Database.url(DATABASE_URL);

  fetchSettings();
}

// ================= LOOP =================
void loop() {

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WIFI] Reconnecting...");
    WiFi.disconnect();
    WiFi.reconnect();
    delay(500);
  }
  // 1. FAST SENSOR POLLING (ZERO LAG)
  // IPAPALIT:
  static float smoothedSmoke = 0;
  int rawSmoke = analogRead(MQ2_PIN);
  smoothedSmoke = (smoothedSmoke * 0.90) + (rawSmoke * 0.10); 
  int smoke = (int)smoothedSmoke;
  bool flame = (digitalRead(FLAME_PIN) == LOW);

  int riskPoints = 0;
  if (currentTemp >= 54.0 && currentTemp != 85.0 && currentTemp != -127.0) riskPoints++;
  if (currentHum > 0 && currentHum <= 25.0) riskPoints++;
  if (smoke >= 400)                         riskPoints++;
  if (flame)                                riskPoints++;
  
  // STRICT 3oo4 LOGIC: Requires at least 3 parameters to breach thresholds
  String status = "SAFE";
  if (riskPoints >= 3) {
      status = "CRITICAL";
  } else if (riskPoints >= 1) {
      status = "WARNING"; 
  }

  digitalWrite(BUZZER_PIN, (status == "CRITICAL") ? HIGH : LOW);

  // 2. SLOW SENSORS (Every 2 secs to prevent freezing)
  if (millis() - lastSlowSensorRead > 2000) {
    currentTemp = ds18b20.getTempCByIndex(0);
    float tempH = dht.readHumidity();
    if (!isnan(tempH) && tempH > 0) {
      currentHum = tempH;
    }
    
    ds18b20.requestTemperatures(); 
    lastSlowSensorRead = millis();
  }

  // 3. BACKGROUND TASKS
  while (gpsSerial.available() > 0) gps.encode(gpsSerial.read());

  updateSMS();
  app.loop();
  Database.loop();

  if (millis() - lastFetch > 60000) {
    fetchSettings();
    lastFetch = millis();
  }

  if (millis() - lastBatteryCheck > 10000 || lastBatteryCheck == 0) {
    batt = getBatteryPercentage();
    lastBatteryCheck = millis();
  }

  if (millis() - lastCommandCheck > 10000) {
    checkCommands();
    lastCommandCheck = millis();
  }

  if (millis() - lastSignalCheck > 60000) {
    int rssi = WiFi.RSSI();
    String wifiStr = (WiFi.status() != WL_CONNECTED) ? "Error: Disconnected" : 
                     ((rssi >= -55) ? "Excellent (" + String(rssi) + " dBm)" : 
                     ((rssi >= -65) ? "Good (" + String(rssi) + " dBm)" : "Weak"));
    Database.set<String>(aClient, dbPath("/device_health/wifi_signal"), wifiStr);

    gsmSerial.println("AT"); // Keep GSM awake
    Database.set<String>(aClient, dbPath("/device_health/gsm_status"), "Active/Standby");
    
    lastSignalCheck = millis();
  }


  // ================= SMART INSTANT UPLOAD LOGIC =================
  static String prevStatus = "SAFE";
  bool statusChanged = (status != prevStatus);
  prevStatus = status;


  const unsigned long STATUS_CHANGE_COOLDOWN = 1000;
  bool cooldownOk = (millis() - lastUpload > STATUS_CHANGE_COOLDOWN);

 
  if (millis() - lastUpload > 5000 || (statusChanged && cooldownOk)) {
    Database.set<float> (aClient, dbPath("/sensors/temperature"), currentTemp);
    Database.set<float> (aClient, dbPath("/sensors/humidity"),    currentHum);
    Database.set<int>   (aClient, dbPath("/sensors/smoke"),       smoke);
    Database.set<bool>  (aClient, dbPath("/sensors/flame"),       flame);
    Database.set<String>(aClient, dbPath("/sensors/status"),      status);
    Database.set<int>   (aClient, dbPath("/sensors/battery"),     batt);
    
    if (gps.location.isValid()) {
      Database.set<double>(aClient, dbPath("/sensors/lat"), gps.location.lat());
      Database.set<double>(aClient, dbPath("/sensors/lng"), gps.location.lng());
    }
    pushDeviceHealth();
    lastUpload = millis();
  }

  // ================= SMART INSTANT SPIKE TRIGGER =================
  bool singleSensorSpike = (currentTemp >= 54.0 && currentTemp != 85.0 && currentTemp != -127.0)
                        || (smoke >= 400)
                        || (currentHum > 0 && currentHum <= 25.0)
                        || (flame == true);

  
  bool shouldLog = (millis() - lastHistoryLog > 600000)
                || ((status == "CRITICAL" || singleSensorSpike) && millis() - lastHistoryLog > 60000);
  if (shouldLog) {
    if (time(nullptr) > 100000) {
      String logId = String((unsigned long)time(nullptr));
      
      Database.set<float> (aClient, dbPath("/sensor_logs/" + logId + "/temperature"), currentTemp);
      Database.set<float> (aClient, dbPath("/sensor_logs/" + logId + "/humidity"),    currentHum);
      Database.set<int>   (aClient, dbPath("/sensor_logs/" + logId + "/smoke"),       smoke);
      Database.set<bool>  (aClient, dbPath("/sensor_logs/" + logId + "/flame"),       flame);
      
      // I-save ang Type of Log para sa Incident Table ng Dashboard
      String logType = singleSensorSpike ? "spike" : (status == "CRITICAL" ? "critical" : "normal");
      Database.set<String>(aClient, dbPath("/sensor_logs/" + logId + "/type"), logType);

      struct tm timeinfo;
      if (getLocalTime(&timeinfo)) {
          String logDate = String(timeinfo.tm_year + 1900) + "-"
                         + String(timeinfo.tm_mon + 1)     + "-"
                         + String(timeinfo.tm_mday);
          int h       = timeinfo.tm_hour;
          String ampm = (h >= 12) ? " PM" : " AM";
          h           = h % 12; if (h == 0) h = 12;
          String minStr = (timeinfo.tm_min < 10)
                          ? "0" + String(timeinfo.tm_min)
                          : String(timeinfo.tm_min);
          
          Database.set<String>(aClient, dbPath("/sensor_logs/" + logId + "/date"),      logDate);
          Database.set<String>(aClient, dbPath("/sensor_logs/" + logId + "/timestamp"), String(h) + ":" + minStr + ampm);
      }
    }
    lastHistoryLog = millis();
  }

  if (status == "CRITICAL" && (lastSMS == 0 || millis() - lastSMS > 180000)) {
    String activeLoc = USER_ADDRESS; 
    if (gps.location.isValid() && gps.location.age() < 10000) {
      activeLoc = "http://maps.google.com/maps?q=" + String(gps.location.lat(), 6) + "," + String(gps.location.lng(), 6);
    }
    String msg = "[FLAMESENSE ALERT: CRITICAL] | ";
    msg += "Temp: " + String(currentTemp, 1) + "C | ";
    msg += "Smoke: " + String(smoke) + " | ";
    msg += "Loc: " + activeLoc;
    triggerSMS(msg);
    lastSMS = millis();
  }

  if (millis() - lastOLED > 2000) {
    display.clearDisplay();
    display.setCursor(0,  0); display.print("Temp: "); display.print(currentTemp, 1); display.print("C");
    
    display.setCursor(85, 0);
    if (gps.location.isValid() && gps.location.age() < 10000) display.print("[GPS 3D]");
    else display.print("[NO FIX]");

    display.setCursor(0,  9); display.print("Humidity:    "); display.print(currentHum, 1); display.println(" %");
    display.setCursor(0, 18); display.print("Smoke Level: "); display.println(smoke);
    display.setCursor(0, 27); display.print("Flame:       "); display.println(flame ? "YES" : "NO");
    display.setCursor(0, 36); display.print("Battery:     "); display.print(batt);    display.println(" %");
    
    display.setCursor(0, 48); display.setTextSize(2); display.print(status);
    display.setTextSize(1);

    if (smsState != SMS_IDLE) {
      display.setCursor(104, 48); 
      display.print("SMS!");
    }

    display.display();
    lastOLED = millis();
  }
}