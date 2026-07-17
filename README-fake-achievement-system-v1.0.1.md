# Fake Achievement System

A Tampermonkey userscript that awards completely unnecessary achievements for absurd browsing milestones.

## Version

**v1.0.1**

## Included achievements

- **Tab Shepherd** — close 25 tabs running the userscript
- **Primary Source Enjoyer** — open an original document, paper, filing, patent, court opinion, or similar source
- **Brave Traveler** — visit page two of search results
- **Old Web Naturalist** — encounter a probable pre-2005 website based on dates and legacy HTML clues
- **Popup Exorcist** — close 100 newsletter prompts
- **Actual Reader** — reach the end of a long article after at least 30 seconds of active reading

## Installation

1. Install Tampermonkey in your browser.
2. Open `fake-achievement-system-v1.0.1.user.js`.
3. Tampermonkey should show an installation screen.
4. Select **Install**.

## Interface

The script starts as a small **Achievements** badge in the lower-right corner. Select it to open the trophy cabinet.

Keyboard shortcut: **Ctrl + Shift + Y**

The cabinet includes controls to:

- turn achievement sounds on or off
- disable the script on the current hostname
- reset all progress
- copy achievement statistics

## Detection notes

### Tab Shepherd

Tampermonkey tab APIs are used to compare the number of open tabs running the script. Tabs where userscripts are blocked or disabled cannot be counted.

### Primary Source Enjoyer

Detection includes common document formats and recognizable primary-source locations such as DOI pages, arXiv, PubMed Central, patents, SEC EDGAR, federal publications, legislation, court opinions, archives, and Library of Congress resources.

### Old Web Naturalist

The script does not contact an external age-verification service. It looks for strong local evidence such as an explicit pre-2005 date, old doctypes, legacy elements, table layouts, guestbook language, visitor counters, and period-specific generator metadata.

### Popup Exorcist

Only close actions inside modal-like elements containing newsletter, subscription, mailing-list, or email-update language are counted.

### Actual Reader

A page must contain a likely article of at least 1,200 words. The achievement requires at least 30 seconds of active page time, several meaningful scroll actions, and reaching the end of the detected article.

## Privacy

All progress is stored locally through Tampermonkey storage. The script makes no external network requests and does not transmit browsing history.

## Compatibility design

The interface is isolated inside a Shadow DOM to reduce conflicts with complex sites such as LinkedIn, Google, and web applications with aggressive global CSS.


## v1.0.1 fix

- Fixed the lower-right achievement pill appearing unresponsive.
- Removed paint containment that clipped the expanded trophy cabinet to the pill's dimensions.
- Added explicit overflow handling and stronger click-event isolation.
- Added `aria-controls` and synchronized `aria-expanded` state for the cabinet toggle.
