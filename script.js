document.addEventListener('contextmenu', function(e) { e.preventDefault(); });
document.addEventListener('keydown', function(e) {
    if (e.key === 'F12' || e.keyCode === 123) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'c')) e.preventDefault();
    if (e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j')) e.preventDefault();
    if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) e.preventDefault();
});

document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    const form = $('reportForm');
    const eng1Select = $('eng1');
    const eng2Select = $('eng2');
    const nextEng1Select = $('nextEng1');
    const nextEng2Select = $('nextEng2');
    const reportDateInput = $('reportDate');
    const configView = $('configView');
    const resultView = $('resultView');
    const generateBtn = $('generateBtn');
    const backBtn = $('backBtn');
    const copyBtn = $('copyBtn');
    const outputText = $('outputText');
    const toast = $('toast');
    const meStatus = $('meStatus');
    const meStatusText = $('meStatusText');

    const GENERATE_LABEL = generateBtn.innerHTML;
    const COPY_LABEL = copyBtn.innerHTML;
    const COPIED_LABEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg> Copied';
    let toastTimer = null;

    const getShift = () => form.elements.shift.value;
    const setShift = value => { $(value === 'AM' ? 'shiftAM' : 'shiftPM').checked = true; };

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
    setShift(autoShift.shift);

    reportDateInput.addEventListener('click', function() {
        try { this.showPicker(); } catch (err) {}
    });

    // ---- Messages ----
    function showAlert(message, type) {
        clearTimeout(toastTimer);
        const dot = document.createElement('span');
        dot.className = 'status-dot';
        const text = document.createElement('span');
        text.textContent = message;
        toast.replaceChildren(dot, text);
        toast.dataset.type = type; // success | warning | danger
        toast.classList.add('show');
        toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
    }

    function showView(view) {
        const [show, hide] = view === 'result' ? [resultView, configView] : [configView, resultView];
        hide.hidden = true;
        show.hidden = false;
        show.classList.remove('view-enter');
        void show.offsetWidth; // restart the entrance animation
        show.classList.add('view-enter');
    }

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
    const NOT_LINKED = 'Not linked. Open the Shift Handover shortcut on this PC once.';

    let meData = null;  // { from, fetchedAt, tickets } from the last pull; tickets: { id, subject, status, created (ms) }
    let loading = null; // the pull in progress, shared by everyone who asks meanwhile

    function setStatus(state, text, title) {
        meStatus.dataset.state = state; // busy | ok | error
        meStatusText.textContent = text;
        meStatus.title = title;
    }

    // Pull the last 7 days of tickets; resolves to true once fresh tickets are in meData
    function loadFromHelper(announce) {
        if (helperBase === null) {
            setStatus('error', 'Not linked', NOT_LINKED);
            return Promise.resolve(false);
        }
        if (loading) return loading;
        meStatus.disabled = true;
        setStatus('busy', 'Syncing…', 'Pulling tickets from ManageEngine');
        loading = (async () => {
            try {
                let payload;
                try {
                    payload = await (await fetch(helperBase + 'me/tickets', { cache: 'no-store' })).json();
                } catch (err) {
                    setStatus('error', 'Helper offline', 'The helper on this PC is not answering. Click to try again.');
                    showAlert('ME helper not responding. Restart the PC or open the Shift Handover shortcut.', 'danger');
                    return false;
                }
                if (!payload || payload.type !== 'me-tickets' || !Array.isArray(payload.tickets)) {
                    const reason = String((payload && payload.message) || 'no tickets in the answer');
                    setStatus('error', 'ME error', `${reason} Click to try again.`);
                    showAlert(`ManageEngine error: ${reason}`, 'danger');
                    return false;
                }
                meData = { from: Number(payload.from), fetchedAt: Number(payload.fetchedAt), tickets: payload.tickets };
                setStatus('ok', `${meData.tickets.length} tickets · ${dayjs(meData.fetchedAt).format('HH:mm')}`,
                    `Pulled from ManageEngine at ${dayjs(meData.fetchedAt).format('DD/MM HH:mm')}. Click to pull again.`);
                if (announce) showAlert(`ManageEngine linked · ${meData.tickets.length} tickets`, 'success');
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

    // ---- Engineers ----
    fetch('engineers.json')
        .then(response => response.json())
        .then(data => {
            const selects = [eng1Select, eng2Select, nextEng1Select, nextEng2Select];
            selects.forEach(select => data.forEach(engineer => select.add(new Option(engineer, engineer))));

            // Pre-select engineers before Choices builds the dropdowns, so the dropdowns show them
            const preset = engineersFor(autoShift);
            [[eng1Select, preset.eng1], [eng2Select, preset.eng2], [nextEng1Select, preset.nextEng1], [nextEng2Select, preset.nextEng2]]
                .forEach(([select, name]) => { if (name && data.includes(name)) select.value = name; });

            selects.forEach(select => new Choices(select, {
                searchEnabled: false, itemSelectText: '', shouldSort: false, shouldSortItems: false, position: 'auto'
            }));
        })
        .catch(() => showAlert('Engineer list (engineers.json) could not be loaded.', 'danger'));

    // ---- Report ----
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!reportDateInput.value || !eng1Select.value || !eng2Select.value || !nextEng1Select.value || !nextEng2Select.value) {
            return showAlert('Fill in the date and all four engineers.', 'warning');
        }
        if (helperBase === null) return showAlert(NOT_LINKED, 'danger');

        // Pull again so the report has ME's latest statuses
        generateBtn.disabled = true;
        generateBtn.innerHTML = '<span class="spinner"></span> Generating…';
        const fresh = await loadFromHelper(false);
        generateBtn.disabled = false;
        generateBtn.innerHTML = GENERATE_LABEL;
        if (fresh) processTickets(meData);
    });

    function processTickets({ tickets, from }) {
        const reportDateVal = reportDateInput.value;
        const shiftVal = getShift();

        // A shift is 12 hours from 07:00 (AM) or 19:00 (PM); the next shift's first minute is not part of it
        const shiftStart = dayjs(`${reportDateVal} ${shiftVal === 'AM' ? '07:00' : '19:00'}`);
        const shiftEnd = shiftStart.add(12, 'hour');

        if (shiftStart.isAfter(dayjs())) {
            return showAlert('That shift has not started yet.', 'warning');
        }
        // The helper pulls the last 7 days only
        if (shiftStart.valueOf() < from) {
            return showAlert(`ME data starts ${dayjs(from).format('DD/MM HH:mm')}: only the last 7 days can be reported.`, 'warning');
        }

        let total = 0, closed = 0;
        const inProgressTexts = [], resolvedTexts = [];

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

        saveLastReport({
            date: reportDateVal, shift: shiftVal,
            eng1: eng1Select.value, eng2: eng2Select.value,
            nextEng1: nextEng1Select.value, nextEng2: nextEng2Select.value
        });

        outputText.value = buildReport(reportDateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts);
        outputText.scrollTop = 0;
        $('statTotal').textContent = total;
        $('statClosed').textContent = closed;
        $('statProgress').textContent = inProgressTexts.length;
        $('statResolved').textContent = resolvedTexts.length;
        $('resultTitle').textContent = `${dayjs(reportDateVal).format('DD/MM/YYYY')} · ${shiftVal === 'AM' ? 'Morning' : 'Night'}`;
        copyBtn.innerHTML = COPY_LABEL;
        showView('result');

        if (total === 0) showAlert('No tickets in this shift.', 'success');
    }

    // The text the engineers paste: keep this format as it is
    function buildReport(dateVal, shiftVal, total, closed, inProgressTexts, resolvedTexts) {
        const formattedDate = dayjs(dateVal).format('DD/MM/YYYY');
        const nextShift = shiftVal === 'AM' ? 'PM' : 'AM';
        const nextShiftDate = shiftVal === 'PM' ? dayjs(dateVal).add(1, 'day').format('DD/MM/YYYY') : formattedDate;

        let output = `Date: ${formattedDate}\n`;
        output += `Shift ${shiftVal}: ${eng1Select.value} & ${eng2Select.value}\n\n`;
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
        output += `Shift ${nextShift} : ${nextEng1Select.value} & ${nextEng2Select.value}`;
        return output;
    }

    backBtn.addEventListener('click', () => showView('config'));

    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(outputText.value).then(() => {
            copyBtn.innerHTML = COPIED_LABEL;
            setTimeout(() => { copyBtn.innerHTML = COPY_LABEL; }, 2000);
        });
    });
});
