import { initializeApp } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-app.js";
import { getDatabase, ref, onValue, set, get, query, limitToLast } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-database.js";
import { getAuth, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "MyAPIkEY",
    authDomain: "flamesense-__________.firebaseapp.com",
    databaseURL: "https://flamesense-_____-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "flamesense-_____",
    storageBucket: "flamesenSE_____.firebasestorage.app",
    messagingSenderId: "___________",
    appId: "1:152940414451:web:________________",
    measurementId: "__________"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);

const assignedDevice = localStorage.getItem('assigned_device') || 'flamesense_unit_001';

// Moved lastKnownLogDate to the top
let lastKnownLogDate = null;

document.addEventListener("DOMContentLoaded", () => {
    const deviceBadge = document.getElementById('display-assigned-device');
    if (deviceBadge) deviceBadge.innerText = "Unit: " + assignedDevice;
});

window.liveSensorData = { temp: 0, humid: 0, smoke: 0 };

// ==================== UNIVERSAL ROBUST DATE PARSER ====================
function parseFirebaseDate(dateStr, keyStr) {
    let d = new Date(NaN); // Default to invalid
    
    // Check muna kung may laman ang date bago i-parse (Iniiwasan ang 1970 bug)
    if (dateStr) {
        d = new Date(dateStr);
        if (!isNaN(d.getTime())) return d;

        // Fallback for dashed formats
        if (typeof dateStr === 'string' && dateStr.includes('-')) {
            const parts = dateStr.split('-');
            if (parts.length >= 3) {
                if (parts[0].length === 4) d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0);
                else d = new Date(parseInt(parts[2]), parseInt(parts[0]) - 1, parseInt(parts[1]), 12, 0, 0);
                if (!isNaN(d.getTime())) return d;
            }
        }
    }

    if (keyStr) {
        let cleanKey = String(keyStr).replace('log_', ''); 
        if (cleanKey.includes('_')) cleanKey = cleanKey.split('_')[0];
        
        let keyMs = parseInt(cleanKey);
        if (!isNaN(keyMs) && keyMs > 0) {
            if (keyMs < 10000000000) keyMs *= 1000;
            d = new Date(keyMs);
            if (!isNaN(d.getTime())) return d;
        }
    }

    return new Date(); // Ultimate fallback
}

// ==================== UI & SIDEBAR LOGIC ====================
let list = document.querySelectorAll(".navigation ul li");

function activeLink(){
    list.forEach((item) => { item.classList.remove("hovered"); });
    this.classList.add("hovered");
}
list.forEach((item) => item.addEventListener("mouseover", activeLink));

let toggle = document.querySelector(".toggle");
let navigation = document.querySelector(".navigation");
let main = document.querySelector(".main");

if (toggle) {
    toggle.onclick = function(){
        navigation.classList.toggle("active");
        main.classList.toggle("active");
    }
}

// ==================== DATE & TIME LOGIC ====================
document.addEventListener("DOMContentLoaded", () => {
    const timeDateEl = document.getElementById("current-date-time");
    const weatherIconEl = document.getElementById("weather-icon");
    const greetingTextEl = document.getElementById("greeting-text");

    function updateDateTime() {
        if (!timeDateEl) return;
        const now = new Date();
        let hours = now.getHours();
        let minutes = now.getMinutes();
        const ampm = hours >= 12 ? 'PM' : 'AM';
        const rawHours = now.getHours(); 
        hours = hours % 12 || 12; 
        minutes = minutes < 10 ? '0' + minutes : minutes;
        
        timeDateEl.innerText = `${hours}:${minutes} ${ampm} | ${now.toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' })}`;

        if (weatherIconEl && greetingTextEl) {
            if (rawHours >= 5 && rawHours < 12) {
                weatherIconEl.innerHTML = '<i class="fa-solid fa-sun" style="color: #F59E0B;"></i>';
                greetingTextEl.innerText = "Good morning!";
            } else if (rawHours >= 12 && rawHours < 18) {
                weatherIconEl.innerHTML = '<i class="fa-solid fa-sun" style="color: #F59E0B;"></i>';
                greetingTextEl.innerText = "Good afternoon!";
            } else {
                weatherIconEl.innerHTML = '<i class="fa-solid fa-moon" style="color: #64748B;"></i>';
                greetingTextEl.innerText = rawHours < 5 ? "Good morning!" : "Good evening!";
            }
        }
    }
    updateDateTime();
    setInterval(updateDateTime, 1000);
});

