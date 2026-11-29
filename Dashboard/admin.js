import { initializeApp } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-app.js";
import { getDatabase, ref, onValue, get, remove, update, query, orderByKey, startAt, endAt, limitToFirst } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-database.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "MyAPIkEY",
    authDomain: "flamesense-______.firebaseapp.com",
    databaseURL: "https://flamesense-_____-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "flamesense-_____",
    storageBucket: "flamesense-_____.firebasestorage.app",
    messagingSenderId: "_____",
    appId: "1______6dbbdfe86"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);



for (let sheet of document.styleSheets) {
    try {
        for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
            let rule = sheet.cssRules[i];
            if (rule.selectorText) {
                if (rule.selectorText.includes('.flatpickr-calendar.arrow')) {
                    sheet.deleteRule(i); 
                } else if (rule.selectorText === '.flatpickr-calendar' && rule.style.position === 'fixed') {
                    rule.style.removeProperty('position'); 
                }
            }
        }
    } catch(e) {}
}


const cssFix = document.createElement('style');
cssFix.innerHTML = `
    .custom-date-range-input { 
        opacity: 0 !important; 
        position: absolute !important; 
        z-index: -1 !important; 
        pointer-events: none !important;
    }
    .flatpickr-calendar {
        background: #ffffff !important;
        opacity: 1 !important;
        z-index: 999999 !important;
        position: absolute !important;
    }
    body.dark-mode .flatpickr-calendar {
        background: #1E293B !important;
        border: 1px solid #334155 !important;
    }
    .flatpickr-mobile { display: none !important; }
`;
document.head.appendChild(cssFix);

// ============================================================
// LOG RETENTION STATE MANAGER
// ============================================================
const retentionState = {};
let pendingDeleteAction = null;
let listenersInitialized = false;

function resetRowUI(deviceId) {
    const selectEl = document.getElementById(`time-filter-${deviceId}`);
    if(selectEl) {
        selectEl.value = '';
        selectEl.options[0].innerText = 'Choose logs to delete...';
        selectEl.options[0].style.color = 'var(--gray-400)';
    }
    
    const btn = document.getElementById(`btn-delete-${deviceId}`);
    if(btn) { 
        btn.disabled = true; 
        btn.style.opacity = '0.5'; 
        btn.style.cursor = 'not-allowed'; 
        btn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Delete'; 
    }
    
    const optEl = document.getElementById(`custom-opt-${deviceId}`);
    if(optEl) optEl.innerText = 'Custom Date Range...';

    const dateInput = document.getElementById(`custom-date-${deviceId}`);
    if(dateInput && dateInput._flatpickr) dateInput._flatpickr.clear();
}

// ============================================================
// LOG DELETION HELPERS
// ============================================================
async function deleteAllLogs(deviceId) {
    try {
        await remove(ref(db, `devices/${deviceId}/sensor_logs`));
        delete retentionState[deviceId];
        resetRowUI(deviceId);
    } catch (err) { alert('⚠️ Failed to delete logs. Check connection.'); }
}

async function deleteLogsOlderThan(deviceId, days) {
    try {
        const cutoffSec = Math.floor(Date.now() / 1000) - (days * 86400);
        const logsRef = ref(db, `devices/${deviceId}/sensor_logs`);
        const q = query(logsRef, orderByKey(), endAt(String(cutoffSec)));
        const snap = await get(q);
        if (snap.exists()) {
            const updates = {};
            snap.forEach(child => { updates[child.key] = null; });
            await update(logsRef, updates);
        }
        delete retentionState[deviceId];
        resetRowUI(deviceId);
    } catch (err) { alert('⚠️ Failed to delete logs. Check connection.'); }
}

async function deleteOldestLogs(deviceId, count) {
    try {
        const logsRef = ref(db, `devices/${deviceId}/sensor_logs`);
        const q = query(logsRef, orderByKey(), limitToFirst(count));
        const snap = await get(q);
        if (snap.exists()) {
            const updates = {};
            snap.forEach(child => { updates[child.key] = null; });
            await update(logsRef, updates);
        }
        delete retentionState[deviceId];
        resetRowUI(deviceId);
    } catch (err) { alert('⚠️ Failed to delete logs. Check connection.'); }
}

async function deleteLogsByDateRange(deviceId, startDateStr, endDateStr) {
    try {
        const startSec = Math.floor(new Date(startDateStr + 'T00:00:00').getTime() / 1000);
        const endSec = Math.floor(new Date(endDateStr + 'T23:59:59').getTime() / 1000);
        const logsRef = ref(db, `devices/${deviceId}/sensor_logs`);
        const q = query(logsRef, orderByKey(), startAt(String(startSec)), endAt(String(endSec)));
        const snap = await get(q);
        if (snap.exists()) {
            const updates = {};
            snap.forEach(child => { updates[child.key] = null; });
            await update(logsRef, updates);
        }
        delete retentionState[deviceId];
        resetRowUI(deviceId);
    } catch (err) { alert('⚠️ Failed to delete logs. Check connection.'); }
}

// 1. CHECK ADMIN LOGIN
onAuthStateChanged(auth, (user) => {
    if (!user) { window.location.href = 'index.html'; return; }
    get(ref(db, 'users/' + user.uid + '/settings')).then((snapshot) => {
        if (snapshot.exists() && snapshot.val().role === 'admin') { loadFleetData(); } 
        else { window.location.href = 'Home.html'; }
    });
});

// 2. LOAD AND RENDER  DATA 
let initialLoad = true;

