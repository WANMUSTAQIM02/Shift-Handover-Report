document.addEventListener('contextmenu', function(e) { e.preventDefault(); });
document.addEventListener('keydown', function(e) {
    if (e.key === 'F12' || e.keyCode === 123) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'c')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j')) e.preventDefault();
    if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) e.preventDefault();
});

// Runs inside ManageEngine (not on this page) when the "ME → HANDOVER" bookmark is clicked.
// Keep it self-contained: the app turns this function's source into the bookmark.
// Read-only: pulls the last 7 days of requests with the user's own ME login and hands them to the app.
function meBookmarklet(appUrl) {
    const onMe = /^https?:$/.test(location.protocol)
        && (/(^|;\s*)sdpcsrfcookie=/.test(document.cookie) || /\.do$/i.test(location.pathname));
    if (!onMe || location.href.indexOf(appUrl) === 0) {
        alert('Open ManageEngine and log in first, then click this bookmark there.');
        return;
    }
    const win = window.open(appUrl + '?from=me&t=' + Date.now(), 'shift-handover');
    if (!win) {
        alert('The browser blocked the popup. Allow popups for this ManageEngine site, then click the bookmark again.');
        return;
    }
    const appOrigin = new URL(appUrl).origin;
    let payload = null, appReady = false;
    const send = () => {
        if (!payload || !appReady) return;
        win.postMessage(payload, appOrigin);
        window.removeEventListener('message', onMessage);
    };
    const onMessage = (e) => {
        if (e.source === win && e.data && e.data.type === 'handover-ready') { appReady = true; send(); }
    };
    window.addEventListener('message', onMessage);

    const from = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const csrf = (document.cookie.match(/(?:^|;\s*)sdpcsrfcookie=([^;]+)/) || [])[1];
    const headers = { 'Accept': 'application/vnd.manageengine.sdp.v3+json' };
    if (csrf) headers['X-ZCSRF-TOKEN'] = 'sdpcsrfparam=' + csrf;
    (async () => {
        try {
            const tickets = [];
            let start = 1, more = true;
            for (let page = 0; more && page < 20; page++) {
                const input = { list_info: { row_count: 100, start_index: start, sort_field: 'created_time', sort_order: 'asc',
                    search_criteria: [{ field: 'created_time', condition: 'greater than', value: String(from) }] } };
                const r = await fetch('/api/v3/requests?input_data=' + encodeURIComponent(JSON.stringify(input)), { headers, credentials: 'same-origin' });
                const body = await r.json().catch(() => null);
                if (!r.ok || !body || !body.requests) throw new Error(r.status === 401 || r.status === 403 ? 'Not logged in to ManageEngine' : 'ManageEngine answered HTTP ' + r.status);
                body.requests.forEach(q => tickets.push({
                    id: q.id, subject: q.subject || '', status: (q.status && q.status.name) || '',
                    created: Number(q.created_time && q.created_time.value)
                }));
                more = !!(body.list_info && body.list_info.has_more_rows);
                start += 100;
            }
            payload = { type: 'me-tickets', from, fetchedAt: Date.now(), tickets };
        } catch (err) {
            payload = { type: 'me-error', message: String((err && err.message) || err) };
        }
        send();
    })();
}