// ==================== ALERTS PAGE LOGIC ====================
document.addEventListener("DOMContentLoaded", () => {
    const tabBtns = document.querySelectorAll(".tab-btn");
    const tabContents = document.querySelectorAll(".tab-content");
    const allAlertsContainer = document.getElementById("all-alerts");

    tabBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            tabBtns.forEach(b => b.classList.remove("active"));
            tabContents.forEach(c => c.classList.remove("active"));
            btn.classList.add("active");
            const targetEl = document.getElementById(btn.getAttribute("data-target"));
            if (targetEl) targetEl.classList.add("active");
        });
    });

    function getCurrentTimeStr() {
        const d = new Date();
        let h = d.getHours(), m = d.getMinutes().toString().padStart(2, '0');
        const ampm = h >= 12 ? 'PM' : 'AM';
        return `${h % 12 || 12}:${m} ${ampm}`;
    }

    function createAlertHTML(emoji, title, desc, time) {
        return `<div class="alert-list-item">
                    <span class="alert-emoji">${emoji}</span>
                    <div class="alert-text-block">
                        <span class="alert-title">${title}</span>
                        <span class="alert-desc">${desc}</span>
                    </div>
                    <span class="alert-time">${time}</span>
                </div>`;
    }

    // FIX #1: populateAllTab now uses a stable snapshot of container IDs
    // instead of relying on the live tabContents NodeList.
    function populateAllTab() {
        if (!allAlertsContainer) return;

        const sourceIds = ["fire-threats", "room-status", "device-care"];
        let allItems = [];

        sourceIds.forEach(id => {
            const container = document.getElementById(id);
            if (container) {
                container.querySelectorAll('.alert-list-item')
                    .forEach(item => allItems.push(item.cloneNode(true)));
            }
        });

        // Sort newest-first then repaint the All tab
        allAlertsContainer.innerHTML = "";
        allItems.reverse().forEach(item => allAlertsContainer.appendChild(item));

        if (allItems.length === 0) {
            allAlertsContainer.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 20px; width: 100%; box-sizing: border-box; text-align: center;">
                <i class="fa-regular fa-bell-slash" style="font-size: 2.5rem; color: #CBD5E1; margin-bottom: 12px;"></i>
                <p style="color: #64748B; font-size: 0.9rem; font-weight: 500; margin: 0; line-height: 1.5;">No alerts to display.<br>The system is monitoring normally.</p>
            </div>`;
        }
    }

    function handleAlerts(snapshot, containerId, emoji, title) {
        if (snapshot.exists()) {
            const container = document.getElementById(containerId);
            if (container) {
                container.innerHTML = "";
                snapshot.forEach(child => {
                    let data = child.val();
                    if (typeof data === 'string') data = JSON.parse(data);
                    container.innerHTML += createAlertHTML(
                        emoji, title, data.message,
                        data.time === "Live Alert" ? getCurrentTimeStr() : data.time
                    );
                });
                populateAllTab();
            }
        }
    }

    const refs = { device: ref(db, 'alerts/device') };

    const SEVEN_DAYS_MS  = 7  * 24 * 60 * 60 * 1000;
    const ONE_DAY_MS     = 1  * 24 * 60 * 60 * 1000;
    const nowMs          = Date.now();

    const logsRef = query(ref(db, `devices/${assignedDevice}/sensor_logs`), limitToLast(200));

    onAuthStateChanged(auth, (user) => {
        if (!user) return;

        onValue(logsRef, (snapshot) => {
            const fireContainer   = document.getElementById("fire-threats");
            const roomContainer   = document.getElementById("room-status");
            if (!fireContainer || !roomContainer) return;

            fireContainer.innerHTML = "";
            roomContainer.innerHTML = "";

            if (snapshot.exists()) {
                let logs = [];
                snapshot.forEach(child => {
                    const val = child.val();
                    let keyNum = parseInt(child.key);
                    val._keyMs = isNaN(keyNum) ? Date.now() : (keyNum < 10000000000 ? keyNum * 1000 : keyNum);
                    logs.push(val);
                });
                logs.reverse(); 

                if (logs.length > 0) lastKnownLogDate = logs[0].date || null;

                let fireLogs   = [];
                let roomLogs   = [];

                logs.forEach(data => {
                    const isFlame    = data.flame === true || data.flame === "true" || data.flame === 1;
                    const smokeHigh  = parseFloat(data.smoke) >= 400;
                    const tempHigh   = parseFloat(data.temperature) >= 54.0;
                    const humidLow   = parseFloat(data.humidity) > 0 && parseFloat(data.humidity) <= 25.0;
                    const tempWarm   = parseFloat(data.temperature) > 35.0 && !tempHigh;
                    const humidDry   = parseFloat(data.humidity) > 25.0 && parseFloat(data.humidity) < 40.0;

                    if (isFlame || smokeHigh) fireLogs.push(data);
                    if (tempHigh || humidLow || tempWarm || humidDry) roomLogs.push(data);
                });

                // FIRE THREATS 
                if (fireLogs.length === 0) {
                    fireContainer.innerHTML = `
                    <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 20px; width: 100%; box-sizing: border-box; text-align: center;">
                        <i class="fa-solid fa-shield-check" style="font-size: 2.5rem; color: #16A34A; margin-bottom: 12px; opacity: 0.8;"></i>
                        <p style="color: #64748B; font-size: 0.9rem; font-weight: 500; margin: 0; line-height: 1.5;">No fire threats recorded.<br>The area is safe.</p>
                    </div>`;
                } else {
                    fireLogs.forEach(data => {
                        let logTime = `${data.date || 'Unknown Date'} | ${data.timestamp || '--:--'}`;
                        if (data.flame === true || data.flame === "true" || data.flame === 1) {
                            fireContainer.innerHTML += createAlertHTML('🔥', 'FIRE DETECTED!', 'System verified flame presence.', logTime);
                        }
                        if (parseFloat(data.smoke) >= 400) {
                            fireContainer.innerHTML += createAlertHTML('💨', 'DANGEROUS SMOKE', `Smoke level reached ${data.smoke} ppm.`, logTime);
                        }
                    });
                }

                let roomFiltered = roomLogs.filter(d => (Date.now() - d._keyMs) <= ONE_DAY_MS);
                if (roomFiltered.length < 10 && roomLogs.length > 0) {
                    roomFiltered = roomLogs.slice(0, 10);
                }

                if (roomFiltered.length === 0) {
                    roomContainer.innerHTML = `
                    <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 20px; width: 100%; box-sizing: border-box; text-align: center;">
                        <i class="fa-solid fa-temperature-empty" style="font-size: 2.5rem; color: #CBD5E1; margin-bottom: 12px;"></i>
                        <p style="color: #64748B; font-size: 0.9rem; font-weight: 500; margin: 0; line-height: 1.5;">Environmental readings are within<br>safe limits for the past 24 hours.</p>
                    </div>`;
                } else {
                    roomFiltered.forEach(data => {
                        let logTime = `${data.date || 'Unknown Date'} | ${data.timestamp || '--:--'}`;
                        if (parseFloat(data.temperature) >= 54.0) {
                            roomContainer.innerHTML += createAlertHTML('☀️', 'HIGH TEMPERATURE', `Temperature peaked at ${parseFloat(data.temperature).toFixed(1)} °C.`, logTime);
                        } else if (parseFloat(data.temperature) > 35.0) {
                            roomContainer.innerHTML += createAlertHTML('🌤️', 'ROOM IS GETTING WARM', `Temperature at ${parseFloat(data.temperature).toFixed(1)} °C.`, logTime);
                        }
                        
                        if (parseFloat(data.humidity) > 0 && parseFloat(data.humidity) <= 25.0) {
                            roomContainer.innerHTML += createAlertHTML('🌵', 'THE AIR IS VERY DRY', `Humidity dropped to ${parseFloat(data.humidity).toFixed(1)} %.`, logTime);
                        } else if (parseFloat(data.humidity) > 25.0 && parseFloat(data.humidity) < 40.0) {
                            roomContainer.innerHTML += createAlertHTML('💧', 'LOW HUMIDITY WARNING', `Humidity at ${parseFloat(data.humidity).toFixed(1)} %.`, logTime);
                        }
                    });
                }

                populateAllTab();

            } else {
                fireContainer.innerHTML = `<p style="color:#aaa; text-align:center; padding:40px;">No fire threat logs found.</p>`;
                roomContainer.innerHTML = `<p style="color:#aaa; text-align:center; padding:40px;">No room status logs found.</p>`;
                populateAllTab();
            }
        });

        onValue(refs.device, snap => {
            handleAlerts(snap, "device-care", '🔋', 'SYSTEM MAINTENANCE');
            const container = document.getElementById("device-care");
            if (!container) return;

            get(query(ref(db, `devices/${assignedDevice}/sensor_logs`), limitToLast(1))).then((logSnap) => {
                if (logSnap.exists()) {
                    logSnap.forEach(child => {
                        const lastLog = child.val();
                        let serverDate;
                        if (lastLog.date) {
                            const parts = lastLog.date.split('-');
                            serverDate = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
                        }
                        if (serverDate && new Date().getFullYear() < 2024) {
                            const warningHTML = createAlertHTML('🕒', 'Check Date and Time',
                                "Your device date seems incorrect. Please set it to the real date so your records stay accurate.",
                                "System Notice");
                            container.innerHTML = warningHTML + container.innerHTML;
                            populateAllTab();
                        }
                    });
                }
            });
        });

        // ==================== SMS LOGS LOGIC (WITH CONTACT NAMES) ====================
        onValue(ref(db, `devices/${assignedDevice}/device_settings`), (settingsSnap) => {
            let contactMap = {};
            if (settingsSnap.exists()) {
                const settings = settingsSnap.val();
                
    
                if (settings.phone) contactMap[settings.phone] = "Owner";
            
                if (settings.bfp_num) contactMap[settings.bfp_num] = "BFP Station";
                
               
                Object.keys(settings).forEach(key => {
                    if (key.startsWith('c') && key.endsWith('_num')) {
                        const idx = key.match(/\d+/)[0]; 
                        const nameKey = `c${idx}_name`;
                        if (settings[key]) contactMap[settings[key]] = settings[nameKey] || `Contact ${idx}`;
                    }
                });
            }

            onValue(ref(db, `devices/${assignedDevice}/sms_logs`), (snapshot) => {
                if (snapshot.exists()) {
                    const tbody = document.getElementById("sms-log-tbody");
                    if (tbody) {
                        tbody.innerHTML = "";
                        
                        let logsArr = [];
                        snapshot.forEach(child => {
                            logsArr.push({ key: child.key, val: child.val() });
                        });
                        logsArr.reverse(); //

                        logsArr.forEach(child => {
                            let parsed = typeof child.val === 'string' ? JSON.parse(child.val) : child.val;
                            
                            let timeMs = parseInt(child.key.replace('log_', ''));
                            if (timeMs < 10000000000) { timeMs *= 1000; }
                            
                            const d = isNaN(timeMs) ? new Date() : new Date(timeMs);

                            const dateStr = `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`;
                            let h = d.getHours();
                            const ampm = h >= 12 ? 'PM' : 'AM';
                            h = h % 12 || 12;
                            const timeStr = `${h}:${d.getMinutes().toString().padStart(2,'0')} ${ampm}`;

                            let toNumber = parsed.to || '--';
                            let toDisplay = toNumber;
                            
                      
                            if (toNumber !== '--' && contactMap[toNumber]) {
                                toDisplay = `${toNumber}<br><span style="font-size: 0.8rem; color: #E58B00; font-weight: 700;">(${contactMap[toNumber]})</span>`;
                            }

                            tbody.innerHTML += `<tr>
                                <td>${dateStr}<br>${timeStr}</td>
                                <td>${parsed.message || '--'}</td>
                                <td>${toDisplay}</td>
                                <td style="font-weight:bold; color:${parsed.status === 'Sent' ? '#00C853' : '#64748B'};">
                                    ${parsed.status || 'Logged'}
                                </td>
                            </tr>`;
                        });
                    }
                }
            });
        });
    });
});

// ==================== REAL-TIME DASHBOARD & ALARM LOGIC ====================
document.addEventListener("DOMContentLoaded", () => {
    const sensorRef = ref(db, `devices/${assignedDevice}/sensors`);
    
    // ==================== THRESHOLD CONSTANTS ====================
        // CRITICAL THRESHOLDS (RED TEXT)
    const TEMP_CRIT = 54.0, SMOKE_CRIT = 400, HUMID_CRIT = 25.0;

    let alarmAcknowledged = false;

    document.getElementById('close-alarm-btn')?.addEventListener('click', () => {
        document.getElementById('smart-alarm-modal')?.classList.remove('active');
        alarmAcknowledged = true;
    });

    onValue(sensorRef, (snapshot) => {

        if (!snapshot.exists() || window.isSystemOffline) return;
        
        const data = snapshot.val();

        window.liveSensorData.temp = parseFloat(data.temperature) || 0;
        window.liveSensorData.humid = parseFloat(data.humidity) || 0;
        window.liveSensorData.smoke = parseFloat(data.smoke) || 0;

        // ==================== DYNAMIC BATTERY UI LOGIC ====================
        if (data.battery !== undefined) {
            let pct = parseInt(data.battery);
            

            if(document.getElementById('battery-progress-value')) document.getElementById('battery-progress-value').innerText = pct;
            if(document.getElementById('battery-level-text')) document.getElementById('battery-level-text').innerText = pct + " %";
            if(document.getElementById('source-text')) document.getElementById('source-text').innerText = "Solar / UPS Battery";
            
            if(document.getElementById('battery-path')) {
                let offset = 179 - (179 * pct / 100);
                document.getElementById('battery-path').style.strokeDashoffset = offset;
                
                if (pct <= 20) {
                    document.getElementById('battery-path').style.stroke = "#DC2626"; // RED
                    if(document.getElementById('status-text')) document.getElementById('status-text').innerHTML = "<span style='color: #DC2626; font-weight: bold;'>Low Battery! Needs Sunlight</span>";
                } else if (pct >= 95) {
                    document.getElementById('battery-path').style.stroke = "#22C55E"; // GREEN
                    if(document.getElementById('status-text')) document.getElementById('status-text').innerHTML = "<span style='color: #22C55E; font-weight: bold;'>Fully Charged</span>";
                } else {
                    document.getElementById('battery-path').style.stroke = "#14b8a6"; // TEAL
                    if(document.getElementById('status-text')) document.getElementById('status-text').innerHTML = "<span style='color: #14b8a6; font-weight: bold;'>Discharging / Active</span>";
                }
            }
        }

    // ==================== DYNAMIC THREAT LEVEL (X/4) CALCULATION ====================
        const tempVal = data.temperature !== undefined ? parseFloat(data.temperature) : 0;
        const smokeVal = data.smoke !== undefined ? parseFloat(data.smoke) : 0;
        const humidVal = data.humidity !== undefined ? parseFloat(data.humidity) : 0;
        const isFlame = (data.flame === true || data.flame === "true" || data.flame === 1);

        // A sensor is "Triggered" if it hits AT LEAST the Dummy Warning threshold
        const tempTriggered = (tempVal >= 45.0 && tempVal !== 85.0 && tempVal !== -127.0); 
        const smokeTriggered = (smokeVal >= 200); 
        const humidTriggered = (humidVal > 0 && humidVal <= 40.0); 
        const flameTriggered = isFlame;

        // Count how many sensors are acting up (0 to 4)
        let threatScore = [tempTriggered, smokeTriggered, humidTriggered, flameTriggered].filter(Boolean).length;
        
        // Strict Logic: 3/4 at 4/4 lang ang magti-trigger ng CRITICAL
        let isCritical = (threatScore >= 3);

        if(document.getElementById('temp-value')) document.getElementById('temp-value').innerText = tempVal !== 0 ? parseFloat(tempVal.toFixed(1)) : "--";
        if(document.getElementById('humid-value')) document.getElementById('humid-value').innerText = humidVal !== 0 ? parseFloat(humidVal.toFixed(1)) : "--";
        if(document.getElementById('smoke-value')) document.getElementById('smoke-value').innerText = smokeVal !== 0 ? parseInt(smokeVal) : "--";
        
        if (document.getElementById('gps-coords')) {
            const lat = data.latitude; 
            const lng = data.longitude;

            if (lat !== undefined && lng !== undefined && lat !== 0 && lng !== 0) {
                document.getElementById('gps-coords').innerHTML = `
                    <a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" style="color: #E58B00; text-decoration: none; font-weight: 600;">
                        <i class="fa-solid fa-map-location-dot"></i> View on Map (${lat}, ${lng})
                    </a>`;
            } else {
                document.getElementById('gps-coords').innerText = "GPS: Waiting for signal...";
            }
        }

        if (document.getElementById('flame-status-text')) {
            document.getElementById('flame-status-text').innerText = isFlame ? "FLAME DETECTED" : "NO FLAME DETECTED";
            document.getElementById('flame-status-text').style.color = isFlame ? "#DC2626" : "#22C55E";
            document.getElementById('flame-note-text').innerText = isFlame ? "IMMEDIATE ACTION REQUIRED!" : "No threat detected";
        }

        // ==================== UI BADGE UPDATES ====================
        if(document.getElementById('popup-flame')) {
            document.getElementById('popup-flame').innerText = isFlame ? "DETECTED" : "CLEAR"; 
            document.getElementById('popup-flame').className = isFlame ? "sensor-badge red-badge" : "sensor-badge neutral-badge"; 
        }

        if(document.getElementById('popup-smoke')) {
            document.getElementById('popup-smoke').innerText = smokeVal + " ppm";
            document.getElementById('popup-smoke').className = (smokeVal >= 400) ? "sensor-badge red-badge" : (smokeTriggered ? "sensor-badge orange-badge" : "sensor-badge neutral-badge");
        }

        if(document.getElementById('popup-temp')) {
            document.getElementById('popup-temp').innerText = parseFloat(tempVal.toFixed(1)) + " °C";
            document.getElementById('popup-temp').className = (tempVal >= 54.0) ? "sensor-badge red-badge" : (tempTriggered ? "sensor-badge orange-badge" : "sensor-badge neutral-badge");
        }

        if(document.getElementById('popup-humid')) {
            document.getElementById('popup-humid').innerText = parseFloat(humidVal.toFixed(1)) + " %";
            document.getElementById('popup-humid').className = (humidVal > 0 && humidVal <= 25.0) ? "sensor-badge red-badge" : (humidTriggered ? "sensor-badge orange-badge" : "sensor-badge neutral-badge");
        }

        // ==================== UPDATE MODAL TIME ====================
        if (document.getElementById('popup-time')) {
            const now = new Date();
            let hours = now.getHours();
            let minutes = now.getMinutes();
            const ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12; 
            minutes = minutes < 10 ? '0' + minutes : minutes;
            document.getElementById('popup-time').innerText = "Time: " + hours + ':' + minutes + ' ' + ampm;
        }

        // ==================== ALARM MODAL LOGIC ====================
        const alarmModal = document.getElementById('smart-alarm-modal');
        const logicBanner = document.querySelector('.alarm-logic-banner');
        
        if (isCritical) {
            if (alarmModal && !alarmAcknowledged) {
                alarmModal.classList.add('active');
                if (logicBanner) {
                    logicBanner.innerText = threatScore === 4 ? "EXTREME DANGER: 4/4 SENSORS TRIGGERED!" : `CONFIRMED THREAT: ${threatScore}/4 Sensors Triggered`;
                    logicBanner.style.background = threatScore === 4 ? "#7F1D1D" : "#FEF2F2";
                    logicBanner.style.color      = threatScore === 4 ? "white"   : "#991B1B";
                }
            }
        } else {
            if (alarmModal) alarmModal.classList.remove('active');
            if (threatScore === 0) alarmAcknowledged = false;
        }

        // ==================== DYNAMIC INSIGHTS LOGIC ====================
        const insightContainer = document.getElementById('dynamic-summary-list');
        if (insightContainer) {
            if (isCritical) {
                insightContainer.innerHTML = `
                    <div class="insight-box critical">
                        <i class="fa-solid fa-triangle-exclamation pulse-icon"></i>
                        <p><b>CRITICAL DANGER (${threatScore}/4):</b> Immediate evacuation recommended! System has detected multiple fire signatures and dispatched emergency SMS.</p>
                    </div>`;
            } else if (threatScore >= 1) {
                insightContainer.innerHTML = `
                    <div class="insight-box warning">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <p><b>MODERATE WARNING (${threatScore}/4):</b> Abnormal environmental levels detected. Please investigate the area immediately to prevent fire.</p>
                    </div>`;
            } else {
                insightContainer.innerHTML = `
                    <div class="insight-box normal">
                        <i class="fa-solid fa-circle-check"></i>
                        <p><b>System Stable:</b> Environmental factors are within normal room conditions. No fire hazards detected.</p>
                    </div>`;
            }
        }
    });
});

// ==================== LIVE ANALYTICS WITH SMART CALENDAR MATH ====================
document.addEventListener("DOMContentLoaded", () => {
    const lineCanvas = document.getElementById('analyticsChart');
    if (!lineCanvas) return; 

    const todayStr = new Date().toLocaleDateString(); 
    const savedDate = localStorage.getItem('fs_lastDate');

    if (savedDate !== todayStr) {
        localStorage.removeItem('fs_chartData');
        localStorage.removeItem('fs_stats');
        localStorage.setItem('fs_lastDate', todayStr); 
    }

    let chartData = { labels: [], Temperature: [], Humidity: [], Smoke: [] };
    let stats = {
        Temperature: { peak: -999, low: 999, sum: 0, count: 0, peakTime: "--", lowTime: "--" },
        Humidity: { peak: -999, low: 999, sum: 0, count: 0, peakTime: "--", lowTime: "--" },
        Smoke: { peak: -999, low: 999, sum: 0, count: 0, peakTime: "--", lowTime: "--" }
    };
    
    let donutInstances = {}, currentChart, currentMetric = 'Temperature', currentViewMode = 'live', currentAnalysisMode = 'peaklowest';

    const chartSettings = {
        Temperature: { color: '#4ADE80', lightColor: '#BBF7D0', bg: '#4ADE8033', unit: '°C', donutId: 'tempDonut', textPrefix: 'temp', threshold: 54, yMin: 0, yMax: 100, stepSize: 20 },
        Humidity: { color: '#3B82F6', lightColor: '#BFDBFE', bg: '#3B82F633', unit: '%', donutId: 'humidDonut', textPrefix: 'humid', threshold: 25, yMin: 0, yMax: 100, stepSize: 20 },
        Smoke: { color: '#64748B', lightColor: '#CBD5E1', bg: '#64748B33', unit: 'ppm', donutId: 'smokeDonut', textPrefix: 'smoke', threshold: 400, yMin: 0, yMax: 5000, stepSize: 1000 } 
    };

    // ==========================================
    // ACTUAL LIVE STATS UPDATER (DITO MO ILALAGAY)
    // ==========================================
    window.updateLiveStats = function() {
        if (currentViewMode !== 'live') return;

        Object.keys(chartSettings).forEach(metric => {
            const config = chartSettings[metric];
            const prefix = config.textPrefix;
            const mStats = stats[metric];

            if (mStats && mStats.count > 0 && mStats.peak !== -999) {
                if(document.getElementById(`${prefix}-peak-val`)) document.getElementById(`${prefix}-peak-val`).innerHTML = mStats.peak + `<span class="donut-unit">${config.unit}</span>`;
                if(document.getElementById(`${prefix}-peak-time`)) document.getElementById(`${prefix}-peak-time`).innerText = mStats.peakTime;

                let peakPct = Math.min(Math.round((mStats.peak / config.threshold) * 100), 100);
                if (metric === 'Humidity') { peakPct = Math.min(Math.round((mStats.peak / 100) * 100), 100); }

                if(donutInstances[config.donutId]) { 
                    donutInstances[config.donutId].data.datasets[0].data = [peakPct, 100 - peakPct]; 
                    donutInstances[config.donutId].update(); 
                }
            } else {
                if(document.getElementById(`${prefix}-peak-val`)) document.getElementById(`${prefix}-peak-val`).innerText = "--";
                if(document.getElementById(`${prefix}-peak-time`)) document.getElementById(`${prefix}-peak-time`).innerText = "--";
                if(donutInstances[config.donutId]) { 
                    donutInstances[config.donutId].data.datasets[0].data = [0, 100]; 
                    donutInstances[config.donutId].update(); 
                }
            }
        });
    };

    // --- START OF HYBRID DATA FETCH ---
    get(query(ref(db, `devices/${assignedDevice}/sensor_logs`), limitToLast(24))).then((snapshot) => {
        if (snapshot.exists()) {
            const today = new Date();
            const tYear = today.getFullYear();
            const tMonth = today.getMonth() + 1;
            const tDay = today.getDate();

            chartData.labels.length = 0;
            chartData.Temperature.length = 0;
            chartData.Humidity.length = 0;
            chartData.Smoke.length = 0;
            
            snapshot.forEach((child) => {
                let log = child.val();
                let logDate; // <--- ITO ANG IDINAGDAG NATIN PARA HINDI NA MAG-CRASH
                
                if (log.date) {
                        let parts = log.date.split('-');
                        logDate = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
                    } else if (child.key && child.key.startsWith('-')) {
                        const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
                        let time = 0;
                        for (let i = 0; i < 8; i++) {
                            time = time * 64 + PUSH_CHARS.indexOf(child.key.charAt(i));
                        }
                        logDate = new Date(time);
                    } else {
                        
                        let timeMs = parseInt(child.key);
                        if (!isNaN(timeMs)) {
                            // I-convert ang ESP32 seconds (10 digits) papuntang JS milliseconds (13 digits)
                            if (timeMs < 10000000000) { timeMs *= 1000; }
                            logDate = new Date(timeMs);
                            
                            // Awtomatikong gawan ng date at timestamp strings para hindi mag-crash ang UI
                            log.date = `${logDate.getFullYear()}-${logDate.getMonth()+1}-${logDate.getDate()}`;
                            let h = logDate.getHours();
                            let ampm = h >= 12 ? 'PM' : 'AM';
                            h = h % 12 || 12;
                            let m = logDate.getMinutes().toString().padStart(2, '0');
                            log.timestamp = `${h}:${m} ${ampm}`;
                        } else {
                            return; // I-skip lamang kung talagang hindi valid ang data
                        }
                    }
            });

            if (currentViewMode === 'live') {
                if (currentChart) {
                    currentChart.data.datasets[1].data = chartData.labels.map(() => chartSettings[currentMetric].threshold);
                    currentChart.update();
                }
                updateLiveStats(); 
            }
        }
    });

    function updateCustomLegend() {
        const legendContainer = document.getElementById('custom-chart-legend');
        if (!legendContainer) return;

        const config = chartSettings[currentMetric];

        let html = '';
        if (currentViewMode === 'live') {
            html = `
                <div class="legend-item"><span class="legend-dot" style="background:${config.color}"></span> ${currentMetric} (Live)</div>
                <div class="legend-item"><span class="legend-ring"></span> Critical Threshold</div>
            `;
        } else if (currentAnalysisMode === 'average') {
            html = `
                <div class="legend-item"><span class="legend-dot" style="background:${config.color}"></span> ${currentMetric} (Daily Average)</div>
                <div class="legend-item"><span class="legend-ring"></span> Critical Threshold</div>
            `;
        } else {
            html = `
                <div class="legend-item"><span class="legend-dot" style="background:${config.lightColor}"></span> Lowest ${currentMetric}</div>
                <div class="legend-item"><span class="legend-dot" style="background:${config.color}"></span> Peak ${currentMetric}</div>
                <div class="legend-item"><span class="legend-ring"></span> Critical Threshold</div>
            `;
        }
        legendContainer.innerHTML = html;
    }

    function createSingleDonut(canvasId, color) {
        if (document.getElementById(canvasId)) {
            donutInstances[canvasId] = new Chart(document.getElementById(canvasId), {
                type: 'doughnut',
                data: { 
                    datasets: [{ 
                        data: [0, 100], 
                        backgroundColor: [color, '#F1F5F9'], 
                        borderWidth: 0, 
                        circumference: 270, 
                        rotation: 225,
                        borderRadius: 20 
                    }] 
                },
                options: { 
                    cutout: '80%', 
                    responsive: true, 
                    maintainAspectRatio: false, 
                    plugins: { tooltip: { enabled: false }, legend: { display: false } } 
                }
            });
        }
    }
    
    createSingleDonut('tempDonut', '#EF4444'); 
    createSingleDonut('humidDonut', '#0EA5E9'); 
    createSingleDonut('smokeDonut', '#64748B'); 

    function renderLiveChart() {
        if (currentChart) currentChart.destroy();
        updateCustomLegend();
        const config = chartSettings[currentMetric];
        
        currentChart = new Chart(lineCanvas, {
            type: 'line',
            data: { 
                labels: chartData.labels, 
                datasets: [
                    { 
                        label: currentMetric + ' (Live)', 
                        data: chartData[currentMetric], 
                        
                        borderColor: function(context) {
                            const chart = context.chart;
                            const {ctx, chartArea} = chart;
                            if (!chartArea) return config.color;
                            const yPixel = chart.scales.y.getPixelForValue(config.threshold);
                            const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                            let stop = (yPixel - chartArea.top) / (chartArea.bottom - chartArea.top);
                            stop = Math.max(0, Math.min(1, stop));
                            
                            if (currentMetric === 'Humidity') {
                                gradient.addColorStop(0, config.color);
                                gradient.addColorStop(stop, config.color);
                                gradient.addColorStop(stop, '#DC2626');
                                gradient.addColorStop(1, '#DC2626');
                            } else {
                                gradient.addColorStop(0, '#DC2626');
                                gradient.addColorStop(stop, '#DC2626');
                                gradient.addColorStop(stop, config.color);
                                gradient.addColorStop(1, config.color);
                            }
                            return gradient;
                        },
                        backgroundColor: function(context) {
                            const chart = context.chart;
                            const {ctx, chartArea} = chart;
                            if (!chartArea) return config.bg;
                            const yPixel = chart.scales.y.getPixelForValue(config.threshold);
                            const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                            let stop = (yPixel - chartArea.top) / (chartArea.bottom - chartArea.top);
                            stop = Math.max(0, Math.min(1, stop));
                            
                            if (currentMetric === 'Humidity') {
                                gradient.addColorStop(0, config.bg);
                                gradient.addColorStop(stop, config.bg);
                                gradient.addColorStop(stop, 'rgba(220, 38, 38, 0.2)');
                                gradient.addColorStop(1, 'rgba(220, 38, 38, 0.2)');
                            } else {
                                gradient.addColorStop(0, 'rgba(220, 38, 38, 0.2)');
                                gradient.addColorStop(stop, 'rgba(220, 38, 38, 0.2)');
                                gradient.addColorStop(stop, config.bg);
                                gradient.addColorStop(1, config.bg);
                            }
                            return gradient;
                        },
                        fill: true,
                        tension: 0.4, 
                        spanGaps: true, 
                        pointStyle: 'circle', 
                        pointRadius: 0, 
                        pointHoverRadius: 6, 
                        pointBackgroundColor: config.color 
                    }, 
                    { 
                        label: 'Critical Threshold', 
                        data: chartData.labels.map(() => config.threshold), 
                        borderColor: '#FF4C4C', 
                        borderWidth: 2, 
                        borderDash: [5, 5], 
                        fill: false, 
                        pointRadius: 0,
                        pointHoverRadius: 0 
                    }
                ] 
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false, 
                animation: { duration: 0 }, 
                interaction: {
                    mode: 'nearest',
                    axis: 'x',
                    intersect: false
                },
                plugins: { 
                    legend: { display: false }, 
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                if (context.dataset.label === 'Critical Threshold') return null;
                                return `${currentMetric}: ${context.parsed.y} ${config.unit}`;
                            }
                        }
                    },
                    zoom: {
                        zoom: {
                            wheel: { enabled: true, speed: 0.1 },
                            pinch: { enabled: true },
                            mode: 'x' 
                        },
                        pan: {
                            enabled: true,
                            mode: 'x'  
                        }
                    },
                }, 
                scales: {
                    x: {
                        ticks: {
                            maxTicksLimit: 10,
                            maxRotation: 0,
                            font: { family: 'Montserrat', size: 11 },
                            color: '#888'
                        },
                        grid: { display: false }
                    },
                    y: {
                        min: currentMetric === 'Humidity'    ? 0
                        : currentMetric === 'Smoke'       ? 0
                        : 0,
                        max: currentMetric === 'Humidity'    ? 100
                        : currentMetric === 'Smoke'       ? 1000
                        : 100,   // Temperature capped at 100°C

                        afterBuildTicks: function(axis) {
                            // Always inject the critical threshold tick so it's labeled in red
                            let hasThreshold = axis.ticks.some(t => t.value === config.threshold);
                            if (!hasThreshold) {
                                axis.ticks.push({ value: config.threshold });
                                axis.ticks.sort((a, b) => a.value - b.value);
                            }
                        },

                        ticks: {
                            stepSize: config.stepSize,
                            precision: 0,   
                            callback: function(v) {
                                return Math.round(v) + config.unit;
                            },
                            font: function(context) {
                                return {
                                    family: 'Montserrat',
                                    size:   context.tick && context.tick.value === config.threshold ? 13 : 11,
                                    weight: context.tick && context.tick.value === config.threshold ? 'bold' : 'normal'
                                };
                            },
                            color: function(context) {
                                return context.tick && context.tick.value === config.threshold
                                    ? '#FF4C4C'
                                    : '#888';
                            }
                        }
                    }
                }
            }
        });
    }

    function getWeeksForMonth(year, monthIndex) {
        let weeks = [];
        let firstDay = new Date(year, monthIndex, 1);
        let dayOfWeek = firstDay.getDay(); 
        let offsetToMonday = (dayOfWeek === 0) ? -6 : 1 - dayOfWeek;
        let currentMonday = new Date(year, monthIndex, 1 + offsetToMonday);

        let weekNumber = 1;
        while (currentMonday.getMonth() === monthIndex || weekNumber === 1) {
            let weekStart = new Date(currentMonday);
            let weekEnd = new Date(currentMonday);
            weekEnd.setDate(weekEnd.getDate() + 6);

            let startStr = `${weekStart.toLocaleString('default', { month: 'short' })} ${weekStart.getDate()}`;
            let endStr = `${weekEnd.toLocaleString('default', { month: 'short' })} ${weekEnd.getDate()}`;

            weeks.push({
                id: `week${weekNumber}`,
                label: `Week ${weekNumber} (${startStr} - ${endStr})`,
                startDate: weekStart,
                endDate: weekEnd
            });

            currentMonday.setDate(currentMonday.getDate() + 7);
            weekNumber++;

            if (currentMonday.getMonth() > monthIndex || (currentMonday.getFullYear() > year)) break;
        }
        return weeks;
    }

    function updateMonthlyDropdown() {
        const selMonthly = document.getElementById('select-monthly');
        if (!selMonthly) return;

        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const now = new Date();
        let currentMonthIdx = now.getMonth();

        selMonthly.innerHTML = ''; 

        for (let i = 3; i >= 0; i--) {
            let targetIdx = currentMonthIdx - i;
            let targetYear = now.getFullYear();
            
            if (targetIdx < 0) {
                targetIdx += 12;
                targetYear--;
            }
            
            let opt = document.createElement('option');
            opt.value = monthNames[targetIdx];
            opt.innerText = monthNames[targetIdx];
            
            if (i === 0) opt.selected = true; 
            
            selMonthly.appendChild(opt);
        }
    }

    function updateWeeklyDropdown() {
        const selWeekly = document.getElementById('select-weekly');
        const selMonthly = document.getElementById('select-monthly');
        if (!selWeekly) return;

        const now = new Date();
        let targetYear = now.getFullYear();
        let targetMonthIndex = now.getMonth();

        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        if (selMonthly && selMonthly.value) {
            let idx = monthNames.indexOf(selMonthly.value.split(' ')[0]); 
            if (idx !== -1) targetMonthIndex = idx;
        }

        let weeks = getWeeksForMonth(targetYear, targetMonthIndex);
        selWeekly.innerHTML = ''; 

        let monthNameStr = monthNames[targetMonthIndex];
        let defaultOpt = document.createElement('option');
        defaultOpt.value = "";
        defaultOpt.disabled = true;
        defaultOpt.selected = true;
        defaultOpt.innerText = `Weekly - ${monthNameStr}`;
        selWeekly.appendChild(defaultOpt);

        weeks.forEach((w) => {
            let opt = document.createElement('option');
            opt.value = w.id; 
            opt.innerText = w.label;
            selWeekly.appendChild(opt);
        });
    }

    // ==================== renderHistoryChart (Robust Date Parsing) ====================
function renderHistoryChart(type, selectedMonthValue, selectedWeekId) {
    return new Promise((resolve) => {
        if (currentChart) currentChart.destroy();
        updateCustomLegend();
        const config = chartSettings[currentMetric];

        const now = new Date();
        let targetYear = now.getFullYear();
        let targetMonthIndex = now.getMonth();

        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        if (selectedMonthValue) {
            let idx = monthNames.indexOf(selectedMonthValue.split(' ')[0]);
            if (idx !== -1) targetMonthIndex = idx;
        }

        let monthWeeks = getWeeksForMonth(targetYear, targetMonthIndex);
        let labels = [];
        let dateRanges = []; 

        if (type === 'weekly') {
            let activeWeek = monthWeeks.find(w => w.id === selectedWeekId) || monthWeeks[0];
            
            for (let i = 0; i < 7; i++) {
                let d = new Date(activeWeek.startDate);
                d.setDate(d.getDate() + i);
                let dayShort = d.toLocaleString('default', { weekday: 'short' });
                let monthShort = d.toLocaleString('default', { month: 'short' });
                labels.push(`${dayShort} (${monthShort} ${d.getDate()})`);
                dateRanges.push({ 
                    start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0), 
                    end: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59) 
                });
            }
        } else if (type === 'monthly') {
            monthWeeks.forEach(w => {
                labels.push(w.id.replace('week', 'Week '));
                dateRanges.push({ 
                    start: new Date(w.startDate.getFullYear(), w.startDate.getMonth(), w.startDate.getDate(), 0, 0, 0), 
                    end: new Date(w.endDate.getFullYear(), w.endDate.getMonth(), w.endDate.getDate(), 23, 59, 59) 
                });
            });
        }

        get(ref(db, `devices/${assignedDevice}/sensor_logs`)).then((snapshot) => {
            let dataPoints = new Array(labels.length).fill(0);
            let counts = new Array(labels.length).fill(0);
            
            let dailyPeaksArr = new Array(labels.length).fill(-999);
            let dailyLowsArr = new Array(labels.length).fill(999);
            
            let dailyPeakTimesArr = new Array(labels.length).fill("");
            let dailyLowTimesArr = new Array(labels.length).fill("");

            let histStats = {
                Temperature: { total: 0, count: 0, peak: -999, low: 999, peakTime: "--", lowTime: "--" },
                Humidity: { total: 0, count: 0, peak: -999, low: 999, peakTime: "--", lowTime: "--" },
                Smoke: { total: 0, count: 0, peak: -999, low: 999, peakTime: "--", lowTime: "--" }
            };

            if (snapshot.exists()) {
                snapshot.forEach((child) => {
                    let log = child.val();
                    let logDate;
                    let formattedTime = "";
                    let exactTimeOnly = log.timestamp || ''; 

                    if (log.date) {
                        logDate = new Date(log.date);
                        
                        if (isNaN(logDate.getTime()) && typeof log.date === 'string' && log.date.includes('-')) {
                            const parts = log.date.split('-');
                            if (parts.length >= 3) {
                                if (parts[0].length === 4) {
                                    logDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0);
                                } else {
                                    logDate = new Date(parseInt(parts[2]), parseInt(parts[0]) - 1, parseInt(parts[1]), 12, 0, 0);
                                }
                            }
                        }
                    }

                    if (!logDate || isNaN(logDate.getTime())) {
                        let keyMs = parseInt(child.key);
                        if (!isNaN(keyMs) && keyMs > 0) {
                            if (keyMs < 10000000000) keyMs *= 1000;
                            logDate = new Date(keyMs);
                        } else {
                            logDate = new Date(); 
                        }
                    }

                    if (!exactTimeOnly) {
                        let h = logDate.getHours();
                        let ampm = h >= 12 ? 'PM' : 'AM';
                        h = h % 12 || 12;
                        let m = logDate.getMinutes().toString().padStart(2, '0');
                        exactTimeOnly = `${h}:${m} ${ampm}`;
                    }
                    formattedTime = `${logDate.toLocaleString('default', { month: 'short' })} ${logDate.getDate()}, ${logDate.getFullYear()} - ${exactTimeOnly}`;

                    let tVal = parseFloat(log.temperature);
                    let hVal = parseFloat(log.humidity);
                    let sVal = parseFloat(log.smoke);

                    const tempInvalid  = isNaN(tVal) || tVal <= -100 || tVal === 85.0; 
                    const humidInvalid = isNaN(hVal) || hVal <= 0 || hVal > 100;     
                    const smokeInvalid = isNaN(sVal) || sVal < 0;

                    for (let i = 0; i < dateRanges.length; i++) {
                        if (logDate >= dateRanges[i].start && logDate <= dateRanges[i].end) {
                            
                            let isCurrentMetricValid = false;
                            let chartVal = 0;
                            if (config.textPrefix === 'temp' && !tempInvalid) { chartVal = tVal; isCurrentMetricValid = true; }
                            if (config.textPrefix === 'humid' && !humidInvalid) { chartVal = hVal; isCurrentMetricValid = true; }
                            if (config.textPrefix === 'smoke' && !smokeInvalid) { chartVal = sVal; isCurrentMetricValid = true; }

                            if (isCurrentMetricValid) {
                                dataPoints[i] += chartVal;
                                counts[i]++;
                                if (chartVal > dailyPeaksArr[i]) { 
                                    dailyPeaksArr[i] = chartVal; 
                                    dailyPeakTimesArr[i] = exactTimeOnly; 
                                }
                                if (chartVal < dailyLowsArr[i]) { 
                                    dailyLowsArr[i] = chartVal; 
                                    dailyLowTimesArr[i] = exactTimeOnly; 
                                }
                            }
                            
                            if(!tempInvalid) {
                                histStats.Temperature.total += tVal; histStats.Temperature.count++;
                                if (tVal > histStats.Temperature.peak) { histStats.Temperature.peak = tVal; histStats.Temperature.peakTime = formattedTime; }
                                if (tVal < histStats.Temperature.low) { histStats.Temperature.low = tVal; histStats.Temperature.lowTime = formattedTime; }
                            }
                            if(!humidInvalid) {
                                histStats.Humidity.total += hVal; histStats.Humidity.count++;
                                if (hVal > histStats.Humidity.peak) { histStats.Humidity.peak = hVal; histStats.Humidity.peakTime = formattedTime; }
                                if (hVal < histStats.Humidity.low) { histStats.Humidity.low = hVal; histStats.Humidity.lowTime = formattedTime; }
                            }
                            if(!smokeInvalid) {
                                histStats.Smoke.total += sVal; histStats.Smoke.count++;
                                if (sVal > histStats.Smoke.peak) { histStats.Smoke.peak = sVal; histStats.Smoke.peakTime = formattedTime; }
                                if (sVal < histStats.Smoke.low) { histStats.Smoke.low = sVal; histStats.Smoke.lowTime = formattedTime; }
                            }
                            break; 
                        }
                    }
                });
            }

            for (let i = 0; i < dataPoints.length; i++) {
                if (counts[i] > 0) {
                    dataPoints[i] = parseFloat((dataPoints[i] / counts[i]).toFixed(1));
                } else {
                    dataPoints[i] = null; 
                    dailyPeaksArr[i] = null;
                    dailyLowsArr[i] = null;
                }
            }

            let finalLabels = [];
            let datasets = [];
            
            if (currentAnalysisMode === 'average') {
                finalLabels = labels;
                datasets.push({
                    label: currentMetric + ' (Daily Average)',
                    data: dataPoints,
                    borderColor: config.color,
                    backgroundColor: config.bg,
                    fill: true,
                    tension: 0.4,
                    spanGaps: true,
                    pointStyle: 'circle',
                    pointRadius: 4,
                    pointHoverRadius: 7,
                    pointBackgroundColor: config.color
                });

                datasets.push({
                    label: 'Critical Threshold',
                    data: labels.map(() => config.threshold),
                    borderColor: '#FF4C4C',
                    borderWidth: 2,
                    borderDash: [5, 5],
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0
                });

            } else {
                let zigzagData = [];
                let zigzagColors = [];
                let thresholdData = [];
                let zigzagTimes = []; 

                for (let i = 0; i < labels.length; i++) {
                    let dayLabel = labels[i];
                    let lowVal = dailyLowsArr[i] === 999 ? null : dailyLowsArr[i];
                    let peakVal = dailyPeaksArr[i] === -999 ? null : dailyPeaksArr[i];
                    let lowTime = dailyLowTimesArr[i];
                    let peakTime = dailyPeakTimesArr[i];

                    finalLabels.push(dayLabel + '_S1'); zigzagData.push(null); zigzagColors.push('transparent'); thresholdData.push(config.threshold); zigzagTimes.push("");
                    finalLabels.push(dayLabel + '_Low'); zigzagData.push(lowVal); zigzagColors.push(config.lightColor); thresholdData.push(config.threshold); zigzagTimes.push(lowTime);
                    finalLabels.push(dayLabel + '_Center'); zigzagData.push(null); zigzagColors.push('transparent'); thresholdData.push(config.threshold); zigzagTimes.push("");
                    finalLabels.push(dayLabel + '_Peak'); zigzagData.push(peakVal); zigzagColors.push(config.color); thresholdData.push(config.threshold); zigzagTimes.push(peakTime);
                    finalLabels.push(dayLabel + '_S2'); zigzagData.push(null); zigzagColors.push('transparent'); thresholdData.push(config.threshold); zigzagTimes.push("");
                }

                datasets.push({
                    label: currentMetric + ' Trend',
                    data: zigzagData,
                    customTimes: zigzagTimes, 
                    borderWidth: 1.5,
                    fill: true,
                    pointStyle: 'circle',
                    pointRadius: 5,
                    pointHoverRadius: 8,
                    pointBackgroundColor: zigzagColors,
                    pointBorderColor: zigzagColors,
                    tension: 0,
                    spanGaps: true,
                    borderColor: function(context) {
                        const chart = context.chart;
                        const {ctx, chartArea} = chart;
                        if (!chartArea) return config.color;
                        const yPixel = chart.scales.y.getPixelForValue(config.threshold);
                        const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                        let stop = (yPixel - chartArea.top) / (chartArea.bottom - chartArea.top);
                        stop = Math.max(0, Math.min(1, stop));
                        
                        if (currentMetric === 'Humidity') {
                            gradient.addColorStop(0, config.color);
                            gradient.addColorStop(stop, config.color);
                            gradient.addColorStop(stop, '#DC2626');
                            gradient.addColorStop(1, '#DC2626');
                        } else {
                            gradient.addColorStop(0, '#DC2626');
                            gradient.addColorStop(stop, '#DC2626');
                            gradient.addColorStop(stop, config.color);
                            gradient.addColorStop(1, config.color);
                        }
                        return gradient;
                    },
                    backgroundColor: function(context) {
                        const chart = context.chart;
                        const {ctx, chartArea} = chart;
                        if (!chartArea) return config.bg;
                        const yPixel = chart.scales.y.getPixelForValue(config.threshold);
                        const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                        let stop = (yPixel - chartArea.top) / (chartArea.bottom - chartArea.top);
                        stop = Math.max(0, Math.min(1, stop));
                        
                        if (currentMetric === 'Humidity') {
                            gradient.addColorStop(0, config.bg);
                            gradient.addColorStop(stop, config.bg);
                            gradient.addColorStop(stop, 'rgba(220, 38, 38, 0.2)');
                            gradient.addColorStop(1, 'rgba(220, 38, 38, 0.2)');
                        } else {
                            gradient.addColorStop(0, 'rgba(220, 38, 38, 0.2)');
                            gradient.addColorStop(stop, 'rgba(220, 38, 38, 0.2)');
                            gradient.addColorStop(stop, config.bg);
                            gradient.addColorStop(1, config.bg);
                        }
                        return gradient;
                    }
                });

                datasets.push({
                    label: 'Critical Threshold',
                    data: thresholdData,
                    borderColor: '#FF4C4C',
                    borderWidth: 2,
                    borderDash: [5, 5],
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 0
                });
            }

            currentChart = new Chart(lineCanvas, {
                type: 'line',
                data: { labels: finalLabels, datasets: datasets },
                options: { 
                    responsive: true, 
                    maintainAspectRatio: false, 
                    animation: { duration: 500 }, 
                    interaction: { mode: 'nearest', axis: 'x', intersect: false },
                    plugins: { 
                        legend: { display: false }, 
                        tooltip: {
                            callbacks: {
                                title: function(context) {
                                    let label = context[0].label;
                                    if (label.includes('_Low') || label.includes('_Peak') || label.includes('_Center') || label.includes('_S1') || label.includes('_S2')) {
                                        return label.split('_')[0];
                                    }
                                    return label;
                                },
                                label: function(context) {
                                    if (context.dataset.label === 'Critical Threshold') return null;
                                    let val = context.parsed.y + ' ' + config.unit;
                                    if (currentViewMode === 'history' && currentAnalysisMode === 'peaklowest') {
                                        let isPeak = context.label.includes('_Peak');
                                        let exactTime = context.dataset.customTimes ? context.dataset.customTimes[context.dataIndex] : "";
                                        let timeLabel = exactTime ? ` | ${exactTime}` : "";
                                        return `${currentMetric} ${isPeak ? 'Peak' : 'Lowest'}: ${val}${timeLabel}`;
                                    }
                                    return `${currentMetric}: ${val}`;
                                }
                            }
                        },
                        zoom: { zoom: { wheel: { enabled: true, speed: 0.1 }, pinch: { enabled: true }, mode: 'x' }, pan: { enabled: true, mode: 'x' } },
                    }, 
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: {
                                maxRotation: 0, minRotation: 0, autoSkip: false,
                                font: { family: 'Montserrat', size: 11 }, color: '#888',
                                callback: function(val, index) {
                                    let labelStr = this.getLabelForValue(val);
                                    if (currentViewMode === 'history' && currentAnalysisMode === 'peaklowest') {
                                        if (labelStr.endsWith('_Center')) return labelStr.replace('_Center', '');
                                        else return '';
                                    }
                                    return labelStr;
                                }
                            }
                        }, 
                        y: {
                            min: 0,
                            max: currentMetric === 'Humidity' ? 100 : currentMetric === 'Smoke' ? 5000 : 100,
                            afterBuildTicks: function(axis) {
                                let hasThreshold = axis.ticks.some(t => t.value === config.threshold);
                                if (!hasThreshold) {
                                    axis.ticks.push({ value: config.threshold });
                                    axis.ticks.sort((a, b) => a.value - b.value);
                                }
                            },
                            title: { display: false },
                            ticks: {
                                stepSize: config.stepSize, precision: 0,
                                callback: function(v) { return Math.round(v) + config.unit; },
                                font: function(context) { return { family: 'Montserrat', size: context.tick && context.tick.value === config.threshold ? 13 : 11, weight: context.tick && context.tick.value === config.threshold ? 'bold' : 'normal' }; },
                                color: function(context) { return context.tick && context.tick.value === config.threshold ? '#FF4C4C' : '#888'; }
                            }
                        }
                    }
                }
            });

            Object.keys(chartSettings).forEach(metric => {
                let setConfig = chartSettings[metric];
                let prefix = setConfig.textPrefix;
                let mStats = histStats[metric];

                if (mStats.count > 0) {
                    let overallAvg = Math.round(mStats.total / mStats.count);
                    if(document.getElementById(`${prefix}-avg-text`)) document.getElementById(`${prefix}-avg-text`).innerText = overallAvg + setConfig.unit;
                    if(document.getElementById(`${prefix}-peak-val`)) document.getElementById(`${prefix}-peak-val`).innerHTML = mStats.peak + `<span class="donut-unit">${setConfig.unit}</span>`;
                    if(document.getElementById(`${prefix}-low-val`)) document.getElementById(`${prefix}-low-val`).innerText = mStats.low + setConfig.unit;
                    if(document.getElementById(`${prefix}-peak-time`)) document.getElementById(`${prefix}-peak-time`).innerText = mStats.peakTime;
                    if(document.getElementById(`${prefix}-low-time`)) document.getElementById(`${prefix}-low-time`).innerText = mStats.lowTime;

                    let peakPct = Math.min(Math.round((mStats.peak / setConfig.threshold) * 100), 100);
                    if (metric === 'Humidity') { peakPct = Math.min(Math.round((mStats.peak / 100) * 100), 100); }

                    if(donutInstances[setConfig.donutId]) { 
                        donutInstances[setConfig.donutId].data.datasets[0].data = [peakPct, 100 - peakPct]; 
                        donutInstances[setConfig.donutId].update(); 
                    }
                } else {
                    ['avg-text','peak-val','peak-time'].forEach(s => { if(document.getElementById(`${prefix}-${s}`)) document.getElementById(`${prefix}-${s}`).innerText = "--"; });
                    if(donutInstances[setConfig.donutId]) { 
                        donutInstances[setConfig.donutId].data.datasets[0].data = [0, 100]; 
                        donutInstances[setConfig.donutId].update(); 
                    }
                }
            });

            resolve();
        }).catch(err => {
            console.error("Firebase error rendering chart:", err);
            resolve();
        });
    });
}

// ==================== STALE DATA / OFFLINE DETECTION ====================
const STALE_THRESHOLD_MS = 30000;

function setLiveStatsOffline(lastSeenText = "Last seen: Unknown") {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${today.getMonth()+1}-${today.getDate()}`;
    const dateMismatch = lastKnownLogDate && lastKnownLogDate !== todayStr;

    if (dateMismatch) {
        Object.keys(chartSettings).forEach(metricName => {
            const config = chartSettings[metricName];
            const prefix = config.textPrefix;
            ['avg-text', 'peak-val', 'low-val', 'peak-time', 'low-time'].forEach(suffix => {
                const el = document.getElementById(`${prefix}-${suffix}`);
                if (el) el.innerText = '--';
            });
            if (donutInstances[config.donutId]) {
                donutInstances[config.donutId].data.datasets[0].data = [0, 100];
                donutInstances[config.donutId].data.datasets[1].data = [0, 100];
                donutInstances[config.donutId].update();
            }
        });
    }

    const safetyContainer = document.getElementById('dynamic-summary-list');
    if (safetyContainer) {
        safetyContainer.innerHTML = `
            <div style="display: flex; align-items: center; gap: 16px; background-color: #FEF2F2; border: 1px solid #FECACA; border-radius: 12px; padding: 16px 20px;">
                <div style="display: flex; justify-content: center; align-items: center; background-color: #FEE2E2; color: #DC2626; min-width: 42px; height: 42px; border-radius: 50%; font-size: 1.2rem; flex-shrink: 0;">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                </div>
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <span style="font-family: 'Montserrat', sans-serif; font-size: 0.95rem; color: #991B1B; font-weight: 700; line-height: 1.2;">
                        SYSTEM OFFLINE <span style="font-weight: 500; color: #DC2626;">| Hardware disconnected</span>
                    </span>
                    <span style="display: flex; align-items: center; gap: 6px; font-family: 'Montserrat', sans-serif; font-size: 0.8rem; color: #B91C1C; font-weight: 500;">
                        <i class="fa-regular fa-clock" style="font-size: 0.9rem;"></i> ${lastSeenText}
                    </span>
                </div>
            </div>`;
    }
}

function clearOfflineBanner(statusText = "Real-time monitoring active") {
    const safetyContainer = document.getElementById('dynamic-summary-list');
    if (safetyContainer) {
        safetyContainer.innerHTML = `
            <div style="display: flex; align-items: center; gap: 16px; background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 12px; padding: 16px 20px;">
                <div style="display: flex; justify-content: center; align-items: center; background-color: #DCFCE7; color: #16A34A; min-width: 42px; height: 42px; border-radius: 50%; font-size: 1.2rem; flex-shrink: 0;">
                    <i class="fa-solid fa-check"></i>
                </div>
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <span style="font-family: 'Montserrat', sans-serif; font-size: 0.95rem; color: #14532D; font-weight: 700; line-height: 1.2;">
                        SYSTEM ONLINE <span style="font-weight: 500; color: #16A34A;">| Monitoring active</span>
                    </span>
                    <span style="display: flex; align-items: center; gap: 6px; font-family: 'Montserrat', sans-serif; font-size: 0.8rem; color: #15803D; font-weight: 500;">
                        <i class="fa-solid fa-tower-cell" style="font-size: 0.9rem;"></i> ${statusText}
                    </span>
                </div>
            </div>`;
    }
}

function clearOfflineBanner(statusText = "Real-time monitoring active") {
    const safetyContainer = document.getElementById('dynamic-summary-list');
    if (safetyContainer) {
        safetyContainer.innerHTML = `
            <div style="display: flex; align-items: flex-start; gap: 15px; background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 8px; padding: 20px;">
                <i class="fa-solid fa-circle-check" style="color: #16A34A; font-size: 22px;"></i>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    <span style="font-family: 'Montserrat', sans-serif; font-size: 14px; color: #14532D;">
                        <strong style="color: #16A34A; font-weight: 700;">SYSTEM STABLE:</strong> Environmental readings normal.
                    </span>
                    <span style="display: flex; align-items: center; gap: 6px; font-family: 'Montserrat', sans-serif; font-size: 13px; color: #14532D; font-weight: 500;">
                        <i class="fa-solid fa-tower-cell" style="font-size: 14px; color: #16A34A;"></i>
                        ${statusText}
                    </span>
                </div>
            </div>`;
    }
}

// ==================== INSTANT LIVE MATH & GRAPH ====================
// 1. HEARTBEAT LISTENER (Updates Offline Banner and Last Seen)
onValue(ref(db, `devices/${assignedDevice}/device_health/last_seen`), (heartbeatSnap) => {
    const lastSeenValue = heartbeatSnap.val();
    let lastSeenText = "Last seen: Unknown";

    if (lastSeenValue) {
        let lastSeenMs = (typeof lastSeenValue === 'number') ? lastSeenValue * 1000 : parseInt(lastSeenValue) * 1000;
        
        if (!isNaN(lastSeenMs) && lastSeenMs > 0) {
            // FORMAT THE DATE: "10:45 AM | Aug 28"
            const d = new Date(lastSeenMs);
            let h = d.getHours() % 12 || 12;
            let m = d.getMinutes().toString().padStart(2, '0');
            let ampm = d.getHours() >= 12 ? 'PM' : 'AM';
            let month = d.toLocaleString('default', { month: 'short' });
            let day = d.getDate();
            
            lastSeenText = `Last seen: ${h}:${m} ${ampm} | ${month} ${day}`;
            
            const ageMs = Date.now() - lastSeenMs;
            if (ageMs < 0) {
                clearOfflineBanner(lastSeenText);
            } else if (ageMs > STALE_THRESHOLD_MS) {
                if (currentViewMode === 'live') setLiveStatsOffline(lastSeenText);
            } else {
                clearOfflineBanner(lastSeenText);
            }
            return;
        }
    }
    
    if (currentViewMode === 'live') setLiveStatsOffline(lastSeenText);
});

// 2. SENSOR LISTENER (Always runs, decoupled from the heartbeat)
onValue(ref(db, `devices/${assignedDevice}/sensors`), (snapshot) => {
    // HUWAG GALAWIN ANG STATS KAPAG OFFLINE ANG SYSTEM O KUNG MAY STALE DATA (-127)
    if (!snapshot.exists() || window.isSystemOffline) return;
    const data = snapshot.val();

    let now = new Date();
    let timeStr = `${now.getHours() % 12 || 12}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

    let liveT = parseFloat(data.temperature) || 0;
    let liveH = parseFloat(data.humidity) || 0;
    let liveS = parseFloat(data.smoke) || 0;

    chartData.labels.push(timeStr);
    chartData.Temperature.push(liveT);
    chartData.Humidity.push(liveH);
    chartData.Smoke.push(liveS);

    if (chartData.labels.length > 60) {
        chartData.labels.shift();
        chartData.Temperature.shift();
        chartData.Humidity.shift();
        chartData.Smoke.shift();
    }

    if (liveT !== 0) {
        if (stats.Temperature.peak === -999 || liveT > stats.Temperature.peak) { stats.Temperature.peak = liveT; stats.Temperature.peakTime = "Live | " + timeStr; }
        if (stats.Temperature.low === 999 || liveT < stats.Temperature.low) { stats.Temperature.low = liveT; stats.Temperature.lowTime = "Live | " + timeStr; }
        stats.Temperature.sum += liveT; stats.Temperature.count++;
    }
    if (liveH !== 0) {
        if (stats.Humidity.peak === -999 || liveH > stats.Humidity.peak) { stats.Humidity.peak = liveH; stats.Humidity.peakTime = "Live | " + timeStr; }
        if (stats.Humidity.low === 999 || liveH < stats.Humidity.low) { stats.Humidity.low = liveH; stats.Humidity.lowTime = "Live | " + timeStr; }
        stats.Humidity.sum += liveH; stats.Humidity.count++;
    }
    if (liveS !== 0) {
        if (stats.Smoke.peak === -999 || liveS > stats.Smoke.peak) { stats.Smoke.peak = liveS; stats.Smoke.peakTime = "Live | " + timeStr; }
        if (stats.Smoke.low === 999 || liveS < stats.Smoke.low) { stats.Smoke.low = liveS; stats.Smoke.lowTime = "Live | " + timeStr; }
        stats.Smoke.sum += liveS; stats.Smoke.count++;
    }

    if (currentViewMode === 'live') {
        if (currentChart) {
            currentChart.data.labels = chartData.labels;
            currentChart.data.datasets[0].data = chartData[currentMetric];
            currentChart.data.datasets[1].data = chartData.labels.map(() => chartSettings[currentMetric].threshold);
            currentChart.update();
        }
        updateLiveStats();
    }
});

    const btnToday = document.getElementById('btn-today');
    const selWeekly = document.getElementById('select-weekly');
    const selMonthly = document.getElementById('select-monthly');
    const btnJumpLive = document.getElementById('btn-jump-live');
    const viewControls = document.getElementById('chart-view-controls-container');

    updateMonthlyDropdown();
    updateWeeklyDropdown();

    if (btnToday) {
        btnToday.addEventListener('click', () => { 
            currentViewMode = 'live'; 
            btnToday.classList.add('active'); 
            if(selWeekly){selWeekly.classList.remove('active'); selWeekly.selectedIndex = 0;} 
            if(selMonthly){selMonthly.classList.remove('active');} 
            if(btnJumpLive) btnJumpLive.style.display = 'flex'; 
            if(viewControls) viewControls.style.display = 'none';
            renderLiveChart(); 
            updateLiveStats(); 
        });
    }

    if (selWeekly) {
        selWeekly.addEventListener('change', (e) => { 
            currentViewMode = 'history'; 
            selWeekly.classList.add('active'); 
            if(btnToday) btnToday.classList.remove('active'); 
            if(selMonthly) selMonthly.classList.remove('active'); 
            if(btnJumpLive) btnJumpLive.style.display = 'none'; 
            if(viewControls) viewControls.style.display = 'flex';
            
            let selectedMonth = selMonthly ? selMonthly.value : null;
            renderHistoryChart('weekly', selectedMonth, e.target.value); 
        });
    }

    if (selMonthly) {
        selMonthly.addEventListener('change', (e) => { 
            currentViewMode = 'history'; 
            selMonthly.classList.add('active'); 
            if(btnToday) btnToday.classList.remove('active'); 
            if(viewControls) viewControls.style.display = 'flex';
            
            updateWeeklyDropdown();
            
            if(selWeekly){selWeekly.classList.remove('active');} 
            if(btnJumpLive) btnJumpLive.style.display = 'none'; 
            
            renderHistoryChart('monthly', selMonthly.value, null); 
        });

        selMonthly.addEventListener('blur', () => {
            if (!selMonthly.classList.contains('active')) {
                selMonthly.dispatchEvent(new Event('change'));
            }
        });
    }
    
    if (document.getElementById('chart-metric-select')) document.getElementById('chart-metric-select').addEventListener('change', (e) => {
        currentMetric = e.target.value.charAt(0).toUpperCase() + e.target.value.slice(1);
        if (currentViewMode === 'live') { 
            renderLiveChart(); 
            updateLiveStats(); 
        } else if (selWeekly && selWeekly.classList.contains('active')) { 
            let selectedMonth = selMonthly ? selMonthly.value : null;
            renderHistoryChart('weekly', selectedMonth, selWeekly.value); 
        } else { 
            renderHistoryChart('monthly', selMonthly.value, null); 
        }
    });

    if (document.getElementById('btn-jump-live')) document.getElementById('btn-jump-live').addEventListener('click', () => { if (currentChart) renderLiveChart(); });

    // Reset Zoom button — restores the chart to the default suggestedMax view
    const btnResetZoom = document.getElementById('btn-reset-zoom');
    if (btnResetZoom) {
        btnResetZoom.addEventListener('click', () => {
            if (currentChart) {
                currentChart.resetZoom();
            }
        });
    }

    function updatePdfMonthDropdown() {
        const selPdfMonth = document.getElementById('pdf-month-select');
        if (!selPdfMonth) return;
        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const now = new Date();
        let currentMonthIdx = now.getMonth();
        selPdfMonth.innerHTML = ''; 
        for (let i = 3; i >= 0; i--) {
            let targetIdx = currentMonthIdx - i;
            let targetYear = now.getFullYear();
            if (targetIdx < 0) { targetIdx += 12; targetYear--; }
            let opt = document.createElement('option');
            
            opt.value = monthNames[targetIdx] + "-" + targetYear; 
            opt.innerText = monthNames[targetIdx] + " " + targetYear;
            
            if (i === 0) opt.selected = true; 
            selPdfMonth.appendChild(opt);
        }
    }
    updatePdfMonthDropdown();

// ==================== INCIDENT & RECOVERY LOG TABLE ====================
function populateIncidentRecoveryTable() {
    const tbody = document.getElementById('incident-recovery-tbody');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#94A3B8;">
        <i class="fa-solid fa-spinner fa-spin"></i> Loading incident logs...
    </td></tr>`;

    get(ref(db, `devices/${assignedDevice}/sensor_logs`)).then((snapshot) => {
        if (!snapshot.exists()) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#94A3B8;">
                No sensor logs found in the database.
            </td></tr>`;
            return;
        }

        let allLogs = [];
        snapshot.forEach(child => {
            const log   = child.val();
            const keyMs = parseInt(child.key) * 1000;

            let displayTime;
            if (log.date && log.timestamp) {
                displayTime = `${log.date} | ${log.timestamp}`;
            } else if (!isNaN(keyMs) && keyMs > 0) {
                const d  = new Date(keyMs);
                const h  = d.getHours() % 12 || 12;
                const m  = d.getMinutes().toString().padStart(2, '0');
                const ap = d.getHours() >= 12 ? 'PM' : 'AM';
                displayTime = `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()} | ${h}:${m} ${ap}`;
            } else {
                displayTime = 'Unknown Time';
            }

            allLogs.push({
                keyMs,
                displayTime,
                flame:       log.flame === true || log.flame === "true" || log.flame === 1,
                smoke:       parseFloat(log.smoke)       || 0,
                temperature: parseFloat(log.temperature) || 0,
                humidity:    parseFloat(log.humidity)    || 0,
            });
        });

        allLogs.sort((a, b) => a.keyMs - b.keyMs);

        let incidents       = [];

        allLogs.forEach(log => {
            const tempInvalid = log.temperature <= -100 || log.temperature === 85.0;
            const humidInvalid = log.humidity <= 0 || log.humidity > 100;
            if (tempInvalid || humidInvalid) return;

            // 1. Bilangin kung ilan ang nag-trigger (Critical at Warning)
            let riskPoints = 0;
            let warningPoints = 0;
            
            if (log.flame) riskPoints++;
            
            // Smoke Logic
            if (log.smoke >= 400) riskPoints++;
            else if (log.smoke >= 200) warningPoints++;
            
            // Temp Logic
            if (log.temperature >= 54.0) riskPoints++;
            else if (log.temperature >= 45.0) warningPoints++;
            
            // Humidity Logic
            if (log.humidity > 0 && log.humidity <= 25.0) riskPoints++;
            else if (log.humidity > 25.0 && log.humidity <= 40.0) warningPoints++;

          
            let totalPoints = riskPoints + warningPoints;

            if (totalPoints >= 1) {
                incidents.push({
                    triggerTime:   log.displayTime,
                    triggerKeyMs:  log.keyMs,
                    flame:         log.flame ? 'DETECTED' : 'None', 
                    smoke:         parseFloat(log.smoke).toFixed(0) + ' ppm',
                    temperature:   parseFloat(log.temperature).toFixed(2) + ' °C',
                    humidity:      parseFloat(log.humidity).toFixed(2) + ' %',
                    riskPoints:    totalPoints, 
                    recoveryTime:  log.displayTime, 
                    durationMs:    5000 
                });
            }
        });

        window.systemIncidents = incidents;

        if (incidents.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#16A34A; font-weight:600;">
                ✅ No critical incidents found. The system is monitoring normally.
            </td></tr>`;
            return;
        }

        tbody.innerHTML = '';

        const formatDashboardTime = (timeStr) => {
            if (timeStr === null) return `<span style="background:#DC2626; color:white; padding:4px 12px; border-radius:20px; font-size:0.75rem; font-weight:700;">🔴 ONGOING</span>`;
            let parts = timeStr.split(' | ');
            if (parts.length === 2) {
                let dParts = parts[0].split('-');
                let cleanDate = parts[0];
                const mNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                if(dParts.length === 3) {
                    cleanDate = `${mNames[parseInt(dParts[1])-1]} ${dParts[2]}, ${dParts[0]}`;
                }
                return `${cleanDate}<br><span style="font-weight:700; color:#1E293B; margin-top:3px; display:inline-block;">${parts[1]}</span>`;
            }
            return timeStr;
        };

        [...incidents].reverse().forEach((inc, idx) => {
            let durationCell;
            if (inc.durationMs === null) {
                durationCell = '<span style="color:#DC2626; font-weight:700;">Still Active</span>';
            } else {
                const totalSec = Math.floor(inc.durationMs / 1000);
                const mins     = Math.floor(totalSec / 60);
                const secs     = totalSec % 60;
                durationCell   = mins > 0 ? `<span style="font-weight:700; color:#1E293B;">${mins}</span> min <span style="font-weight:700; color:#1E293B;">${secs}</span> sec` : `<span style="font-weight:700; color:#1E293B;">${secs}</span> sec`;
            }

            const rowBg = idx % 2 === 0 ? '#ffffff' : '#FAFAFA';
            
            // Dynamic Colors for Sensors
            let tColor = parseFloat(inc.temperature) >= 54.0 ? '#DC2626' : (parseFloat(inc.temperature) >= 45.0 ? '#F59E0B' : '#16A34A');
            let sColor = parseFloat(inc.smoke) >= 400 ? '#DC2626' : (parseFloat(inc.smoke) >= 200 ? '#F59E0B' : '#16A34A');
            let hColor = (parseFloat(inc.humidity) <= 25.0 && parseFloat(inc.humidity) > 0) ? '#DC2626' : ((parseFloat(inc.humidity) <= 40.0 && parseFloat(inc.humidity) > 0) ? '#F59E0B' : '#16A34A');
            let fColor = inc.flame !== 'None' ? '#DC2626' : '#16A34A';

            // Dynamic Badge: 4/4 (Dark Red), 3/4 (Light Red), 1/4 & 2/4 (Yellow)
            let badgeBg;
            let badgeText;

            if (inc.riskPoints >= 4) {
                badgeBg = '#7F1D1D'; // Dark Red
                badgeText = '4/4 CRITICAL';
            } else if (inc.riskPoints === 3) {
                badgeBg = '#EF4444'; // Mild Red
                badgeText = '3/4 CRITICAL';
            } else {
                badgeBg = '#EAB308'; // Yellow
                badgeText = `${inc.riskPoints}/4`; 
            }

            tbody.innerHTML += `
                <tr style="background:${rowBg};">
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; font-weight:700; color:#64748B; text-align:center;">
                        #${incidents.length - idx}
                    </td>
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; font-size:0.85rem; text-align:center; line-height:1.4; color:#475569;">
                        ${formatDashboardTime(inc.triggerTime)}
                    </td>
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; font-size:0.85rem; text-align:center; line-height:1.4; color:#475569;">
                        ${formatDashboardTime(inc.recoveryTime)}
                    </td>
                    <td style="padding:10px 8px; border:1px solid #E2E8F0; font-weight:500; color:#475569; text-align:center;">
                        ${durationCell}
                    </td>
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; text-align: left; line-height: 1.6; font-size:0.85rem;">
                        <span style="color:${fColor}; font-weight:600;"><span style="color:#64748B; font-weight:500;">Flame:</span> ${inc.flame}</span><br>
                        <span style="color:${sColor}; font-weight:600;"><span style="color:#64748B; font-weight:500;">Smoke:</span> ${inc.smoke}</span>
                    </td>
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; text-align: left; line-height: 1.6; font-size:0.85rem;">
                        <span style="color:${tColor}; font-weight:600;"><span style="color:#64748B; font-weight:500;">Temp:</span> ${inc.temperature}</span><br>
                        <span style="color:${hColor}; font-weight:600;"><span style="color:#64748B; font-weight:500;">Humid:</span> ${inc.humidity}</span>
                    </td>
                    <td style="padding:15px 10px; border-bottom:1px solid #E2E8F0; text-align:center;">
                        <span style="background:${badgeBg}; color:white; padding:6px 14px; border-radius:20px; font-size:0.75rem; font-weight:700; display:inline-block; white-space:nowrap; letter-spacing:0.5px;">
                            ${badgeText}
                        </span>
                    </td>
                </tr>`;
        });

    }).catch(err => {
        console.error('[Incident Log] Firebase fetch error:', err);
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#DC2626;">
            Error loading incident logs. Check Firebase connection.
        </td></tr>`;
    });
}

populateIncidentRecoveryTable();
window.refreshIncidentLog = populateIncidentRecoveryTable;

// ==================== 1. FIXED: PDF GENERATION ENGINE (PERFECT ALIGNMENT) ====================
function executePDFGeneration(btn, orig) {
    const originalElement = document.getElementById('hidden-pdf-template');
    if (!originalElement) {
        btn.innerHTML = orig;
        btn.disabled = false;
        return;
    }

    const printContainer = document.createElement('div');
    printContainer.id = 'isolated-print-container';

    printContainer.style.cssText = `
        display: block !important;
        width: 800px !important; 
        background-color: #ffffff !important;
        padding: 30px !important;
        margin: 0 !important; 
        box-sizing: border-box !important;
    `;
    
    printContainer.innerHTML = originalElement.innerHTML;
    

    const style = document.createElement('style');
    style.innerHTML = `table, tr, td, th, tbody, thead, tfoot { page-break-inside: avoid !important; break-inside: avoid !important; }`;
    printContainer.appendChild(style);

    document.body.appendChild(printContainer);

    // 2. Itago ang Main UI
    const appContainer = document.querySelector('.container');
    const mainDiv = document.querySelector('.main');
    if (appContainer) appContainer.style.display = 'none';
    if (mainDiv) mainDiv.style.display = 'none';

    const origBodyCss = document.body.style.cssText;
    const origHtmlCss = document.documentElement.style.cssText;
    document.body.style.cssText = 'margin: 0 !important; padding: 0 !important; overflow: visible !important;';
    document.documentElement.style.cssText = 'margin: 0 !important; padding: 0 !important; overflow: visible !important;';

    window.scrollTo(0, 0);

    const monthLabel = document.getElementById('pdf-report-month-label')?.innerText || 'Report';
    const filename = `FlameSense_Monthly_Report_${monthLabel.replace(/\s+/g, '_')}.pdf`;

    
    setTimeout(() => {
        const opt = {
            margin:       [0.4, 0.4, 0.4, 0.4],
            filename:     filename,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { 
                scale: 1.2, 
                useCORS: true, 
                backgroundColor: '#ffffff'
                
            },
            jsPDF:        { unit: 'in', format: 'letter', orientation: 'portrait' },
            pagebreak:    { mode: ['avoid-all', 'css', 'legacy'] }
        };

        html2pdf().set(opt).from(printContainer).save()
            .then(() => cleanup())
            .catch((err) => {
                console.error('[PDF] Generation failed:', err);
                cleanup();
                alert('PDF generation failed. Please check the console and try again.');
            });

        function cleanup() {
            // Restore original website look
            printContainer.remove();
            if (appContainer) appContainer.style.display = '';
            if (mainDiv) mainDiv.style.display = '';
            document.body.style.cssText = origBodyCss;
            document.documentElement.style.cssText = origHtmlCss;
            btn.innerHTML = orig;
            btn.disabled = false;
        }
    }, 1500); 
}

// ==================== PDF GENERATION ====================
if (document.getElementById('btn-export-pdf')) {
    document.getElementById('btn-export-pdf').addEventListener('click', async () => {
        const btnExport = document.getElementById('btn-export-pdf');
        const orig = btnExport.innerHTML;
        btnExport.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating...';
        btnExport.disabled = true;

        const selPdfMonth = document.getElementById('pdf-month-select');
        const selVal = selPdfMonth ? selPdfMonth.value : "August-2026";
        
        const selectedMonth = selVal.split('-')[0];
        const selectedYear = parseInt(selVal.split('-')[1]);

        currentViewMode = 'history';
        
        // Wait for chart rendering
        await renderHistoryChart('monthly', selectedMonth, null);

        const now = new Date();
        let h_gen = now.getHours() % 12 || 12;
        let ampm_gen = now.getHours() >= 12 ? 'PM' : 'AM';
        let min_gen = now.getMinutes().toString().padStart(2, '0');
        const cleanDate = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        
        if (document.getElementById('pdf-date-range')) {
            document.getElementById('pdf-date-range').innerHTML = 
                `<strong style="color:#1E293B;">REPORTING PERIOD:</strong> ${selectedMonth} ${selectedYear} &nbsp;&nbsp;|&nbsp;&nbsp; 
                 <strong style="color:#1E293B;">GENERATED:</strong> ${cleanDate} - ${h_gen}:${min_gen} ${ampm_gen}`;
        }

        if (document.getElementById('pdf-report-month-label'))
            document.getElementById('pdf-report-month-label').innerText = `${selectedMonth} ${selectedYear}`;

        const metrics = ['temp', 'humid', 'smoke'];
        const scrapedPeaks = {};

        const formatTableTime = (timeStr) => {
            if (timeStr === '🔴 ONGOING') return `<span style="color:#DC2626; font-weight:700;">🔴 ONGOING</span>`;
            let parts = timeStr.split(' - '); 
            if (parts.length < 2) parts = timeStr.split(' | '); 
            
            if (parts.length === 2) {
                let dParts = parts[0].split('-');
                let cleanD = parts[0];
                if(dParts.length === 3) {
                    let dObj = new Date(dParts[0], dParts[1]-1, dParts[2]);
                    cleanD = dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                }
                return `${cleanD}<br><span style="font-weight:700;">${parts[1]}</span>`;
            }
            return timeStr;
        };

        metrics.forEach(m => {
            const peakEl = document.getElementById(`${m}-peak-val`);
            const timeEl = document.getElementById(`${m}-peak-time`);

            const valText  = peakEl ? peakEl.innerText.replace(/\s+/g, ' ').trim() : '--';
            let timeText = timeEl ? timeEl.innerText.trim() : '--';
            if (timeText.startsWith('Live | ')) timeText = timeText.replace('Live | ', '');

            if (document.getElementById(`pdf-${m}-peak-val`))
                document.getElementById(`pdf-${m}-peak-val`).innerText  = valText;
            
            if (document.getElementById(`pdf-${m}-peak-time`))
                document.getElementById(`pdf-${m}-peak-time`).innerHTML = timeText !== '--' ? formatTableTime(timeText) : 'No data';

            scrapedPeaks[m] = parseFloat(valText.replace(/[^\d.]/g, '')) || 0;
        });

        const humidLowNum = scrapedPeaks['humid'];

        const remarksConfig = [
            { id: 'pdf-temp-remarks', breached: scrapedPeaks['temp'] >= 54.0 },
            { id: 'pdf-humid-remarks', breached: humidLowNum <= 25.0 && humidLowNum > 0 },
            { id: 'pdf-smoke-remarks', breached: scrapedPeaks['smoke'] >= 400 }
        ];

        let criticalSensorsCount = 0;
        remarksConfig.forEach(r => {
            const el = document.getElementById(r.id);
            if (!el) return;
            if (r.breached) {
                criticalSensorsCount++;
                el.innerHTML = `<span style="color:#DC2626; font-weight:800;">⚠ CRITICAL THRESHOLD</span>`;
            } else {
                el.innerHTML = `<span style="color:#16A34A; font-weight:700;">✔ NORMAL / SAFE</span>`;
            }
        });

        const user = auth.currentUser;
        const addressPromise = user ? get(ref(db, 'users/' + user.uid + '/settings/full_address')) : Promise.resolve(null);
        const healthPromise = get(ref(db, `devices/${assignedDevice}/device_health`));
        const smsPromise = get(ref(db, `devices/${assignedDevice}/sms_logs`));
        const settingsPromise = get(ref(db, `devices/${assignedDevice}/diagnostics`));
        
        Promise.all([addressPromise, healthPromise, smsPromise, settingsPromise])
            .then(([addressSnap, healthSnap, smsSnap, settingsSnap]) => {

            if (document.getElementById('pdf-user-address')) {
                document.getElementById('pdf-user-address').innerText = (addressSnap && addressSnap.exists()) ? addressSnap.val() : "Address not configured.";
            }

            if (healthSnap.exists()) {
                const hData = healthSnap.val();
                const lastSeenRaw = hData.last_seen;
                const lastSeenMs  = lastSeenRaw ? (typeof lastSeenRaw === 'number' ? lastSeenRaw * 1000 : parseInt(lastSeenRaw) * 1000) : 0;
                const ageMs       = Date.now() - lastSeenMs;
                const isOnline    = !isNaN(ageMs) && ageMs < 30000;

                const sysStateEl = document.getElementById('pdf-sys-state');
                if (sysStateEl) {
                    if (isOnline) {
                        sysStateEl.innerHTML = `<span style="color:#16A34A; font-weight:800;">ONLINE</span>`;
                    } else {
                        let lastSeenLabel = "Unknown";
                        if (lastSeenMs > 0) {
                            const ls = new Date(lastSeenMs);
                            let h  = ls.getHours() % 12 || 12;
                            let mi = ls.getMinutes().toString().padStart(2, '0');
                            let ap = ls.getHours() >= 12 ? 'PM' : 'AM';
                            lastSeenLabel = `${ls.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} - ${h}:${mi} ${ap}`;
                        }
                        sysStateEl.innerHTML = `<span style="color:#DC2626; font-weight:800;">OFFLINE</span> <span style="font-size:10px; font-weight:normal; color:#64748B;">(Last seen: ${lastSeenLabel})</span>`;
                    }
                }
                if (document.getElementById('pdf-connectivity'))
                    document.getElementById('pdf-connectivity').innerText = `WiFi: ${hData.wifi_signal || '--'}  |  GSM: ${hData.gsm_status || '--'}`;
            }

            const tbody = document.getElementById('pdf-logs-tbody');
            const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
            const targetMonthIdx = monthNames.indexOf(selectedMonth);
            const allIncidents = window.systemIncidents || [];

            const monthlyIncidents = allIncidents.filter(inc => {
                const dateString = inc.triggerTime.split(' | ')[0]; 
                
                // USE THE NEW ROBUST PARSER HERE
                const d = parseFirebaseDate(dateString, inc.triggerKeyMs);
                
                // Prevent NaN from crashing the filter map
                if (isNaN(d.getTime())) return false; 
                
                return (d.getMonth() === targetMonthIdx && d.getFullYear() === selectedYear) || targetMonthIdx === -1;
            });

            const fireAlertsDispatched = monthlyIncidents.length;

            if (tbody) {
                tbody.innerHTML = "";
                if (monthlyIncidents.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="5" style="padding:15px; text-align:center; border:1px solid #CBD5E1; color:#16A34A; font-weight:600;">✅ No critical incidents recorded for ${selectedMonth} ${selectedYear}.</td></tr>`;
                } else {
                    [...monthlyIncidents].reverse().forEach((inc, idx) => {
                        let durationStr;
                        if (inc.durationMs === null) {
                            durationStr = 'Still Active';
                        } else {
                            const totalSec = Math.floor(inc.durationMs / 1000);
                            const mins     = Math.floor(totalSec / 60);
                            const secs     = totalSec % 60;
                            durationStr    = mins > 0 ? `<span style="font-weight:700;">${mins}</span> min <span style="font-weight:700;">${secs}</span> sec` : `<span style="font-weight:700;">${secs}</span> sec`;
                        }

                        const recoveryStr = inc.recoveryTime === null ? '🔴 ONGOING' : inc.recoveryTime;
                        const rowBg = idx % 2 === 0 ? '#ffffff' : '#FAFAFA';

                        // Dynamic Badge for PDF: 4/4 (Dark Red), 3/4 (Light Red), 1/4 & 2/4 (Yellow)
                        let badgeBg;
                        let badgeText;

                        if (inc.riskPoints >= 4) {
                            badgeBg = '#7F1D1D'; // Dark Red
                            badgeText = '4/4 CRITICAL';
                        } else if (inc.riskPoints === 3) {
                            badgeBg = '#EF4444'; // Light Red
                            badgeText = '3/4 CRITICAL';
                        } else {
                            badgeBg = '#EAB308'; // Yellow
                            badgeText = `${inc.riskPoints}/4 WARNING`;
                        }

                        let tColor = parseFloat(inc.temperature) >= 54.0 ? '#DC2626' : (parseFloat(inc.temperature) >= 45.0 ? '#F59E0B' : '#16A34A');
                        let sColor = parseFloat(inc.smoke) >= 400 ? '#DC2626' : (parseFloat(inc.smoke) >= 200 ? '#F59E0B' : '#16A34A');
                        let hColor = (parseFloat(inc.humidity) <= 25.0 && parseFloat(inc.humidity) > 0) ? '#DC2626' : ((parseFloat(inc.humidity) <= 40.0 && parseFloat(inc.humidity) > 0) ? '#F59E0B' : '#16A34A');
                        let fColor = inc.flame.includes('DETECTED') ? '#DC2626' : '#16A34A';

                        tbody.innerHTML += `
                            <tr style="background:${rowBg};">
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; font-size:10px; line-height:1.4;">${formatTableTime(inc.triggerTime)}</td>
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; font-size:10px; line-height:1.4;">${formatTableTime(recoveryStr)}</td>
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; font-weight:500; color:#475569; text-align:center; vertical-align:middle; font-size:0.85rem;">
                                    ${durationStr}
                                </td>
                                <td style="padding:10px 8px; border:1px solid #CBD5E1;">
                                    <span style="background:${badgeBg}; color:white; padding:5px 12px; border-radius:20px; font-size:9.5px; font-weight:700; display:inline-block; white-space:nowrap;">
                                        ${badgeText}
                                    </span>
                                </td>
                                <td style="padding:6px 15px; border:1px solid #CBD5E1; font-size:10px; line-height:1.5;">
                                    <table style="width:100%; border:none; margin:0; padding:0; background:transparent;">
                                        <tr><td style="width:40%; text-align:right; padding-right:10px; color:#64748B; border:none; font-weight:600;">Temp:</td><td style="text-align:left; border:none; font-weight:800; color:${tColor};">${inc.temperature}</td></tr>
                                        <tr><td style="width:40%; text-align:right; padding-right:10px; color:#64748B; border:none; font-weight:600;">Smoke:</td><td style="text-align:left; border:none; font-weight:800; color:${sColor};">${inc.smoke}</td></tr>
                                        <tr><td style="width:40%; text-align:right; padding-right:10px; color:#64748B; border:none; font-weight:600;">Humid:</td><td style="text-align:left; border:none; font-weight:800; color:${hColor};">${inc.humidity}</td></tr>
                                        <tr><td style="width:40%; text-align:right; padding-right:10px; color:#64748B; border:none; font-weight:600;">Flame:</td><td style="text-align:left; border:none; font-weight:800; color:${fColor};">${inc.flame}</td></tr>
                                    </table>
                                </td>
                            </tr>`;
                    });
                }
            }

            const pdfSmsTbody = document.getElementById('pdf-sms-tbody');
            if (pdfSmsTbody) {
                pdfSmsTbody.innerHTML = '';
                let contactMap = {};
                
                if (settingsSnap.exists()) {
                    const settings = settingsSnap.val();
                    if (settings.phone) contactMap[settings.phone] = "Owner";
                    if (settings.bfp_num) contactMap[settings.bfp_num] = "BFP Station";
                    Object.keys(settings).forEach(key => {
                        if (key.startsWith('c') && key.endsWith('_num')) {
                            const contactIdx = key.match(/\d+/)[0]; 
                            const nameKey = `c${contactIdx}_name`;
                            if (settings[key]) contactMap[settings[key]] = settings[nameKey] || `Contact ${contactIdx}`;
                        }
                    });
                }

                let monthlySms = [];
                if (smsSnap.exists()) {
                    smsSnap.forEach(child => {
                        let parsed = typeof child.val() === 'string' ? JSON.parse(child.val()) : child.val();
                        
                        // USE THE NEW ROBUST PARSER HERE
                        const d = parseFirebaseDate(parsed.date || null, child.key.replace('log_', ''));
                        
                        if (!isNaN(d.getTime())) {
                            if (targetMonthIdx === -1 || (d.getMonth() === targetMonthIdx && d.getFullYear() === selectedYear)) {
                                monthlySms.push({ d, parsed });
                            }
                        }
                    });
                }

                monthlySms.sort((a, b) => b.d - a.d);

                if (monthlySms.length === 0) {
                    pdfSmsTbody.innerHTML = `<tr><td colspan="4" style="padding:15px; text-align:center; border:1px solid #CBD5E1; color:#16A34A; font-weight:600;">✅ No SMS notifications sent for ${selectedMonth} ${selectedYear}.</td></tr>`;
                } else {
                    monthlySms.forEach((item, index) => {
                        const d = item.d;
                        const parsed = item.parsed;
                        const dateStr = `${d.toLocaleString('default', { month: 'short' })} ${d.getDate()}, ${d.getFullYear()}`;
                        let h = d.getHours();
                        const ampm = h >= 12 ? 'PM' : 'AM';
                        h = h % 12 || 12;
                        const timeStr = `${h}:${d.getMinutes().toString().padStart(2,'0')} ${ampm}`;

                        let toNumber = parsed.to || '--';
                        let toDisplay = toNumber;
                        if (toNumber !== '--' && contactMap[toNumber]) {
                            toDisplay = `<strong style="color:#1E293B;">${contactMap[toNumber]}</strong><br><span style="font-size:9px; color:#64748B;">${toNumber}</span>`;
                        }

                        const statusColor = parsed.status === 'Sent' ? '#16A34A' : '#64748B';
                        const rowBg = index % 2 === 0 ? '#ffffff' : '#FAFAFA';

                        pdfSmsTbody.innerHTML += `
                            <tr style="background:${rowBg};">
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; text-align:center; font-size:10px; line-height:1.4;">${dateStr}<br><span style="font-weight:700; color:#1E293B;">${timeStr}</span></td>
                                <td style="padding:10px 12px; border:1px solid #CBD5E1; text-align:left; font-size:10px; color:#475569; line-height:1.5;">${parsed.message || '--'}</td>
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; text-align:center; line-height:1.4; font-size:10px;">${toDisplay}</td>
                                <td style="padding:10px 8px; border:1px solid #CBD5E1; text-align:center; font-weight:800; font-size:10px; color:${statusColor};">${parsed.status || 'Logged'}</td>
                            </tr>
                        `;
                    });
                }
            }

            if (document.getElementById('pdf-alert-count'))
                document.getElementById('pdf-alert-count').innerText = fireAlertsDispatched;

            const threatEl    = document.getElementById('pdf-threat-level');
            const threatBox   = document.getElementById('pdf-threat-box');
            const threatSub   = document.getElementById('pdf-threat-sublabel');

            if (threatEl) {
                if (fireAlertsDispatched > 0 || criticalSensorsCount >= 3) {
                    threatEl.innerText         = "CRITICAL DANGER";
                    threatEl.style.color       = "#DC2626";
                    if (threatBox) {
                        threatBox.style.borderColor  = "#FECACA";
                        threatBox.style.background   = "#FFF5F5";
                    }
                    if (threatSub) threatSub.innerText = `${fireAlertsDispatched} incident${fireAlertsDispatched === 1 ? '' : 's'} exceeded limits`;
                } else if (criticalSensorsCount >= 1) {
                    threatEl.innerText         = "ELEVATED RISK";
                    threatEl.style.color       = "#D97706";
                    if (threatBox) {
                        threatBox.style.borderColor  = "#FDE68A";
                        threatBox.style.background   = "#FFFBEB";
                    }
                    if (threatSub) threatSub.innerText = `${criticalSensorsCount} sensor(s) showed abnormal readings`;
                } else {
                    threatEl.innerText         = "SAFE";
                    threatEl.style.color       = "#16A34A";
                    if (threatBox) {
                        threatBox.style.borderColor  = "#CBD5E1";
                        threatBox.style.background   = "#F8FAFC";
                    }
                    if (threatSub) threatSub.innerText = "All readings stayed within safe limits";
                }
            }

        })
        .catch(err => {
            console.error("Data fetch error before PDF:", err);
        })
        .finally(() => {
            try {
                executePDFGeneration(btnExport, orig);
            } catch (e) {
                console.error("PDF generation crashed:", e);
                btnExport.innerHTML = orig;
                btnExport.disabled = false;
                alert("PDF generation failed. Check console for details.");
            }
        });
    });
}