function loadFleetData() {
    const devicesRef = ref(db, 'devices');
    const tbody = document.getElementById('admin-tbody');

    onValue(devicesRef, (snapshot) => {
        if (!snapshot.exists()) {
            tbody.innerHTML = `<tr><td colspan="8" style="color:#94A3B8; text-align:center; padding:40px;">No deployed devices found.</td></tr>`;
            return;
        }

        if (initialLoad) {
            tbody.innerHTML = '';
            initialLoad = false;
        }

        let total = 0, onlineSafe = 0, critical = 0, offline = 0, totalLogsCount = 0;
        const currentDeviceIds = [];

        snapshot.forEach((childSnap) => {
            const deviceId = childSnap.key;
            if (deviceId === 'admin_only' || deviceId === 'admin' || deviceId === 'N/A') return;

            currentDeviceIds.push(deviceId);
            total++;
            const data = childSnap.val();
            let deviceLogCount = data.sensor_logs ? Object.keys(data.sensor_logs).length : 0;
            totalLogsCount += deviceLogCount;

            const sensors = data.sensors || {};
            const health = data.device_health || {};
            const settings = data.device_settings || {};

            let isOffline = true, lastSeenStr = "Unknown";
            if (health.last_seen) {
                const lastSeenMs = typeof health.last_seen === 'number' ? health.last_seen * 1000 : parseInt(health.last_seen) * 1000;
                if (Date.now() - lastSeenMs <= 30000) isOffline = false;
                const ls = new Date(lastSeenMs);
                let h = ls.getHours() % 12 || 12;
                lastSeenStr = `${h}:${ls.getMinutes().toString().padStart(2, '0')} ${ls.getHours() >= 12 ? 'PM' : 'AM'}`;
            }

            const temp = parseFloat(sensors.temperature) || 0;
            const smoke = parseFloat(sensors.smoke) || 0;
            const humid = parseFloat(sensors.humidity) || 0;
            const flame = (sensors.flame === true || sensors.flame === "true" || sensors.flame === 1);

            let riskPoints = 0;
            if (flame) riskPoints++;
            if (smoke >= 400) riskPoints++;
            if (temp >= 54.0) riskPoints++;
            if (humid > 0 && humid <= 25.0) riskPoints++;

            let statusHtml = "";
            if (isOffline) { offline++; statusHtml = `<span class="status-badge offline">OFFLINE</span>`; } 
            else if (riskPoints >= 3) { critical++; statusHtml = `<span class="status-badge danger">⚠ FIRE ALERT</span>`; } 
            else { onlineSafe++; statusHtml = `<span class="status-badge safe">SAFE</span>`; }

            const ownerName = settings.fullname || "Unassigned";
            const ownerLocation = settings.city ? `Brgy. ${settings.brgy}, ${settings.city}` : "Location not set";
            let battIcon = "fa-battery-full", battColor = "#16A34A";
            const battVal = parseInt(sensors.battery) || 0;
            if (battVal <= 20) { battIcon = "fa-battery-quarter"; battColor = "#DC2626"; } 
            else if (battVal <= 60) { battIcon = "fa-battery-half"; battColor = "#F59E0B"; }
            const batteryDisplay = isOffline ? '--' : `<i class="fa-solid ${battIcon}" style="color:${battColor}; margin-right:4px;"></i> <span style="font-weight:600;">${battVal}%</span>`;

            let firstLogDateStr = "N/A";
            if (data.sensor_logs && Object.keys(data.sensor_logs).length > 0) {
                const firstTimestamp = parseInt(Object.keys(data.sensor_logs).sort()[0]) * 1000;
                const d = new Date(firstTimestamp);
                firstLogDateStr = `${d.toLocaleString('default', { month: 'short' })} ${d.getDate()}, ${d.getFullYear()}`;
            }

            let existingRow = document.getElementById(`row-${deviceId}`);
            
            if (existingRow) {
                document.getElementById(`status-${deviceId}`).innerHTML = statusHtml;
                
                const tempTd = document.getElementById(`temp-${deviceId}`);
                tempTd.style.color = temp >= 54 ? 'var(--danger)' : 'var(--success-text)';
                tempTd.innerText = isOffline ? '--' : temp.toFixed(1);
                
                const smokeTd = document.getElementById(`smoke-${deviceId}`);
                smokeTd.style.color = smoke >= 400 ? 'var(--danger)' : 'var(--success-text)';
                smokeTd.innerText = isOffline ? '--' : smoke;
                
                document.getElementById(`batt-${deviceId}`).innerHTML = batteryDisplay;
                document.getElementById(`lastseen-${deviceId}`).innerText = lastSeenStr;
                document.getElementById(`logcount-${deviceId}`).innerText = deviceLogCount === 0 ? 'No logs yet' : deviceLogCount.toLocaleString() + ' logs';
            } 
            else {
                const tr = document.createElement('tr');
                tr.className = 'device-row';
                tr.id = `row-${deviceId}`;
                tr.innerHTML = `
                    <td class="searchable device-id" style="font-weight:700; color:var(--primary);">${deviceId}</td>
                    <td class="searchable" style="text-align:left;">
                        <span class="owner-name" style="font-weight:600; color:var(--gray-800); display:block;">${ownerName}</span>
                        <span class="owner-location" style="font-size:0.68rem; color:var(--gray-500); display:block;">${ownerLocation}</span>
                    </td>
                    <td id="status-${deviceId}">${statusHtml}</td>
                    <td id="temp-${deviceId}" style="font-weight:700; color:${temp >= 54 ? 'var(--danger)' : 'var(--success-text)'}">${isOffline ? '--' : temp.toFixed(1)}</td>
                    <td id="smoke-${deviceId}" style="font-weight:700; color:${smoke >= 400 ? 'var(--danger)' : 'var(--success-text)'}">${isOffline ? '--' : smoke}</td>
                    <td id="batt-${deviceId}">${batteryDisplay}</td>
                    <td>
                        <span id="lastseen-${deviceId}" class="last-seen" style="font-size:0.75rem; color:var(--gray-700); font-weight:600;">${lastSeenStr}</span><br>
                        <span id="logcount-${deviceId}" class="log-count" style="font-size:0.65rem; color:var(--primary); font-weight:600;">${deviceLogCount === 0 ? 'No logs yet' : deviceLogCount.toLocaleString() + ' logs'}</span>
                    </td>
                    <td>
                        <div class="action-group" style="position:relative; display:flex; gap:8px; align-items:center; min-width:280px; justify-content:flex-start;">
                        <button class="btn-edit-unit" data-device="${deviceId}" style="height:38px; background:#F59E0B; color:white; border:none; padding:0 14px; border-radius:8px; cursor:pointer; font-size:0.72rem; font-weight:700; transition:all 0.3s ease;" title="Edit Unit Details">
                            <i class="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button class="btn-remove-unit" data-device="${deviceId}" style="height:38px; background:var(--danger); color:white; border:none; padding:0 14px; border-radius:8px; cursor:pointer; font-size:0.72rem; font-weight:700; transition:all 0.3s ease;" title="Delete Device Record">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                            <select class="time-filter" id="time-filter-${deviceId}" data-device="${deviceId}" style="height:38px; padding:0 30px 0 12px; border-radius:8px; border:1px solid var(--gray-300); font-size:0.72rem; outline:none; font-family:'Montserrat'; background-color:white; color:var(--gray-800); font-weight:600; cursor:pointer; flex:1; min-width:160px; -webkit-appearance:none; appearance:none; background-image:url('data:image/svg+xml;utf8,<svg fill=%22%2364748B%22 height=%2224%22 viewBox=%220 0 24 24%22 width=%2224%22 xmlns=%22http://www.w3.org/2000/svg%22><path d=%22M7 10l5 5 5-5z%22/><path d=%22M0 0h24v24H0z%22 fill=%22none%22/></svg>'); background-repeat:no-repeat; background-position:right 8px center; transition:all 0.3s ease;">
                                <option value="" hidden selected style="color:var(--gray-400);">Choose logs to delete...</option>
                                <optgroup label="⏱️ Standard (Time-Based)">
                                    <option value="7">Older than 7 Days</option>
                                    <option value="30">Older than 30 Days</option>
                                    <option value="60">Older than 60 Days</option>
                                </optgroup>
                                <optgroup label="💾 Quota (Log-Based)">
                                    <option value="logs_1000">Free up 1,000 logs</option>
                                    <option value="logs_5000">Free up 5,000 logs</option>
                                </optgroup>
                                <optgroup label="📅 Custom Selection">
                                    <option value="custom" id="custom-opt-${deviceId}">Custom Date Range...</option>
                                </optgroup>
                                <optgroup label="⚠️ Danger Zone" style="border-top:1px solid var(--gray-200);">
                                    <option value="all" style="color:var(--danger); font-weight:bold;">🗑️ Delete All Logs</option>
                                </optgroup>
                            </select>

                            <button class="btn-delete-danger" id="btn-delete-${deviceId}" data-device="${deviceId}" disabled style="height:38px; background:var(--danger); color:white; border:none; padding:0 16px; border-radius:8px; cursor:not-allowed; opacity:0.5; font-size:0.72rem; font-weight:700; font-family:'Montserrat'; transition:all 0.3s ease; display:flex; align-items:center; gap:6px; white-space:nowrap;">
                                <i class="fa-solid fa-trash-can"></i> Delete
                            </button>
                            
                            <!-- Anchor for Flatpickr -->
                            <input type="text" id="custom-date-${deviceId}" class="custom-date-range-input" data-min-date="${firstLogDateStr !== 'N/A' ? firstLogDateStr : ''}">
                        </div>
                    </td>
                `;
                tbody.appendChild(tr);

                // --- FLATPICKR CALENDAR INITIALIZATION ---
                const input = document.getElementById(`custom-date-${deviceId}`);
                const minDateStr = input.dataset.minDate || '';
                let minDate = null;
                if (minDateStr) minDate = new Date(minDateStr);

                const fp = flatpickr(input, {
                    mode: "range",
                    dateFormat: "Y-m-d",
                    minDate: minDate,
                    maxDate: "today",
                    showMonths: 1,
                    closeOnSelect: false,
                    disableMobile: true, 
                    appendTo: document.body, 
                    ignoredFocusElements: [document.getElementById(`time-filter-${deviceId}`)],
                    
                    onReady: function(selectedDates, dateStr, instance) {
                        const btnContainer = document.createElement("div");
                        btnContainer.style.cssText = "display:flex; gap:10px; padding:10px 0 0 0; border-top:1px solid var(--gray-200); margin-top:8px;";

                        const btnClear = document.createElement("button");
                        btnClear.innerText = "Clear";
                        btnClear.style.cssText = "flex:1; padding:8px; background:transparent; border:1px solid var(--gray-300); border-radius:8px; color:var(--gray-600); cursor:pointer; font-family:'Montserrat'; font-weight:600; transition:0.2s;";
                        
                        const btnDone = document.createElement("button");
                        btnDone.innerText = "Done";
                        btnDone.style.cssText = "flex:1; padding:8px; background:var(--primary); border:none; border-radius:8px; color:white; cursor:pointer; font-family:'Montserrat'; font-weight:600; transition:0.2s;";

                        btnClear.addEventListener("click", () => {
                            instance.clear();
                            delete retentionState[deviceId];
                            resetRowUI(deviceId);
                            instance.close();
                        });

                        btnDone.addEventListener("click", () => {
                            if (instance.selectedDates.length === 2) {
                                const s = instance.selectedDates[0];
                                const e = instance.selectedDates[1];
                                const shortLabel = `${s.toLocaleDateString('en-US',{month:'short',day:'numeric'})} - ${e.toLocaleDateString('en-US',{month:'short',day:'numeric'})}`;
                                
                                retentionState[deviceId] = {
                                    mode: 'custom',
                                    startDate: s.toISOString().split('T')[0],
                                    endDate: e.toISOString().split('T')[0]
                                };
                                
                                const optEl = document.getElementById(`custom-opt-${deviceId}`);
                                if (optEl) optEl.innerText = shortLabel;
                                
                                const selectEl = document.getElementById(`time-filter-${deviceId}`);
                                if (selectEl) {
                                    selectEl.options[0].innerText = shortLabel;
                                    selectEl.options[0].style.color = 'var(--gray-800)';
                                    selectEl.value = ''; 
                                }
                                
                                const btn = document.getElementById(`btn-delete-${deviceId}`);
                                if (btn) {
                                    btn.disabled = false;
                                    btn.style.opacity = '1';
                                    btn.style.cursor = 'pointer';
                                    btn.innerHTML = `<i class="fa-solid fa-trash-can"></i> Delete`;
                                }
                                instance.close();
                            } else {
                                instance.clear();
                                delete retentionState[deviceId];
                                resetRowUI(deviceId);
                                instance.close();
                            }
                        });
                        
                        btnContainer.appendChild(btnClear);
                        btnContainer.appendChild(btnDone);
                        instance.calendarContainer.appendChild(btnContainer);
                    }
                });
                input._flatpickr = fp;
            }
        });

        // Cleanup rows if a device was completely deleted
        document.querySelectorAll('.device-row').forEach(row => {
            const id = row.id.replace('row-', '');
            if (!currentDeviceIds.includes(id)) {
                const input = document.getElementById(`custom-date-${id}`);
                if (input && input._flatpickr) input._flatpickr.destroy();
                row.remove();
            }
        });

        // Update Dashboard KPIs
        document.getElementById('kpi-total').innerText = total;
        document.getElementById('kpi-online').innerText = onlineSafe;
        document.getElementById('kpi-critical').innerText = critical;
        document.getElementById('kpi-offline').innerText = offline;
        document.getElementById('table-device-count').innerText = total + ' devices';
        calculateBandwidthLimit(totalLogsCount, total);

        // ============================================================
        // EVENT LISTENERS (Attached Only Once)
        // ============================================================
        if (!listenersInitialized) {
            listenersInitialized = true;

            // 2. DROPDOWN SELECTION HANDLER
            tbody.addEventListener('change', function(e) {
                const select = e.target.closest('.time-filter');
                if (!select) return;
                
                const deviceId = select.getAttribute('data-device');
                const val = select.value;
                const btn = document.getElementById(`btn-delete-${deviceId}`);
                const dateInput = document.getElementById(`custom-date-${deviceId}`);

                if (val === 'all') {
                    showDeleteConfirmation(deviceId, 'all');
                    select.options[0].innerText = 'Choose logs to delete...';
                    select.options[0].style.color = 'var(--gray-400)';
                    select.value = ''; 
                    return;
                }
                
                if (val === 'custom') {
                    retentionState[deviceId] = { mode: 'custom' };
                    if(btn) { 
                        btn.disabled = true; 
                        btn.style.opacity = '0.5'; 
                        btn.style.cursor = 'not-allowed'; 
                    }
                    
                    select.options[0].innerText = 'Choose logs to delete...';
                    select.options[0].style.color = 'var(--gray-400)';

                    if (dateInput && dateInput._flatpickr) {
                        // 150ms delay gives native dropdown time to fully close first!
                        setTimeout(() => dateInput._flatpickr.open(), 150);
                    }
                } else if (val !== '') {
                    retentionState[deviceId] = { mode: val };
                    if (dateInput && dateInput._flatpickr) dateInput._flatpickr.close();
                    
                    // Keep selected text on placeholder and reset value
                    select.options[0].innerText = select.options[select.selectedIndex].text;
                    select.options[0].style.color = 'var(--gray-800)';
                    select.value = ''; 
                    
                    if (btn) {
                        btn.disabled = false; 
                        btn.style.opacity = '1'; 
                        btn.style.cursor = 'pointer';
                        btn.innerHTML = `<i class="fa-solid fa-trash-can"></i> Delete`;
                    }
                }
            });

            // DELETE BUTTON MODAL TRIGGER
            tbody.addEventListener('click', function(e) {
                const btn = e.target.closest('.btn-delete-danger');
                if (!btn || btn.disabled) return;
                const deviceId = btn.getAttribute('data-device');
                const state = retentionState[deviceId];
                if (!state) return;
                showDeleteConfirmation(deviceId, state.mode, state);
            });

            // SHOW MODAL
            function showDeleteConfirmation(deviceId, mode, state = null) {
                let msg = '';
                let action = null;

                if (mode === 'all') {
                    msg = `Are you sure you want to delete <strong style="color:var(--danger);">ALL sensor logs</strong> for <strong>${deviceId}</strong>?<br><br>This cannot be undone.`;
                    action = () => deleteAllLogs(deviceId);
                } else if (mode === 'custom' && state) {
                    msg = `Delete all logs for <strong>${deviceId}</strong> from <strong style="color:var(--primary);">${state.startDate}</strong> to <strong style="color:var(--primary);">${state.endDate}</strong>?`;
                    action = () => deleteLogsByDateRange(deviceId, state.startDate, state.endDate);
                } else if (mode.startsWith('logs_')) {
                    const count = parseInt(mode.replace('logs_', ''));
                    msg = `Delete the oldest <strong style="color:var(--primary);">${count.toLocaleString()} logs</strong> for <strong>${deviceId}</strong> to free up quota?`;
                    action = () => deleteOldestLogs(deviceId, count);
                } else {
                    const days = parseInt(mode);
                    msg = `Delete all logs older than <strong style="color:var(--primary);">${days} days</strong> for <strong>${deviceId}</strong>?`;
                    action = () => deleteLogsOlderThan(deviceId, days);
                }

                document.getElementById('delete-modal-msg').innerHTML = msg;
                pendingDeleteAction = action;
                document.getElementById('delete-modal-overlay').classList.add('active');
            }

            document.getElementById('cancel-delete-btn').addEventListener('click', () => {
                document.getElementById('delete-modal-overlay').classList.remove('active');
                pendingDeleteAction = null;
            });

            document.getElementById('confirm-delete-btn').addEventListener('click', () => {
                document.getElementById('delete-modal-overlay').classList.remove('active');
                if (pendingDeleteAction) {
                    pendingDeleteAction();
                    pendingDeleteAction = null;
                }
            });
        }
    });
}

