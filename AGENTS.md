# Workspace Guidelines (`AGENTS.md`)

## Public Website Timeline Maintenance Rule

This project hosts two public pages explaining the store and platform history:
- **`/about`** (`about.html`) — Dynamically hydrated from live store settings (logo, name, bio, website URL, store location/map, contact channels, social media links, and multi-brand storefronts) with top & bottom buttons linking to `/about-website`.
- **`/about-website`** (`about-website.html`) — Static chronological milestone viewer powered by `assets/data/website-changelog.json` with an embedded interactive calendar (separate Month/Year arrows + keyboard navigation), live search, and category filters. `assets/data/website-changelog.json` is also read on demand by the Storefront AI Copilot (`fetch_device_data(target="website_history")`) so the AI can answer questions and share `/about` and `/about-website` links accurately.

### Mandatory Rule for Future Major Updates
Whenever you ship a **major new feature, architectural upgrade, or significant user-facing milestone**:
1. Add **one box per distinct major feature** to `assets/data/website-changelog.json` under `milestones` (multiple entries on the same date are encouraged when several major features ship together) and update `lastUpdated` to today's date (`YYYY-MM-DD`). Update `aiSummary` if the headline capability milestone changes.
2. Keep both English (`title_en`, `summary_en`, `highlights_en`) and Bangla (`title_bn`, `summary_bn`, `highlights_bn`) fields clear and concise.
3. **Skip minor changes**: Do NOT add small bug fixes, CSS/spacing tweaks, hotfixes, cache-version bumps, or routine refactors.
4. **Zero internal/Git leakage**: NEVER mention Git, GitHub, commits, branches, repository names, internal file paths, database table/column names, or API secrets anywhere in `assets/data/website-changelog.json`, `about.html`, or `about-website.html`.
