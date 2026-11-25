// --- WINDOW MANAGER LOGIC ---
const MOBILE_MAX = 768;
function isMobile() { return window.innerWidth <= MOBILE_MAX; }
let zIndexCounter = 10;
const TASKBAR_H = 44; // keep in sync with --taskbar-h in unsent.css
let isRebooting = false; // Prevents saving during a reboot

// --- SAVE / LOAD SYSTEM ---
const SAVE_KEY = 'unsent_save_data';

// --- PROGRESSION FLAGS (set by CaseLine triggers and the archive lock) ---
const unlockFlags = { badge: false, noor: false, audit: false };

function saveGame() {
    if (isRebooting) return;
    try {
        const saveData = {
            evidenceLog: evidenceLog,
            gameTime: gameTime.getTime(),
            cassandraUnlocked: !!fileSystem["Documents"].items["Cassandra"],
            unlockFlags: unlockFlags,
            readEmails: mailData.filter(e => e.read).map(e => e.id),
            stickies: Array.from(document.querySelectorAll('.sticky-note:not([data-closing="true"])')).map(note => ({
                id: note.id,
                text: note.querySelector('textarea').value,
                top: note.style.top,
                left: note.style.left,
                variant: note.className.match(/variant-(\d)/)?.[1] || 0,
                useTape: !!note.querySelector('.sticky-tape'),
                rotation: note.style.getPropertyValue('--rot')
            })),
            caseLineHistory: {}
        };

        // Extract CaseLine history
        Object.keys(caseLineData).forEach(key => {
            if (caseLineData[key].history) {
                saveData.caseLineHistory[key] = {
                    history: caseLineData[key].history,
                    historyResponses: caseLineData[key].historyResponses || {}
                };
            }
        });
        localStorage.setItem(SAVE_KEY, JSON.stringify(saveData));
    } catch (e) {
        console.error("Save failed", e);
    }
}

function loadGame() {
    try {
        const saved = localStorage.getItem(SAVE_KEY);
        if (!saved) return false;

        const data = JSON.parse(saved);

        // 1. Restore Time
        if (data.gameTime) {
            gameTime = new Date(data.gameTime);
            renderClock();
        }

        // 2. Restore Evidence
        if (data.evidenceLog) {
            evidenceLog.length = 0; // clear existing
            evidenceLog.push(...data.evidenceLog);
        }

        // 3. Restore progression flags (must happen before mail + container restore)
        if (data.unlockFlags) {
            if (data.unlockFlags.badge) unlockBadgeExport(true);
            if (data.unlockFlags.noor) unlockNoorEmail(true);
            if (data.unlockFlags.audit) unlockFlags.audit = true;
        }

        // 4. Restore Mail read-state
        if (data.readEmails) {
            mailData.forEach(email => {
                email.read = data.readEmails.includes(email.id);
            });
        }

        // 5. Restore Container
        if (data.cassandraUnlocked) {
            unlockCassandraData(); // Just unlock the data, don't open the window
        }

        // 6. Restore Sticky Notes (never more than the limit)
        if (data.stickies) {
            stickyCount = 0;
            stickySerial = 0;
            stickyZ = 0;
            data.stickies.slice(0, MAX_STICKIES).forEach(noteData => {
                stickyCount++;
                stickySerial++;
                stickyZ++;

                const note = document.createElement('div');
                note.className = `sticky-note variant-${noteData.variant}`;
                note.id = noteData.id;
                note.style.top = noteData.top;
                note.style.left = noteData.left;
                note.style.zIndex = stickyZ;
                note.style.setProperty('--rot', noteData.rotation || `${(Math.random() * 5 - 2.5).toFixed(2)}deg`);

                note.innerHTML = `
                    ${noteData.useTape ? '<i class="sticky-tape"></i>' : '<i class="sticky-pin"></i>'}
                    <div class="sticky-note-header" onmousedown="makeStickyDraggable('${note.id}', event)">
                        <span>NOTE ${stickyCount}</span>
                        <span class="sticky-close" title="Discard note" onclick="closeSticky('${note.id}')">×</span>
                    </div>
                    <textarea placeholder="Type your notes here..." spellcheck="false" maxlength="120" oninput="updateCharCount(this); saveGame()"></textarea>
                    <div class="sticky-char-count">0/120</div>
                `;
                note.querySelector('textarea').value = noteData.text;
                getNotesHost().appendChild(note);
            });
        }

        // 7. Restore CaseLine Chat
        if (data.caseLineHistory) {
            Object.keys(data.caseLineHistory).forEach(key => {
                if (caseLineData[key]) {
                    caseLineData[key].history = data.caseLineHistory[key].history || [];
                    caseLineData[key].historyResponses = data.caseLineHistory[key].historyResponses || {};
                }
            });
        }

        return true;
    } catch (e) {
        console.error("Load failed", e);
        return false;
    }
}

// Ensure time is saved right before the user leaves
window.addEventListener('beforeunload', saveGame);

// --- SIMULATED TIME ENGINE ---
// The game starts at 09:41 AM on Oct 24, 2026 (Month is 0-indexed, so 9 = October)
let gameTime = new Date(2026, 9, 24, 9, 41, 0);

function formatGameClock() {
    const options = { month: 'short', day: '2-digit', year: 'numeric' };
    const dateStr = gameTime.toLocaleDateString('en-US', options);

    let hours = gameTime.getHours();
    const minutes = String(gameTime.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const timeStr = `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;

    return { dateStr, timeStr };
}

function renderClock() {
    const { dateStr, timeStr } = formatGameClock();
    const clockEl = document.getElementById('os-clock');
    if (clockEl) {
        clockEl.innerHTML = `<span class="clock-time">${timeStr}</span><span class="clock-date">${dateStr}</span>`;
    }
}

function tickClock() {
    gameTime.setSeconds(gameTime.getSeconds() + 1);
    renderClock();
}

renderClock();
setInterval(tickClock, 1000);

// --- UTILITIES ---
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(message) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('out');
        setTimeout(() => toast.remove(), 320);
    }, 2400);
}

// --- VIRTUAL FILE SYSTEM ---
const fileSystem = {
    "Documents": {
        type: "folder",
        items: {
            "Personal": {
                type: "folder",
                items: {
                    "Journal_Oct12.txt": {
                        type: "file",
                        content: `Oct 12\n\nMy therapist (Priya) said I should write a letter I never intend to send. Get the anger out. I typed it up and emailed it to her in March. It felt ridiculous, but it helped.\n\nI wish I could just delete the past.`
                    },
                    "Last_Words.txt": {
                        type: "file",
                        meta: { created: "Oct 22, 23:41", modified: "Mar 14" },
                        content: `I'm so tired of being the only one who remembers.\n\nI never even saw Lisbon like I promised Dad.\n\nI hope you can forgive me, Noor.`
                    },
                    "If_Anything_Happens.txt": {
                        type: "file",
                        content: `If anything happens, look at the lake.`
                    }
                }
            },
            "Receipts": {
                type: "folder",
                items: {
                    "Lisbon_Booking_Confirm.pdf": {
                        type: "file",
                        content: `HOTEL AVENIDA PALACE - LISBON\nConfirmation #: 8099-22\nGuest: Dr. Miriam Castellan\nDates: Sept 19 - Sept 23, 2026\nRoom: 0804 (Standard Queen)\n\nStatus: Pre-paid.`
                    },
                    "Lisbon_Folio_Updated.pdf": {
                        type: "file",
                        content: `HOTEL AVENIDA PALACE - LISBON\nFinal Folio\nGuest: Dr. Miriam Castellan\nDates: Sept 19 - Sept 23, 2026\n\nNOTE: Guest was upgraded at check-in due to availability.\nRoom: 1207 (Executive Suite)\n\nCharges: $1,450.00 (Paid via Halcyon Corporate Card)`
                    }
                }
            },
            "Updates": {
                type: "folder",
                items: {
                    "Courier_Backup.cbak": {
                        type: "file",
                        content: `[CHAT BACKUP: M. CASTELLAN <-> L. BRANDT]\n\nSept 21, 2026 - 23:14\nMiriam: The view from the room is incredible. I can see the whole city.\nLena: I'm so glad you went. You needed this.\nMiriam: I've been thinking. I'm going to do it. I'm going to blow the whistle on Friday.\nLena: Are you sure? Julian will lose his mind.\nMiriam: I'm sure. I decided in the hotel bar tonight, the night before my keynote. I'm not letting him bury this.\nLena: Okay. I'm with you.\n\nOct 22, 2026 - 21:52\nMiriam: Someone's here. It's fine. Tell you tomorrow. Drive stays with me.\nLena: Who's there? Miriam?`
                    }
                }
            },
            "Voice_Memos": {
                type: "folder",
                items: {
                    "Julian_tonight.m4a": {
                        type: "file",
                        content: `[AUDIO TRANSCRIPT - RECORDED OCT 22, 19:52]\n\nMiriam: (Sighs) He knows about 2019. Julian knows.\n\nMiriam: Four people know. Noor. Daniel. Priya. Me. Someone told him.\n\nMiriam: (Sound of a chair scraping) I'm not letting him use this to bury the trial data. I'm not.`
                    }
                }
            },
            "Legal": {
                type: "folder",
                items: {
                    "USB_Device_History.log": {
                        type: "file",
                        content: `[SYSTEM LOG] USB DEVICE MOUNTS\n\nOct 22, 23:38:14 - Mounted Volume 'SITE14_EXPORT'\nOct 23, 00:31:02 - Volume 'SITE14_EXPORT' safely ejected\n\n[PREVIOUS HISTORY]\nJun 03, 14:20:11 - Mounted Volume 'SITE14_EXPORT'\nJun 03, 15:05:00 - Volume 'SITE14_EXPORT' safely ejected`
                    },
                    "Sheriff_Case_File_OC-22-1187.txt": {
                        type: "file",
                        content: `CORONER'S FINDINGS\nCase Number: OC-22-1187\nDate: October 23, 2026\nDecedent: Dr. Miriam Castellan\n\nFindings: Consistent with prescribed sedatives and alcohol.\nManner of Death: Suicide.\n\nWITNESS STATEMENTS:\n- Julian Okafor-Reed: Stated at board dinner until 20:00, then home.\n- Dr. Priya Raman: Stated left 19:00, was home all evening.\n- Lena Brandt: Stated home all night.\n- Noor Castellan: Stated quick call at 20:31, on shift at hospital 19:00-07:00.`
                    }
                }
            }
        }
    }
};