// SEARCH FILTER LOGIC
document.getElementById('search-device').addEventListener('keyup', function(e) {
    const term = e.target.value.toLowerCase();
    const rows = document.querySelectorAll('.device-row');
    rows.forEach(row => {
        const text = row.querySelector('.searchable').innerText.toLowerCase();
        row.style.display = text.includes(term) ? '' : 'none';
    });
});

// BANDWIDTH LOGIC
function calculateBandwidthLimit(currentLogs, totalDevices) {
    const MAX_SAFE_LOGS = 6666666; // Equivalent to ~1.0 GB Firebase Free Tier
    let remaining = Math.max(0, MAX_SAFE_LOGS - currentLogs);
    let percentUsed = Math.min(100, (currentLogs / MAX_SAFE_LOGS) * 100);

    // Calculate MB/GB conversions (1 log is approx 0.15 KB)
    let usedMB = (currentLogs * 0.15 / 1024).toFixed(2);
    let remMB = (remaining * 0.15 / 1024).toFixed(0); 
    let freeStorageText = remaining > 6000000 ? "~1.0 GB" : `~${remMB} MB`;

    const fillEl = document.getElementById('bandwidth-fill');
    if (fillEl) {
        fillEl.style.width = percentUsed + "%";
        fillEl.style.background = percentUsed > 90 ? "#DC2626" : percentUsed > 70 ? "#F59E0B" : "#16A34A";
    }
    
    const textEl = document.getElementById('bandwidth-text');
    if (textEl) {
        textEl.innerHTML = `${currentLogs.toLocaleString()} / ${MAX_SAFE_LOGS.toLocaleString()} <span style="font-size: 0.72rem; color: var(--gray-400); margin-left: 6px; font-weight: 600;">(${usedMB} MB / 1.0 GB Limit)</span>`;
    }
    
    const percentEl = document.getElementById('bandwidth-percent');
    if (percentEl) percentEl.innerText = percentUsed.toFixed(1) + '%';
    
    const remEl = document.getElementById('remaining-logs-text');
    if (remEl) {
        remEl.innerHTML = `<i class="fa-solid fa-check-circle" style="color: #16A34A;"></i> Available Space: <strong>${remaining.toLocaleString()}</strong> logs <span style="font-size: 0.72rem; color: var(--gray-500); margin-left: 4px; font-weight: 600;">(${freeStorageText} free)</span>`;
    }

    renderStorageForecast(remaining, totalDevices);
}