setTimeout(() => {
    renderLiveChart();
    updateLiveStats();
}, 500); 
});

// ==================== DEVICE HEALTH & SETTINGS LOGIC ====================
document.addEventListener("DOMContentLoaded", () => {
    function setupCommandBtn(btnId, dbPath, loadingTxt, origTxt) {
        const btn = document.getElementById(btnId);
        if (btn) {
            btn.addEventListener("click", () => {
                btn.style.pointerEvents = "none";
                btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${loadingTxt}`;
                set(ref(db, dbPath), true).then(() => {
                    setTimeout(() => {
                        btn.innerHTML = `<i class="fa-solid fa-check" style="color: #16A34A;"></i> Sent!`;
                        setTimeout(() => { 
                            btn.innerHTML = origTxt; 
                            btn.style.pointerEvents = "auto"; 
                        }, 2000);
                    }, 800);
                });
            });
        }
    }

    setupCommandBtn("btn-restart", `devices/${assignedDevice}/commands/restart`, "Restarting...", "Restart Device");
    setupCommandBtn("btn-selfcheck", `devices/${assignedDevice}/commands/self_check`, "Checking...", "Run Self-Check");
    setupCommandBtn("btn-testsms", `devices/${assignedDevice}/commands/test_sms`, "Sending...", "Send Test SMS");
    
    onValue(ref(db, `devices/${assignedDevice}/device_health`), (snapshot) => {
        if (snapshot.exists()) {
            const data = snapshot.val();
            
            let isStale = false;
            if (data.last_seen) {
                const lastSeenMs = typeof data.last_seen === 'number' ? data.last_seen * 1000 : parseInt(data.last_seen) * 1000;
                
                // Kung higit 30 seconds (30000 ms) na ang nakalipas at walang bagong data, patay na ang hardware
                if (Date.now() - lastSeenMs > 30000) {
                    isStale = true;
                }
            } else {
                isStale = true; 
            }

            const isOnline = (data.system_state === "ONLINE") && !isStale;

            ['btn-restart', 'btn-selfcheck', 'btn-testsms'].forEach(id => {
                const btn = document.getElementById(id);
                if (btn) {
                    btn.disabled = !isOnline;
                    
                    if (!isOnline) {
                        btn.title = "System is offline. Command unavailable.";
                    } else {
                        btn.title = ""; 
                    }
                }
            });
            
            if (document.getElementById("dh-online-status")) {
                document.getElementById("dh-online-status").innerHTML = isOnline 
                    ? `<span class="live-dot" style="background:#00C853;"></span> <span style="color:#00C853; font-weight:bold;">ONLINE</span>` 
                    : `<span class="live-dot" style="background:#D50000; animation:none;"></span> <span style="color:#D50000; font-weight:bold;">OFFLINE</span>`;
            }
            
            if (document.getElementById("dh-uptime")) {
                document.getElementById("dh-uptime").innerText = isOnline && data.uptime ? "Uptime: " + data.uptime : "Uptime: --";
            }
            
            if (document.getElementById("dh-ping")) {
                if (isOnline && data.last_seen) {
                    const dateObj = new Date(typeof data.last_seen === 'number' ? data.last_seen * 1000 : parseInt(data.last_seen) * 1000);
                    document.getElementById("dh-ping").innerText = "Last Ping: " + dateObj.toLocaleTimeString();
                } else {
                    document.getElementById("dh-ping").innerText = "Last Ping: OFFLINE";
                }
            }
            
            if (document.getElementById("dh-wifi")) {
                document.getElementById("dh-wifi").innerHTML = `<img src="https://cdn-icons-png.flaticon.com/512/3063/3063085.png" style="width:16px; opacity:0.6;"> WiFi Signal: ${isOnline && data.wifi_signal ? data.wifi_signal : '--'}`;
            }
            
            if (document.getElementById("dh-gsm")) {
                document.getElementById("dh-gsm").innerHTML = `<img src="https://cdn-icons-png.flaticon.com/512/8424/8424458.png" style="width:16px; opacity:0.6;"> GSM Module: ${isOnline && data.gsm_status ? data.gsm_status : '--'}`;
            }
            
            if (document.getElementById("dh-sms")) {
                document.getElementById("dh-sms").innerHTML = `<img src="https://cdn-icons-png.flaticon.com/512/2099/2099199.png" style="width:16px; opacity:0.6;"> SMS Queue: ${isOnline && data.sms_queue !== undefined ? data.sms_queue + ' Pending' : '--'}`;
            }
        }
    });

    onValue(ref(db, `devices/${assignedDevice}/diagnostics`), (snapshot) => {
        if (document.getElementById("diag-container") && snapshot.exists()) {
            const diagData = snapshot.val(); 
            
            // I-check muna ang huling paramdam ng hardware (Smart Time Check)
            get(ref(db, `devices/${assignedDevice}/device_health/last_seen`)).then((healthSnap) => {
                let isOnline = false;
                if (healthSnap.exists()) {
                    const lastSeenMs = typeof healthSnap.val() === 'number' ? healthSnap.val() * 1000 : parseInt(healthSnap.val()) * 1000;
                    if (Date.now() - lastSeenMs <= 30000) {
                        isOnline = true; // Buhay pa!
                    }
                }

                document.getElementById("diag-container").innerHTML = ""; 

                if (!isOnline) {
                    document.getElementById("diag-container").innerHTML = `
                        <div class="diag-item" style="border-bottom: none; padding-top: 10px;">
                            <div class="diag-left" style="color:#94A3B8; font-style:italic;">
                                <span class="status-icon" style="color:#CBD5E1; font-size: 1.2rem;">⏳</span>
                                Waiting for hardware...
                            </div>
                            <div class="diag-right" style="color:#94A3B8; font-weight: bold;">OFFLINE</div>
                        </div>
                    `;
                } else {
                    for (const key in diagData) {
                        const status = diagData[key];
                        const ok = status === "Functional" || status === "OK" || status === "Standby" || status === "Active" || status === "Active 3D Fix" || status === "Searching Satellites...";
                        document.getElementById("diag-container").innerHTML += `<div class="diag-item"><div class="diag-left">${ok ? '<span class="status-icon green-check" style="color: #16A34A;">✔</span>' : '<span class="status-icon red-x" style="color: #DC2626;">✘</span>'} ${key}</div><div class="diag-right ${!ok ? 'red-text' : ''}" style="${!ok ? 'color: #DC2626; font-weight: bold;' : ''}">${status}</div></div>`;
                    }
                }
            });
        }
    });

    const auth = getAuth(app);
    const contactsContainer = document.getElementById('contacts-container');
    const btnAddContact = document.getElementById('btn-add-contact');
    const btnSave = document.getElementById('btn-save-settings');

    let currentContactIndex = 1;

    function addContactField(index, nameVal = "", numVal = "") {
        if (!contactsContainer) return;
        const rowDiv = document.createElement('div');
        rowDiv.className = 'added-contact-wrapper dynamic-contact';
        rowDiv.dataset.index = index;

        rowDiv.innerHTML = `
            <div class="form-group" style="width: 100%;">
                <label>Contact ${index} Name</label>
                <div class="input-group">
                    <i class="fa-solid fa-user-shield"></i>
                    <input type="text" id="set-c${index}-name" value="${nameVal}" required>
                </div>
            </div>
            <div class="form-group" style="width: 100%;">
                <label>Contact ${index} Number</label>
                <div class="input-group">
                    <i class="fa-solid fa-mobile-screen"></i>
                    <input type="tel" id="set-c${index}-num" class="gsm-input" placeholder="+639xxxxxxxxx" value="${numVal}" required pattern="^\\+639\\d{9}$" minlength="13" maxlength="13">
                    <span class="error-text">Please use format: +639xxxxxxxxx</span>
                </div>
            </div>
            <button type="button" class="btn-delete-contact" title="Delete">
                <i class="fa-solid fa-trash"></i>
            </button>
        `;

        rowDiv.querySelector('.btn-delete-contact').addEventListener('click', () => {
            rowDiv.remove();
        });

        contactsContainer.appendChild(rowDiv);
    }

    if (btnAddContact) {
        btnAddContact.addEventListener('click', () => {
            currentContactIndex++;
            addContactField(currentContactIndex);
        });
    }

    onAuthStateChanged(auth, (user) => {
        if (user) {
            const settingsRef = ref(db, 'users/' + user.uid + '/settings');

            onValue(settingsRef, (snapshot) => {
                if (snapshot.exists()) {
                    const data = snapshot.val();
                    if (document.getElementById('user-name') && data.fullname) document.getElementById('user-name').innerText = data.fullname.trim().split(" ")[0];
                    if (document.getElementById('address-text') && data.full_address) document.getElementById('address-text').innerText = data.full_address;
                    
                    ['fullname','phone','house','street','brgy','city','prov','bfp-num','c1-name','c1-num'].forEach(id => { 
                        const el = document.getElementById(`set-${id}`);
                        if(el) el.value = data[id.replace('-', '_')] || ""; 
                    });

                    document.querySelectorAll('.dynamic-contact').forEach(e => e.remove());
                    currentContactIndex = 1;

                    let maxIndex = 1;
                    Object.keys(data).forEach(key => {
                        if (key.startsWith('c') && key.endsWith('_name')) {
                            const idx = parseInt(key.substring(1, key.indexOf('_')));
                            if (idx > maxIndex) maxIndex = idx;
                        }
                    });

                    for (let i = 2; i <= maxIndex; i++) {
                        if (data[`c${i}_name`] !== undefined || data[`c${i}_num`] !== undefined) {
                            addContactField(i, data[`c${i}_name`] || "", data[`c${i}_num`] || "");
                            currentContactIndex = i;
                        }
                    }
                }
            });

            if (btnSave) {
                btnSave.onclick = () => {
                    btnSave.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving...`;
                    
                    const userData = {
                        fullname: document.getElementById('set-fullname')?.value || "", 
                        phone: document.getElementById('set-phone')?.value || "",
                        house: document.getElementById('set-house')?.value || "",
                        street: document.getElementById('set-street')?.value || "",
                        brgy: document.getElementById('set-brgy')?.value || "",
                        city: document.getElementById('set-city')?.value || "",
                        prov: document.getElementById('set-prov')?.value || "",
                        full_address: `${document.getElementById('set-house')?.value || ""}, ${document.getElementById('set-street')?.value || ""}, Brgy. ${document.getElementById('set-brgy')?.value || ""}, ${document.getElementById('set-city')?.value || ""}, ${document.getElementById('set-prov')?.value || ""}`,
                        bfp_num: document.getElementById('set-bfp-num')?.value || "", 
                        c1_name: document.getElementById('set-c1-name')?.value || "", 
                        c1_num: document.getElementById('set-c1-num')?.value || ""
                    };
                    
                    document.querySelectorAll('.dynamic-contact').forEach(row => { 
                        const idx = row.dataset.index;
                        const nameEl = document.getElementById(`set-c${idx}-name`);
                        const numEl = document.getElementById(`set-c${idx}-num`);
                        if (nameEl && numEl) {
                            userData[`c${idx}_name`] = nameEl.value || "";
                            userData[`c${idx}_num`] = numEl.value || "";
                        }
                    });
                    
                    set(settingsRef, userData)
                        .then(() => {
                            set(ref(db, `devices/${assignedDevice}/device_settings`), userData);
                            
                            alert("✅ Settings Saved Successfully!");
                            btnSave.innerHTML = "Save";
                        })
                        .catch((error) => {
                            alert("❌ Error saving settings: " + error.message);
                            btnSave.innerHTML = "Save";
                        });
                };
            }
        }
    });

    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
        btnLogout.addEventListener('click', () => {
            if(confirm("Are you sure you want to logout?")) {
                signOut(auth).then(() => {
                    window.location.href = "index.html"; 
                }).catch((error) => alert("Error logging out: " + error.message));
            }
        });
    }

    const btnChangePass = document.getElementById('btn-change-pass');
    if (btnChangePass) {
        btnChangePass.addEventListener('click', () => {
            const user = auth.currentUser;
            const currentPass = document.getElementById('set-current-pass').value;
            const newPass = document.getElementById('set-new-pass').value;

            if (!user) {
                alert("Session error. Please login again.");
                return;
            }

            if (!currentPass || !newPass) {
                alert("Please fill in both password fields.");
                return;
            }

            const credential = EmailAuthProvider.credential(user.email, currentPass);

            reauthenticateWithCredential(user, credential).then(() => {
                updatePassword(user, newPass).then(() => {
                    alert("✅ Password updated successfully!");
                    document.getElementById('set-current-pass').value = "";
                    document.getElementById('set-new-pass').value = "";
                }).catch((error) => alert("❌ Update failed: " + error.message));
            }).catch((error) => alert("❌ Current password incorrect."));
        });
    }
});

