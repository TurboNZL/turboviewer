# Getting started

## 1. Install the extension
See the README: download the zip from Releases, unzip, and load it unpacked in Chrome, Brave, Edge or Helium (Developer mode on). Firefox is not supported.

## 2. Watch something
Open YouTube as usual. TurboViewer records each video you watch: how long it was really playing, how far you got, the channel, and whether it was a Short.
Time paused, buffering, or spent on an ad is not counted. Click the toolbar button to open the stats page.

## 3. Bring in your past (optional)
1. Go to [takeout.google.com](https://takeout.google.com), choose **only** YouTube and YouTube Music, then **All YouTube data included** and keep only **History**.
2. Under the format options choose **JSON** for History.
3. Download and unzip the export. The file you want is `watch-history.json`.
4. In TurboViewer open **Data**, choose that file under *Import Google Takeout*.

Takeout only says *when a video was opened*, so imported watches count as watches but have no watch time. Charts say so, and a toggle switches between
"Watches" and "Time (measured only)".

## 4. Back up
**Data → Export backup** writes one file. Give a passphrase to export it encrypted (keep the passphrase: there is no recovery).
**Restore** merges a backup into what you have. It never creates duplicates, so importing the same file twice, or a backup from your other
computer, is safe. Moving to a new browser is: export, install, restore.

## Privacy notes
- Everything is stored in the browser's own database for the extension. The only requests it makes by itself are the update check (switchable off) and, if you turn them on, thumbnails, channel pictures and diagnostics.
- Thumbnails are off by default: showing them loads each picture from YouTube's image server, which tells Google what you are looking at. You can turn them on under **This App → Settings** (channel pictures work the same way).
- Clearing the browser's data for the extension, or removing the extension, deletes your history: export a backup first, or install the helper (README) so a copy is also kept in `~/.local/share/turboviewer/history`. Signing out of Google or the browser does not touch it.
- YouTube's own history (the one at myactivity.google.com) is separate. TurboViewer neither changes nor reads it.