// PREDICTIVE ANALYTICS: STORAGE FORECAST BASED ON LOGGING RATE AND DEVICE COUNT

function renderStorageForecast(remainingLogs, totalDevices) {
    const container = document.getElementById('forecast-container');
    if (!container) return;

    if (!totalDevices || totalDevices <= 0) {
        container.innerHTML = '';
        return;
    }

    const LOGS_PER_HOUR_PER_DEVICE = 6;      // 1 log every 10 minutes
    const LOGS_PER_DAY_PER_DEVICE = LOGS_PER_HOUR_PER_DEVICE * 24;   // 144
    const LOGS_PER_MONTH_PER_DEVICE = LOGS_PER_DAY_PER_DEVICE * 30;  // 4,320

    const fleetLogsPerDay = LOGS_PER_DAY_PER_DEVICE * totalDevices;
    const fleetLogsPerMonth = LOGS_PER_MONTH_PER_DEVICE * totalDevices;

    const daysRemaining = remainingLogs / fleetLogsPerDay;
    const monthsRemaining = remainingLogs / fleetLogsPerMonth;

    let timeLabel, isWarning;

    if (monthsRemaining < 1) {
        // Less than a month left - show in days for urgency/precision
        const days = Math.max(0, Math.floor(daysRemaining));
        timeLabel = `~${days.toLocaleString()} Day${days === 1 ? '' : 's'}`;
        isWarning = true;
    } else {
        // Fixed to strictly "Months" per requirement
        const months = Math.floor(monthsRemaining);
        timeLabel = `~${months.toLocaleString()} Months`;
        isWarning = months <= 3; // flag as warning when 3 months or less remain
    }

    const statusHtml = isWarning
        ? `<span class="status warning"><i class="fa-solid fa-triangle-exclamation"></i> Action Needed Soon</span>`
        : `<span class="status healthy"><i class="fa-solid fa-check"></i> Healthy</span>`;

    container.innerHTML = `
        <div class="forecast-box">
            <div class="left">
                <span class="tag">STORAGE LIFESPAN</span>
                <span class="time${isWarning ? ' warning' : ''}">${timeLabel}</span>
                <span class="badge">Based on ${totalDevices} active unit(s)</span>
            </div>
            ${statusHtml}
        </div>
        <p class="forecast-note"><i class="fa-solid fa-circle-info"></i> Projection assumes standard 10-minute logging. Emergency events may consume space faster.</p>
        ${isWarning ? `<div class="forecast-warning-box"><i class="fa-solid fa-circle-exclamation"></i> Storage is projected to run out soon. Consider deleting old logs or upgrading your Firebase plan.</div>` : ''}
    `;
}

