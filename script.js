document.addEventListener('contextmenu', function(e) { e.preventDefault(); });
document.addEventListener('keydown', function(e) {
    if (e.key === 'F12' || e.keyCode === 123) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'c')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j')) e.preventDefault();
    if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) e.preventDefault();
});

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
    const meStatus = document.getElementById('meStatus');
    const meStatusText = document.getElementById('meStatusText');
    const generateBtn = document.getElementById('generateBtn');
    const configCol = document.getElementById('configColumn');
    const terminalCol = document.getElementById('terminalColumn');
    const backBtn = document.getElementById('backBtn');
    const reportDateInput = document.getElementById('reportDate');
    const shiftSelect = document.getElementById('shiftSelect');

    const COPY_LABEL = '<i class="fa-regular fa-copy me-2"></i> COPY';
    let alertTimer = null;  // hides the alert on screen
    let typingTimer = null; // next letter of the report being typed
    let flyTimeline = null; // form-to-terminal animation, until the report starts typing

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
        document.body.classList.add('cursor-ready'); // hidden until the mouse first moves, not parked in the corner
        gsap.to(cursorDot, { x: e.clientX, y: e.clientY, duration: 0 });
        gsap.to(cursorRing, { x: e.clientX, y: e.clientY, duration: 0.15, ease: "power2.out" });
    });

    const bindCursorHover = () => {
        const interactiveElements = document.querySelectorAll('button, a, input, select, .holo-status, .choices__inner, .choices__item');
        interactiveElements.forEach(el => {
            el.addEventListener('mouseenter', () => cursorRing.classList.add('hovered'));
            el.addEventListener('mouseleave', () => cursorRing.classList.remove('hovered'));
        });
    };
    bindCursorHover();

    // ---- Tickets from ManageEngine, pulled by the helper on this PC (helper/start.ps1) ----
    // The helper serves this page itself, or the web app reaches it once this browser is linked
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
    const NOT_LINKED = 'NOT LINKED: open the Shift Handover shortcut on this PC once.';

    let meData = null;  // { from, fetchedAt, tickets } from the last pull; tickets: { id, subject, status, created (ms) }
    let loading = null; // the pull in progress, shared by everyone who asks meanwhile

    const cleanText = s => String(s).replace(/[<>&"]/g, '');

    function showStatus(text, isError) {
        meStatusText.textContent = text;
        meStatus.classList.toggle('is-error', isError);
    }

    // Pull the last 7 days of tickets; resolves to true once fresh tickets are in meData
    function loadFromHelper(announce) {
        if (helperBase === null) {
            showStatus(NOT_LINKED, true);
            return Promise.resolve(false);
        }
        if (loading) return loading;
        meStatus.disabled = true;
        showStatus('Pulling tickets from ManageEngine...', false);
        loading = (async () => {
            try {
                let payload;
                try {
                    payload = await (await fetch(helperBase + 'me/tickets', { cache: 'no-store' })).json();
                } catch (err) {
                    showStatus('Helper not responding · click to retry', true);
                    showAlert('ME HELPER NOT RESPONDING: restart the PC or open the Shift Handover shortcut.', 'danger');
                    return false;
                }
                if (!payload || payload.type !== 'me-tickets' || !Array.isArray(payload.tickets)) {
                    showStatus('ManageEngine error · click to retry', true);
                    showAlert(`ME ERROR: ${cleanText((payload && payload.message) || 'no tickets in the answer')}`, 'danger');
                    return false;
                }
                meData = { from: Number(payload.from), fetchedAt: Number(payload.fetchedAt), tickets: payload.tickets };
                showStatus(`${meData.tickets.length} tickets · pulled ${dayjs(meData.fetchedAt).format('DD/MM HH:mm')} · click to refresh`, false);
                if (announce) showAlert(`ME LINKED: ${meData.tickets.length} tickets loaded.`, 'success');
                return true;
            } finally {
                meStatus.disabled = false;
                loading = null;
            }
        })();
        return loading;
    }

    meStatus.addEventListener('click', () => loadFromHelper(true));
    loadFromHelper(true);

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
            const selects = [shiftSelect, eng1Select, eng2Select, nextEng1Select, nextEng2Select];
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
        // A new alert replaces the one on screen, and gets its own full 4 seconds
        clearTimeout(alertTimer);
        gsap.killTweensOf(alertBox);
        const icon = type === 'success' ? 'fa-circle-check' : 'fa-triangle-exclamation';
        alertBox.className = `holo-alert alert-${type} z-3 pop-out-max`;
        alertBox.innerHTML = `<i class="fa-solid ${icon} me-2 fa-fade"></i> ${message}`;
        alertBox.classList.remove('d-none');

        // Animasi alert melompat dari z-axis
        gsap.fromTo(alertBox, { opacity: 0, z: -100, y: -20 }, { opacity: 1, z: 60, y: 0, duration: 0.4, ease: "back.out(1.5)" });
        alertTimer = setTimeout(() => {
            gsap.to(alertBox, { opacity: 0, z: -100, duration: 0.3, onComplete: () => alertBox.classList.add('d-none') });
        }, 4000);
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!reportDateInput.value || !eng1Select.value || !eng2Select.value || !nextEng1Select.value || !nextEng2Select.value) {
            return showAlert('INCOMPLETE MATRIX PARAMS.', 'warning');
        }
        if (helperBase === null) return showAlert(NOT_LINKED, 'danger');

        // Pull again so the report has ME's latest statuses
        generateBtn.disabled = true;
        const fresh = await loadFromHelper(false);
        generateBtn.disabled = false;
        if (fresh) processTickets(meData);
    });

    function processTickets({ tickets, from }) {
        try {
            const reportDateVal = reportDateInput.value;
            const shiftVal = shiftSelect.value;

            // A shift is 12 hours from 07:00 (AM) or 19:00 (PM); the next shift's first minute is not part of it
            const shiftStart = dayjs(`${reportDateVal} ${shiftVal === 'AM' ? '07:00' : '19:00'}`);
            const shiftEnd = shiftStart.add(12, 'hour');

            if (shiftStart.isAfter(dayjs())) {
                return showAlert('TIMELINE PARADOX: Future date detected.', 'warning');
            }

            // The helper pulls the last 7 days only
            if (shiftStart.valueOf() < from) {
                return showAlert(`ME DATA STARTS ${dayjs(from).format('DD/MM HH:mm')}: ONLY THE LAST 7 DAYS CAN BE REPORTED.`, 'warning');
            }

            let total = 0, closed = 0, inProgressTexts = [], resolvedTexts = [];

            tickets.forEach(ticket => {
                const created = Number(ticket.created);
                if (!(created >= shiftStart.valueOf() && created < shiftEnd.valueOf())) return;

                total++;
                const status = String(ticket.status || '').trim().toLowerCase();
                const line = `#${String(ticket.id).trim()} - ${String(ticket.subject || '').replace(/[\n\r]+/g, ' ').trim()}`;

                if (status.includes('closed')) closed++;
                else if (status.includes('resolve')) resolvedTexts.push(line);
                else inProgressTexts.push(line);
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
            const tl = flyTimeline = gsap.timeline({
                onComplete: () => {
                    flyTimeline = null;
                    generateOutputString(reportDateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts);
                    resetGenerateBtn();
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

    function resetGenerateBtn() {
        generateBtn.innerHTML = '<i class="fa-solid fa-bolt me-2"></i> INITIATE MATRIX';
        generateBtn.disabled = false;
    }

    function stopTyping() {
        clearTimeout(typingTimer);
        typingTimer = null;
    }

    function generateOutputString(dateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts) {
        const eng1 = eng1Select.value;
        const eng2 = eng2Select.value;
        const nextEng1 = nextEng1Select.value;
        const nextEng2 = nextEng2Select.value;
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

        stopTyping(); // never two reports typing into the box at once
        outputText.value = "";
        copyBtn.disabled = true;
        copyBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-2"></i> DECRYPTING...';

        let i = 0;
        function typeWriter() {
            if (i < output.length) {
                outputText.value += output.charAt(i);
                i++;
                typingTimer = setTimeout(typeWriter, Math.random() * 4 + 1);
            } else {
                typingTimer = null;
                copyBtn.disabled = false;
                copyBtn.innerHTML = COPY_LABEL;
            }
        }

        typingTimer = setTimeout(typeWriter, 150);
    }

    backBtn.addEventListener('click', () => {
        // ABORT during the fly-in: the report must not start typing afterwards
        if (flyTimeline) {
            flyTimeline.kill();
            flyTimeline = null;
            resetGenerateBtn();
        }
        stopTyping(); // a report still being typed must not run on into the next one
        const tl = gsap.timeline();

        // Terminal terbang ke hadapan muka
        tl.to(terminalCol, {
            z: 400, opacity: 0, duration: 0.4, ease: "power2.in",
            onComplete: () => {
                terminalCol.classList.add('d-none');
                configCol.classList.remove('d-none');
                outputText.value = "";
                copyBtn.disabled = true;
                copyBtn.innerHTML = COPY_LABEL;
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
                if (!copyBtn.disabled) copyBtn.innerHTML = COPY_LABEL;
            }, 2000);
        });
    });
});
