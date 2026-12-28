# Manual regression checklist

These tests must be completed in a signed-in Chrome session at `https://web.telegram.org/k/`. Automated unit tests do **not** substitute for this integration validation.

## Installation / startup

- Load the unpacked directory and reload Telegram Web K.
- Confirm the console has no JavaScript exceptions and no missing script/CSS/resource loads.
- Confirm the page-world script is loaded once (`data-tvd-page-inject="1"` on `document.documentElement`).
- Navigate between chats and open/close the media sidebar. Confirm there are no duplicate download buttons.
- Check Hebrew, English, and Chinese UI text under corresponding browser locales.

## Message ID badges

- In a channel or supergroup, compare a standalone photo and video against Copy Message Link and the decimal `.m.` field in their downloaded filenames. Check both captioned and uncaptioned media.
- In a mixed album, verify each tile has its own ID at bottom left. Click through a badge to open the correct item. Toggle checkboxes and confirm the IDs stay visible and the selection count still works.
- Check narrow tiles, dark and light themes, and Hebrew layout. Verify the digits stay in order and leave the checkbox accessible.
- Send files individually and as a group. Check the IDs below the correct file details, including a photo sent as a document. Verify filenames, captions and audio controls remain usable.
- Scroll away and back, send a new message and switch chats. Verify there are no duplicated or stale IDs, and no badges on plain text, reply thumbnails or sidebar entries.

## Chat media

- Send a 5184 × 3456 PNG **as a photo**, and before manually opening the viewer, download it with the extension. Inspect the saved image: the largest stored Web K variant (for the reference case 2560 × 1706 JPEG), not the initial 1280 × 853 bubble preview, is expected.
- Send the same PNG **as a document**. Verify Telegram's normal file download retains PNG format and original dimensions; do not assume the extension already adds a generic document button.
- Send single MP4, WebM, and audio samples; confirm correct bytes, MIME/extension, and expected playback.
- Send an album with mixed photos and videos. Download its items and verify no unnecessary video-viewer flashing when direct document resolution succeeds.
- Confirm each album item's **own** message ID is used. Look for cross-item duplicates, incorrect files, or incorrectly reused preview URLs.
- Check the standalone labels Download photo, Download video, and Download audio. Verify the audio label returns after a download attempt.
- In an album of eight photos/videos, verify all items start checked and the button reads Download (8/8) below the three selection controls.
- Uncheck one item and verify Download (7/8) appears immediately. Invert the selection and verify Download (1/8). Deselect all and verify Download (0/8) is disabled. Check one item to re-enable the button.
- Verify Select all and Deselect all are harmless when everything is already in the desired state, and Invert selection toggles every checkbox.
- Verify selection actions in one album never change a different album's checkboxes, do not open the media viewer, and do not download anything.
- Deselect an item, press the album download button, and verify only checked items download in their original order. Revisit the chat and verify repeated scans do not create duplicate controls or handlers.
- Verify the labels and counter fit narrow bubbles in Hebrew, English, and Chinese. In Hebrew, confirm the selected count stays to the left of the slash.
- Test photo/video messages with captions and messages without text.
- Verify downloaded chat photo/video filenames contain the reversible `.p.<pid>.m.<mid>` suffix before the extension and use `photo`/`video` when Telegram supplies no filename.
- Confirm `pid` and `gid` use canonical, variable-length ZigZag + lowercase Base36 without padding: `-45` must encode as `2h`; test large album IDs and verify they decode exactly. Distinct identifiers must remain distinct on case-insensitive Windows filesystems.
- Check that a named file preserves its original basename (including internal periods) and extension; an unnamed image gets the extension matching the downloaded bytes.
- Confirm an album's items share `.g.<gid>` and retain their individual message IDs, while standalone media omit `.g.`.
- Compare the filename `mid` against Web K's **Copy Message Link** ID: channel/supergroup offset IDs should be normalized; consecutive messages should keep consecutive filename IDs.
- Confirm a failed metadata lookup or unavailable/unsafe `grouped_id` never invents an album identifier, and sidebar/story downloads without a message identity still complete.

## Grouped documents

- Send eight distinct BMPs as one file group. Check for eight ID badges and checkboxes, one **Download (8/8)** toolbar, and no standalone **Download photo** button. Confirm the native file controls remain usable.
- Choose **Deselect all** and verify **Download (0/8)** is disabled. Select files 2 and 8. Verify **Download (2/8)** queues just those originals in order. Compare their bytes against the source BMPs and their decimal `.m.` values against the badges. Check the shared `.g.` value when available.
- Repeat with files without previews, such as PDFs and ZIPs. Verify that names with embedded periods and original extensions survive. Check **Invert selection** and **Select all** without changing neighboring groups or albums.
- Scroll away and back during a download. Verify that the original selection is queued once and repeated scans leave one toolbar. Check English, Hebrew and Simplified Chinese labels.
- With an unavailable attachment in the middle of a group, confirm that later files still download and that the failed position appears below the group. No thumbnail should be saved. Retry only the failed file and verify that the warning clears.

## Sidebar and stories

- Test sidebar photo, video, month selection, and bulk downloads, including content with only thumbnails initially loaded.
- Test story downloads with story viewer already open and with viewer closed.

## Failure paths

- Disconnect the network during a download. Verify no truncated/partial output is falsely reported as completed; UI recovers from failure.
- Trigger a duplicate download while the first request is running. Confirm duplicate locking and eventual release.
- Attempt to download a large media file and confirm progress updates keep the inactivity watchdog alive.
- For a regular video, test an unavailable original document that has a valid alternative quality, confirming fallback selects the alternative only after original fetch fails.
- Confirm a manually open media viewer is not unexpectedly closed by the downloader.

## Report a failure

Collect the media type and sending mode, whether the item is standalone/album/sidebar/story, the peer ID and message ID if available, the extension console message, the downloaded filename/MIME/dimensions, and the relevant DOM structure. Do **not** share authentication credentials, access hashes, or private URLs.
