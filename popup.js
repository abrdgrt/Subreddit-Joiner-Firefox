// Popup Script - Reddit Joiner
// Drives the popup UI: parses input, sends commands to background, renders progress.
// All UI state persists across popup close/reopen via chrome.storage.local.
// Detects interrupted jobs and offers "Continue Remaining" to pick up where stopped.

var MSG = {
    START_JOIN: 'START_JOIN',
    PAUSE: 'PAUSE',
    RESUME: 'RESUME',
    STOP: 'STOP',
    EXTRACT_LINKS: 'EXTRACT_LINKS',
    PROGRESS: 'PROGRESS',
    STATUS: 'STATUS',
    DONE: 'DONE',
    GET_STATE: 'GET_STATE',
};

// DOM refs
var dom = {
    input: document.getElementById('subreddit-input'),
    subCount: document.getElementById('sub-count'),
    speedSelect: document.getElementById('speed-select'),
    btnExtract: document.getElementById('btn-extract'),
    btnStart: document.getElementById('btn-start'),
    btnPause: document.getElementById('btn-pause'),
    btnStop: document.getElementById('btn-stop'),
    progressSec: document.getElementById('progress-section'),
    progressText: document.getElementById('progress-text'),
    progressPct: document.getElementById('progress-percent'),
    progressBar: document.getElementById('progress-bar'),
    statusText: document.getElementById('status-text'),
    logSection: document.getElementById('log-section'),
    logEntries: document.getElementById('log-entries'),
    btnCopyLog: document.getElementById('btn-copy-log'),
    btnDownloadLog: document.getElementById('btn-download-log'),
    btnClearLog: document.getElementById('btn-clear-log'),
    statsSec: document.getElementById('stats-section'),
    statJoined: document.getElementById('stat-joined'),
    statAlready: document.getElementById('stat-already'),
    statFailed: document.getElementById('stat-failed'),
    continueSec: document.getElementById('continue-section'),
    btnContinue: document.getElementById('btn-continue'),
    retrySec: document.getElementById('retry-section'),
    btnRetry: document.getElementById('btn-retry'),
    btnHistory: document.getElementById('btn-history'),
    historySec: document.getElementById('history-section'),
    historyEntries: document.getElementById('history-entries'),
    btnClearHistory: document.getElementById('btn-clear-history'),
};

var currentState = 'IDLE';
var allResults = [];
// Track the full queue and index from background for interrupted-job detection
var savedQueue = [];
var savedCurrentIndex = 0;
// Failed subs preserved across Continue so Retry isn't lost
var preservedFailed = [];

// ── Parse subreddits ─────────────────────────────────────────────────────────

