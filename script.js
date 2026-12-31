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
    const sheet = $('sheet');
    const pickList = $('pickList');
    const editList = $('editList');
    const newName = $('newName');
    const saveListBtn = $('saveListBtn');

    const GENERATE_LABEL = generateBtn.innerHTML;
    const COPY_LABEL = copyBtn.innerHTML;
    const COPIED_LABEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg> Copied';
    const SAVE_LABEL = saveListBtn.innerHTML;
    let toastTimer = null;

    const getShift = () => form.elements.shift.value;
    const setShift = value => { $(value === 'AM' ? 'shiftAM' : 'shiftPM').checked = true; };
    // A shift is 12 hours from 07:00 (AM) or 19:00 (PM)
    const shiftStartOf = (date, shift) => dayjs(`${date} ${shift === 'AM' ? '07:00' : '19:00'}`);

    // ---- Auto-fill: date and shift ----
    const SHIFT_GRACE_HOURS = 2; // a shift stays the one to report for 2 hours after it ends

    // The shift that is ending now, or ended within the last SHIFT_GRACE_HOURS
    function shiftToReport(now) {
        const t = now.subtract(SHIFT_GRACE_HOURS, 'hour');
        if (t.hour() >= 7 && t.hour() < 19) return { date: t.format('YYYY-MM-DD'), shift: 'AM' };
        // Night shift: the hours after midnight belong to the previous day's PM shift
        return { date: (t.hour() < 7 ? t.subtract(1, 'day') : t).format('YYYY-MM-DD'), shift: 'PM' };
    }

    const autoShift = shiftToReport(dayjs());
    const autoStart = shiftStartOf(autoShift.date, autoShift.shift);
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
        // Put it on top again, above the engineer sheet if that is open
        if (toast.showPopover) {
            if (toast.matches(':popover-open')) toast.hidePopover();
            toast.showPopover();
        }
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

    // ---- What's new: every time the page opens until ANNOUNCE_UNTIL; OK unlocks after 5 seconds ----
    // For the next update, change the list in index.html and set a new end date here.
    const ANNOUNCE_UNTIL = new Date(2027, 0, 10); // 10 days from 31/12/2026: shown up to the end of 9/1/2027 (PC time)
    const ANNOUNCE_WAIT = 5;
    const announce = $('announce');
    const announceOk = $('announceOk');
    if (Date.now() < ANNOUNCE_UNTIL.getTime()) {
        const ready = () => !announceOk.disabled;
        let left = ANNOUNCE_WAIT;
        const tick = () => {
            if (left > 0) {
                announceOk.textContent = `OK (${left--})`;
                setTimeout(tick, 1000);
            } else {
                announceOk.disabled = false;
                announceOk.textContent = 'OK, start handover';
                announceOk.focus();
            }
        };
        // Until OK unlocks, Esc does nothing (and a click outside never closes this one)
        announce.addEventListener('keydown', e => { if (e.key === 'Escape' && !ready()) e.preventDefault(); });
        announce.addEventListener('cancel', e => { if (!ready()) e.preventDefault(); });
        announceOk.addEventListener('click', () => announce.close());
        announce.showModal();
        tick();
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
    const HELPER_OFFLINE = 'ME helper not answering. This page keeps trying; if it stays offline, open the Shift Handover shortcut.';
    // After the PC starts, the helper needs about half a minute (and ME may not answer yet): while checks fail,
    // try again by itself, quietly, every 5 seconds for the first 2 minutes, then every 30 seconds
    const RETRY_FAST = 5000, RETRY_SLOW = 30000, QUIET_FOR = 120000;
    let retryTimer = null;
    let failingSince = 0;
    let offlineToldAt = 0;

    function setStatus(state, text, title) {
        meStatus.dataset.state = state; // busy | ok | error
        meStatusText.textContent = text;
        meStatus.title = title;
    }

    // A failed check or pull: keep retrying by itself. Quiet failures only show on the status pill,
    // until they have lasted 2 minutes (then the reason is shown once).
    function failed(state, text, title, alertText, quiet) {
        if (!failingSince) failingSince = Date.now();
        const longFailing = Date.now() - failingSince >= QUIET_FOR;
        if (quiet && !longFailing) {
            setStatus('busy', 'Connecting…', 'Waiting for the helper on this PC and ManageEngine. This page connects by itself.');
        } else {
            setStatus(state, text, title);
            if (!quiet || !offlineToldAt) { showAlert(alertText, 'danger'); offlineToldAt = Date.now(); }
        }
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => checkMe(true, true), longFailing ? RETRY_SLOW : RETRY_FAST);
        return null;
    }

    // Tickets created from `start` up to `end` (dayjs), any date; null when that failed (the reason is shown).
    // notify: say "ManageEngine connected" on success; quiet: no alert on failure (see failed above)
    async function pullTickets(start, end, notify, quiet) {
        if (helperBase === null) {
            setStatus('error', 'Not linked', NOT_LINKED);
            showAlert(NOT_LINKED, 'danger');
            return null;
        }
        meStatus.disabled = true;
        if (!quiet) setStatus('busy', 'Syncing…', 'Pulling tickets from ManageEngine');
        try {
            let payload;
            try {
                const url = `${helperBase}me/tickets?from=${start.valueOf()}&to=${end.valueOf()}`;
                payload = await (await fetch(url, { cache: 'no-store' })).json();
            } catch (err) {
                return failed('error', 'Helper offline', 'The helper on this PC is not answering. Click to try again.', HELPER_OFFLINE, quiet);
            }
            if (!payload || payload.type !== 'me-tickets' || !Array.isArray(payload.tickets)) {
                const reason = String((payload && payload.message) || 'no tickets in the answer');
                return failed('error', 'ME error', `${reason} Click to try again.`, `ManageEngine error: ${reason}`, quiet);
            }
            clearTimeout(retryTimer);
            failingSince = 0;
            offlineToldAt = 0;
            const at = dayjs();
            setStatus('ok', `Connected · ${at.format('HH:mm')}`, `ManageEngine answered at ${at.format('DD/MM HH:mm')}. Click to check again.`);
            // No "connected" note while What's new is open (it would cover the popup's title); the pill shows it
            if (notify && !announce.open) showAlert('ManageEngine connected', 'success');
            return payload;
        } finally {
            meStatus.disabled = false;
        }
    }

    const checkMe = (notify, quiet) => pullTickets(autoStart, autoStart.add(12, 'hour'), notify, quiet);
    meStatus.addEventListener('click', () => checkMe(true, false));
    // Coming back to the tab while not connected: try at once (timers are slowed in hidden tabs)
    document.addEventListener('visibilitychange', () => { if (!document.hidden && failingSince) checkMe(true, true); });
    checkMe(true, true);

    // ---- Engineers: picked in a sheet over the blurred page ----
    const [eng1, eng2, nextEng1, nextEng2] = ['eng1', 'eng2', 'nextEng1', 'nextEng2'].map($);
    const pickers = [eng1, eng2, nextEng1, nextEng2];
    const nameOf = picker => picker.dataset.value || '';
    let engineers = [];
    let activePicker = null;
    let draft = [];        // the list being edited
    let editBase = null;   // { names, sha }: the list on GitHub when editing started

    function setPick(picker, name) {
        picker.dataset.value = name || '';
        picker.querySelector('.picker-text').textContent = name || 'Select';
        picker.classList.toggle('is-empty', !name);
    }

    function setEngineers(names) {
        engineers = names;
        pickers.forEach(picker => { if (!names.includes(nameOf(picker))) setPick(picker, ''); }); // a removed name is no longer picked
    }

    function showMode(mode) {
        $('pickMode').hidden = mode !== 'pick';
        $('editMode').hidden = mode !== 'edit';
        $('sheetTitle').textContent = mode === 'pick' ? 'Select engineer' : 'Engineer list';
        $('sheetSub').textContent = mode === 'pick' ? activePicker.dataset.role : 'Saved to GitHub for every PC';
    }

    function renderPickList() {
        const current = nameOf(activePicker);
        const items = engineers.map(name => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pick';
            button.textContent = name;
            button.setAttribute('aria-pressed', String(name === current));
            button.addEventListener('click', () => { setPick(activePicker, name); sheet.close(); });
            return button;
        });
        if (!items.length) {
            const empty = document.createElement('p');
            empty.className = 'sheet-empty';
            empty.textContent = 'No engineers in the list yet.';
            items.push(empty);
        }
        pickList.replaceChildren(...items);
    }

    function openPicker(picker) {
        activePicker = picker;
        renderPickList();
        showMode('pick');
        sheet.showModal();
        const first = pickList.querySelector('[aria-pressed="true"]') || pickList.querySelector('.pick');
        if (first) first.focus();
    }

    const editing = () => !$('editMode').hidden;

    // Back from editing to the names, keeping keyboard focus inside the sheet
    function leaveEdit() {
        newName.value = '';
        renderPickList();
        showMode('pick');
        $('editListBtn').focus();
    }

    pickers.forEach(picker => picker.addEventListener('click', () => openPicker(picker)));
    $('sheetClose').addEventListener('click', () => sheet.close());
    // A click on the blurred page closes the sheet, but not while editing (unsaved names would be lost),
    // and only if the press also started there (not a text selection dragged out of the name box)
    let pressOnBackdrop = false;
    sheet.addEventListener('pointerdown', e => { pressOnBackdrop = e.target === sheet; });
    sheet.addEventListener('click', e => { if (e.target === sheet && pressOnBackdrop && !editing()) sheet.close(); });
    // Esc while editing goes back to the names instead of closing
    sheet.addEventListener('cancel', e => { if (editing()) { e.preventDefault(); leaveEdit(); } });
    sheet.addEventListener('close', () => { if (activePicker) activePicker.focus(); });

    fetch('engineers.json', { cache: 'no-cache' })
        .then(response => response.json())
        .then(names => setEngineers(names.map(String)))
        .catch(() => showAlert('Engineer list (engineers.json) could not be loaded.', 'danger'));

    // ---- Editing the list: the helper saves it to engineers.json on GitHub ----
    function renderEditList(focusIndex) {
        editList.replaceChildren(...draft.map((name, i) => {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = name;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'remove-btn';
            remove.setAttribute('aria-label', `Remove ${name}`);
            remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>';
            remove.addEventListener('click', () => {
                draft.splice(i, 1);
                renderEditList(i);
            });
            item.append(label, remove);
            return item;
        }));
        if (focusIndex !== undefined) {
            const buttons = editList.querySelectorAll('.remove-btn');
            (buttons[Math.min(focusIndex, buttons.length - 1)] || newName).focus();
        }
    }

    // Adds what is typed in the box; false if it is not a new name
    function addTypedName() {
        const name = newName.value.replace(/\s+/g, ' ').trim();
        if (!name) return false;
        if (draft.some(n => n.toLowerCase() === name.toLowerCase())) {
            showAlert(`${name} is already in the list.`, 'warning');
            return false;
        }
        draft.push(name);
        newName.value = '';
        renderEditList();
        editList.lastElementChild.scrollIntoView({ block: 'nearest' });
        return true;
    }

    // Editing starts from the list as it is on GitHub now (not this page's copy, which can be minutes old)
    const editBtn = $('editListBtn');
    editBtn.addEventListener('click', async () => {
        if (helperBase === null) return showAlert(NOT_LINKED, 'danger');
        let payload = null;
        editBtn.disabled = true;
        try {
            payload = await (await fetch(helperBase + 'engineers', { cache: 'no-store' })).json();
        } catch (err) {
            // No answer, or a helper from before this version
            return showAlert('The helper on this PC did not answer. Restart the PC, then try again.', 'danger');
        } finally {
            editBtn.disabled = false;
        }
        if (!payload || payload.type !== 'engineers') return showAlert(`Could not open the list: ${(payload && payload.message) || 'no answer'}`, 'danger');
        if (!payload.canEdit) return showAlert('To edit the list on this PC, run helper\\ShiftHandover-GitHub once.', 'warning');
        editBase = { names: payload.names.map(String), sha: payload.sha };
        setEngineers(editBase.names);
        draft = [...editBase.names];
        renderEditList();
        showMode('edit');
        newName.focus();
    });

    $('addForm').addEventListener('submit', e => {
        e.preventDefault();
        addTypedName();
        newName.focus();
    });

    $('cancelEditBtn').addEventListener('click', leaveEdit);

    saveListBtn.addEventListener('click', async () => {
        addTypedName(); // a name typed but not added yet still counts
        if (!draft.length) return showAlert('The list needs at least one name.', 'warning');
        if (JSON.stringify(draft) === JSON.stringify(editBase.names)) return leaveEdit();
        saveListBtn.disabled = true;
        saveListBtn.innerHTML = '<span class="spinner"></span> Saving…';
        try {
            const response = await fetch(helperBase + 'engineers', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ names: draft, sha: editBase.sha })
            });
            const payload = await response.json();
            if (!payload || payload.type !== 'engineers-saved') throw new Error((payload && payload.message) || 'no answer from the helper');
            setEngineers(payload.names.map(String));
            leaveEdit();
            showAlert('Engineer list saved. Other PCs get it within a few minutes.', 'success');
        } catch (err) {
            showAlert(err instanceof TypeError ? HELPER_OFFLINE : `Could not save the list: ${err.message}`, 'danger');
        } finally {
            saveListBtn.disabled = false;
            saveListBtn.innerHTML = SAVE_LABEL;
        }
    });

    // ---- Report ----
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!reportDateInput.value || pickers.some(picker => !nameOf(picker))) {
            return showAlert('Fill in the date and all four engineers.', 'warning');
        }
        const shiftStart = shiftStartOf(reportDateInput.value, getShift());
        const shiftEnd = shiftStart.add(12, 'hour');
        if (shiftStart.isAfter(dayjs())) return showAlert('That shift has not started yet.', 'warning');

        // Pull this shift now, so the report has ME's latest statuses
        generateBtn.disabled = true;
        generateBtn.innerHTML = '<span class="spinner"></span> Generating…';
        const data = await pullTickets(shiftStart, shiftEnd, false, false);
        generateBtn.disabled = false;
        generateBtn.innerHTML = GENERATE_LABEL;
        if (!data) return;
        // A helper from before this version ignores the shift and sends the last 7 days only
        if (Number(data.from) > shiftStart.valueOf()) {
            return showAlert('The helper on this PC is out of date. Restart the PC, then try again.', 'warning');
        }
        processTickets(data.tickets, shiftStart, shiftEnd);
    });

    function processTickets(tickets, shiftStart, shiftEnd) {
        const reportDateVal = reportDateInput.value;
        const shiftVal = getShift();
        let total = 0, closed = 0;
        const inProgressTexts = [], resolvedTexts = [];

        tickets.forEach(ticket => {
            const created = Number(ticket.created);
            // The next shift's first minute is not part of this one
            if (!(created >= shiftStart.valueOf() && created < shiftEnd.valueOf())) return;

            total++;
            const status = String(ticket.status || '').trim().toLowerCase();
            const line = `#${String(ticket.id).trim()} - ${String(ticket.subject || '').replace(/[\n\r]+/g, ' ').trim()}`;

            if (status.includes('closed')) closed++;
            else if (status.includes('resolve')) resolvedTexts.push(line);
            else inProgressTexts.push(line);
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
        output += `Shift ${shiftVal}: ${nameOf(eng1)} & ${nameOf(eng2)}\n\n`;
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
        output += `Shift ${nextShift} : ${nameOf(nextEng1)} & ${nameOf(nextEng2)}`;
        return output;
    }

    backBtn.addEventListener('click', () => showView('config'));

    // WhatsApp Web, already signed in on this PC: it opens with the report typed in and asks which chat
    // to send it to. The report is copied too, in case WhatsApp asks to sign in first.
    $('whatsappBtn').addEventListener('click', () => {
        navigator.clipboard.writeText(outputText.value).catch(() => {});
        window.open(`https://web.whatsapp.com/send?text=${encodeURIComponent(outputText.value)}`, 'shift-handover-whatsapp');
        showAlert('Opening WhatsApp Web: choose the chat, then press Send.', 'success');
    });

    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(outputText.value).then(() => {
            copyBtn.innerHTML = COPIED_LABEL;
            setTimeout(() => { copyBtn.innerHTML = COPY_LABEL; }, 2000);
        });
    });
});
