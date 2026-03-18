# 🚀 Subreddit Auto Joiner (Firefox Addon)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)](https://github.com/ayoola/subreddit-joiner-firefox)
[![Platform](https://img.shields.io/badge/platform-Firefox-orange.svg)](https://www.mozilla.org/firefox/)

A powerful, reliable, and privacy-focused Firefox addon to bulk join Reddit subreddits with smart anti-detection delays and full session recovery.

---

## ✨ Key Features

- **📦 Bulk Join**: Paste a list of subreddits (one per line) and join them all at once.
- **🛡️ Anti-Detection**: Randomized delay intervals between actions to mimic human behavior and prevent Reddit rate limits.
- **🕒 Session Recovery**: Interrupted session? No problem. The background script persists state so you can resume exactly where you left off.
- **🔗 Smart Extraction**: One-click extraction of all subreddit links directly from any open tab.
- **📊 Real-time Progress**: Integrated progress widget on Reddit pages showing you exactly what's happening.
- **🛠️ Speed Tiers**: Choose between Slow, Normal, and Fast joining speeds depending on your needs.

## 🛠️ Installation (Developer Mode)

1. **Clone/Download** this repository to your local machine.
2. Open **Firefox** and navigate to `about:debugging#/runtime/this-firefox`.
3. Click the **Load Temporary Add-on...** button.
4. Navigate to the project folder (`Subreddit Joiner Firefox`).
5. Select the `manifest.json` file.
6. The extension is now loaded and available in your toolbar!

## 📂 Project Structure

- `manifest.json`: Extension configuration (Manifest V2 for maximum compatibility).
- `background.js`: Core orchestrator managing the join queue and state persistence.
- `content.js`: Script injected into Reddit pages to handle the joining logic.
- `popup.html` / `popup.js`: The user interface for interaction and configuration.
- `progress-widget.js`: On-page UI overlay for status updates.
- `extractor.js`: Logic for identifying subreddit links on any webpage.

## ⚖️ License

This project is licensed under the **MIT License**. See the [LICENSE](LICENSE) file for details.

## ⚠️ Disclaimer

This tool is for personal use and developer educational purposes. Use it responsibly. Excessive or rapid automated actions on Reddit may lead to account restrictions. The developers are not responsible for any misuse or consequences resulting from the use of this software.

---

*Handcrafted by [Ayoola](https://github.com/ayoola)*