function parseSubreddits(text) {
    var lines = text.split(/[\n,]+/);
    var subs = {};
    for (var i = 0; i < lines.length; i++) {
        var name = lines[i].trim();
        if (!name) continue;
        name = name.replace(/^https?:\/\/(www\.)?reddit\.com\//i, '');
        name = name.replace(/^\/?r\//i, '');
        name = name.replace(/[/?#].*$/, '');
        name = name.trim();
        if (name && /^[A-Za-z0-9_]{2,21}$/.test(name)) {
            subs[name.toLowerCase()] = name;
        }
    }
    return Object.values(subs);
}

function updateSubCount() {
    var subs = parseSubreddits(dom.input.value);
    dom.subCount.textContent = subs.length + ' subreddit' + (subs.length !== 1 ? 's' : '');
}

dom.input.addEventListener('input', updateSubCount);

// ── Restore saved UI state immediately on popup open ─────────────────────────
// Runs BEFORE port connects so user sees data instantly

chrome.storage.local.get({
    rj_inputText: '',
    rj_speed: 'normal',
    rj_state: 'IDLE',
    rj_results: [],
    rj_queue: [],
    rj_currentIndex: 0,
    rj_currentSubreddit: '',
}, function (data) {
    // Always restore textarea from saved input text
    if (data.rj_inputText) {
        dom.input.value = data.rj_inputText;
        updateSubCount();
    }
    if (data.rj_speed) {
        dom.speedSelect.value = data.rj_speed;
    }

    var savedResults = data.rj_results || [];
    var q = data.rj_queue || [];
    var idx = data.rj_currentIndex || 0;
    var wasActive = (data.rj_state === 'RUNNING' || data.rj_state === 'PAUSED');

    savedQueue = q;
    savedCurrentIndex = idx;

    if (savedResults.length > 0) {
        allResults = savedResults;
        renderResults(savedResults, idx, q.length || savedResults.length);

        // Detect interrupted job: worker was active but now it's IDLE after restart
        if (wasActive && idx < q.length) {
            var remaining = q.length - idx;
            dom.statusText.textContent = '⚠️ Session interrupted — ' + savedResults.length + '/' + q.length + ' processed';
            showStatsAndActions(q, idx);
        } else if (savedResults.length > 0) {
            showStatsAndActions(q, idx);
        }
    }
});

// ── Port connection ──────────────────────────────────────────────────────────

var port = chrome.runtime.connect({ name: 'popup' });

port.onMessage.addListener(function (msg) {
    switch (msg.type) {

        case MSG.GET_STATE:
            currentState = msg.state;
            if (msg.speed) dom.speedSelect.value = msg.speed;

            // Save queue info for interrupted detection
            savedQueue = msg.queue || [];
            savedCurrentIndex = msg.currentIndex || 0;

            // If still running/paused, update textarea to show the queue
            if ((msg.state === 'RUNNING' || msg.state === 'PAUSED') && msg.queue && msg.queue.length > 0) {
                dom.input.value = msg.queue.map(function (s) { return 'r/' + s; }).join('\n');
                updateSubCount();
            }

            if (msg.results && msg.results.length > 0) {
                allResults = msg.results;
                renderResults(allResults, msg.currentIndex || allResults.length, msg.total || allResults.length);
            }

            if (msg.state === 'RUNNING') {
                dom.progressSec.classList.remove('hidden');
                dom.logSection.classList.remove('hidden');
                if (msg.currentSubreddit) {
                    dom.statusText.textContent = 'Processing r/' + msg.currentSubreddit + '...';
                    dom.statusText.classList.add('pulsing');
                    var alreadyLogged = false;
                    for (var i = 0; i < allResults.length; i++) {
                        if (allResults[i].subreddit === msg.currentSubreddit) { alreadyLogged = true; break; }
                    }
                    if (!alreadyLogged) {
                        addLogEntry({ subreddit: msg.currentSubreddit, status: 'navigating', message: 'Processing...' });
                    }
                } else {
                    dom.statusText.textContent = 'Running...';
                }
                updateProgress(msg.currentIndex + 1, msg.total);
            }

            // If IDLE with incomplete queue, show interrupted state
            if (msg.state === 'IDLE' && msg.results && msg.results.length > 0) {
                showStatsAndActions(msg.queue, msg.currentIndex);
                if (msg.queue && msg.currentIndex < msg.queue.length) {
                    dom.statusText.textContent = '⚠️ Session interrupted — ' + msg.results.length + '/' + msg.queue.length + ' processed';
                }
            }

            updateUIForState();
            break;

        case MSG.STATUS:
            currentState = msg.state;
            updateUIForState();
            break;

        case MSG.PROGRESS:
            dom.progressSec.classList.remove('hidden');
            dom.logSection.classList.remove('hidden');

            if (msg.action === 'navigating') {
                dom.statusText.textContent = 'Navigating to r/' + msg.subreddit + '...';
                dom.statusText.classList.add('pulsing');
                addLogEntry({ subreddit: msg.subreddit, status: 'navigating', message: 'Opening...' });
            } else if (msg.action === 'waiting') {
                dom.statusText.textContent = 'Waiting ' + (msg.delayMs / 1000).toFixed(1) + 's before next...';
                dom.statusText.classList.remove('pulsing');
            } else if (msg.action === 'done' && msg.result) {
                dom.statusText.classList.remove('pulsing');
                allResults.push(msg.result);
                replaceLastLogEntry(msg.result);
            }
            updateProgress(msg.currentIndex + 1, msg.total);
            break;

        case MSG.DONE:
            currentState = 'IDLE';
            allResults = msg.results || allResults;
            // Merge back any preserved failed from a previous batch
            if (preservedFailed.length > 0) {
                for (var pf = 0; pf < preservedFailed.length; pf++) {
                    allResults.push(preservedFailed[pf]);
                }
                preservedFailed = [];
            }
            savedQueue = [];
            savedCurrentIndex = 0;
            dom.statusText.textContent = msg.stopped ? '⏹ Stopped by user' : '✅ All done!';
            dom.statusText.classList.remove('pulsing');
            updateUIForState();
            showStatsAndActions([], 0);
            break;
    }
});

// ── Render results ───────────────────────────────────────────────────────────

function renderResults(results, current, total) {
    dom.logSection.classList.remove('hidden');
    dom.progressSec.classList.remove('hidden');
    dom.logEntries.innerHTML = '';
    for (var i = 0; i < results.length; i++) {
        addLogEntry(results[i]);
    }
    updateProgress(current, total || results.length);
    if (currentState === 'IDLE' && results.length > 0) {
        dom.statusText.textContent = 'Last session: ' + results.length + ' subreddits processed';
    }
}

// ── Stats & Action Buttons ───────────────────────────────────────────────────
// This single function handles: stats display, Continue Remaining, and Retry Failed

function showStatsAndActions(queue, currentIdx) {
    var joined = 0, already = 0, failed = 0;
    for (var i = 0; i < allResults.length; i++) {
        if (allResults[i].status === 'joined') joined++;
        else if (allResults[i].status === 'already_joined') already++;
        else failed++;
    }
    dom.statJoined.textContent = joined;
    dom.statAlready.textContent = already;
    dom.statFailed.textContent = failed;
    dom.statsSec.classList.remove('hidden');

    // Continue Remaining: show if there are unprocessed items in queue
    var remaining = (queue && queue.length > 0 && currentIdx < queue.length)
        ? queue.slice(currentIdx)
        : [];

    if (remaining.length > 0) {
        dom.continueSec.classList.remove('hidden');
        dom.btnContinue.textContent = '▶ Continue Remaining ' + remaining.length + ' subreddits';
    } else {
        dom.continueSec.classList.add('hidden');
    }

    // Retry Failed: show if any results failed
    if (failed > 0) {
        dom.retrySec.classList.remove('hidden');
        dom.btnRetry.textContent = '🔄 Retry ' + failed + ' Failed';
    } else {
        dom.retrySec.classList.add('hidden');
    }
}

// ── UI State ─────────────────────────────────────────────────────────────────

function updateUIForState() {
    var running = currentState === 'RUNNING';
    var paused = currentState === 'PAUSED';
    var idle = currentState === 'IDLE';

    dom.btnStart.disabled = running || paused;
    dom.btnPause.disabled = !running;
    dom.btnStop.disabled = idle;
    dom.input.disabled = running || paused;
    dom.speedSelect.disabled = running || paused;
    dom.btnExtract.disabled = running || paused;

    if (paused) {
        dom.btnPause.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg> Resume';
        dom.btnPause.classList.remove('btn-warning');
        dom.btnPause.classList.add('btn-primary');
        dom.btnPause.disabled = false;
        dom.statusText.textContent = '⏸ Paused — click Resume to continue';
    } else {
        dom.btnPause.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Pause';
        dom.btnPause.classList.add('btn-warning');
        dom.btnPause.classList.remove('btn-primary');
    }
}

function updateProgress(current, total) {
    if (!total || total === 0) return;
    var pct = Math.round((current / total) * 100);
    dom.progressText.textContent = current + ' / ' + total;
    dom.progressPct.textContent = pct + '%';
    dom.progressBar.style.width = pct + '%';
}

// ── Log entries ──────────────────────────────────────────────────────────────

function addLogEntry(entry) {
    var el = document.createElement('div');
    el.className = 'log-entry status-' + entry.status;
    el.setAttribute('data-subreddit', entry.subreddit);

    var badges = {
        joined: 'JOINED', already_joined: 'MEMBER', not_found: '404',
        private: 'PRIVATE', error: 'ERROR', navigating: '→'
    };
    var badgeText = badges[entry.status] || entry.status.toUpperCase();

    el.textContent = '';
    var badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = badgeText;
    var link = document.createElement('a');
    link.className = 'sub-name sub-link';
    link.href = '#';
    link.setAttribute('data-sub', entry.subreddit);
    link.textContent = 'r/' + entry.subreddit;
    var msgSpan = document.createElement('span');
    msgSpan.className = 'log-msg';
    msgSpan.textContent = entry.message || '';
    el.appendChild(badge);
    el.appendChild(link);
    el.appendChild(msgSpan);

    var link = el.querySelector('.sub-link');
    if (link) {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            chrome.tabs.create({ url: 'https://www.reddit.com/r/' + entry.subreddit + '/' });
        });
    }

    dom.logEntries.appendChild(el);
    dom.logEntries.scrollTop = dom.logEntries.scrollHeight;
}

function addLogSeparator(text) {
    var el = document.createElement('div');
    el.className = 'log-entry log-separator';
    el.style.cssText = 'justify-content:center; opacity:0.6; font-size:11px; font-weight:600; border-top:1px solid rgba(255,255,255,0.1); padding-top:8px; margin-top:4px;';
    el.textContent = '── ' + text + ' ──';
    dom.logEntries.appendChild(el);
    dom.logEntries.scrollTop = dom.logEntries.scrollHeight;
}

function replaceLastLogEntry(entry) {
    var entries = dom.logEntries.querySelectorAll('.log-entry[data-subreddit="' + entry.subreddit + '"]');
    var last = entries[entries.length - 1];
    if (last) {
        last.className = 'log-entry status-' + entry.status;
        var badges = {
            joined: 'JOINED', already_joined: 'MEMBER', not_found: '404',
            private: 'PRIVATE', error: 'ERROR'
        };
        var badgeText = badges[entry.status] || entry.status.toUpperCase();
        last.textContent = '';
        var badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = badgeText;
        var link = document.createElement('a');
        link.className = 'sub-name sub-link';
        link.href = '#';
        link.setAttribute('data-sub', entry.subreddit);
        link.textContent = 'r/' + entry.subreddit;
        var msgSpan = document.createElement('span');
        msgSpan.className = 'log-msg';
        msgSpan.textContent = entry.message || '';
        last.appendChild(badge);
        last.appendChild(link);
        last.appendChild(msgSpan);
        var link = last.querySelector('.sub-link');
        if (link) {
            link.addEventListener('click', function (e) {
                e.preventDefault();
                chrome.tabs.create({ url: 'https://www.reddit.com/r/' + entry.subreddit + '/' });
            });
        }
    } else {
        addLogEntry(entry);
    }
}

// ── Get failed subs from current results ─────────────────────────────────────

function getFailedSubs() {
    var failed = [];
    for (var i = 0; i < allResults.length; i++) {
        var s = allResults[i].status;
        if (s === 'error' || s === 'not_found') {
            failed.push(allResults[i].subreddit);
        }
    }
    return failed;
}

// ── Get remaining subs from saved queue ──────────────────────────────────────

function getRemainingSubs() {
    if (!savedQueue || savedQueue.length === 0) return [];
    if (savedCurrentIndex >= savedQueue.length) return [];
    return savedQueue.slice(savedCurrentIndex);
}

// ── Start a sub-list as a new job ────────────────────────────────────────────
// Used by Continue Remaining, Retry Failed, and History Retry

function startSubList(subs, label) {
    if (subs.length === 0 || currentState !== 'IDLE') return;

    // Put them in the textarea
    dom.input.value = subs.map(function (s) { return 'r/' + s; }).join('\n');
    updateSubCount();

    // Visual separator in existing log
    addLogSeparator(label);

    // Hide action buttons
    dom.statsSec.classList.add('hidden');
    dom.continueSec.classList.add('hidden');
    dom.retrySec.classList.add('hidden');

    // Show progress immediately
    dom.progressSec.classList.remove('hidden');
    dom.logSection.classList.remove('hidden');
    dom.statusText.textContent = '🔄 ' + label + '...';
    dom.statusText.classList.add('pulsing');
    updateProgress(0, subs.length);

    // Reset results for this batch
    allResults = [];
    savedQueue = [];
    savedCurrentIndex = 0;

    // Collapse history
    if (historyVisible) {
        historyVisible = false;
        dom.historySec.classList.add('hidden');
        dom.btnHistory.textContent = '📜 View Job History';
    }

    chrome.runtime.sendMessage({
        type: MSG.START_JOIN,
        subreddits: subs,
        speed: dom.speedSelect.value,
        inputText: dom.input.value,
    }, function (resp) {
        if (resp && resp.ok) {
            currentState = 'RUNNING';
            updateUIForState();
        }
    });
}

// ── Button Handlers ──────────────────────────────────────────────────────────

dom.btnStart.addEventListener('click', function () {
    var subs = parseSubreddits(dom.input.value);
    if (subs.length === 0) {
        dom.statusText.textContent = '⚠️ Enter at least one subreddit';
        dom.progressSec.classList.remove('hidden');
        return;
    }

    dom.logEntries.innerHTML = '';
    dom.statsSec.classList.add('hidden');
    dom.continueSec.classList.add('hidden');
    dom.retrySec.classList.add('hidden');
    allResults = [];
    savedQueue = [];
    savedCurrentIndex = 0;

    chrome.runtime.sendMessage({
        type: MSG.START_JOIN,
        subreddits: subs,
        speed: dom.speedSelect.value,
        inputText: dom.input.value,
    }, function (resp) {
        if (resp && resp.ok) {
            currentState = 'RUNNING';
            updateUIForState();
            dom.progressSec.classList.remove('hidden');
            dom.logSection.classList.remove('hidden');
            dom.statusText.textContent = '🚀 Starting — joining ' + subs.length + ' subreddits...';
            dom.statusText.classList.add('pulsing');
            updateProgress(0, subs.length);
        }
    });
});

dom.btnPause.addEventListener('click', function () {
    if (currentState === 'PAUSED') {
        chrome.runtime.sendMessage({ type: MSG.RESUME });
    } else {
        chrome.runtime.sendMessage({ type: MSG.PAUSE });
    }
});

dom.btnStop.addEventListener('click', function () {
    chrome.runtime.sendMessage({ type: MSG.STOP });
});

// ── Continue Remaining ───────────────────────────────────────────────────────

dom.btnContinue.addEventListener('click', function () {
    var remaining = getRemainingSubs();
    if (remaining.length === 0) return;
    // Preserve failed results so Retry stays available after continue completes
    preservedFailed = [];
    for (var i = 0; i < allResults.length; i++) {
        var s = allResults[i].status;
        if (s === 'error' || s === 'not_found') {
            preservedFailed.push(allResults[i]);
        }
    }
    startSubList(remaining, 'Continuing ' + remaining.length + ' remaining');
});

// ── Retry Failed ─────────────────────────────────────────────────────────────

dom.btnRetry.addEventListener('click', function () {
    var failed = getFailedSubs();
    if (failed.length === 0) return;
    startSubList(failed, 'Retrying ' + failed.length + ' failed');
});

// ── Extract from page ────────────────────────────────────────────────────────

dom.btnExtract.addEventListener('click', function () {
    dom.btnExtract.disabled = true;
    dom.btnExtract.textContent = 'Extracting...';

    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (!tabs || !tabs[0]) {
            resetExtractBtn();
            return;
        }

        chrome.runtime.sendMessage({ type: MSG.EXTRACT_LINKS, tabId: tabs[0].id }, function (resp) {
            if (resp && resp.ok && resp.subreddits && resp.subreddits.length > 0) {
                var existing = parseSubreddits(dom.input.value);
                var merged = {};
                for (var i = 0; i < existing.length; i++) merged[existing[i].toLowerCase()] = existing[i];
                for (var j = 0; j < resp.subreddits.length; j++) merged[resp.subreddits[j].toLowerCase()] = resp.subreddits[j];
                var all = Object.values(merged);
                dom.input.value = all.map(function (s) { return 'r/' + s; }).join('\n');
                updateSubCount();
                dom.statusText.textContent = 'Extracted ' + resp.subreddits.length + ' subreddits';
                dom.progressSec.classList.remove('hidden');
            } else {
                dom.statusText.textContent = 'No subreddits found on this page';
                dom.progressSec.classList.remove('hidden');
            }
            resetExtractBtn();
        });
    });
});