// --- ALERTS PAGE CATEGORIZATION LOGIC ---
function categorizeLog(log) {
    const isFlame    = log.flame === true || log.flame === "true";
    const isCritical = log.status === "CRITICAL";
    const tempHigh   = parseFloat(log.temperature) >= 54.0;
    const smokeHigh  = parseFloat(log.smoke) >= 400;
    const humidLow   = parseFloat(log.humidity) <= 25.0 && parseFloat(log.humidity) > 0;

    const tempWarm   = parseFloat(log.temperature) > 35.0 && !tempHigh;
    const humidDry   = parseFloat(log.humidity) < 40.0 && parseFloat(log.humidity) > 25.0;

    if (isFlame || isCritical) return "fire-threats";
    if (tempHigh || smokeHigh || humidLow || tempWarm || humidDry) return "room-status";

    return null; 
}

// ==========================================
// 🔴 HOME PAGE: DYNAMIC REMINDERS
// ==========================================
// ==========================================
// 🔴 HOME PAGE: DYNAMIC REMINDERS
// ==========================================
const reminders = [
    "Ensure the solar panel is free from dust and debris for optimal charging.",
    "Regularly check the SIM card load balance to ensure emergency texts are dispatched.",
    "Keep the MQ-2 area well-ventilated. Avoid spraying aerosols near it to prevent false alarms.",
    "System WARNING triggers at 45°C. CRITICAL danger is declared if it exceeds 54°C.",
    "If a 4/4 Critical Threat occurs, prioritize personal safety and evacuate immediately."
];