// ESTIMATOR & OTHERS
document.getElementById('estimate-logs-btn')?.addEventListener('click', function() {
    const logs = parseInt(document.getElementById('estimate-logs-input').value);
    if (!logs || logs <= 0) return;
    const kb = (logs * 0.15).toFixed(1);
    const mb = (logs * 0.15 / 1024).toFixed(2);
    const percent = ((logs / 6666666) * 100).toFixed(4);
    document.getElementById('estimate-result').innerHTML = `📊 <strong>${logs.toLocaleString()}</strong> logs = <strong>${kb} KB</strong> (${mb} MB) &nbsp;|&nbsp; <span style="color:${percent > 1 ? 'var(--danger)' : 'var(--success-text)'};">${percent}%</span> of quota`;
});

document.getElementById('btn-admin-logout').addEventListener('click', () => {
    if(confirm("Logout from Admin Console?")) signOut(auth).then(() => window.location.href = "index.html");
});

document.addEventListener('DOMContentLoaded', function() {
    const toggle = document.getElementById('dark-mode-toggle');
    const icon = document.getElementById('dark-mode-icon');
    if (localStorage.getItem('darkMode') === 'true') { document.body.classList.add('dark-mode'); toggle.checked = true; icon.className = 'fa-solid fa-moon'; }
    toggle.addEventListener('change', function() {
        if (this.checked) { document.body.classList.add('dark-mode'); localStorage.setItem('darkMode', 'true'); icon.className = 'fa-solid fa-moon'; } 
        else { document.body.classList.remove('dark-mode'); localStorage.setItem('darkMode', 'false'); icon.className = 'fa-regular fa-moon'; }
    });

    const toggleBtn = document.getElementById('menu-toggle');
    const navigation = document.querySelector('.navigation');
    const main = document.querySelector('.main');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', function(e) {
            e.preventDefault();
            navigation.classList.toggle('active');
            main.classList.toggle('active');
        });
    }
});

