// Progress Widget - Injected on all Reddit pages
// Shows a floating mini progress card so users can monitor join progress
// without opening the extension popup.

(function () {
    // Prevent double-injection
    if (document.getElementById('rj-progress-widget')) return;

    // ── Build the widget ─────────────────────────────────────────────────────

    var WIDGET_ID = 'rj-progress-widget';

    var style = document.createElement('style');
    style.textContent = '' +
        '#' + WIDGET_ID + ' {' +
        '  position: fixed;' +
        '  bottom: 20px;' +
        '  right: 20px;' +
        '  z-index: 2147483647;' +
        '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;' +
        '  font-size: 13px;' +
        '  color: #e8e8ed;' +
        '  pointer-events: auto;' +
        '  transition: opacity 0.3s ease, transform 0.3s ease;' +
        '}' +
        '#' + WIDGET_ID + '.rj-hidden {' +
        '  opacity: 0;' +
        '  transform: translateY(10px) scale(0.95);' +
        '  pointer-events: none;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-card {' +
        '  background: rgba(14, 14, 16, 0.95);' +
        '  border: 1px solid rgba(255, 69, 0, 0.3);' +
        '  border-radius: 12px;' +
        '  padding: 12px 16px;' +
        '  min-width: 220px;' +
        '  max-width: 280px;' +
        '  backdrop-filter: blur(12px);' +
        '  box-shadow: 0 8px 32px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,69,0,0.1);' +
        '}' +
        '#' + WIDGET_ID + ' .rj-header {' +
        '  display: flex;' +
        '  align-items: center;' +
        '  justify-content: space-between;' +
        '  margin-bottom: 8px;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-title {' +
        '  font-size: 11px;' +
        '  font-weight: 700;' +
        '  text-transform: uppercase;' +
        '  letter-spacing: 0.5px;' +
        '  background: linear-gradient(135deg, #FF6B35, #FF4500);' +
        '  -webkit-background-clip: text;' +
        '  background-clip: text;' +
        '  -webkit-text-fill-color: transparent;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-close {' +
        '  background: none;' +
        '  border: none;' +
        '  color: #8a8a9a;' +
        '  cursor: pointer;' +
        '  font-size: 16px;' +
        '  padding: 0 0 0 8px;' +
        '  line-height: 1;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-close:hover { color: #e8e8ed; }' +
        '#' + WIDGET_ID + ' .rj-status {' +
        '  font-size: 12px;' +
        '  color: #ccc;' +
        '  margin-bottom: 8px;' +
        '  white-space: nowrap;' +
        '  overflow: hidden;' +
        '  text-overflow: ellipsis;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-bar-track {' +
        '  width: 100%;' +
        '  height: 5px;' +
        '  background: rgba(255,255,255,0.08);' +
        '  border-radius: 10px;' +
        '  overflow: hidden;' +
        '  margin-bottom: 6px;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-bar-fill {' +
        '  height: 100%;' +
        '  width: 0%;' +
        '  background: linear-gradient(90deg, #FF6B35, #FF4500);' +
        '  border-radius: 10px;' +
        '  transition: width 0.4s ease;' +
        '  box-shadow: 0 0 8px rgba(255,69,0,0.3);' +
        '}' +
        '#' + WIDGET_ID + ' .rj-stats {' +
        '  display: flex;' +
        '  gap: 12px;' +
        '  font-size: 11px;' +
        '  font-weight: 600;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-s-joined { color: #22c55e; }' +
        '#' + WIDGET_ID + ' .rj-s-failed { color: #ef4444; }' +
        '#' + WIDGET_ID + ' .rj-s-progress { color: #8a8a9a; }' +
        '#' + WIDGET_ID + ' .rj-done-msg {' +
        '  font-size: 12px;' +
        '  font-weight: 600;' +
        '  color: #22c55e;' +
        '  text-align: center;' +
        '  padding: 4px 0;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-minimized {' +
        '  background: rgba(14, 14, 16, 0.92);' +
        '  border: 1px solid rgba(255, 69, 0, 0.3);' +
        '  border-radius: 24px;' +
        '  padding: 6px 14px;' +
        '  cursor: pointer;' +
        '  display: flex;' +
        '  align-items: center;' +
        '  gap: 8px;' +
        '  backdrop-filter: blur(12px);' +
        '  box-shadow: 0 4px 16px rgba(0,0,0,0.4);' +
        '  transition: border-color 0.2s ease;' +
        '}' +
        '#' + WIDGET_ID + ' .rj-minimized:hover {' +
        '  border-color: rgba(255, 69, 0, 0.6);' +
        '}' +
        '#' + WIDGET_ID + ' .rj-mini-dot {' +
        '  width: 8px;' +
        '  height: 8px;' +
        '  border-radius: 50%;' +
        '  background: #FF4500;' +
        '  animation: rj-pulse 1.5s ease-in-out infinite;' +
        '}' +
        '@keyframes rj-pulse {' +
        '  0%, 100% { opacity: 1; transform: scale(1); }' +
        '  50% { opacity: 0.5; transform: scale(0.8); }' +
        '}' +
        '#' + WIDGET_ID + ' .rj-mini-text {' +
        '  font-size: 12px;' +
        '  font-weight: 600;' +
        '  color: #e8e8ed;' +
        '}';

    document.head.appendChild(style);

    var widget = document.createElement('div');
    widget.id = WIDGET_ID;
    widget.classList.add('rj-hidden');

    var joined = 0, failed = 0, current = 0, total = 0;
    var isMinimized = false;
    var isVisible = false;
    var hideTimer = null;

    function render() {
        if (isMinimized) {
            widget.textContent = '';
            var minDiv = document.createElement('div');
            minDiv.className = 'rj-minimized';
            var dot = document.createElement('div');
            dot.className = 'rj-mini-dot';
            var txt = document.createElement('span');
            txt.className = 'rj-mini-text';
            txt.textContent = current + '/' + total;
            minDiv.appendChild(dot);
            minDiv.appendChild(txt);
            widget.appendChild(minDiv);
            var minCard = widget.querySelector('.rj-minimized');
            if (minCard) {
                minCard.addEventListener('click', function () {
                    isMinimized = false;
                    render();
                });
            }
            return;
        }

        var pct = total > 0 ? Math.round((current / total) * 100) : 0;
        widget.textContent = '';
        var card = document.createElement('div');
        card.className = 'rj-card';
        var header = document.createElement('div');
        header.className = 'rj-header';
        var title = document.createElement('span');
        title.className = 'rj-title';
        title.textContent = 'Reddit Joiner';
        var closebtn = document.createElement('button');
        closebtn.className = 'rj-close';
        closebtn.title = 'Minimize';
        closebtn.textContent = '−';
        header.appendChild(title);
        header.appendChild(closebtn);
        var status = document.createElement('div');
        status.className = 'rj-status';
        status.id = 'rj-w-status';
        status.textContent = 'Ready';
        var barTrack = document.createElement('div');
        barTrack.className = 'rj-bar-track';
        var barFill = document.createElement('div');
        barFill.className = 'rj-bar-fill';
        barFill.id = 'rj-w-bar';
        barFill.style.width = pct + '%';
        barTrack.appendChild(barFill);
        var stats = document.createElement('div');
        stats.className = 'rj-stats';
        var sProg = document.createElement('span');
        sProg.className = 'rj-s-progress';
        sProg.textContent = current + '/' + total;
        var sJoin = document.createElement('span');
        sJoin.className = 'rj-s-joined';
        sJoin.textContent = '✓ ' + joined;
        var sFail = document.createElement('span');
        sFail.className = 'rj-s-failed';
        sFail.textContent = '✗ ' + failed;
        stats.appendChild(sProg);
        stats.appendChild(sJoin);
        stats.appendChild(sFail);
        card.appendChild(header);
        card.appendChild(status);
        card.appendChild(barTrack);
        card.appendChild(stats);
        widget.appendChild(card);

        var closeBtn = widget.querySelector('.rj-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                isMinimized = true;
                render();
            });
        }
    }

    function show() {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        if (!isVisible) {
            isVisible = true;
            widget.classList.remove('rj-hidden');
        }
    }

    function hideAfterDelay(ms) {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            isVisible = false;
            widget.classList.add('rj-hidden');
        }, ms || 5000);
    }

    function updateStatus(text) {
        var el = document.getElementById('rj-w-status');
        if (el) el.textContent = text;
    }

    function updateBar(pct) {
        var el = document.getElementById('rj-w-bar');
        if (el) el.style.width = pct + '%';
    }

    render();
    document.body.appendChild(widget);

    // ── Listen for messages from background ──────────────────────────────────

    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
        if (!msg || !msg.type) return;

        switch (msg.type) {

            case 'RJ_WIDGET_PROGRESS':
                show();
                current = (msg.currentIndex || 0) + 1;
                total = msg.total || 0;

                if (msg.action === 'navigating') {
                    updateStatus('Joining r/' + msg.subreddit + '...');
                } else if (msg.action === 'waiting') {
                    updateStatus('Waiting ' + ((msg.delayMs || 0) / 1000).toFixed(1) + 's...');
                } else if (msg.action === 'done' && msg.result) {
                    if (msg.result.status === 'joined') joined++;
                    else if (msg.result.status !== 'already_joined') failed++;
                    updateStatus('Done: r/' + msg.subreddit);
                }

                var pct = total > 0 ? Math.round((current / total) * 100) : 0;
                updateBar(pct);

                // Update stats in card
                if (!isMinimized) {
                    var statsEl = widget.querySelector('.rj-stats');
                    if (statsEl) {
                        statsEl.textContent = '';
                        var sProg = document.createElement('span');
                        sProg.className = 'rj-s-progress';
                        sProg.textContent = current + '/' + total;
                        var sJoin = document.createElement('span');
                        sJoin.className = 'rj-s-joined';
                        sJoin.textContent = '✓ ' + joined;
                        var sFail = document.createElement('span');
                        sFail.className = 'rj-s-failed';
                        sFail.textContent = '✗ ' + failed;
                        statsEl.appendChild(sProg);
                        statsEl.appendChild(sJoin);
                        statsEl.appendChild(sFail);
                    }
                } else {
                    var miniText = widget.querySelector('.rj-mini-text');
                    if (miniText) miniText.textContent = current + '/' + total;
                }
                break;

            case 'RJ_WIDGET_START':
                joined = 0;
                failed = 0;
                current = 0;
                total = msg.total || 0;
                isMinimized = false;
                render();
                show();
                updateStatus('Starting — ' + total + ' subreddits...');
                break;

            case 'RJ_WIDGET_DONE':
                show();
                current = total;
                if (!isMinimized) {
                    updateBar(100);
                    updateStatus(msg.stopped ? '⏹ Stopped' : '✅ All done! ' + joined + ' joined');
                }
                render();
                // Show completion then auto-hide
                var doneStatus = widget.querySelector('.rj-status') || document.getElementById('rj-w-status');
                if (doneStatus) {
                    doneStatus.textContent = msg.stopped ? '⏹ Stopped' : '✅ All done! ' + joined + ' joined';
                }
                hideAfterDelay(8000);
                break;

            case 'RJ_WIDGET_HIDE':
                isVisible = false;
                widget.classList.add('rj-hidden');
                break;
        }
    });

})();