document.addEventListener("DOMContentLoaded", () => {
    // Vanilla-Tilt KEMBALI MENGGANAS! (Efek terapung 3D)
    VanillaTilt.init(document.querySelector(".nexus-card"), {
        max: 4,
        speed: 400,
        glare: true,
        "max-glare": 0.1,
        perspective: 1500
    });

    const form = document.getElementById('reportForm');
    const eng1Select = document.getElementById('eng1');
    const eng2Select = document.getElementById('eng2');
    const nextEng1Select = document.getElementById('nextEng1');
    const nextEng2Select = document.getElementById('nextEng2');
    const copyBtn = document.getElementById('copyBtn');
    const outputText = document.getElementById('outputText');
    const alertBox = document.getElementById('alertBox');
    const fileInput = document.getElementById('excelFile');
    const fileNameDisplay = document.getElementById('fileNameDisplay');
    const generateBtn = document.getElementById('generateBtn');
    const configCol = document.getElementById('configColumn');
    const terminalCol = document.getElementById('terminalColumn');
    const backBtn = document.getElementById('backBtn');
    const reportDateInput = document.getElementById('reportDate');
    const shiftSelect = document.getElementById('shiftSelect');

    // ---- Auto-fill: date, shift and engineers ----
    const LAST_REPORT_KEY = 'shiftHandover.lastReport';
    const SHIFT_GRACE_HOURS = 2; // a shift stays the one to report for 2 hours after it ends

    // The shift that is ending now, or ended within the last SHIFT_GRACE_HOURS
    function shiftToReport(now) {
        const t = now.subtract(SHIFT_GRACE_HOURS, 'hour');
        if (t.hour() >= 7 && t.hour() < 19) return { date: t.format('YYYY-MM-DD'), shift: 'AM' };
        // Night shift: the hours after midnight belong to the previous day's PM shift
        return { date: (t.hour() < 7 ? t.subtract(1, 'day') : t).format('YYYY-MM-DD'), shift: 'PM' };
    }

    function shiftAfter({ date, shift }) {
        return shift === 'AM'
            ? { date, shift: 'PM' }
            : { date: dayjs(date).add(1, 'day').format('YYYY-MM-DD'), shift: 'AM' };
    }

    const sameShift = (a, b) => a.date === b.date && a.shift === b.shift;

    function loadLastReport() {
        try { return JSON.parse(localStorage.getItem(LAST_REPORT_KEY)); } catch (err) { return null; }
    }

    function saveLastReport(report) {
        try { localStorage.setItem(LAST_REPORT_KEY, JSON.stringify(report)); } catch (err) {}
    }

    // Engineers to pre-select for a shift, based on the last report made in this browser
    function engineersFor(target) {
        const last = loadLastReport();
        if (!last) return {};
        // Same shift again (e.g. page reloaded): keep all four names
        if (sameShift(last, target)) return { eng1: last.eng1, eng2: last.eng2, nextEng1: last.nextEng1, nextEng2: last.nextEng2 };
        // The shift right after the last report: that report's next-shift pair is on duty now
        if (sameShift(shiftAfter(last), target)) return { eng1: last.nextEng1, eng2: last.nextEng2 };
        return {};
    }

    const autoShift = shiftToReport(dayjs());
    reportDateInput.value = autoShift.date;
    shiftSelect.value = autoShift.shift;

    reportDateInput.addEventListener('click', function() {
        try { this.showPicker(); } catch (err) {}
    });

    // 3D Mouse Cursor
    const cursorDot = document.querySelector('.cursor-dot');
    const cursorRing = document.querySelector('.cursor-ring');
    gsap.set(cursorDot, { xPercent: -50, yPercent: -50 });
    gsap.set(cursorRing, { xPercent: -50, yPercent: -50 });

    window.addEventListener('mousemove', (e) => {
        gsap.to(cursorDot, { x: e.clientX, y: e.clientY, duration: 0 });
        gsap.to(cursorRing, { x: e.clientX, y: e.clientY, duration: 0.15, ease: "power2.out" });
    });

    const bindCursorHover = () => {
        const interactiveElements = document.querySelectorAll('button, a, input, select, .holo-dropzone, .choices__inner, .choices__item');
        interactiveElements.forEach(el => {
            el.addEventListener('mouseenter', () => cursorRing.classList.add('hovered'));
            el.addEventListener('mouseleave', () => cursorRing.classList.remove('hovered'));
        });
    };
    bindCursorHover();

    // ---- Tickets straight from ManageEngine (sent by the "ME → HANDOVER" bookmark) ----
    let meData = null; // { from, fetchedAt, rows } once tickets arrive from ME

    // An ME ticket as the same row an Excel export gives, so the counting stays identical
    const meTicketToRow = t => ({
        'Request ID': String(t.id),
        'Subject': String(t.subject || ''),
        'Request Status': String(t.status || ''),
        'Created Time': dayjs(Number(t.created)).format('MMM D, YYYY hh:mm A')
    });

    // An Excel file, when chosen, wins over ME data
    const showSource = () => {
        if (fileInput.files.length > 0) {
            fileNameDisplay.innerHTML = `<span class="text-white">SOURCE:</span> ${fileInput.files[0].name}`;
        } else if (meData) {
            fileNameDisplay.innerHTML = `<span class="text-white">SOURCE:</span> ManageEngine · ${meData.rows.length} tickets · pulled ${dayjs(meData.fetchedAt).format('DD/MM HH:mm')}`;
        } else {
            fileNameDisplay.innerHTML = 'Awaiting data injection...';
        }
    };
    fileInput.addEventListener('change', showSource);

    const cleanText = s => String(s).replace(/[<>&"]/g, '');

    // Accept a { type: 'me-tickets' | 'me-error', ... } payload from the bookmark or the desktop helper
    function receiveMePayload(payload, announce) {
        if (payload && payload.type === 'me-error') {
            showSource();
            showAlert(`ME ERROR: ${cleanText(payload.message)}`, 'danger');
            return false;
        }
        if (!payload || payload.type !== 'me-tickets' || !Array.isArray(payload.tickets)) return false;
        meData = { from: Number(payload.from), fetchedAt: Number(payload.fetchedAt), rows: payload.tickets.map(meTicketToRow) };
        showSource();
        if (announce) showAlert(`ME LINKED: ${meData.rows.length} tickets loaded.`, 'success');
        return true;
    }

    // Desktop helper (helper/start.ps1) on this PC pulls tickets with the user's ME auth token.
    // It serves this page itself, or the web app reaches it once this browser is linked
    // by opening the app with ?helper=<port> (the desktop shortcut does this); ?helper=off unlinks.
    const HELPER_PORT_KEY = 'shiftHandover.helperPort';
    const pageParams = new URLSearchParams(location.search);
    if (pageParams.has('helper')) {
        const value = pageParams.get('helper');
        try {
            if (/^\d{2,5}$/.test(value)) localStorage.setItem(HELPER_PORT_KEY, value);
            else localStorage.removeItem(HELPER_PORT_KEY);
        } catch (err) {}
        pageParams.delete('helper');
        history.replaceState(null, '', location.pathname + (pageParams.toString() ? `?${pageParams}` : ''));
    }
    let linkedPort = null;
    try { linkedPort = localStorage.getItem(HELPER_PORT_KEY); } catch (err) {}
    const helperBase = ['127.0.0.1', 'localhost'].includes(location.hostname) ? ''
        : (linkedPort ? `http://127.0.0.1:${linkedPort}/` : null);

    let helperOnline = false;
    async function loadFromHelper(announce) {
        try {
            const r = await fetch(helperBase + 'me/tickets', { cache: 'no-store' });
            if (r.status === 404) return false; // a plain local web server, not the helper
            return receiveMePayload(await r.json(), announce);
        } catch (err) {
            showAlert('ME HELPER NOT RESPONDING: open Shift Handover from the desktop shortcut again.', 'danger');
            return false;
        }
    }
    if (helperBase !== null && !location.search.includes('from=me')) {
        fileNameDisplay.textContent = 'Linking to ManageEngine...';
        loadFromHelper(true).then(ok => { helperOnline = ok; showSource(); });
    }

    // Opened by the bookmark: keep asking ME for the tickets until they arrive
    if (new URLSearchParams(location.search).get('from') === 'me') {
        history.replaceState(null, '', location.pathname); // a refresh should not wait for ME again
        if (!window.opener) {
            showAlert('ME LINK LOST: click the ME bookmark again.', 'danger');
        } else {
            fileNameDisplay.textContent = 'Linking to ManageEngine...';
            const ping = setInterval(() => window.opener && window.opener.postMessage({ type: 'handover-ready' }, '*'), 400);
            const giveUp = setTimeout(() => {
                clearInterval(ping);
                if (!meData) { showSource(); showAlert('ME LINK TIMEOUT: click the ME bookmark again.', 'danger'); }
            }, 60000);
            window.addEventListener('message', (e) => {
                if (e.source !== window.opener || !e.data || !['me-tickets', 'me-error'].includes(e.data.type)) return;
                clearInterval(ping); clearTimeout(giveUp);
                receiveMePayload(e.data, true);
            });
        }
    }

    // Install link for the "ME → HANDOVER" bookmark, pointing back to this page
    const meLink = document.getElementById('meBookmarklet');
    const bookmarkletCode = 'javascript:' + encodeURIComponent(`(${meBookmarklet.toString()})(${JSON.stringify(location.origin + location.pathname)});`);
    meLink.href = bookmarkletCode;
    meLink.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById('meDragHint').classList.remove('d-none');
    });
    document.getElementById('copyBookmarkletBtn').addEventListener('click', function () {
        navigator.clipboard.writeText(bookmarkletCode).then(() => {
            this.innerHTML = '<i class="fa-solid fa-check me-2"></i> COPIED';
        });
    });

    fetch('engineers.json')
        .then(response => response.json())
        .then(data => {
            data.forEach(engineer => {
                eng1Select.add(new Option(engineer, engineer));
                eng2Select.add(new Option(engineer, engineer));
                nextEng1Select.add(new Option(engineer, engineer));
                nextEng2Select.add(new Option(engineer, engineer));
            });

            // Pre-select engineers before Choices builds the dropdowns, so the dropdowns show them
            const preset = engineersFor(autoShift);
            [[eng1Select, preset.eng1], [eng2Select, preset.eng2], [nextEng1Select, preset.nextEng1], [nextEng2Select, preset.nextEng2]]
                .forEach(([select, name]) => { if (name && data.includes(name)) select.value = name; });

            // Atas buka bawah, bawah buka atas (Tiada yang terpotong)
            const selects = [document.getElementById('shiftSelect'), eng1Select, eng2Select, nextEng1Select, nextEng2Select];
            selects.forEach((select, index) => {
                new Choices(select, { 
                    searchEnabled: false, itemSelectText: '', shouldSort: false, 
                    position: index >= 3 ? 'top' : 'bottom', shouldSortItems: false 
                });
            });

            document.querySelectorAll('.choices__inner, .choices__item').forEach(dd => {
                dd.addEventListener('mouseenter', () => cursorRing.classList.add('hovered'));
                dd.addEventListener('mouseleave', () => cursorRing.classList.remove('hovered'));
            });
        })
        .catch(err => showAlert('CRITICAL: engineers.json missing.', 'danger'));

    function showAlert(message, type) {
        alertBox.className = `holo-alert alert-${type} z-3 pop-out-max`;
        alertBox.innerHTML = `<i class="fa-solid fa-triangle-exclamation me-2 fa-fade"></i> ${message}`;
        alertBox.classList.remove('d-none');
        
        // Animasi alert melompat dari z-axis
        gsap.fromTo(alertBox, { opacity: 0, z: -100, y: -20 }, { opacity: 1, z: 60, y: 0, duration: 0.4, ease: "back.out(1.5)" });
        setTimeout(() => {
            gsap.to(alertBox, { opacity: 0, z: -100, duration: 0.3, onComplete: () => alertBox.classList.add('d-none') });
        }, 4000);
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!reportDateInput.value || !eng1Select.value || !eng2Select.value || !nextEng1Select.value || !nextEng2Select.value) {
            return showAlert('INCOMPLETE MATRIX PARAMS.', 'warning');
        }

        const file = fileInput.files[0];
        if (!file && helperOnline) {
            // Pull again so the report has ME's latest statuses
            generateBtn.disabled = true;
            const fresh = await loadFromHelper(false);
            generateBtn.disabled = false;
            if (!fresh) return;
        }
        if (!file && meData) return processTickets(meData.rows, meData.from);
        if (!file) return showAlert('NO DATA: MOUNT EXCEL OR USE THE ME LINK.', 'danger');

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                
                const rawData = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: false });
                let headerRowIndex = -1;
                
                for (let i = 0; i < rawData.length; i++) {
                    if (rawData[i] && rawData[i].includes('Request ID')) {
                        headerRowIndex = i;
                        break;
                    }
                }

                if (headerRowIndex === -1) return showAlert('CORRUPTED: "Request ID" missing.', 'danger');

                const tickets = XLSX.utils.sheet_to_json(worksheet, { range: headerRowIndex, raw: false, defval: "" });
                processTickets(tickets);
            } catch (error) {
                showAlert(`FORMAT ERROR: ${error.message}`, 'danger');
            }
        };
        reader.readAsArrayBuffer(file);
    });

    function parseExcelTimestamp(dateCol, reportDateVal, shiftVal) {
        if (!dateCol) return null;
        if (typeof dateCol === 'number') {
            const excelEpoch = new Date(Date.UTC(1899, 11, 30));
            const ms = Math.round(dateCol * 24 * 60 * 60 * 1000);
            const jsDate = new Date(excelEpoch.getTime() + ms);
            return dayjs(`${jsDate.getUTCFullYear()}-${jsDate.getUTCMonth()+1}-${jsDate.getUTCDate()} ${jsDate.getUTCHours()}:${jsDate.getUTCMinutes()}`);
        } else {
            const dateStr = dateCol.toString().replace(/[\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();
            // ManageEngine style "Dec 28, 2026 10:07 PM": read with the exact format instead of letting the browser guess
            const exact = dayjs(dateStr, 'MMM D, YYYY hh:mm A', true);
            if (exact.isValid()) return exact;
            const match =dateStr.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+(\d{1,2}):(\d{2})/);
            if (match) {
                let part1 = parseInt(match[1]), part2 = parseInt(match[2]), year = parseInt(match[3]), hour = parseInt(match[4]), min = parseInt(match[5]);
                const expectedMonth = dayjs(reportDateVal).month() + 1;
                const expectedMonthNext = dayjs(reportDateVal).add(1, 'day').month() + 1;
                let day, month;
                if (part2 === expectedMonth || part2 === expectedMonthNext) { day = part1; month = part2; } 
                else if (part1 === expectedMonth || part1 === expectedMonthNext) { month = part1; day = part2; } 
                else { day = part1; month = part2; }

                const isPM = /PM/i.test(dateStr), isAM = /AM/i.test(dateStr), hasAmPm = isPM || isAM;
                if (isPM && hour < 12) hour += 12;
                if (isAM && hour === 12) hour = 0;
                if (!hasAmPm) {
                    if (shiftVal === 'AM' && hour >= 1 && hour <= 6) hour += 12;
                    if (shiftVal === 'PM') {
                        if (hour >= 1 && hour <= 6) hour += 12;
                        if (hour === 12) hour = 0;
                    }
                }
                return dayjs(`${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}`);
            }
            return dayjs(dateStr);
        }
    }

    // coverageFrom: for ME data, the earliest time it covers (ms); older shifts need an Excel export
    function processTickets(tickets, coverageFrom) {
        try {
            const reportDateVal = document.getElementById('reportDate').value;
            const shiftVal = document.getElementById('shiftSelect').value;
            
            let shiftStart, shiftEnd;
            if (shiftVal === 'AM') {
                shiftStart = dayjs(`${reportDateVal} 07:00:00`);
                shiftEnd = dayjs(`${reportDateVal} 18:59:59`);
            } else {
                shiftStart = dayjs(`${reportDateVal} 19:00:00`);
                shiftEnd = dayjs(`${reportDateVal} 06:59:59`).add(1, 'day');
            }

            if (shiftStart.isAfter(dayjs())) {
                return showAlert('TIMELINE PARADOX: Future date detected.', 'warning');
            }

            if (coverageFrom && shiftStart.valueOf() < coverageFrom) {
                return showAlert(`ME DATA STARTS ${dayjs(coverageFrom).format('DD/MM HH:mm')}. MOUNT EXCEL FOR OLDER SHIFTS.`, 'warning');
            }

            let total = 0, closed = 0, inProgressTexts = [], resolvedTexts = [];

            tickets.forEach(ticket => {
                const statusCol = ticket['Request Status'] ? ticket['Request Status'].toString().trim().toLowerCase() : '';
                
                let assignedDate = parseExcelTimestamp(ticket['Assigned Time'], reportDateVal, shiftVal);
                let createdDate = parseExcelTimestamp(ticket['Created Time'], reportDateVal, shiftVal);
                
                let ticketDate = (assignedDate && assignedDate.isValid()) ? assignedDate : createdDate;
                if (!ticketDate || !ticketDate.isValid()) return;
                
                if ((ticketDate.isAfter(shiftStart) && ticketDate.isBefore(shiftEnd)) || ticketDate.isSame(shiftStart) || ticketDate.isSame(shiftEnd)) {
                    total++;
                    const reqId = ticket['Request ID'].toString().trim();
                    const subject = ticket['Subject'].toString().replace(/[\n\r]+/g, ' ').trim();
                    
                    if (statusCol.includes('closed')) closed++;
                    else if (statusCol.includes('resolve')) resolvedTexts.push(`#${reqId} - ${subject}`);
                    else inProgressTexts.push(`#${reqId} - ${subject}`);
                }
            });

            if (total === 0) {
                showAlert('CLEARED: 0 Incidents in matrix.', 'success');
            }

            saveLastReport({
                date: reportDateVal, shift: shiftVal,
                eng1: eng1Select.value, eng2: eng2Select.value,
                nextEng1: nextEng1Select.value, nextEng2: nextEng2Select.value
            });

            generateBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin me-2"></i> PROCESSING...';
            generateBtn.disabled = true;

            // ANIMASI TERBANG 3D TERBARU (Menggunakan Z-Axis)
            // Disebabkan parent ada 'preserve-3d', Vanilla-Tilt kekal berjalan tanpa sebarang 'squish bug'!
            const tl = gsap.timeline({
                onComplete: () => {
                    generateOutputString(reportDateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts);
                    generateBtn.innerHTML = '<i class="fa-solid fa-bolt me-2"></i> INITIATE MATRIX';
                    generateBtn.disabled = false;
                }
            });

            // Borang menjunam jauh ke dalam latar skrin
            tl.to(configCol, { 
                z: -300, opacity: 0, duration: 0.4, ease: "power2.in",
                onComplete: () => {
                    configCol.classList.add('d-none');
                    terminalCol.classList.remove('d-none');
                    outputText.value = ""; 
                }
            });

            // Terminal terbang keluar dari luar skrin ke posisi 0
            tl.fromTo(terminalCol, 
                { z: 400, opacity: 0 }, 
                { z: 0, opacity: 1, duration: 0.5, ease: "power2.out", clearProps: "transform" }
            );
            
        } catch (err) {
            showAlert(`CRITICAL ERROR: ${err.message}`, 'danger');
        }
    }

    function generateOutputString(dateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts) {
        const eng1 = document.getElementById('eng1').value;
        const eng2 = document.getElementById('eng2').value;
        const nextEng1 = document.getElementById('nextEng1').value;
        const nextEng2 = document.getElementById('nextEng2').value;
        const formattedDate = dayjs(dateVal).format('DD/MM/YYYY');
        const nextShift = shiftVal === 'AM' ? 'PM' : 'AM';
        const nextShiftDate = shiftVal === 'PM' ? dayjs(dateVal).add(1, 'day').format('DD/MM/YYYY') : formattedDate;
        
        let output = `Date: ${formattedDate}\n`;
        output += `Shift ${shiftVal}: ${eng1} & ${eng2}\n\n`;
        output += `==========================\n\n`;
        output += `Total : ${total}\n`;
        output += `Closed : ${closed}\n\n`;
        output += `In progress : ${inProgressTexts.length}\n`;
        if (inProgressTexts.length > 0) output += inProgressTexts.join('\n') + '\n\n';
        else output += '\n';

        output += `Resolve : ${resolvedTexts.length}\n`;
        if (resolvedTexts.length > 0) output += resolvedTexts.join('\n') + '\n\n';
        else output += '\n';
        
        output += `==========================\n\n`;
        output += `Date: ${nextShiftDate}\n`;
        output += `Shift ${nextShift} : ${nextEng1} & ${nextEng2}`;

        outputText.value = "";
        copyBtn.disabled = true;
        copyBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-2"></i> DECRYPTING...';

        let i = 0;
        function typeWriter() {
            if (i < output.length) {
                outputText.value += output.charAt(i);
                i++;
                setTimeout(typeWriter, Math.random() * 4 + 1);
            } else {
                copyBtn.disabled = false;
                copyBtn.innerHTML = '<i class="fa-regular fa-copy me-2"></i> COPY';
            }
        }
        
        setTimeout(typeWriter, 150);
    }

    backBtn.addEventListener('click', () => {
        const tl = gsap.timeline();

        // Terminal terbang ke hadapan muka
        tl.to(terminalCol, { 
            z: 400, opacity: 0, duration: 0.4, ease: "power2.in",
            onComplete: () => {
                terminalCol.classList.add('d-none');
                configCol.classList.remove('d-none');
                const keptDate = reportDateInput.value; // engineers and shift already survive the reset; keep the date too
                form.reset();
                reportDateInput.value = keptDate;
                showSource();
                outputText.value = "";
            }
        });

        // Borang timbul dari latar belakang
        tl.fromTo(configCol, 
            { z: -300, opacity: 0 }, 
            { z: 0, opacity: 1, duration: 0.5, ease: "power2.out", clearProps: "transform" }
        );
    });

    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(outputText.value).then(() => {
            copyBtn.innerHTML = '<i class="fa-solid fa-check me-2"></i> COPIED';
            setTimeout(() => {
                copyBtn.innerHTML = '<i class="fa-regular fa-copy me-2"></i> COPY';
            }, 2000);
        });
    });
});