// Background Script - Reddit Joiner (Firefox MV2)
// Orchestrates the join queue with full state persistence.
// All state is saved to chrome.storage.local after every action
// so it survives background page unloading.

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

var STATUS = {
    JOINED: 'joined',
    ALREADY_JOINED: 'already_joined',
    NOT_FOUND: 'not_found',
    PRIVATE: 'private',
    ERROR: 'error',
};

var STATE = {
    IDLE: 'IDLE',
    RUNNING: 'RUNNING',
    PAUSED: 'PAUSED',
};

var SPEED = {
    slow: { min: 7000, max: 14000 },
    normal: { min: 4000, max: 8000 },
    fast: { min: 2000, max: 4500 },
};

// ── In-memory State ──────────────────────────────────────────────────────────

var currentState = STATE.IDLE;
var queue = [];
var results = [];
var currentIndex = 0;
var workerTabId = null;
var speed = 'normal';
var popupPort = null;
var pauseResolver = null;
var joinResultResolver = null;
var currentSubreddit = '';

function randomDelay() {
    var s = SPEED[speed] || SPEED.normal;
    return s.min + Math.random() * (s.max - s.min);
}

function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
}

function waitForUnpause() {
    if (currentState !== STATE.PAUSED) return Promise.resolve();
    return new Promise(function (resolve) { pauseResolver = resolve; });
}

// ── State Persistence ────────────────────────────────────────────────────────

function saveState() {
    chrome.storage.local.set({
        rj_state: currentState,
        rj_queue: queue,
        rj_results: results,
        rj_currentIndex: currentIndex,
        rj_speed: speed,
        rj_currentSubreddit: currentSubreddit,
        rj_lastUpdated: Date.now(),
    });
}

function loadState() {
    return new Promise(function (resolve) {
        chrome.storage.local.get({
            rj_state: STATE.IDLE,
            rj_queue: [],
            rj_results: [],
            rj_currentIndex: 0,
            rj_speed: 'normal',
            rj_lastUpdated: 0,
        }, function (data) {
            // Worker restarted — can't resume loop, but preserve all data
            // so popup can detect the interrupted state and offer "Continue"
            if (data.rj_state === STATE.RUNNING || data.rj_state === STATE.PAUSED) {
                currentState = STATE.IDLE;
            } else {
                currentState = data.rj_state;
            }
            queue = data.rj_queue || [];
            results = data.rj_results || [];
            currentIndex = data.rj_currentIndex || 0;
            speed = data.rj_speed || 'normal';
            resolve();
        });
    });
}

// Save joined subreddits to a persistent list
function saveJoinedList() {
    var joinedSubs = [];
    for (var i = 0; i < results.length; i++) {
        if (results[i].status === 'joined' || results[i].status === 'already_joined') {
            joinedSubs.push(results[i].subreddit);
        }
    }
    if (joinedSubs.length === 0) return;

    chrome.storage.local.get({ joinedSubreddits: [] }, function (data) {
        var existing = data.joinedSubreddits || [];
        var merged = {};
        for (var i = 0; i < existing.length; i++) merged[existing[i].toLowerCase()] = existing[i];
        for (var j = 0; j < joinedSubs.length; j++) merged[joinedSubs[j].toLowerCase()] = joinedSubs[j];
        chrome.storage.local.set({ joinedSubreddits: Object.values(merged) });
    });
}

// Archive a completed/stopped/interrupted job into history (capped at 50)
function saveJobToHistory() {
    if (results.length === 0) return;
    var joined = 0, already = 0, failed = 0;
    for (var i = 0; i < results.length; i++) {
        if (results[i].status === 'joined') joined++;
        else if (results[i].status === 'already_joined') already++;
        else failed++;
    }
    // remaining = subs in queue that were never processed
    var remaining = [];
    for (var r = currentIndex; r < queue.length; r++) {
        remaining.push(queue[r]);
    }
    var entry = {
        timestamp: Date.now(),
        total: queue.length,       // original intended total
        processed: results.length, // how many were actually processed
        joined: joined,
        already: already,
        failed: failed,
        remaining: remaining,      // unprocessed subs for "Continue"
        results: results.slice(),
    };
    chrome.storage.local.get({ rj_history: [] }, function (data) {
        var history = data.rj_history || [];
        history.unshift(entry);
        if (history.length > 50) history = history.slice(0, 50);
        chrome.storage.local.set({ rj_history: history });
    });
}

// Load state on background script startup
loadState();

// ── Communication ────────────────────────────────────────────────────────────