// ============================================================
// CRUD: CREATE, UPDATE & DELETE DEVICE PROVISIONING
// ============================================================
let isEditMode = false;
let currentEditId = null;
const UNIT_ID_PATTERN = /^flamesense_unit_\d{3}$/;

const crudModal = document.getElementById('crud-modal-overlay');
const crudForm = document.getElementById('crud-device-form');
const btnAddUnit = document.getElementById('btn-add-unit');
const btnCancelCrud = document.getElementById('cancel-crud-btn');
const crudModalError = document.getElementById('crud-modal-error');

function showCrudError(msg) {
    if (crudModalError) { crudModalError.innerText = msg; crudModalError.style.display = 'block'; }
}
function hideCrudError() {
    if (crudModalError) crudModalError.style.display = 'none';
}

// 1. OPEN MODAL FOR "CREATE" (Add New Unit)
if (btnAddUnit) {
    btnAddUnit.addEventListener('click', () => {
        isEditMode = false;
        currentEditId = null;
        crudForm.reset();
        hideCrudError();
        document.getElementById('crud-device-id').disabled = false;
        document.getElementById('crud-modal-title').innerText = "Add New Unit";
        document.getElementById('crud-modal-subtitle').innerText = "Register a new FlameSense device";
        crudModal.classList.add('active');
    });
}

// 2. CLOSE MODAL
if (btnCancelCrud) {
    btnCancelCrud.addEventListener('click', () => {
        crudModal.classList.remove('active');
    });
}

// 3. SUBMIT FORM (Save to Firebase Realtime Database)
crudForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideCrudError();

    const btnSave = document.getElementById('save-crud-btn');
    const deviceId = document.getElementById('crud-device-id').value.trim();

    if (!deviceId) {
        showCrudError('Unit ID is required.');
        return;
    }
    if (!UNIT_ID_PATTERN.test(deviceId)) {
        showCrudError('Unit ID must follow the format: flamesense_unit_000 (e.g., flamesense_unit_001).');
        return;
    }

    btnSave.disabled = true;
    btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

    try {
        if (!isEditMode) {
            const existingSnap = await get(ref(db, `devices/${deviceId}/device_settings`));
            if (existingSnap.exists()) {
                showCrudError(`Unit ID "${deviceId}" already exists. Please use a different ID or edit the existing unit instead.`);
                btnSave.disabled = false;
                btnSave.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Unit';
                return;
            }
        }

        const ownerName = document.getElementById('crud-owner-name').value.trim();
        const ownerPhone = document.getElementById('crud-owner-phone').value.trim();
        const house = document.getElementById('crud-house').value.trim();
        const street = document.getElementById('crud-street').value.trim();
        const brgy = document.getElementById('crud-brgy').value.trim();
        const city = document.getElementById('crud-city').value.trim();
        const prov = document.getElementById('crud-prov').value.trim();
        const bfpName = document.getElementById('crud-bfp-name').value.trim();
        const bfpNum = document.getElementById('crud-bfp-num').value.trim();
        const c1Name = document.getElementById('crud-c1-name').value.trim();
        const c1Num = document.getElementById('crud-c1-num').value.trim();

        const fullAddress = `${house || 'N/A'}, ${street || 'N/A'}, Brgy. ${brgy || 'N/A'}, ${city || 'N/A'}, ${prov || 'N/A'}`;

        const settingsRef = ref(db, `devices/${deviceId}/device_settings`);
        await update(settingsRef, {
            fullname: ownerName || "Unassigned",
            phone: ownerPhone || "N/A",
            house: house || "N/A",
            street: street || "N/A",
            brgy: brgy || "N/A",
            city: city || "N/A",
            prov: prov || "N/A",
            full_address: fullAddress,
            bfp_name: bfpName || "N/A",
            bfp_num: bfpNum || "N/A",
            c1_name: c1Name || "N/A",
            c1_num: c1Num || "N/A"
        });

        if (!isEditMode) {
            const sensorsRef = ref(db, `devices/${deviceId}/sensors`);
            await update(sensorsRef, { temperature: 0, smoke: 0, humidity: 0, flame: false, battery: 100 });
        }

        crudModal.classList.remove('active');
    } catch (error) {
        console.error(error);
        showCrudError('Error saving device data. Check your connection and try again.');
    } finally {
        btnSave.disabled = false;
        btnSave.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Unit';
    }
});