// --- WINDOW FACTORY HELPERS ---

// Default window sizes (w, h) by window id
const WINDOW_SIZES = {
    mail: [880, 540],
    files: [660, 420],
    photos: [580, 420],
    trash: [560, 340],
    analyzer: [620, 400],
    casefile: [580, 440],
    logs: [680, 600]
};

// Tools that log themselves as evidence the moment they are opened
const AUTO_LOG = {
    calendar: ['Calendar', 'Reviewed calendar entries.'],
    logs:     ['System Logs', 'Reviewed smart-home and smartwatch telemetry.'],
    trash:    ['Recycle Bin', 'Reviewed files deleted Oct 22, 23:58.'],
    analyzer: ['Disk Analyzer', 'Flagged 3.8 GB ThumbsCache_old.db.']
};

function createWindowShell(domId, width, height, baseTop, baseLeft) {
    const win = document.createElement('div');
    win.className = 'window';
    win.id = domId;
    win.style.zIndex = ++zIndexCounter;

    // Keep windows inside the viewport
    width = Math.min(width, window.innerWidth - 20);
    height = Math.min(height, window.innerHeight - TASKBAR_H - 20);

    const offset = document.querySelectorAll('.window:not(.closing)').length * 20;
    const top = Math.max(10, Math.min(baseTop + offset, window.innerHeight - TASKBAR_H - height - 10));
    const left = Math.max(10, Math.min(baseLeft + offset, window.innerWidth - width - 20));

    win.style.top = `${top}px`;
    win.style.left = `${left}px`;
    win.style.width = `${width}px`;
    win.style.height = `${height}px`;
    return win;
}

function headerHTML(winId, iconClass, titleHTML, opts = {}) {
    const { min = true, max = true, danger = false } = opts;
    return `
        <div class="win-title${danger ? ' danger' : ''}">
            <span class="t-ico ${iconClass}"></span>
            <span class="win-title-text">${titleHTML}</span>
        </div>
        <div class="win-controls">
            ${min ? `<div class="win-btn win-min" title="Minimize" onclick="minimizeWindow('${winId}')"></div>` : ''}
            ${max ? `<div class="win-btn win-max" title="Maximize" onclick="maximizeWindow('${winId}')"></div>` : ''}
            <div class="win-btn win-close" title="Close" onclick="closeWindow('${winId}')"></div>
        </div>
    `;
}

function setWinTitle(win, iconClass, titleHTML) {
    const title = win.querySelector('.win-title');
    if (!title) return;
    title.innerHTML = `<span class="t-ico ${iconClass}"></span><span class="win-title-text">${titleHTML}</span>`;
}

function mountWindow(win, header, body) {
    win.appendChild(header);
    win.appendChild(body);
    document.getElementById('window-container').appendChild(win);

    makeDraggable(win, header);

    win.addEventListener('mousedown', () => {
        if (win.style.zIndex != zIndexCounter) focusWindow(win);
    });

    if (header.querySelector('.win-max')) {
        header.addEventListener('dblclick', (e) => {
            if (e.target.closest('.win-controls')) return;
            maximizeWindow(win.id.replace('win-', ''));
        });
    }

    updateTaskbar();
}

function focusWindow(win) {
    win.style.zIndex = ++zIndexCounter;
    updateTaskbar();
}

function restoreWindow(win) {
    if (win.style.display === 'none') win.style.display = 'flex';
    focusWindow(win);
}

