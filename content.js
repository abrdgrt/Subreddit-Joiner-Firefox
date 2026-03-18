// Content Script - Reddit Joiner
// Injected into Reddit subreddit page to find and click Join button.
// Uses MutationObserver + polling for fast detection.
// Sends result via chrome.runtime.sendMessage.

(async function joinSubreddit() {
    var subreddit = 'unknown';

    try {
        var url = window.location.href;
        var m = url.match(/reddit\.com\/r\/([A-Za-z0-9_]+)/i);
        if (m) subreddit = m[1];

        // Fallback: read from meta tag
        if (subreddit === 'unknown') {
            var ogUrl = document.querySelector('meta[property="og:url"]');
            if (ogUrl && ogUrl.content) {
                var m2 = ogUrl.content.match(/\/r\/([A-Za-z0-9_]+)/i);
                if (m2) subreddit = m2[1];
            }
        }

        function sleep(ms) {
            return new Promise(function (r) { setTimeout(r, ms); });
        }

        function send(status, message) {
            console.log('[RedditJoiner] r/' + subreddit + ': [' + status + '] ' + message);
            chrome.runtime.sendMessage({
                type: 'JOIN_RESULT',
                result: { status: status, subreddit: subreddit, message: message }
            });
        }

        // Drill through nested shadow DOM to find the button
        // shreddit-subreddit-header-buttons > shadow > shreddit-join-button > shadow > button
        function getButton() {
            var host = document.querySelector('shreddit-subreddit-header-buttons');
            if (!host || !host.shadowRoot) return null;

            var sjb = host.shadowRoot.querySelector('shreddit-join-button');
            if (!sjb) sjb = host.shadowRoot.querySelector('faceplate-tracker > shreddit-join-button');
            if (!sjb) sjb = host.shadowRoot.querySelector('div > faceplate-tracker > shreddit-join-button');
            if (!sjb || !sjb.shadowRoot) return null;

            return sjb.shadowRoot.querySelector('button') || null;
        }

        // Wait for button using MutationObserver + polling
        function waitForButton(timeoutMs) {
            timeoutMs = timeoutMs || 12000;
            return new Promise(function (resolve) {
                var immediate = getButton();
                if (immediate) return resolve(immediate);

                var resolved = false;
                var observer = null;
                var interval = null;

                function done(btn) {
                    if (resolved) return;
                    resolved = true;
                    clearTimeout(timer);
                    if (observer) observer.disconnect();
                    if (interval) clearInterval(interval);
                    resolve(btn);
                }

                var timer = setTimeout(function () { done(null); }, timeoutMs);

                // MutationObserver for DOM changes
                observer = new MutationObserver(function () {
                    var btn = getButton();
                    if (btn) done(btn);
                });
                observer.observe(document.body, { childList: true, subtree: true });

                // Poll every 600ms as fallback (shadow DOM changes aren't always caught)
                interval = setInterval(function () {
                    var btn = getButton();
                    if (btn) done(btn);
                }, 600);
            });
        }

        // Brief settle
        await sleep(600);

        // Check for 404 / banned / private
        var pageText = (document.body && document.body.innerText) ? document.body.innerText.substring(0, 4000) : '';
        var pageTitle = (document.title || '').toLowerCase();
        var pageLower = pageText.toLowerCase();

        var deadSignals = [
            'page not found',
            'no communities on reddit with that name',
            'community may have been banned',
            'community has been banned',
            'seem to be anything here',
            'any communities'
        ];

        for (var i = 0; i < deadSignals.length; i++) {
            if (pageTitle.indexOf(deadSignals[i]) !== -1 || pageLower.indexOf(deadSignals[i]) !== -1) {
                return send('not_found', 'Subreddit does not exist or is banned');
            }
        }

        if (pageLower.indexOf('community is private') !== -1 || pageLower.indexOf('must be invited') !== -1) {
            return send('private', 'Subreddit is private');
        }

        // NSFW gate
        var nsfwBtn = document.querySelector('button[name="over18"][value="yes"]');
        if (!nsfwBtn) nsfwBtn = document.querySelector('[data-testid="content-gate"] button');
        if (!nsfwBtn) {
            var allButtons = document.querySelectorAll('button');
            for (var n = 0; n < allButtons.length; n++) {
                var nt = allButtons[n].textContent.trim().toLowerCase();
                if (nt === 'yes' || nt === 'continue') { nsfwBtn = allButtons[n]; break; }
            }
        }
        if (nsfwBtn) {
            nsfwBtn.click();
            await sleep(2000);
        }

        // Wait for join button
        console.log('[RedditJoiner] Waiting for join button...');
        var btn = await waitForButton(12000);

        if (btn) {
            var btnText = btn.textContent.trim().toLowerCase();
            console.log('[RedditJoiner] Button found: "' + btnText + '"');

            // Already joined
            if (btnText === 'joined' || btnText === 'leave' || btnText === 'leave community') {
                return send('already_joined', 'Already a member');
            }

            // Join
            if (btnText === 'join' || btnText === 'join community') {
                btn.click();
                console.log('[RedditJoiner] Clicked Join');

                // Verify state change (check every 300ms for up to 5s)
                var confirmed = await new Promise(function (resolve) {
                    var checks = 0;
                    var iv = setInterval(function () {
                        checks++;
                        var b = getButton();
                        if (b) {
                            var t = b.textContent.trim().toLowerCase();
                            if (t === 'joined' || t === 'leave') {
                                clearInterval(iv);
                                resolve(true);
                                return;
                            }
                        }
                        if (checks > 16) {
                            clearInterval(iv);
                            resolve(false);
                        }
                    }, 300);
                });

                return send('joined', confirmed ? 'Successfully joined' : 'Clicked join (unverified)');
            }

            return send('error', 'Button found but unexpected text: "' + btnText + '"');
        }

        // Fallbacks for non-shreddit UI
        console.log('[RedditJoiner] Primary path failed, trying fallbacks...');

        var allBtns = document.querySelectorAll('button');
        var joinFb = null;
        var alreadyFb = null;

        for (var j = 0; j < allBtns.length; j++) {
            var bt = allBtns[j].textContent.trim().toLowerCase();
            if (bt === 'join' || bt === 'join community') { joinFb = allBtns[j]; }
            if (bt === 'joined' || bt === 'leave' || bt === 'leave community') { alreadyFb = allBtns[j]; }
        }

        if (alreadyFb && !joinFb) {
            return send('already_joined', 'Already a member');
        }

        var oldBtn = document.querySelector('.subscribe-button .add');
        var fallback = joinFb || oldBtn;

        if (fallback) {
            fallback.click();
            await sleep(2500);
            return send('joined', 'Joined via fallback (unverified)');
        }

        return send('error', 'Could not find the Join button');

    } catch (err) {
        console.error('[RedditJoiner] Fatal error:', err);
        chrome.runtime.sendMessage({
            type: 'JOIN_RESULT',
            result: { status: 'error', subreddit: subreddit, message: 'Script error: ' + err.message }
        });
    }
})();