// 4. OPEN MODAL FOR "UPDATE" / 5. DELETE DEVICE RECORD
document.getElementById('admin-tbody').addEventListener('click', async (e) => {
    const btnEdit = e.target.closest('.btn-edit-unit');
    if (btnEdit) {
        const deviceId = btnEdit.getAttribute('data-device');

        isEditMode = true;
        currentEditId = deviceId;
        crudForm.reset();
        hideCrudError();

        btnEdit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';

        try {
            const snap = await get(ref(db, `devices/${deviceId}/device_settings`));
            if (snap.exists()) {
                const data = snap.val();
                const clean = (v) => (v === "N/A" || v === "Unassigned" ? "" : (v || ""));
                document.getElementById('crud-owner-name').value = clean(data.fullname);
                document.getElementById('crud-owner-phone').value = clean(data.phone);
                document.getElementById('crud-house').value = clean(data.house);
                document.getElementById('crud-street').value = clean(data.street);
                document.getElementById('crud-brgy').value = clean(data.brgy);
                document.getElementById('crud-city').value = clean(data.city);
                document.getElementById('crud-prov').value = clean(data.prov);
                document.getElementById('crud-bfp-name').value = clean(data.bfp_name);
                document.getElementById('crud-bfp-num').value = clean(data.bfp_num);
                document.getElementById('crud-c1-name').value = clean(data.c1_name);
                document.getElementById('crud-c1-num').value = clean(data.c1_num);
            }

            document.getElementById('crud-device-id').value = deviceId;
            document.getElementById('crud-device-id').disabled = true;

            document.getElementById('crud-modal-title').innerText = "Edit Unit Details";
            document.getElementById('crud-modal-subtitle').innerText = `Updating settings for ${deviceId}`;

            crudModal.classList.add('active');
        } catch (error) {
            alert("Error fetching device data.");
        } finally {
            btnEdit.innerHTML = '<i class="fa-solid fa-pen-to-square"></i>';
        }
        return;
    }

    const btnRemove = e.target.closest('.btn-remove-unit');
    if (btnRemove) {
        const deviceId = btnRemove.getAttribute('data-device');
        document.getElementById('delete-modal-msg').innerHTML =
            `Are you sure you want to permanently delete <strong style="color:var(--danger);">${deviceId}</strong>?<br><br>This removes the device record, its settings, sensor readings, and all logs. <strong>This cannot be undone.</strong>`;
        pendingDeleteAction = () => deleteDeviceRecord(deviceId);
        document.getElementById('delete-modal-overlay').classList.add('active');
    }
});

// Full device node removal (settings + sensors + logs + health)
async function deleteDeviceRecord(deviceId) {
    try {
        await remove(ref(db, `devices/${deviceId}`));
    } catch (err) {
        alert('Failed to delete device. Check connection.');
    }
}

// ============================================================
// VIEW SWITCHING: Device Management <-> User Accounts
// ============================================================
const viewDevices = document.getElementById('view-devices');
const viewUsers = document.getElementById('view-users');
const navDevices = document.getElementById('nav-devices');
const navUsers = document.getElementById('nav-users');
const btnNavDevices = document.getElementById('btn-nav-devices');
const btnNavUsers = document.getElementById('btn-nav-users');
const topbarTitle = document.getElementById('topbar-title');
let usersLoaded = false;

function showDevicesView() {
    viewDevices.style.display = '';
    viewUsers.style.display = 'none';
    navDevices.classList.add('active');
    navUsers.classList.remove('active');
    topbarTitle.innerHTML = '<i class="fa-solid fa-gauge-high"></i> Command Center';
}

function showUsersView() {
    viewDevices.style.display = 'none';
    viewUsers.style.display = '';
    navUsers.classList.add('active');
    navDevices.classList.remove('active');
    topbarTitle.innerHTML = '<i class="fa-solid fa-users"></i> User Accounts';
    if (!usersLoaded) {
        loadUserAccounts();
        usersLoaded = true;
    }
}

if (btnNavDevices) btnNavDevices.addEventListener('click', (e) => { e.preventDefault(); showDevicesView(); });
if (btnNavUsers) btnNavUsers.addEventListener('click', (e) => { e.preventDefault(); showUsersView(); });

