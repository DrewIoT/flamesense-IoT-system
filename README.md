# 🔥 FlameSense: IoT Fire Detection & Monitoring System

An end-to-end IoT fire safety and environmental monitoring system built with ESP32, Firebase Realtime Database, and a custom responsive web dashboard. Designed to detect fire hazards within a **15-second response window** with hardware-level SMS redundancy.

## 📸 Dashboard Preview
![Dashboard Preview](docs/dashboard-preview.png)

## ✨ Key Features
* **Real-Time Telemetry (1-Second Sync):** Live monitoring of room temperature, humidity, smoke density (ppm), and flame status via Firebase Realtime Database.
* **Dual-Channel Alert Redundancy:** Primary cloud dashboard alerts paired with an offline-capable GSM module (SIM800L) for automated SMS notifications to homeowners and the Bureau of Fire Protection (BFP).
* **Data Analytics & PDF Reporting:** Historical trend visualization using Chart.js and client-side incident report generation (`html2pdf.js`).
* **Remote System Configuration:** Cloud-synced settings allowing dynamic updates to emergency contact numbers without reprogramming the microcontroller.

## 🛠️ Tech Stack
* **Frontend:** HTML5, CSS3 (Custom Responsive Grid), JavaScript (ES6 Modules), Chart.js
* **Backend / Cloud:** Firebase Realtime Database (RTDB)
* **Hardware / Firmware:** ESP32, C++ (Arduino IDE), MQ-2 Smoke Sensor, DHT22, Flame Sensor, GSM Module
