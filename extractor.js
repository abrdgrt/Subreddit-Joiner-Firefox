// ── Extractor Content Script ──────────────────────────────────────────────────
// Injected on-demand into the active tab to scrape subreddit links from the DOM.

(function extractSubreddits() {
    const seen = new Set();
    const pattern = /(?:https?:\/\/)?(?:www\.)?reddit\.com\/r\/([A-Za-z0-9_]+)/gi;

    // 1. Scan all anchor hrefs
    document.querySelectorAll('a[href]').forEach(a => {
        const href = a.href || '';
        let m;
        while ((m = pattern.exec(href)) !== null) {
            seen.add(m[1].toLowerCase());
        }
        pattern.lastIndex = 0;
    });

    // 2. Also scan visible text for r/SubredditName mentions
    const bodyText = document.body.innerText || '';
    const textPattern = /(?:^|\s)r\/([A-Za-z0-9_]{2,21})(?:\s|$|[.,;!?)}\]])/gm;
    let tm;
    while ((tm = textPattern.exec(bodyText)) !== null) {
        seen.add(tm[1].toLowerCase());
    }

    return Array.from(seen).sort();
})();