function broadcast(type, data) {
    var message = Object.assign({ type: type }, data);
    if (popupPort) {
        try { popupPort.postMessage(message); } catch (e) { popupPort = null; }
    }
    broadcastToRedditTabs(type, data);
}

function broadcastToRedditTabs(type, data) {
    var widgetType = null;
    if (type === MSG.PROGRESS) widgetType = 'RJ_WIDGET_PROGRESS';
    else if (type === MSG.DONE) widgetType = 'RJ_WIDGET_DONE';
    else return;

    var widgetMsg = Object.assign({ type: widgetType }, data);
    chrome.tabs.query({ url: '*://*.reddit.com/*' }, function (tabs) {
        if (!tabs) return;
        for (var i = 0; i < tabs.length; i++) {
            if (tabs[i].id !== workerTabId) {
                chrome.tabs.sendMessage(tabs[i].id, widgetMsg);
            }
        }
    });
}

chrome.runtime.onConnect.addListener(function (port) {
    if (port.name === 'popup') {
        popupPort = port;
        port.onDisconnect.addListener(function () { popupPort = null; });

        // Send current state immediately
        port.postMessage({
            type: MSG.GET_STATE,
            state: currentState,
            results: results,
            queue: queue,
            currentIndex: currentIndex,
            total: queue.length,
            currentSubreddit: currentSubreddit,
            speed: speed,
        });
    }
});

// ── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    switch (msg.type) {

        case MSG.START_JOIN:
            if (currentState === STATE.RUNNING) {
                sendResponse({ ok: false, error: 'Already running' });
                return;
            }
            queue = msg.subreddits || [];
            speed = msg.speed || 'normal';
            results = [];
            currentIndex = 0;
            currentSubreddit = '';
            currentState = STATE.RUNNING;
            chrome.storage.local.set({ rj_inputText: msg.inputText || '' });
            saveState();
            // Notify widget
            chrome.tabs.query({ url: '*://*.reddit.com/*' }, function (tabs) {
                if (!tabs) return;
                for (var i = 0; i < tabs.length; i++) {
                    chrome.tabs.sendMessage(tabs[i].id, {
                        type: 'RJ_WIDGET_START',
                        total: queue.length,
                    });
                }
            });
            sendResponse({ ok: true });
            runJoinLoop();
            break;

        case MSG.PAUSE:
            if (currentState === STATE.RUNNING) {
                currentState = STATE.PAUSED;
                saveState();
                broadcast(MSG.STATUS, { state: STATE.PAUSED });
            }
            sendResponse({ ok: true });
            break;

        case MSG.RESUME:
            if (currentState === STATE.PAUSED) {
                currentState = STATE.RUNNING;
                saveState();
                broadcast(MSG.STATUS, { state: STATE.RUNNING });
                if (pauseResolver) { pauseResolver(); pauseResolver = null; }
            }
            sendResponse({ ok: true });
            break;

        case MSG.STOP:
            currentState = STATE.IDLE;
            if (pauseResolver) { pauseResolver(); pauseResolver = null; }
            if (joinResultResolver) {
                joinResultResolver({ status: 'error', subreddit: currentSubreddit, message: 'Stopped by user' });
            }
            saveState();
            saveJoinedList();
            saveJobToHistory();
            broadcast(MSG.DONE, { results: results, stopped: true });
            sendResponse({ ok: true });
            break;

        case MSG.EXTRACT_LINKS:
            extractLinksFromTab(msg.tabId).then(function (subs) {
                sendResponse({ ok: true, subreddits: subs });
            });
            return true;

        case MSG.GET_STATE:
            sendResponse({
                state: currentState,
                results: results,
                queue: queue,
                currentIndex: currentIndex,
                total: queue.length,
                currentSubreddit: currentSubreddit,
                speed: speed,
            });
            break;

        case 'JOIN_RESULT':
            if (joinResultResolver && msg.result) {
                joinResultResolver(msg.result);
            }
            break;
    }
});

// ── Tab Helpers ──────────────────────────────────────────────────────────────

function waitForTabLoad(tabId) {
    return new Promise(function (resolve) {
        var timeout = setTimeout(function () {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
        }, 30000);

        function listener(updatedTabId, changeInfo) {
            if (updatedTabId === tabId && changeInfo.status === 'complete') {
                clearTimeout(timeout);
                chrome.tabs.onUpdated.removeListener(listener);
                resolve();
            }
        }
        chrome.tabs.onUpdated.addListener(listener);
    });
}