let currentReminderIdx = 0;

function rotateReminders() {
    const textEl = document.getElementById('reminder-dyn-text');
    if(!textEl) return;
    
    textEl.style.opacity = 0;
    setTimeout(() => {
        currentReminderIdx = (currentReminderIdx + 1) % reminders.length;
        textEl.innerText = reminders[currentReminderIdx];
        textEl.style.opacity = 1;
    }, 400); 
}
setInterval(rotateReminders, 8000);

// ==========================================
// 🔴 HOME PAGE: OFFLINE / ONLINE UI STATE LOGIC
// ==========================================
window.isSystemOffline = true; 

function updateHomeOfflineState(isOffline, lastSeenText = "") {
    window.isSystemOffline = isOffline;
    const offlineBanner = document.getElementById('home-offline-banner');
    const cardBox = document.getElementById('main-card-box');
    
    if (isOffline) {
        if (offlineBanner && cardBox) {
            offlineBanner.style.display = 'flex';
            offlineBanner.style.maxWidth = '900px';
            offlineBanner.style.margin = '0 auto 20px auto';
        }
        
        const elementsToBlank = ['temp-value', 'humid-value', 'smoke-value'];
        elementsToBlank.forEach(id => {
            if (document.getElementById(id)) {
                document.getElementById(id).innerText = '--';
                document.getElementById(id).style.color = '#1E293B';
            }
        });

        ['temp-unit', 'humid-unit', 'smoke-unit'].forEach(id => {
            if(document.getElementById(id)) document.getElementById(id).style.color = '#1E293B';
        });

        const offlineSubtextHTML = `<strong style="color: #1E293B; font-size: 0.95rem;">OFFLINE</strong><br><span style="font-size: 0.75rem; color: #475569; font-weight: 500;">No data available</span>`;
        if (document.getElementById('temp-subtext')) document.getElementById('temp-subtext').innerHTML = offlineSubtextHTML;
        if (document.getElementById('humid-subtext')) document.getElementById('humid-subtext').innerHTML = offlineSubtextHTML;
        if (document.getElementById('smoke-subtext')) document.getElementById('smoke-subtext').innerHTML = offlineSubtextHTML;

        if(document.getElementById('card-temp-bg')) document.getElementById('card-temp-bg').style.background = '#dcfce7'; 
        if(document.getElementById('card-humid-bg')) document.getElementById('card-humid-bg').style.background = '#dbeafe'; 
        if(document.getElementById('card-smoke-bg')) document.getElementById('card-smoke-bg').style.background = '#e2e8f0'; 
        ['temp-title', 'humid-title', 'smoke-title'].forEach(id => {
            if(document.getElementById(id)) document.getElementById(id).style.color = '#475569';
        });

        if (document.getElementById('flame-icon-container')) {
            document.getElementById('flame-icon-container').style.display = 'block';
            document.getElementById('flame-icon-container').innerHTML = '<i class="fa-solid fa-ban" style="color: #94A3B8; font-size: 2.8rem; margin-bottom: 8px;"></i>';
        }
        if (document.getElementById('flame-status-text')) {
            document.getElementById('flame-status-text').innerText = "OFFLINE";
            document.getElementById('flame-status-text').style.color = "#DC2626";
        }
        if (document.getElementById('flame-note-text')) {
            document.getElementById('flame-note-text').innerText = "No data available";
            document.getElementById('flame-note-text').style.color = "#64748B";
        }

        if (document.getElementById('source-text')) document.getElementById('source-text').innerText = '--';
        if (document.getElementById('battery-level-text')) document.getElementById('battery-level-text').innerText = '-- %';
        if (document.getElementById('status-text')) document.getElementById('status-text').innerText = 'OFFLINE';

        if (document.getElementById('battery-path')) {
            document.getElementById('battery-path').style.strokeDashoffset = 179; 
            document.getElementById('battery-path').style.stroke = "#E2E8F0"; 
        }
        if (document.getElementById('battery-center-text')) {
            document.getElementById('battery-center-text').innerHTML = '<div style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%;"><i class="fa-solid fa-ban" style="color: #94A3B8; font-size: 2.8rem; margin-bottom: 5px;"></i><span style="font-size: 0.75rem; color: #64748B; font-weight: 500; text-align: center; line-height: 1.2;">No data<br>available</span></div>';
        }

        if (document.getElementById('greeting-last-update')) {
            document.getElementById('greeting-last-update').style.display = 'flex';
            document.getElementById('greeting-last-update-text').innerText = lastSeenText || "Last update: --:-- --";
        }

    } else {
        // I-RESTORE ANG NORMAL UI KAPAG ONLINE
        if (offlineBanner) {
            offlineBanner.style.display = 'none';
            offlineBanner.style.width = ''; // Reset width
            offlineBanner.style.marginLeft = ''; // Reset margin
        }
        
        // I-revert Background Colors and Text Colors
        if(document.getElementById('card-temp-bg')) document.getElementById('card-temp-bg').style.background = ''; 
        if(document.getElementById('card-humid-bg')) document.getElementById('card-humid-bg').style.background = ''; 
        if(document.getElementById('card-smoke-bg')) document.getElementById('card-smoke-bg').style.background = ''; 
        
        ['temp-unit', 'humid-unit', 'smoke-unit', 'temp-title', 'humid-title', 'smoke-title', 'temp-value', 'humid-value', 'smoke-value'].forEach(id => {
            if(document.getElementById(id)) document.getElementById(id).style.color = '';
        });

        if (document.getElementById('temp-subtext')) document.getElementById('temp-subtext').innerHTML = 'Danger above 54°C';
        if (document.getElementById('humid-subtext')) document.getElementById('humid-subtext').innerHTML = 'Danger below 25%';
        if (document.getElementById('smoke-subtext')) document.getElementById('smoke-subtext').innerHTML = 'Danger above 400 ppm';

        if (document.getElementById('flame-icon-container')) document.getElementById('flame-icon-container').style.display = 'none';

        if (document.getElementById('battery-center-text')) {
            document.getElementById('battery-center-text').innerHTML = `
                <div class="value-container">
                    <span id="battery-progress-value" class="value">--</span>
                    <span class="percent-symbol">%</span>
                </div>
                <span class="label">Battery<br>Level</span>
            `;
        }

        if (document.getElementById('greeting-last-update')) document.getElementById('greeting-last-update').style.display = 'none';

        if (document.getElementById('reminder-container')) {
            document.getElementById('reminder-container').innerHTML = `
                <p id="reminder-dyn-text" style="margin: 0; font-size: 0.85rem; color: #64748B; line-height: 1.6; transition: opacity 0.4s ease;">
                    ${reminders[currentReminderIdx]}
                </p>
            `;
        }
    }
}