function resetExtractBtn() {
    dom.btnExtract.disabled = false;
    dom.btnExtract.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">' +
        '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>' +
        '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' +
        '</svg> Extract from Page';
}

// ── Log actions ──────────────────────────────────────────────────────────────

dom.btnCopyLog.addEventListener('click', function () {
    var text = '';
    for (var i = 0; i < allResults.length; i++) {
        var r = allResults[i];
        text += '[' + r.status.toUpperCase() + '] r/' + r.subreddit + ' — ' + (r.message || '') + '\n';
    }
    navigator.clipboard.writeText(text).then(function () {
        dom.btnCopyLog.textContent = '✅ Copied!';
        setTimeout(function () { dom.btnCopyLog.textContent = '📋 Copy'; }, 1500);
    });
});

dom.btnDownloadLog.addEventListener('click', function () {
    var text = '';
    for (var i = 0; i < allResults.length; i++) {
        var r = allResults[i];
        text += '[' + r.status.toUpperCase() + '] r/' + r.subreddit + ' — ' + (r.message || '') + '\n';
    }
    var blob = new Blob([text], { type: 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'reddit-joiner-log-' + Date.now() + '.txt';
    a.click();
    URL.revokeObjectURL(url);
});

dom.btnClearLog.addEventListener('click', function () {
    dom.logEntries.innerHTML = '';
    allResults = [];
    savedQueue = [];
    savedCurrentIndex = 0;
    dom.statsSec.classList.add('hidden');
    dom.continueSec.classList.add('hidden');
    dom.retrySec.classList.add('hidden');
    dom.logSection.classList.add('hidden');
    dom.progressSec.classList.add('hidden');
    chrome.storage.local.set({
        rj_results: [],
        rj_queue: [],
        rj_currentIndex: 0,
        rj_inputText: '',
    });
});

// ── History ──────────────────────────────────────────────────────────────────

var historyVisible = false;

dom.btnHistory.addEventListener('click', function () {
    historyVisible = !historyVisible;
    if (historyVisible) {
        dom.historySec.classList.remove('hidden');
        dom.btnHistory.textContent = '📜 Hide Job History';
        loadHistory();
    } else {
        dom.historySec.classList.add('hidden');
        dom.btnHistory.textContent = '📜 View Job History';
    }
});

dom.btnClearHistory.addEventListener('click', function () {
    chrome.storage.local.set({ rj_history: [] }, function () {
        dom.historyEntries.innerHTML = '<div class="history-empty">No past jobs yet</div>';
    });
});

function loadHistory() {
    chrome.storage.local.get({ rj_history: [] }, function (data) {
        var history = data.rj_history || [];
        dom.historyEntries.innerHTML = '';

        if (history.length === 0) {
            dom.historyEntries.innerHTML = '<div class="history-empty">No past jobs yet</div>';
            return;
        }

        for (var i = 0; i < history.length; i++) {
            dom.historyEntries.appendChild(createHistoryCard(history[i]));
        }
    });
}

function formatDate(ts) {
    var d = new Date(ts);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var h = d.getHours();
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    var min = d.getMinutes();
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' + h + ':' + (min < 10 ? '0' : '') + min + ' ' + ampm;
}

function createHistoryCard(job) {
    var card = document.createElement('div');
    card.className = 'history-job';

    // Show "partial" indicator if job was interrupted
    var isPartial = job.remaining && job.remaining.length > 0;
    var countLabel = isPartial
        ? job.processed + '/' + job.total + ' (interrupted)'
        : job.total + ' subs';

    card.textContent = '';
    var header = document.createElement('div');
    header.className = 'history-job-header';
    var dateSpan = document.createElement('span');
    dateSpan.className = 'history-job-date';
    dateSpan.textContent = formatDate(job.timestamp);
    var countSpan = document.createElement('span');
    countSpan.className = 'history-job-count';
    countSpan.textContent = countLabel;
    header.appendChild(dateSpan);
    header.appendChild(countSpan);
    var statsDiv = document.createElement('div');
    statsDiv.className = 'history-job-stats';
    var sJoin = document.createElement('span');
    sJoin.className = 'hjs-joined';
    sJoin.textContent = '✓ ' + job.joined;
    var sAlready = document.createElement('span');
    sAlready.className = 'hjs-already';
    sAlready.textContent = '● ' + job.already;
    var sFail = document.createElement('span');
    sFail.className = 'hjs-failed';
    sFail.textContent = '✗ ' + job.failed;
    statsDiv.appendChild(sJoin);
    statsDiv.appendChild(sAlready);
    statsDiv.appendChild(sFail);
    card.appendChild(header);
    card.appendChild(statsDiv);

    // Click to expand/collapse detail
    var detailEl = null;
    card.addEventListener('click', function (e) {
        if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;

        if (detailEl) {
            card.removeChild(detailEl);
            detailEl = null;
            return;
        }

        detailEl = document.createElement('div');
        detailEl.className = 'history-job-detail';

        var results = job.results || [];
        for (var i = 0; i < results.length; i++) {
            var r = results[i];
            var badgeClass = 'hdb-failed';
            var label = r.status.toUpperCase();
            if (r.status === 'joined') { badgeClass = 'hdb-joined'; label = 'JOINED'; }
            else if (r.status === 'already_joined') { badgeClass = 'hdb-already'; label = 'MEMBER'; }

            var entryEl = document.createElement('div');
            entryEl.className = 'hd-entry';
            entryEl.textContent = '';
            var hdBadge = document.createElement('span');
            hdBadge.className = 'hd-badge ' + badgeClass;
            hdBadge.textContent = label;
            var subLink = document.createElement('a');
            subLink.className = 'sub-link';
            subLink.href = '#';
            subLink.setAttribute('data-sub', r.subreddit);
            subLink.textContent = 'r/' + r.subreddit;
            entryEl.appendChild(hdBadge);
            entryEl.appendChild(subLink);

            (function (sub) {
                var link = entryEl.querySelector('.sub-link');
                if (link) {
                    link.addEventListener('click', function (e) {
                        e.preventDefault();
                        e.stopPropagation();
                        chrome.tabs.create({ url: 'https://www.reddit.com/r/' + sub + '/' });
                    });
                }
            })(r.subreddit);

            detailEl.appendChild(entryEl);
        }

        // Actions row
        var actionsEl = document.createElement('div');
        actionsEl.className = 'history-job-actions';
        var hasActions = false;

        // Continue remaining from this history entry
        var remaining = job.remaining || [];
        if (remaining.length > 0) {
            var contBtn = document.createElement('button');
            contBtn.className = 'btn btn-primary btn-small';
            contBtn.textContent = '▶ Continue ' + remaining.length + ' remaining';
            contBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                startSubList(remaining, 'Continuing ' + remaining.length + ' from history');
            });
            actionsEl.appendChild(contBtn);
            hasActions = true;
        }

        // Retry failed from this history entry
        var failedInJob = [];
        for (var j = 0; j < results.length; j++) {
            if (results[j].status === 'error' || results[j].status === 'not_found') {
                failedInJob.push(results[j].subreddit);
            }
        }
        if (failedInJob.length > 0) {
            var retryBtn = document.createElement('button');
            retryBtn.className = 'btn btn-warning btn-small';
            retryBtn.textContent = '🔄 Retry ' + failedInJob.length + ' failed';
            retryBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                startSubList(failedInJob, 'Retrying ' + failedInJob.length + ' from history');
            });
            actionsEl.appendChild(retryBtn);
            hasActions = true;
        }

        if (hasActions) {
            detailEl.appendChild(actionsEl);
        }

        card.appendChild(detailEl);
    });

    return card;
}

updateSubCount();