function navigateTab(tabId, url) {
    return new Promise(function (resolve) {
        chrome.tabs.update(tabId, { url: url }, function () {
            waitForTabLoad(tabId).then(function () {
                return sleep(1500);
            }).then(resolve);
        });
    });
}

function getOrCreateWorkerTab() {
    return new Promise(function (resolve) {
        if (workerTabId) {
            chrome.tabs.get(workerTabId, function (tab) {
                if (chrome.runtime.lastError || !tab) {
                    workerTabId = null;
                    createTab().then(resolve);
                } else {
                    resolve(workerTabId);
                }
            });
        } else {
            createTab().then(resolve);
        }
    });
}

function createTab() {
    return new Promise(function (resolve) {
        chrome.tabs.create({ url: 'about:blank', active: true }, function (tab) {
            workerTabId = tab.id;
            resolve(workerTabId);
        });
    });
}

// ── Wait for Content Script Result ───────────────────────────────────────────

function waitForJoinResult(sub, timeoutMs) {
    timeoutMs = timeoutMs || 25000;
    return new Promise(function (resolve) {
        var timer = setTimeout(function () {
            joinResultResolver = null;
            resolve({ status: 'error', subreddit: sub, message: 'Timed out waiting for content script' });
        }, timeoutMs);

        joinResultResolver = function (result) {
            clearTimeout(timer);
            joinResultResolver = null;
            resolve(result);
        };
    });
}

// ── Core Join Loop ───────────────────────────────────────────────────────────

function runJoinLoop() {
    getOrCreateWorkerTab().then(function (tabId) {

        function processNext(i) {
            if (i >= queue.length || currentState === STATE.IDLE) {
                // Done
                currentState = STATE.IDLE;
                saveState();
                saveJoinedList();
                saveJobToHistory();
                broadcast(MSG.DONE, { results: results, stopped: false });

                // Close worker tab
                if (workerTabId) {
                    chrome.tabs.remove(workerTabId, function () {});
                    workerTabId = null;
                }
                return;
            }

            // Check pause
            var pausePromise = (currentState === STATE.PAUSED) ? waitForUnpause() : Promise.resolve();

            pausePromise.then(function () {
                if (currentState === STATE.IDLE) return;

                currentIndex = i;
                var sub = queue[i];
                currentSubreddit = sub;
                var redditUrl = 'https://www.reddit.com/r/' + sub + '/';

                broadcast(MSG.PROGRESS, {
                    currentIndex: i,
                    total: queue.length,
                    subreddit: sub,
                    action: 'navigating',
                });

                var entry = { subreddit: sub, status: STATUS.ERROR, message: '' };

                return navigateTab(tabId, redditUrl).then(function () {
                    var resultPromise = waitForJoinResult(sub, 25000);

                    // Firefox MV2: use browser.tabs.executeScript instead of chrome.scripting
                    return browser.tabs.executeScript(tabId, {
                        file: 'content.js',
                    }).then(function () {
                        return resultPromise;
                    });
                }).then(function (result) {
                    if (result) {
                        entry = result;
                        if (entry.subreddit === 'unknown') entry.subreddit = sub;
                    }
                }).catch(function (err) {
                    entry.message = (err && err.message) ? err.message : 'Injection failed';
                }).then(function () {
                    results.push(entry);
                    currentIndex = i + 1;
                    saveState(); // Save after every join

                    broadcast(MSG.PROGRESS, {
                        currentIndex: i,
                        total: queue.length,
                        subreddit: sub,
                        action: 'done',
                        result: entry,
                    });

                    // Delay before next
                    if (i < queue.length - 1 && currentState === STATE.RUNNING) {
                        var delay = randomDelay();
                        broadcast(MSG.PROGRESS, {
                            currentIndex: i,
                            total: queue.length,
                            subreddit: sub,
                            action: 'waiting',
                            delayMs: Math.round(delay),
                        });
                        return sleep(delay);
                    }
                }).then(function () {
                    processNext(i + 1);
                });
            });
        }

        processNext(currentIndex);
    });
}

// ── Link Extraction ──────────────────────────────────────────────────────────

function extractLinksFromTab(tabId) {
    // Firefox MV2: use browser.tabs.executeScript instead of chrome.scripting
    return browser.tabs.executeScript(tabId, {
        file: 'extractor.js',
    }).then(function (results) {
        if (results && results[0]) {
            return results[0];
        }
        return [];
    }).catch(function (err) {
        console.error('Extraction failed:', err);
        return [];
    });
}