const HOME_STALE_THRESHOLD_MS = 30000; 

onValue(ref(db, `devices/${assignedDevice}/device_health/last_seen`), (heartbeatSnap) => {
    const lastSeenValue = heartbeatSnap.val();
    let lastSeenText = "Unknown";

    if (lastSeenValue) {
        let lastSeenMs = (typeof lastSeenValue === 'number') ? lastSeenValue * 1000 : parseInt(lastSeenValue) * 1000;
        if (!isNaN(lastSeenMs) && lastSeenMs > 0) {
            const ageMs = Date.now() - lastSeenMs;
            
            const d = new Date(lastSeenMs);
            let h = d.getHours() % 12 || 12;
            let m = d.getMinutes().toString().padStart(2, '0');
            let ampm = d.getHours() >= 12 ? 'PM' : 'AM';
            
            let month = d.toLocaleString('default', { month: 'short' });
            let day = d.getDate();
            let year = d.getFullYear();
            
            lastSeenText = `Last update: ${month} ${day}, ${year} | ${h}:${m} ${ampm}`;

            if (ageMs > HOME_STALE_THRESHOLD_MS) {
                updateHomeOfflineState(true, lastSeenText);
            } else {
                updateHomeOfflineState(false);
            }
            return;
        }
    }
    updateHomeOfflineState(true, "Last update: --:-- --"); 
});