function openWindow(id, title, iconClass) {
    let existingWin = document.getElementById(`win-${id}`);
    if (existingWin) {
        restoreWindow(existingWin);
        return;
    }

    const [w, h] = WINDOW_SIZES[id] || [600, 400];
    const win = createWindowShell(`win-${id}`, w, h, 60, 150);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(id, iconClass, title);

    const body = document.createElement('div');
    body.className = 'win-body';

    if (id === 'files') {
        body.id = 'file-explorer-body';
        body.classList.add('flush');
    } else if (id === 'mail') {
        body.classList.add('flush');
        body.innerHTML = `<div class="mail-layout">
            <div class="mail-sidebar">
                <div class="mail-sidebar-title">Mailboxes</div>
                <div class="mail-folder active" data-folder="Inbox" onclick="filterMail('Inbox')">
                    <span class="mf-icon mf-inbox"></span><span class="mf-label">Inbox</span><span class="mf-badge" id="mail-badge-inbox"></span>
                </div>
                <div class="mail-folder" data-folder="Archive" onclick="filterMail('Archive')">
                    <span class="mf-icon mf-archive"></span><span class="mf-label">Archive</span>
                </div>
            </div>
            <div class="mail-main">
                <div class="mail-toolbar">
                    <input type="text" class="mail-search" placeholder="Search mail..." oninput="searchMail(this.value)">
                </div>
                <div class="mail-list" id="mail-list-container"></div>
            </div>
            <div class="mail-reader" id="mail-reader-container">
                ${mailEmptyReaderHTML()}
            </div>
        </div>`;
        setTimeout(() => filterMail('Inbox'), 0);
    } else if (id === 'photos') {
        body.innerHTML = `<div class="photo-grid">
            ${photoData.map(p => `
                <div class="photo-thumb" data-id="${p.id}" onclick="openPhoto('${p.id}')">
                    <div class="thumb-art" style="background-image: url('${p.src}'); background-size: cover; background-position: center;"></div>
                    <div class="thumb-name">${p.name}</div>
                </div>
            `).join('')}
        </div>`;
    } else if (id === 'trash') {
        body.innerHTML = `<div class="trash-list">
            <p class="pane-note">Items deleted on Oct 22, 2026 at 23:58:</p>
            ${trashData.map(t => `
                <div class="trash-item">
                    <span class="trash-name">${t.name}</span>
                    <span class="trash-meta">${t.date} • ${t.size}</span>
                </div>
            `).join('')}
        </div>`;
    } else if (id === 'analyzer') {
        body.innerHTML = `<div class="disk-list">
            <p class="pane-note scanning">Scanning Drive C: </p>
            ${diskData.map(d => `
                <div class="disk-item ${d.suspicious ? 'suspicious' : ''}" ${d.suspicious ? 'onclick="openContainerPrompt()" style="cursor:pointer;"' : ''}>
                    <span class="disk-name">${d.name}</span>
                    <div class="disk-bar-container">
                        <div class="disk-bar" style="width: ${d.suspicious ? '100%' : '20%'}"></div>
                    </div>
                    <span class="disk-size">${d.size} ${d.unit}</span>
                </div>
            `).join('')}
            <p class="disk-warn">Warning: ThumbsCache_old.db is 3.8 GB. Normal thumbnail caches are under 500 KB.</p>
        </div>`;
    } else if (id === 'caseline') {
        body.classList.add('flush');
        body.innerHTML = `
            <div class="cl-layout">
                <div class="cl-sidebar" id="cl-sidebar">
                    <!-- Populated by JS -->
                </div>
                <div class="cl-main">
                    <div class="cl-messages" id="cl-messages"></div>
                    <div class="cl-input-area">
                        <select class="cl-select" id="cl-evidence-select">
                            <option value="" disabled selected>Present Evidence...</option>
                        </select>
                        <button class="cl-send-btn" onclick="sendCaseLineMessage()">SEND</button>
                    </div>
                </div>
            </div>
        `;
        setTimeout(() => {
            initCaseLine();
        }, 0);
    } else if (id === 'calendar') {
        body.innerHTML = `
            <div style="padding: 16px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
                    <h3 style="color: var(--accent); font-size: 16px;">Calendar</h3>
                    <span style="font-family: var(--font-mono); font-size: 11px; color: var(--text-dim);">KEY EVENTS (SEPT – OCT 2026)</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 12px;">
                    <div style="background: rgba(255,255,255,0.03); padding: 12px; border-radius: 6px; border-left: 3px solid var(--accent);">
                        <div style="font-family: var(--font-mono); font-size: 11px; color: var(--accent); margin-bottom: 4px;">Sept 19 – Sept 22</div>
                        <div style="font-weight: bold; font-size: 13px;">Digital Health Summit (Lisbon)</div>
                        <div style="font-size: 12px; color: var(--text-dim); margin-top: 4px;">Keynote address scheduled for Tuesday, Sept 22.</div>
                    </div>
                    <div style="background: rgba(255,255,255,0.03); padding: 12px; border-radius: 6px; border-left: 3px solid var(--signal);">
                        <div style="font-family: var(--font-mono); font-size: 11px; color: var(--signal); margin-bottom: 4px;">Oct 15</div>
                        <div style="font-weight: bold; font-size: 13px;">Retainer Signed</div>
                        <div style="font-size: 12px; color: var(--text-dim); margin-top: 4px;">Okoro Law (Privileged).</div>
                    </div>
                    <div style="background: rgba(255,255,255,0.03); padding: 12px; border-radius: 6px; border-left: 3px solid var(--danger);">
                        <div style="font-family: var(--font-mono); font-size: 11px; color: var(--danger); margin-bottom: 4px;">Oct 23 (Fri)</div>
                        <div style="font-weight: bold; font-size: 13px;">10:00 AM – Okoro – Privileged</div>
                        <div style="font-size: 12px; color: var(--text-dim); margin-top: 4px;">Meeting with federal investigators (whistleblower disclosure).</div>
                    </div>
                </div>
            </div>
        `;
    } else if (id === 'logs') {
        // NOTE: no 'flush' class here, so the body scrolls instead of clipping.
        body.innerHTML = `
            <div style="padding: 4px 0 16px;">
                <p class="pane-note" style="margin-bottom: 16px;">SMART-HOME & DEVICE TELEMETRY (OCT 22 - OCT 23)</p>
                <table class="log-table">
                    <thead><tr><th>Time</th><th>Event</th><th>Detail</th></tr></thead>
                    <tbody>
                        ${systemLogs.map(log => `
                            <tr>
                                <td class="log-time">${log.time}</td>
                                <td class="log-event ${log.alert ? 'log-alert' : ''}">${log.event}</td>
                                <td class="log-detail">${log.detail}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                <p class="disk-warn" style="margin-top: 20px;">Correlation Alert: Smartwatch telemetry shows zero movement from 22:12 and loss of pulse at 00:14. The front door was nevertheless unlocked from the inside at 00:33.</p>
            </div>
        `;
    } else if (id === 'casefile') {
        body.id = 'notebook-body';
    } else {
        body.innerHTML = `<p style="color: var(--text-dim); font-style: italic;">Loading ${title}...</p>`;
    }

    mountWindow(win, header, body);

    // Opening these tools counts as reviewing evidence
    if (AUTO_LOG[id]) logEvidence(AUTO_LOG[id][0], AUTO_LOG[id][1]);

    // These need the body to be in the DOM first
    if (id === 'files') {
        renderFolder('Documents', 'Documents');
    }
    if (id === 'casefile') {
        updateNotebookUI();
    }
}

function closeWindow(id) {
    const win = document.getElementById(`win-${id}`);
    if (win) {
        win.classList.add('closing');
        win.id = `closing-${win.id}`;
        setTimeout(() => win.remove(), 190);
        updateTaskbar();
    }
}

function minimizeWindow(id) {
    const win = document.getElementById(`win-${id}`);
    if (win) {
        win.classList.add('minimizing');
        setTimeout(() => {
            win.style.display = 'none';
            win.classList.remove('minimizing');
            updateTaskbar();
        }, 180);
        updateTaskbar();
    }
}

function maximizeWindow(id) {
    const win = document.getElementById(`win-${id}`);
    if (win) {
        win.classList.add('geo-anim');
        if (win.dataset.maximized === 'true') {
            win.style.width = win.dataset.prevWidth;
            win.style.height = win.dataset.prevHeight;
            win.style.top = win.dataset.prevTop;
            win.style.left = win.dataset.prevLeft;
            win.dataset.maximized = 'false';
            win.classList.remove('maximized');
        } else {
            win.dataset.prevWidth = win.style.width;
            win.dataset.prevHeight = win.style.height;
            win.dataset.prevTop = win.style.top;
            win.dataset.prevLeft = win.style.left;
            win.style.width = '100%';
            win.style.height = `calc(100vh - ${TASKBAR_H}px)`;
            win.style.top = '0';
            win.style.left = '0';
            win.dataset.maximized = 'true';
            win.classList.add('maximized');
        }
        setTimeout(() => win.classList.remove('geo-anim'), 320);
    }
}

// Draggable Logic (rAF-throttled, no drift, listeners cleaned up properly)
function makeDraggable(elmnt, handle) {
    handle.addEventListener('mousedown', (e) => {
        if (isMobile()) return; // windows are full-screen on mobile
        if (e.button !== 0) return;
        if (e.target.closest('.win-btn')) return;
        e.preventDefault();
        focusWindow(elmnt);
        if (elmnt.dataset.maximized === 'true') return;

        const startX = e.clientX, startY = e.clientY;
        const startLeft = elmnt.offsetLeft, startTop = elmnt.offsetTop;
        let nx = startLeft, ny = startTop, raf = null;

        elmnt.classList.add('dragging');

        const apply = () => {
            elmnt.style.left = nx + 'px';
            elmnt.style.top = ny + 'px';
            raf = null;
        };

        const onMove = (ev) => {
            ev.preventDefault();
            nx = startLeft + (ev.clientX - startX);
            ny = startTop + (ev.clientY - startY);

            if (ny < 0) ny = 0;
            if (nx < 0) nx = 0;
            if (ny > window.innerHeight - 100) ny = window.innerHeight - 100;
            if (nx > window.innerWidth - 100) nx = window.innerWidth - 100;

            if (!raf) raf = requestAnimationFrame(apply);
        };

        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            if (raf) { cancelAnimationFrame(raf); apply(); }
            elmnt.classList.remove('dragging');
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    });
}

// Taskbar Updater
function updateTaskbar() {
    const container = document.getElementById('taskbar-apps');
    if (!container) return;

    const known = new Set(Array.from(container.children).map(c => c.dataset.win));
    container.innerHTML = '';

    const windows = Array.from(document.querySelectorAll('.window:not(.closing)'));

    let topWin = null;
    windows.forEach(win => {
        if (win.style.display === 'none' || win.classList.contains('minimizing')) return;
        if (!topWin || Number(win.style.zIndex) > Number(topWin.style.zIndex)) topWin = win;
    });

    windows.forEach(win => {
        win.classList.toggle('focused', win === topWin);

        const titleEl = win.querySelector('.win-title');
        if (!titleEl) return;
        const id = win.id.replace('win-', '');
        const title = titleEl.innerText.trim();
        const isHidden = win.style.display === 'none' || win.classList.contains('minimizing');

        const btn = document.createElement('div');
        btn.className = 'taskbar-item';
        btn.dataset.win = win.id;
        if (!known.has(win.id)) btn.classList.add('enter');
        if (win === topWin) btn.classList.add('active');
        if (isHidden) btn.classList.add('minimized');

        btn.innerHTML = `<span class="tb-dot"></span><span class="tb-label"></span>`;
        btn.querySelector('.tb-label').textContent = title;
        btn.title = title;

        btn.onclick = () => {
            if (win.style.display === 'none') {
                restoreWindow(win);
            } else if (win === topWin) {
                minimizeWindow(id);
            } else {
                focusWindow(win);
            }
        };
        container.appendChild(btn);
    });
}

// Welcome Sequence
window.onload = () => {
    const hasSave = loadGame();
    initMobileNotes();

    if (hasSave) {
        setTimeout(() => {
            showToast("SYSTEM: Previous session restored.");
        }, 500);
        return;
    }

    setTimeout(() => {
        openWindow('brief', 'Case Brief - Noor Castellan', 'icon-doc');
        const body = document.querySelector('#win-brief .win-body');
        body.innerHTML = `
            <div class="brief">
                <span class="brief-tag">CLIENT BRIEF</span>
                <h3>RE: Dr. Miriam Castellan</h3>
                <p>I don't believe the Sheriff's report. My mother was a fighter. She wouldn't do this.</p>
                <p>They say she left a note. They say she was depressed. But she was finally taking the trip to Lisbon. She had a meeting on Friday.</p>
                <p>Please look at her hard drive. I copied it before the police took her laptop. Find out what happened. Please.</p>
                <p class="sig">- Noor</p>
            </div>
        `;
    }, 1000);
};

// --- FILE EXPLORER LOGIC ---

function getNestedFolder(path) {
    const parts = path.split('/');
    let current = fileSystem;
    for (let part of parts) {
        if (current[part]) {
            current = current[part];
        } else if (current.items && current.items[part]) {
            current = current.items[part];
        } else {
            return null;
        }
    }
    return current;
}

function formatBytes(n) {
    return n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
}

function renderFolder(folderName, path) {
    const body = document.getElementById('file-explorer-body');
    if (!body) return;

    const win = document.getElementById('win-files');
    if (win) {
        setWinTitle(win, 'icon-folder', path.replace(/\//g, ' > '));
    }

    const folder = getNestedFolder(path);
    if (!folder || !folder.items) return;

    // Breadcrumbs
    const parts = path.split('/');
    const crumbs = parts.map((p, i) => {
        const partial = parts.slice(0, i + 1).join('/');
        const current = i === parts.length - 1;
        return `<span class="crumb${current ? ' current' : ''}" onclick="renderFolder('${p}', '${partial}')">${p}</span>`;
    }).join('<span class="crumb-sep">›</span>');

    // Sort folders first, then everything else by name
    const items = Object.entries(folder.items).sort((a, b) => {
        const aF = a[1].type === 'folder', bF = b[1].type === 'folder';
        if (aF !== bF) return aF ? -1 : 1;
        return a[0].localeCompare(b[0]);
    });

    let html = `<div class="explorer-bar">${crumbs}</div><div class="file-list">`;
    html += `<div class="file-head"><span>Name</span><span>Type</span><span style="text-align:right">Size</span></div>`;

    let row = 0;

    // Back button if not root
    if (path !== "Documents") {
        const parentPath = path.split('/').slice(0, -1).join('/');
        html += `
            <div class="file-item" style="--i:${row++}" onclick="renderFolder('Documents', '${parentPath}')">
                <span class="fi-name"><div class="file-icon folder" style="opacity: 0.5;"></div><span>.. (Back)</span></span>
                <span class="fi-type"></span><span class="fi-size"></span>
            </div>
        `;
    }

    for (const [key, value] of items) {
        if (value.type === 'folder') {
            const count = Object.keys(value.items).length;
            html += `
                <div class="file-item" style="--i:${row++}" onclick="renderFolder('${key}', '${path}/${key}')">
                    <span class="fi-name"><div class="file-icon folder"></div><span>${key}</span></span>
                    <span class="fi-type">Folder</span>
                    <span class="fi-size">${count} item${count === 1 ? '' : 's'}</span>
                </div>
            `;
        } else if (value.type === 'file') {
            html += `
                <div class="file-item" style="--i:${row++}" onclick="openFileByPath('${path}/${key}')">
                    <span class="fi-name"><div class="file-icon txt"></div><span>${key}</span></span>
                    <span class="fi-type">Text Document</span>
                    <span class="fi-size">${formatBytes(value.content.length)}</span>
                </div>
            `;
        } else if (value.type === 'archive') {
            html += `
                <div class="file-item" style="--i:${row++}" onclick="openArchivePrompt()">
                    <span class="fi-name"><div class="file-icon txt"></div><span>${key}</span></span>
                    <span class="fi-type">7z Archive (locked)</span>
                    <span class="fi-size">—</span>
                </div>
            `;
        }
    }
    html += `</div><div class="explorer-status">${items.length} item${items.length === 1 ? '' : 's'} &nbsp;//&nbsp; read-only evidence image</div>`;
    body.innerHTML = html;
}

function openFileByPath(path) {
    const file = getNestedFolder(path);
    if (file && file.type === 'file') {
        openFile(path.split('/').pop(), file.content, file.meta);
    }
}

function openFile(fileName, content, meta) {
    const winId = `file-${fileName.replace(/\./g, '-')}`;

    let existingWin = document.getElementById(`win-${winId}`);
    if (existingWin) {
        restoreWindow(existingWin);
        return;
    }

    const win = createWindowShell(`win-${winId}`, 580, 420, 80, 200);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(winId, 'icon-doc', `${escapeHtml(fileName)} - Notepad`);

    const lines = String(content).split('\n');
    const body = document.createElement('div');
    body.className = 'win-body flush';
    body.innerHTML = `
        <div class="notepad">
            <div class="notepad-text">${lines.map(l => `<div class="nl"><span class="ln"></span><span class="lt">${escapeHtml(l) || ' '}</span></div>`).join('')}</div>
            <div class="notepad-status">
                <span>${lines.length} line${lines.length === 1 ? '' : 's'}</span>
                <span>${String(content).length} chars</span>
                <span>UTF-8</span>
                ${meta ? `<span>Created ${escapeHtml(meta.created)}</span><span>Modified ${escapeHtml(meta.modified)}</span>` : ''}
                <span class="ro">READ-ONLY</span>
            </div>
        </div>`;

    mountWindow(win, header, body);

    logEvidence(fileName, meta
        ? `Reviewed document. Properties: created ${meta.created}, modified ${meta.modified}.`
        : "Reviewed document in files.");
}

// --- VIRTUAL MAIL CLIENT ---
const mailData = [
    {
        id: "m1",
        folder: "Inbox",
        from: "Julian Okafor-Reed",
        date: "Oct 20, 2026",
        subject: "Re: Series C diligence",
        read: false,
        content: `Miriam,\n\nThe Series C investors are getting nervous. The FDA review is a formality. Why are you stalling the safety data?\n\nDon't make me remind you what you can't afford to have discussed. We built this company together. Don't burn it down over a delayed timeline.\n\nJ.`
    },
    {
        id: "m2",
        folder: "Inbox",
        from: "Patient Portal",
        date: "Oct 23, 2026, 02:11 AM",
        subject: "Your After-Visit Summary is ready",
        read: false,
        content: `Dear Dr. Castellan,\n\nYour After-Visit Summary from your appointment with Dr. Priya Raman (Oct 22, 17:48) is now available in the portal.\n\nRevised Oct 23, 02:10 by: P. Raman\n\nAssessment: Patient presented with acute hopelessness and passive ideation. Risk assessment: ELEVATED. Patient was advised to remain under supervision and declined.\n\n(This is an automated message. Please do not reply).`
    },
    {
        id: "m3",
        folder: "Archive",
        from: "Dr. Miriam Castellan",
        date: "Mar 14, 2026",
        subject: "Letter_I_Wont_Send.docx",
        read: true,
        showInDefaultView: false, // Hidden until searched!
        content: `Priya,\n\nYou told me to write the worst thing once so I don't do it. So here it is.\n\nI am so tired of being the only one who remembers. I am tired of carrying the guilt of the divorce, the guilt of the affair, and the guilt of this company. I never even saw Lisbon like I promised Dad. Sometimes I think everyone would be better off if I just stopped existing.\n\nBut I'm not going to do it. I'm going to fight. I'm going to Lisbon. And I'm going to remember the night I decided to live.\n\n…and then I called Priya, as promised.`
    },
    {
        id: "m4",
        folder: "Archive",
        from: "Dr. Priya Raman",
        date: "Mar 14, 2026",
        subject: "Re: Letter_I_Wont_Send.docx",
        read: true,
        showInDefaultView: false, // Hidden until searched!
        content: `Miriam,\n\nI read it. I hear you. Please keep this between us. I'll keep a copy in your file at the clinic, safe and locked. We can talk about this at our next session.\n\nYou did the right thing by calling me. Keep fighting.\n\n- P`
    },
    {
        id: "m5",
        folder: "Inbox",
        from: "Lena Brandt",
        date: "Oct 21, 2026",
        subject: "FW: Site 14 – call me",
        read: false,
        content: `Found this in Julian's outbox. Thought you should see it. -L\n\n---- Forwarded ----\nFrom: Julian Okafor-Reed\nTo: P. Raman\nDate: Aug 20, 2026\n\nThe $1.2M is wired. Subject 0417 stays "Unrelated." Call me.`
    }
];

// --- PHOTOS, TRASH, AND DISK DATA ---
const photoData = [
    { id: "p1", name: "Beach_Trip.jpg", type: "normal", src: "p1.jpeg" },
    { id: "p2", name: "Team_Retreat.jpg", type: "normal", src: "p2.jpeg" },
    { id: "p3", name: "LakeCabin_0816.jpg", type: "lake", src: "p3.jpeg" },
    { id: "p4", name: "Lisbon_View.jpg", type: "normal", src: "p4.jpeg" },
    { id: "p5", name: "Office_Party.jpg", type: "normal", src: "p5.jpeg" },
    { id: "p6", name: "Screenshot_1.png", type: "normal", src: "p6.jpeg" }
];

const trashData = [
    { name: "FDA_Draft_v3.pdf", date: "Oct 22, 2026, 23:58", size: "2.4 MB" },
    { name: "Okoro_Retainer_Agreement.pdf", date: "Oct 22, 2026, 23:58", size: "1.1 MB" },
    { name: "Whistleblower_Timeline.docx", date: "Oct 22, 2026, 23:58", size: "45 KB" }
];

const diskData = [
    { name: "System32", size: 12, unit: "GB", suspicious: false },
    { name: "Halcyon_Projects", size: 8, unit: "GB", suspicious: false },
    { name: "ThumbsCache_old.db", size: 3800, unit: "MB", suspicious: true }, // 3.8 GB
    { name: "Photos", size: 4, unit: "GB", suspicious: false }
];

const systemLogs = [
    { time: "19:40:12", event: "Motion Detected", detail: "Front Porch Camera" },
    { time: "20:22:05", event: "Motion Detected", detail: "Front Porch Camera" },
    { time: "21:09:33", event: "Motion Detected", detail: "Front Porch Camera" },
    { time: "21:11:02", event: "Interior Unlock", detail: "Front Door (Thumb-turn)" },
    { time: "21:52:18", event: "Device Activity", detail: "SMS sent from primary device" },
    { time: "22:12:00", event: "Smartwatch Data", detail: "Movement stopped. No activity detected.", alert: true },
    { time: "00:14:22", event: "Smartwatch Data", detail: "Heart rate lost. No pulse detected.", alert: true },
    { time: "00:31:00", event: "USB Port", detail: "Volume 'SITE14_EXPORT' ejected" },
    { time: "00:33:10", event: "Interior Unlock", detail: "Front Door (Thumb-turn)", alert: true },
    { time: "00:34:05", event: "Motion Detected", detail: "Front Porch Camera" }
];

const caseLineData = {
    noor: {
        name: "Noor Castellan",
        initials: "NC",
        baseMessage: "I hired you to find the truth. What have you got so far?",
        responses: {
            "Julian_tonight.m4a": "...Four people. I'm one of them. Give me a minute. I'll email you. I owe you the truth.",
            "Evidence": "You're the investigator. Tell me something I don't know.",
            "Default": "Please, just find out what happened to her."
        },
        unlocks: {
            "Julian_tonight.m4a": () => unlockNoorEmail()
        }
    },
    julian: {
        name: "Julian Okafor-Reed",
        initials: "JO",
        baseMessage: "I'm busy. What do you want?",
        responses: {
            "Julian_tonight.m4a": "You're recording me now? That's illegal. I was there at 19:40, but I left before 21:00. She was alive when I left.",
            "USB_Device_History.log": "What is this, a joke? That drive isn't mine. And I was at the office at midnight.",
            "Default": "I have nothing to say to you. Talk to my lawyer."
        }
    },
    lena: {
        name: "Lena Brandt",
        initials: "LB",
        baseMessage: "I'm so sorry about Miriam. It's been awful.",
        responses: {
            "Courier_Backup.cbak": "Where did you get that? ...Okay. Yes, I spoke to her at 20:03 and 21:52. I was scared of Julian. I lied because I thought he did it. I pulled Julian's badge export from the Halcyon portal. It's in Documents/Legal.",
            "Default": "I don't know anything else. Please leave me alone."
        },
        unlocks: {
            "Courier_Backup.cbak": () => unlockBadgeExport()
        }
    },
    priya: {
        name: "Dr. Priya Raman",
        initials: "PR",
        baseMessage: "Hello. Have you found anything? I'm still in shock.",
        responses: {
            "USB_Device_History.log": "That drive is from June. I gave it to her to review trial data months ago. You're grasping at straws.",
            "Last_Words.txt": "Oh, Miriam... She sent me that letter in March. She was in a dark place, but she fought through it. I never thought she'd use those words to say goodbye.",
            "Default": "I'm praying for Noor. This is just terrible."
        }
    }
};

let currentCaseLineContact = 'noor';

// --- CASELINE UNLOCK TRIGGERS ---

function unlockBadgeExport(quiet) {
    const already = unlockFlags.badge;
    unlockFlags.badge = true;
    fileSystem.Documents.items.Legal.items["Halcyon_Badge_Export_Oct22.csv"] = {
        type: "file",
        content: `employee,door,event,timestamp\nJ. Okafor-Reed,HQ Main Entrance,IN,2026-10-22 21:05:41\nJ. Okafor-Reed,IT Console,REMOTE_WIPE_ISSUED,2026-10-23 01:12:17\nJ. Okafor-Reed,HQ Main Entrance,OUT,2026-10-23 01:20:08`
    };
    if (!quiet && !already) {
        showToast("SYSTEM: New file in Documents/Legal.");
        saveGame();
    }
}

function unlockNoorEmail(quiet) {
    const already = unlockFlags.noor;
    unlockFlags.noor = true;
    if (!mailData.some(e => e.id === "m6")) {
        mailData.push({
            id: "m6",
            folder: "Inbox",
            from: "Noor Castellan",
            date: "Oct 24, 2026",
            subject: "I need to tell you something",
            read: false,
            content: `I should have said this at the start.\n\nAt 14:07 Thursday I texted Dr. Raman: "Mom's meeting the FDA tomorrow. Can you check on her tonight? Don't tell her I asked."\n\nI thought I was protecting her. I didn't know.\n\n- N`
        });
    }
    if (!quiet && !already) {
        showToast("SYSTEM: New email from Noor.");
        renderMailList();
        saveGame();
    }
}

// --- MAIL CLIENT LOGIC ---

let currentMailFolder = 'Inbox';
let currentSearchQuery = '';
let selectedMailId = null;

function mailInitials(name) {
    const words = name.split(/\s+/).filter(w => !/\.$/.test(w));
    const letters = words.slice(0, 2).map(w => w[0]);
    return (letters.join('') || name[0] || '?').toUpperCase();
}

function mailHue(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return 190 + (h % 70);
}

function filterMail(folder) {
    currentMailFolder = folder;
    currentSearchQuery = '';
    const searchInput = document.querySelector('.mail-search');
    if (searchInput) searchInput.value = '';

    document.querySelectorAll('.mail-folder').forEach(el => {
        el.classList.toggle('active', el.dataset.folder === folder);
    });

    renderMailList();
}

function searchMail(query) {
    currentSearchQuery = query.toLowerCase();
    renderMailList();
}

function renderMailList() {
    const container = document.getElementById('mail-list-container');
    if (!container) return;

    const badge = document.getElementById('mail-badge-inbox');
    if (badge) {
        const unread = mailData.filter(e => e.folder === 'Inbox' && !e.read && e.showInDefaultView !== false).length;
        badge.textContent = unread;
        badge.classList.toggle('show', unread > 0);
    }

    let emails = mailData;

    if (currentSearchQuery.length > 0) {
        emails = emails.filter(e =>
            e.subject.toLowerCase().includes(currentSearchQuery) ||
            e.content.toLowerCase().includes(currentSearchQuery) ||
            e.from.toLowerCase().includes(currentSearchQuery)
        );
    } else {
        emails = emails.filter(e => e.folder === currentMailFolder && e.showInDefaultView !== false);
    }

    if (emails.length === 0) {
        const hint = (currentMailFolder === 'Archive' && !currentSearchQuery)
            ? 'Archive index not loaded. Use search to query archived mail.'
            : 'No messages found.';
        container.innerHTML = `<div style="padding:28px 20px; text-align:center; color:var(--text-dim); font-size:12px;">${hint}</div>`;
        return;
    }

    container.innerHTML = emails.map((email, i) => {
        const shortDate = email.date.replace(/, \d{2}:\d{2} [AP]M$/, '');
        const preview = escapeHtml(email.content.replace(/\s+/g, ' ').slice(0, 80));
        return `
        <div class="mail-item ${email.read ? '' : 'unread'} ${email.id === selectedMailId ? 'selected' : ''}" style="animation-delay:${i * 40}ms" onclick="readEmail('${email.id}')">
            <div class="mail-avatar" style="--av-h:${mailHue(email.from)}">${mailInitials(email.from)}</div>
            <div class="mail-item-body">
                <div class="mail-item-header">
                    <span class="mail-item-from">${email.from}</span>
                    <span class="mail-item-date">${shortDate}</span>
                </div>
                <div class="mail-item-subject">${email.subject}</div>
                <div class="mail-item-preview">${preview}</div>
            </div>
        </div>`;
    }).join('');
}

function mailBackBtnHTML() {
    return '<button class="mail-back" type="button" onclick="mailBack()" aria-label="Back to inbox"><span aria-hidden="true">‹</span> Inbox</button>';
}

function mailEmptyReaderHTML() {
    return `${mailBackBtnHTML()}<div class="mail-reader-empty icon-mail"><div class="empty-ico"></div><span>Select a message to read.</span></div>`;
}

function mailBack() {
    selectedMailId = null;
    const layout = document.querySelector('.mail-layout');
    if (layout) layout.classList.remove('reading');
    const reader = document.getElementById('mail-reader-container');
    if (reader) reader.innerHTML = mailEmptyReaderHTML();
    renderMailList();
}

function readEmail(id) {
    const email = mailData.find(e => e.id === id);
    if (!email) return;

    email.read = true;
    selectedMailId = id;
    const mailLayout = document.querySelector('.mail-layout');
    if (mailLayout) mailLayout.classList.add('reading');
    renderMailList();

    logEvidence(email.subject, `Read email from ${email.from}`);
    saveGame();

    const reader = document.getElementById('mail-reader-container');
    reader.innerHTML = `
        ${mailBackBtnHTML()}
        <div class="mail-reader-content">
            <div class="mail-reader-header">
                <div class="mail-reader-subject">${email.subject}</div>
                <div class="mail-reader-from">
                    <div class="mail-avatar lg" style="--av-h:${mailHue(email.from)}">${mailInitials(email.from)}</div>
                    <div class="mail-reader-meta">
                        <span><strong>From:</strong> ${email.from}</span>
                        <span><strong>Date:</strong> ${email.date}</span>
                    </div>
                </div>
            </div>
            <div class="mail-reader-body">${email.content}</div>
        </div>
    `;
}

// --- PHOTO VIEWER & EXIF LOGIC ---

function seededRand(seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    h = h >>> 0;
    return () => {
        h = (h + 0x6D2B79F5) >>> 0;
        let t = Math.imul(h ^ (h >>> 15), 1 | h);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hexDumpHTML(photo, rows) {
    const rnd = seededRand(photo.id + photo.name);
    const isPng = /\.png$/i.test(photo.name);
    const header = isPng
        ? [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52]
        : [0xFF, 0xD8, 0xFF, 0xE1, 0x1A, 0x2C, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4D, 0x4D, 0x00, 0x2A];
    const bytes = header.slice();
    while (bytes.length < rows * 8) bytes.push(Math.floor(rnd() * 256));

    let out = '';
    for (let r = 0; r < rows; r++) {
        const chunk = bytes.slice(r * 8, r * 8 + 8);
        const off = (r * 8).toString(16).padStart(4, '0').toUpperCase();
        const hex = chunk.map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
        const asc = chunk.map(b => (b >= 32 && b < 127) ? escapeHtml(String.fromCharCode(b)) : '.').join('');
        out += `<div><span class="hx-off">${off}</span>  ${hex}  <span class="hx-asc">${asc}</span></div>`;
    }
    return out + out; // duplicated for a seamless CSS scroll loop
}

function exifPanelHTML(photo) {
    const rnd = seededRand(photo.name + photo.id);
    const isPng = /\.png$/i.test(photo.name);
    const size = (1.2 + rnd() * 3.1).toFixed(2);
    let sha = '';
    for (let i = 0; i < 16; i++) sha += Math.floor(rnd() * 16).toString(16);

    return `
        <div class="exif-bar"><span>EXIF-READER v2.4 // ${escapeHtml(photo.name)}</span><span class="live">● LIVE</span></div>
        <div class="exif-cols">
            <div class="exif-data">
                <div class="exif-row"><span class="k">Filename:</span><span class="v">${photo.name}</span></div>
                <div class="exif-row"><span class="k">Dimensions:</span><span class="v">1920x1080</span></div>
                <div class="exif-row"><span class="k">Date Taken:</span><span class="v">Aug 16, 2026</span></div>
                ${photo.type === 'lake' ? '<div class="exif-row exif-hit"><span class="k">EXIF Comment:</span><span class="v">R-4429-K</span></div>' : ''}
                <div class="exif-sep"></div>
                <div class="exif-row"><span class="k">Container:</span><span class="v">${isPng ? 'PNG (tEXt)' : 'JPEG (JFIF 1.01)'}</span></div>
                <div class="exif-row"><span class="k">File Size:</span><span class="v">${size} MB</span></div>
                <div class="exif-row"><span class="k">Color Space:</span><span class="v">sRGB</span></div>
                <div class="exif-row"><span class="k">Bit Depth:</span><span class="v">8</span></div>
                <div class="exif-row"><span class="k">Byte Order:</span><span class="v">${isPng ? 'n/a' : 'Big-endian (MM)'}</span></div>
                <div class="exif-row"><span class="k">Hash (trunc):</span><span class="v">${sha}…</span></div>
                <div class="exif-prompt">&gt; segment parse complete</div>
            </div>
            <div class="exif-hex"><div class="hex-scroll">${hexDumpHTML(photo, 36)}</div></div>
        </div>
    `;
}

function openPhoto(id) {
    const photo = photoData.find(p => p.id === id);
    if (!photo) return;

    const winId = `photo-${photo.id}`;
    let existingWin = document.getElementById(`win-${winId}`);
    if (existingWin) {
        restoreWindow(existingWin);
        return;
    }

    const win = createWindowShell(`win-${winId}`, 560, 520, 80, 250);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(winId, 'icon-photo', photo.name, { min: false, max: false });

    const body = document.createElement('div');
    body.className = 'win-body flush';

    body.innerHTML = `
        <div class="photo-viewer">
            <div class="photo-viewer-img" data-id="${photo.id}" style="position: relative; display: flex; justify-content: center; align-items: center; background: #000; overflow: hidden;">
                <img src="${photo.src}" alt="${photo.name}" style="max-width: 100%; max-height: 100%; object-fit: contain; position: relative; z-index: 2;" onerror="this.style.display='none'; this.parentElement.style.background='linear-gradient(to bottom, #1e3a8a 50%, #065f46 50%)';">
            </div>
            <div class="exif-panel" id="exif-${photo.id}">
                ${exifPanelHTML(photo)}
            </div>
            <div class="photo-viewer-toolbar">
                <span class="pv-meta">1920 × 1080</span>
                <button class="properties-btn" onclick="document.getElementById('exif-${photo.id}').classList.toggle('visible')">
                    Properties
                </button>
            </div>
        </div>
    `;

    mountWindow(win, header, body);

    logEvidence(photo.name, photo.type === 'lake'
        ? 'Viewed photo; EXIF comment present.'
        : 'Viewed photo.');
}

// --- EVIDENCE LOG & NOTEBOOK ---
const evidenceLog = [];

function logEvidence(fileName, description) {
    if (evidenceLog.some(e => e.fileName === fileName)) return;

    const time = formatGameClock().timeStr;

    evidenceLog.push({ fileName, description, time, fresh: true });

    updateNotebookUI();

    saveGame();
}

function updateNotebookUI() {
    const body = document.getElementById('notebook-body');
    if (!body) return;

    if (evidenceLog.length === 0) {
        body.innerHTML = `<p class="empty-note">No evidence logged yet. Open files, read emails, and view photos to log evidence.</p>`;
        return;
    }

    body.innerHTML = `
        <div class="notebook-head"><span>EVIDENCE LOG</span><span>${evidenceLog.length} ENTR${evidenceLog.length === 1 ? 'Y' : 'IES'}</span></div>
        <div class="notebook-list">
        ${evidenceLog.map(e => `
            <div class="notebook-item${e.fresh ? ' fresh' : ''}">
                <div class="notebook-date">${e.time} // ${escapeHtml(e.fileName)}</div>
                <div>${escapeHtml(e.description)}</div>
            </div>
        `).join('')}
    </div>`;
    evidenceLog.forEach(e => { e.fresh = false; });
}

// --- STICKY NOTES ---
let stickyCount = 0;
let stickySerial = 0;
let stickyZ = 1;
const MAX_STICKIES = 5;

function spawnStickyNote() {
    if (stickyCount >= MAX_STICKIES) {
        console.warn("Maximum sticky notes reached.");
        showToast(`SYSTEM: Maximum of ${MAX_STICKIES} notes reached.`);
        return;
    }

    stickyCount++;
    const variant = stickySerial % 3;
    const useTape = stickySerial % 2 === 0;
    stickySerial++;

    const id = `sticky-${Date.now()}`;
    const rot = (Math.random() * 5 - 2.5).toFixed(2);

    const note = document.createElement('div');
    note.className = `sticky-note variant-${variant}`;
    note.id = id;
    note.style.setProperty('--rot', `${rot}deg`);
    note.style.top = `${100 + (stickyCount * 30)}px`;
    note.style.left = `${200 + (stickyCount * 30)}px`;
    note.style.zIndex = ++stickyZ;

    note.innerHTML = `
        ${useTape ? '<i class="sticky-tape"></i>' : '<i class="sticky-pin"></i>'}
        <div class="sticky-note-header" onmousedown="makeStickyDraggable('${id}', event)">
            <span>NOTE ${stickyCount}</span>
            <span class="sticky-close" title="Discard note" onclick="closeSticky('${id}')">×</span>
        </div>
        <textarea placeholder="Type your notes here..." spellcheck="false" maxlength="120" oninput="updateCharCount(this); saveGame();"></textarea>
        <div class="sticky-char-count">0/120</div>
    `;

    getNotesHost().appendChild(note);
    saveGame();
    updateNotesButton();

    if (isMobile()) {
        openNotesOverlay();
        note.scrollIntoView({ block: 'nearest' });
    }
}

// --- MOBILE NOTES OVERLAY ---
function getNotesHost() {
    return document.getElementById(isMobile() ? 'notes-list' : 'sticky-notes-container');
}

function updateNotesButton() {
    const btn = document.getElementById('taskbar-notes');
    if (!btn) return;
    const n = document.querySelectorAll('.sticky-note:not([data-closing="true"])').length;
    btn.dataset.count = n;
}

function openNotesOverlay() {
    const overlay = document.getElementById('notes-overlay');
    const btn = document.getElementById('taskbar-notes');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    // ADD THIS LINE: Triggers the CSS slide-up animation
    overlay.classList.add('open');
    if (btn) { btn.classList.add('active'); btn.setAttribute('aria-expanded', 'true'); }
}

function closeNotesOverlay() {
    const overlay = document.getElementById('notes-overlay');
    const btn = document.getElementById('taskbar-notes');
    if (overlay) {
        // ADD THIS LINE: Triggers the CSS slide-down animation
        overlay.classList.remove('open');
        overlay.classList.add('hidden');
    }
    if (btn) { btn.classList.remove('active'); btn.setAttribute('aria-expanded', 'false'); }
}

function toggleNotesOverlay() {
    const overlay = document.getElementById('notes-overlay');
    if (overlay && overlay.classList.contains('hidden')) openNotesOverlay();
    else closeNotesOverlay();
}

// Moves notes between the desktop layer and the overlay list depending on viewport
function syncNotesLayout() {
    const desk = document.getElementById('sticky-notes-container');
    const list = document.getElementById('notes-list');
    const btn = document.getElementById('taskbar-notes');
    if (!desk || !list) return;

    const mobile = isMobile();
    const from = mobile ? desk : list;
    const to = mobile ? list : desk;
    from.querySelectorAll('.sticky-note').forEach(n => to.appendChild(n));

    if (btn) btn.classList.toggle('hidden', !mobile);
    if (!mobile) closeNotesOverlay();
    updateNotesButton();
}

let notesWired = false;
function initMobileNotes() {
    if (!notesWired) {
        notesWired = true;
        const btn = document.getElementById('taskbar-notes');
        const add = document.querySelector('#notes-overlay .notes-add');
        const close = document.querySelector('#notes-overlay .notes-close');
        if (btn) btn.addEventListener('click', toggleNotesOverlay);
        if (add) add.addEventListener('click', () => spawnStickyNote());
        if (close) close.addEventListener('click', closeNotesOverlay);
        window.addEventListener('resize', syncNotesLayout);
        window.addEventListener('orientationchange', syncNotesLayout);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNotesOverlay(); });
    }
    syncNotesLayout();
}

function closeSticky(id) {
    const note = document.getElementById(id);
    if (!note || note.dataset.closing) return;
    note.dataset.closing = 'true';
    stickyCount--;
    note.classList.add('discard');
    setTimeout(() => { note.remove(); updateNotesButton(); }, 260);
    saveGame();
}

function makeStickyDraggable(id, e) {
    if (isMobile()) return;
    if (e.target.closest('.sticky-close')) return;
    const elmnt = document.getElementById(id);
    if (!elmnt) return;
    e.preventDefault();

    elmnt.style.zIndex = ++stickyZ;
    elmnt.classList.add('lifted');

    const startX = e.clientX, startY = e.clientY;
    const startLeft = elmnt.offsetLeft, startTop = elmnt.offsetTop;
    let nx = startLeft, ny = startTop, raf = null;

    const apply = () => {
        elmnt.style.left = nx + 'px';
        elmnt.style.top = ny + 'px';
        raf = null;
    };

    const onMove = (ev) => {
        ev.preventDefault();
        nx = startLeft + (ev.clientX - startX);
        ny = startTop + (ev.clientY - startY);

        if (ny < 0) ny = 0;
        if (nx < 0) nx = 0;
        if (ny > window.innerHeight - TASKBAR_H - 40) ny = window.innerHeight - TASKBAR_H - 40;
        if (nx > window.innerWidth - 60) nx = window.innerWidth - 60;

        if (!raf) raf = requestAnimationFrame(apply);
    };

    const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (raf) { cancelAnimationFrame(raf); apply(); }
        elmnt.classList.remove('lifted');
        saveGame();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
}

// --- ENCRYPTED CONTAINER LOGIC ---

function openContainerPrompt() {
    const winId = 'container-unlock';
    let existingWin = document.getElementById(`win-${winId}`);
    if (existingWin) {
        restoreWindow(existingWin);
        return;
    }

    const win = createWindowShell(`win-${winId}`, 400, 340, 150, 300);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(winId, 'icon-tool', 'Volume Decryption', { min: false, max: false });

    const body = document.createElement('div');
    body.className = 'win-body';
    body.innerHTML = `
        <div class="password-prompt">
            <div class="lock-badge"><i class="icon-lock"></i></div>
            <h3>ENCRYPTED VOLUME</h3>
            <p>Hint: "Where I decided. Room, then night." (8 digits: room number, then MMDD)</p>
            <input type="text" class="password-input" id="container-pass" maxlength="8" placeholder="••••••••" autocomplete="off" onkeydown="if(event.key==='Enter')attemptUnlock()">
            <button class="properties-btn" onclick="attemptUnlock()">UNLOCK</button>
            <p id="pass-error" class="pass-error">ACCESS DENIED</p>
            <p id="pass-hint" style="display:none; font-size: 11px; color: var(--accent); margin-top: 15px; max-width: 250px; line-height: 1.4;"></p>
        </div>
    `;

    mountWindow(win, header, body);
    setTimeout(() => {
        const input = document.getElementById('container-pass');
        if (input) input.focus();
    }, 300);
}

let failedUnlockAttempts = 0;

function attemptUnlock() {
    const inputEl = document.getElementById('container-pass');
    const error = document.getElementById('pass-error');
    const hintEl = document.getElementById('pass-hint');
    if (!inputEl || !error || !hintEl) return;
    const input = inputEl.value;

    // The answer: Room 1207 + Sept 21 = 12070921
    if (input === "12070921") {
        closeWindow('container-unlock');
        openCassandraFolder();
        logEvidence('ThumbsCache_old.db', 'Decrypted hidden volume using Lisbon password.');
    } else {
        failedUnlockAttempts++;
        error.classList.add('show');
        inputEl.value = '';
        inputEl.classList.remove('shake');
        void inputEl.offsetWidth;
        inputEl.classList.add('shake');
        
        // GPT's Graduated Hints
        if (failedUnlockAttempts === 2) {
            hintEl.innerHTML = "Hint: These records all refer to the same trip.";
            hintEl.style.display = 'block';
        } else if (failedUnlockAttempts === 4) {
            hintEl.innerHTML = "Hint: Check what happened on the date mentioned in the chat.";
        } else if (failedUnlockAttempts === 6) {
            hintEl.innerHTML = "Hint: The folio contains the numbers you need. The calendar tells you which entry matters.";
        }

        setTimeout(() => {
            error.classList.remove('show');
            inputEl.classList.remove('shake');
        }, 2000);
    }
}

function unlockCassandraData() {
    // Until the archive password is cracked, the audit is a locked .7z
    const audit = unlockFlags.audit
        ? {
            "Serenex_AE_Audit.txt": {
                type: "file",
                content: `SERENEX ADOLESCENT TRIAL - ADVERSE EVENTS\nSite 14 (Raman Clinical Associates)\n\nSubject 0417 (Eli Navarro, 16)\nEvent: Suicide\nCoding: RECODED from "Possibly Drug-Related" to "Unrelated, Pre-existing"\nAction by: PR (Priya Raman)\nDate of Recode: Aug 14, 2026\n\nNote: $1.2M consulting fee paid to Raman Clinical Associates by Halcyon Therapeutics on Aug 20, 2026.`
            }
        }
        : { "Serenex_AE_Audit.7z": { type: "archive" } };

    fileSystem["Documents"].items["Cassandra"] = {
        type: "folder",
        items: {
            ...audit,
            "Retainer_Okoro.txt": {
                type: "file",
                content: `Whistleblower Retainer Agreement\nAttorney: Dana Okoro\nClient: Dr. Miriam Castellan\nDate: Oct 15, 2026\n\nI have retained Ms. Okoro to represent me in my disclosure of manipulated safety data in the Serenex trial.\n\nMeeting scheduled Friday, Oct 23 at 10:00 AM with federal investigators.`
            }
        }
    };
}

function openCassandraFolder() {
    unlockCassandraData();

    openWindow('files', 'Documents', 'icon-doc');
    setTimeout(() => {
        renderFolder('Cassandra', 'Documents/Cassandra');
        showToast("SYSTEM: Encrypted volume mounted.");
    }, 100);
}

// --- ARCHIVE (.7z) PASSWORD LOCK ---

function openArchivePrompt() {
    const winId = 'archive-unlock';
    const existing = document.getElementById(`win-${winId}`);
    if (existing) {
        restoreWindow(existing);
        return;
    }

    const win = createWindowShell(`win-${winId}`, 400, 300, 150, 300);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(winId, 'icon-tool', 'Archive Password', { min: false, max: false });

    const body = document.createElement('div');
    body.className = 'win-body';
    body.innerHTML = `
        <div class="password-prompt">
            <div class="lock-badge"><i class="icon-lock"></i></div>
            <h3>PASSWORD REQUIRED</h3>
            <p>Serenex_AE_Audit.7z</p>
            <p style="font-size: 11px; color: var(--text-dim); margin-bottom: 15px;">Container encrypted by: Dr. Miriam Castellan</p>
            <input type="text" class="password-input" id="archive-pass" maxlength="12" placeholder="password" style="letter-spacing: 0.1em;" autocomplete="off" onkeydown="if(event.key==='Enter')attemptArchiveUnlock()">
            <button class="properties-btn" onclick="attemptArchiveUnlock()">EXTRACT</button>
            <p id="archive-error" class="pass-error">WRONG PASSWORD</p>
        </div>
    `;

    mountWindow(win, header, body);
    setTimeout(() => {
        const input = document.getElementById('archive-pass');
        if (input) input.focus();
    }, 300);
}

function attemptArchiveUnlock() {
    const inputEl = document.getElementById('archive-pass');
    const error = document.getElementById('archive-error');
    if (!inputEl) return;

    if (inputEl.value.trim().toUpperCase() === 'R-4429-K') {
        unlockFlags.audit = true;
        closeWindow('archive-unlock');
        unlockCassandraData();
        renderFolder('Cassandra', 'Documents/Cassandra');
        showToast('SYSTEM: Archive extracted.');
        saveGame();
    } else {
        error.classList.add('show');
        inputEl.value = '';
        inputEl.classList.remove('shake');
        void inputEl.offsetWidth;
        inputEl.classList.add('shake');
        setTimeout(() => {
            error.classList.remove('show');
            inputEl.classList.remove('shake');
        }, 2000);
    }
}

// --- FINAL SUBMISSION LOGIC ---

// Evidence categories used to validate an accusation against Priya.
// Names must match the fileName strings passed to logEvidence().
const EVIDENCE_MOTIVE = [
    'Serenex_AE_Audit.txt',
    'FW: Site 14 – call me'
];
const EVIDENCE_STAGING = [
    'USB_Device_History.log',
    'Your After-Visit Summary is ready',
    'System Logs',
    'Letter_I_Wont_Send.docx'
];
const MAX_EVIDENCE = 4;

function openSubmissionForm() {
    const winId = 'submission';
    let existingWin = document.getElementById(`win-${winId}`);
    if (existingWin) {
        restoreWindow(existingWin);
        return;
    }

    const win = createWindowShell(`win-${winId}`, 520, 520, 100, 250);

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = headerHTML(winId, 'icon-doc', 'CASE CONCLUSION REPORT', { min: false, max: false, danger: true });

    const body = document.createElement('div');
    body.className = 'win-body';
    body.innerHTML = `
        <div class="submission-form">
            <div class="warn">Once submitted, this report is final and will be sent to the DA. Ensure your evidence is solid.</div>

            <label>CAUSE OF DEATH</label>
            <select id="submit-culprit">
                <option value="" disabled selected>Select your conclusion...</option>
                <option value="julian">Homicide — Julian Okafor-Reed</option>
                <option value="lena">Homicide — Lena Brandt</option>
                <option value="noor">Homicide — Noor Castellan</option>
                <option value="priya">Homicide — Dr. Priya Raman</option>
                <option value="suicide">No crime — Suicide</option>
            </select>

            <label>SELECT EVIDENCE TO PRESENT TO THE DA (MAX ${MAX_EVIDENCE})</label>
            <div class="evidence-checklist" id="submit-evidence-list">
                <!-- Populated by JS -->
            </div>

            <div class="submit-error" id="submit-error">ERROR: Please select a conclusion and evidence.</div>
            <button class="submit-btn" onclick="submitAccusation()">SUBMIT FINAL REPORT</button>
        </div>
    `;

    mountWindow(win, header, body);

    const checklist = document.getElementById('submit-evidence-list');
    if (evidenceLog.length === 0) {
        checklist.innerHTML = `<p style="font-size:12px; color:var(--text-dim); text-align:center; padding:10px;">You have not collected any evidence yet.</p>`;
    } else {
        checklist.innerHTML = evidenceLog.map(e => `
            <label class="evidence-item">
                <input type="checkbox" value="${escapeHtml(e.fileName)}" class="evidence-checkbox">
                <div class="evidence-info">
                    <span class="ev-name">${escapeHtml(e.fileName)}</span>
                    <span class="ev-desc">${escapeHtml(e.description)}</span>
                </div>
            </label>
        `).join('');

        // Live cap: refuse a fifth checkbox
        checklist.addEventListener('change', (ev) => {
            if (!ev.target.classList.contains('evidence-checkbox')) return;
            const count = checklist.querySelectorAll('.evidence-checkbox:checked').length;
            if (count > MAX_EVIDENCE) {
                ev.target.checked = false;
                showToast(`SYSTEM: Maximum of ${MAX_EVIDENCE} evidence items.`);
            }
        });
    }
}

function flashSubmitError(message) {
    const err = document.getElementById('submit-error');
    if (!err) return;
    err.textContent = message;
    err.classList.remove('show');
    void err.offsetWidth;
    err.classList.add('show');
}

function submitAccusation() {
    const culprit = document.getElementById('submit-culprit').value;

    const checkboxes = document.querySelectorAll('.evidence-checkbox:checked');
    const selectedEvidence = Array.from(checkboxes).map(cb => cb.value);

    if (!culprit || selectedEvidence.length === 0) {
        flashSubmitError('ERROR: Please select a conclusion and evidence.');
        return;
    }

    if (selectedEvidence.length > MAX_EVIDENCE) {
        flashSubmitError(`ERROR: Select a maximum of ${MAX_EVIDENCE} evidence items.`);
        return;
    }

    closeWindow('submission');

    // Dim the room for the epilogue
    const veil = document.createElement('div');
    veil.className = 'ending-veil';
    veil.style.zIndex = ++zIndexCounter;
    document.getElementById('window-container').appendChild(veil);

    const winId = 'ending';
    const win = createWindowShell(`win-${winId}`, 620, 560, 60, 250);
    win.classList.add('epilogue');

    const header = document.createElement('div');
    header.className = 'win-header';
    header.innerHTML = `<div class="win-title"><span class="t-ico icon-doc"></span><span class="win-title-text">EPILOGUE</span></div>`;

    const body = document.createElement('div');
    body.className = 'win-body';
    body.style.padding = '30px';
    body.style.overflowY = 'auto';

    let endingHTML = "";

    if (culprit === "priya") {
        // A strong case needs BOTH a motive item AND a staging item.
        const hasMotive = selectedEvidence.some(e => EVIDENCE_MOTIVE.includes(e));
        const hasStaging = selectedEvidence.some(e => EVIDENCE_STAGING.includes(e));

        if (hasMotive && hasStaging) {
            endingHTML = `
                <h2 class="good">CASE CLOSED</h2>
                <p>Dr. Priya Raman was arrested at her clinic on October 25th. The DA used the evidence you presented to tie her motive to the staging of the scene, and secured a conviction for first-degree murder and medical fraud.</p>
                <p>Julian Okafor-Reed was indicted on separate charges of obstruction and fraud. He is currently awaiting trial.</p>
                <p>Noor received your report. She didn't call. But a week later, she sent a single message: <em>"She was finally going to Lisbon. Thank you for proving she didn't choose to leave me."</em></p>
            `;
        } else if (hasMotive) {
            endingHTML = `
                <h2 class="bad">THIN PROOF</h2>
                <p>You accused Dr. Priya Raman and showed she had every reason to want Miriam silent. But nothing you presented placed her in the room or proved the scene was staged.</p>
                <p>Her lawyers called it a theory built on motive alone. She walked free, and the Serenex fraud stayed buried.</p>
                <p>Noor stopped answering your calls.</p>
            `;
        } else if (hasStaging) {
            endingHTML = `
                <h2 class="bad">THIN PROOF</h2>
                <p>You accused Dr. Priya Raman and showed the scene had been staged. But nothing you presented explained why she would do it.</p>
                <p>Without a motive, her lawyers argued coincidence and a grieving friend's access. She walked free, and the Serenex fraud stayed buried.</p>
                <p>Noor stopped answering your calls.</p>
            `;
        } else {
            endingHTML = `
                <h2 class="bad">THIN PROOF</h2>
                <p>You accused Dr. Priya Raman, but the evidence you presented proved neither motive nor staging.</p>
                <p>Her lawyers argued the evidence was circumstantial. She walked free, and the Serenex fraud was covered up.</p>
                <p>Noor stopped answering your calls.</p>
            `;
        }
    } else if (culprit === "julian") {
        endingHTML = `
            <h2 class="bad">WRONG SUSPECT</h2>
            <p>Julian Okafor-Reed was arrested. However, his badge log proved he was at Halcyon HQ when the door unlocked at 00:33. The physical evidence contradicted your timeline.</p>
            <p>He was convicted of fraud and obstruction, but the DA refused to press murder charges without a stronger link. The case went cold.</p>
            <p>Noor stopped answering your calls. She had trusted you to bring her closure, and you gave her a conspiracy theory.</p>
        `;
    } else if (culprit === "lena") {
        endingHTML = `
            <h2 class="bad">WRONG SUSPECT</h2>
            <p>Lena Brandt was brought in for questioning. She admitted giving Julian the attorney's name and lying about her calls, but she had been home all night, and her phone records proved it.</p>
            <p>Her visa was revoked anyway. The DA closed the file on the murder, and the real killer never had to explain a thing.</p>
            <p>Noor stopped answering your calls.</p>
        `;
    } else if (culprit === "noor") {
        endingHTML = `
            <h2 class="bad">WRONG SUSPECT</h2>
            <p>Noor Castellan was questioned for nine hours. Her hospital shift records cleared her, but not before the press had printed her name beside the word "suspect".</p>
            <p>She had hired you to prove her mother didn't choose to die. You turned the investigation on her.</p>
            <p>She never spoke to you again.</p>
        `;
    } else if (culprit === "suicide") {
        endingHTML = `
            <h2 class="bad">CASE CLOSED - SUICIDE</h2>
            <p>You accepted the Sheriff's report. The case was officially closed as a suicide.</p>
            <p>Julian settled the Serenex lawsuit out of court. The file was sealed. No one was held accountable.</p>
            <p>You were the last person Noor trusted. You never heard from her again.</p>
        `;
    } else {
        endingHTML = `
            <h2 class="bad">WRONG SUSPECT</h2>
            <p>Your accusation did not hold up in court. The evidence against the suspect you named was circumstantial, and their alibi held.</p>
            <p>The investigation was handed over to the state, where it stalled. The remaining evidence was eventually destroyed.</p>
            <p>The case went cold.</p>
        `;
    }

    body.innerHTML = `
        <div class="ending">
            ${endingHTML}
            <div class="reboot-container">
                <button class="submit-btn" onclick="rebootGame()" style="width: 100%; max-width: 300px; background: linear-gradient(180deg, #3b82f6, #2563eb); box-shadow: 0 4px 16px rgba(37, 99, 235, 0.35);">REBOOT INVESTIGATION</button>
            </div>
        </div>
    `;
    win.appendChild(header);
    win.appendChild(body);
    document.getElementById('window-container').appendChild(win);
    updateTaskbar();
}

// --- CASELINE LOGIC ---

function initCaseLine() {
    renderCaseLineContacts();
    loadCaseLineChat(currentCaseLineContact);
}

function renderCaseLineContacts() {
    const sidebar = document.getElementById('cl-sidebar');
    if (!sidebar) return;

    sidebar.innerHTML = Object.keys(caseLineData).map(key => {
        const c = caseLineData[key];
        return `
            <div class="cl-contact ${key === currentCaseLineContact ? 'active' : ''}" onclick="selectContact('${key}')">
                <div class="cl-avatar">${c.initials}</div>
                <div style="font-size: 13px; font-weight: 500;">${c.name}</div>
            </div>
        `;
    }).join('');
}

function selectContact(key) {
    currentCaseLineContact = key;
    renderCaseLineContacts();
    loadCaseLineChat(key);
}

function loadCaseLineChat(contactId) {
    const messagesContainer = document.getElementById('cl-messages');
    const select = document.getElementById('cl-evidence-select');
    if (!messagesContainer || !select) return;

    const contact = caseLineData[contactId];

    let html = `<div class="cl-msg received">${contact.baseMessage}</div>`;

    if (!contact.history) contact.history = [];

    contact.history.forEach(msg => {
        html += `<div class="cl-msg sent">${escapeHtml(msg)}</div>`;
        if (contact.historyResponses && contact.historyResponses[msg]) {
            html += `<div class="cl-msg received">${escapeHtml(contact.historyResponses[msg])}</div>`;
        }
    });

    messagesContainer.innerHTML = html;
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    let options = `<option value="" disabled selected>Present Evidence...</option>`;

    evidenceLog.forEach(e => {
        if (contact.responses && contact.responses[e.fileName]) {
            options += `<option value="${escapeHtml(e.fileName)}">${escapeHtml(e.fileName)}</option>`;
        }
    });

    options += `<option value="Default">Ask a general question</option>`;
    select.innerHTML = options;
}

function sendCaseLineMessage() {
    const select = document.getElementById('cl-evidence-select');
    const evidenceName = select.value;
    if (!evidenceName) return;

    const contact = caseLineData[currentCaseLineContact];

    if (!contact.history) contact.history = [];
    if (!contact.historyResponses) contact.historyResponses = {};

    const msgText = evidenceName === "Default"
        ? "Tell me what you know."
        : `I have evidence. I'm looking at ${evidenceName} right now.`;

    const responseText = contact.responses[evidenceName] || contact.responses["Default"];

    // Fire any progression trigger tied to this piece of evidence
    if (contact.unlocks && contact.unlocks[evidenceName]) {
        contact.unlocks[evidenceName]();
    }

    contact.history.push(msgText);
    contact.historyResponses[msgText] = responseText;

    loadCaseLineChat(currentCaseLineContact);

    select.value = "";

    saveGame();
}

function rebootGame() {
    isRebooting = true;
    localStorage.removeItem('unsent_save_data');
    window.location.reload();
}

// --- EXIT TO ARCADE HUB ---
function exitToHub() {
    saveGame();
    window.location.href = '../index.html';
}

function updateCharCount(textarea) {
    const counter = textarea.parentElement.querySelector('.sticky-char-count');
    if (counter) {
        // This reads the maxlength directly from the HTML tag (120)
        counter.textContent = `${textarea.value.length}/${textarea.maxLength}`;
    }
}