// ============================================================
// USER ACCOUNT MANAGEMENT (Read / Update role & status / Delete record)
// NOTE: This manages the user's data record + login access (via a
// "suspended" status flag). It does NOT delete the Firebase
// Authentication credential itself -- that requires a secure backend
// (Firebase Admin SDK), which is outside the scope of this client-side
// admin panel. Suspending revokes app access immediately; deleting
// removes all of the user's data from the database.
// ============================================================
function loadUserAccounts() {
    const usersRef = ref(db, 'users');
    const tbody = document.getElementById('users-tbody');

    onValue(usersRef, (snapshot) => {
        if (!snapshot.exists()) {
            tbody.innerHTML = `<tr><td colspan="8" style="color:#94A3B8; text-align:center; padding:40px;">No registered accounts found.</td></tr>`;
            document.getElementById('table-user-count').innerText = '0 users';
            return;
        }

        tbody.innerHTML = '';
        let count = 0;

        snapshot.forEach((childSnap) => {
            const uid = childSnap.key;
            const userData = childSnap.val();
            const settings = userData.settings || {};

            // Skip admin accounts from this homeowner-facing list
            if (settings.role === 'admin') return;

            count++;
            const fullname = settings.fullname || settings.username || 'Unnamed User';
            const email = settings.email || 'N/A';
            const phone = settings.phone || 'N/A';
            const assignedDevice = settings.assigned_device || 'None';
            const role = settings.role || 'user';
            const isSuspended = settings.status === 'suspended';

            let dateStr = 'N/A';
            if (settings.created_at) {
                const d = new Date(settings.created_at);
                dateStr = `${d.toLocaleString('default', { month: 'short' })} ${d.getDate()}, ${d.getFullYear()}`;
            }

            const statusBadge = isSuspended
                ? `<span class="status-badge danger">SUSPENDED</span>`
                : `<span class="status-badge safe">ACTIVE</span>`;

            const tr = document.createElement('tr');
            tr.className = 'user-row';
            tr.id = `user-row-${uid}`;
            tr.innerHTML = `
                <td class="searchable" style="font-weight:600; color:var(--gray-800);">${fullname}</td>
                <td class="searchable" style="font-size:0.78rem; color:var(--gray-600);">${email}</td>
                <td style="font-size:0.78rem; color:var(--gray-600);">${phone}</td>
                <td class="searchable" style="font-weight:600; color:var(--primary);">${assignedDevice}</td>
                <td style="text-transform:capitalize; font-size:0.78rem;">${role}</td>
                <td style="font-size:0.75rem; color:var(--gray-500);">${dateStr}</td>
                <td>${statusBadge}</td>
                <td>
                    <div style="display:flex; gap:6px;">
                        <button class="btn-toggle-suspend" data-uid="${uid}" data-suspended="${isSuspended}" title="${isSuspended ? 'Reactivate account' : 'Suspend account'}" style="height:34px; background:${isSuspended ? 'var(--success)' : '#F59E0B'}; color:white; border:none; padding:0 12px; border-radius:8px; cursor:pointer; font-size:0.68rem; font-weight:700; font-family:'Montserrat'; display:flex; align-items:center; gap:5px; white-space:nowrap;">
                            <i class="fa-solid ${isSuspended ? 'fa-lock-open' : 'fa-lock'}"></i> ${isSuspended ? 'Reactivate' : 'Suspend'}
                        </button>
                        <button class="btn-delete-user" data-uid="${uid}" data-name="${fullname}" title="Delete account record" style="height:34px; background:var(--danger); color:white; border:none; padding:0 12px; border-radius:8px; cursor:pointer; font-size:0.68rem; font-weight:700; font-family:'Montserrat'; display:flex; align-items:center; gap:5px;">
                            <i class="fa-solid fa-trash"></i> Delete
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

        if (count === 0) {
            tbody.innerHTML = `<tr><td colspan="8" style="color:#94A3B8; text-align:center; padding:40px;">No registered homeowner accounts found.</td></tr>`;
        }
        document.getElementById('table-user-count').innerText = `${count} user${count === 1 ? '' : 's'}`;
    });
}

// SUSPEND / REACTIVATE / DELETE handlers (delegated)
document.getElementById('users-tbody').addEventListener('click', async (e) => {
    const btnToggle = e.target.closest('.btn-toggle-suspend');
    if (btnToggle) {
        const uid = btnToggle.getAttribute('data-uid');
        const isSuspended = btnToggle.getAttribute('data-suspended') === 'true';
        const newStatus = isSuspended ? 'active' : 'suspended';

        const confirmMsg = isSuspended
            ? 'Reactivate this account? The user will be able to log in again.'
            : 'Suspend this account? The user will be immediately blocked from logging in.';
        if (!confirm(confirmMsg)) return;

        btnToggle.disabled = true;
        btnToggle.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        try {
            await update(ref(db, `users/${uid}/settings`), { status: newStatus });
        } catch (err) {
            alert('Failed to update account status. Check connection.');
            btnToggle.disabled = false;
        }
        return;
    }

    const btnDelete = e.target.closest('.btn-delete-user');
    if (btnDelete) {
        const uid = btnDelete.getAttribute('data-uid');
        const name = btnDelete.getAttribute('data-name');
        document.getElementById('delete-modal-msg').innerHTML =
            `Are you sure you want to permanently delete the account record for <strong style="color:var(--danger);">${name}</strong>?<br><br>This removes their profile and settings from the database. <strong>This does not delete their login credential</strong> (a separate backend process is required for that) — the account will be inaccessible with no data if they log in again.<br><br><strong>This cannot be undone.</strong>`;
        pendingDeleteAction = () => deleteUserRecord(uid);
        document.getElementById('delete-modal-overlay').classList.add('active');
    }
});

async function deleteUserRecord(uid) {
    try {
        await remove(ref(db, `users/${uid}`));
    } catch (err) {
        alert('Failed to delete account record. Check connection.');
    }
}

// SEARCH FILTER for Users table
document.getElementById('search-user').addEventListener('keyup', function(e) {
    const term = e.target.value.toLowerCase();
    const rows = document.querySelectorAll('.user-row');
    rows.forEach(row => {
        const searchableCells = row.querySelectorAll('.searchable');
        let text = '';
        searchableCells.forEach(td => text += td.innerText.toLowerCase() + ' ');
        row.style.display = text.includes(term) ? '' : 'none';
    });
});