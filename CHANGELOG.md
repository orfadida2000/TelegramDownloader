# Changelog

Every patch adds an entry here. Changes without a version bump go under **Unreleased**.
When the version changes, move pending entries into the new dated section.
See the [versioning policy](ROADMAP.md#versioning-and-changelog).

## Unreleased

### Development

- Patch 0 adds a [roadmap](ROADMAP.md), [architecture notes](ARCHITECTURE.md) and this changelog.
- Replace the placeholder test command with the Node.js test runner. Install TypeScript
  locally and combine the existing ESLint configuration, type checks and tests in `npm run check`.
- Correct both root versions in the npm lockfile and test version consistency across all
  five project files. The extension remains at 1.1.2.
- Update development dependencies to resolve security vulnerabilities in
  `cross-spawn` and `minimatch` within the ESLint dependency tree.

## 1.1.2 — 2026-12-28

- Show normalized message IDs on photos, videos, individual album tiles and file cards.
  Refresh badges when Web K reuses a chat element. Correct obsolete Base64url test
  expectations. [`56976f9`](https://github.com/orfadida2000/TelegramDownloader/commit/56976f985c019f8a41b3c7fbae9041a5c1a8d073)
- Select individual files in a document group and download the originals in order.
  Skip cards without usable IDs, report failed positions and continue the queue.
  Prevent file thumbnails from triggering a standalone photo download. Track progress
  independently for each file. [`fd9e3aa`](https://github.com/orfadida2000/TelegramDownloader/commit/fd9e3aa768db235e17d21534e104f258839fe964)

## 1.1.1 — 2026-12-24

- Replace fixed-width Base64url peer and group identifiers with reversible ZigZag
  and lowercase Base36. Keep decimal server message IDs and test signed 64-bit
  boundaries. Existing filenames retain their original encoding. [`e3d8a66`](https://github.com/orfadida2000/TelegramDownloader/commit/e3d8a66ae53a497b4b5204c84c113aee191315f0)
- Display a live selected/total count below each album. Disable the button when
  nothing is checked and localize the standalone photo, video and audio labels.
  [`9f515a6`](https://github.com/orfadida2000/TelegramDownloader/commit/9f515a65e16f41d97b8f9b7b52e023acd77a2b28)

## 1.1.0 — 2026-11-10

- Split the content script into ordered modules for Web K. Add higher-resolution
  image retrieval with a viewer fallback, separate styles, regression tests,
  type declarations and development documentation. [`cb71871`](https://github.com/orfadida2000/TelegramDownloader/commit/cb718719496cc9357ac2cccc49c2db6e19a1206d)
- Fix detection of stream-only videos on 2026-11-11. [`7339afd`](https://github.com/orfadida2000/TelegramDownloader/commit/7339afded990162ee8d4201e400d82b6b84af690)
- Add localized **Select all**, **Deselect all** and **Invert selection** controls
  scoped to each album on 2026-12-08. [`4533813`](https://github.com/orfadida2000/TelegramDownloader/commit/45338134ff3ae4eb66763ad3dd500c8f4af50d2b)
- Add reversible peer and group IDs and normalized message IDs to downloaded filenames
  on 2026-12-13. Preserve original basenames and extensions where available.
  This first encoding used fixed-width Base64url. [`ccca561`](https://github.com/orfadida2000/TelegramDownloader/commit/ccca5612813bedcd071b363553162896028cbdbf)

## 1.0.0 — 2026-10-20

- Introduce the local Manifest V3 extension for Telegram Web with content and
  page scripts, icons and a license. [`033e176`](https://github.com/orfadida2000/TelegramDownloader/commit/033e1768752f06b4e76412b65a4fad1301d81641)
- On 2026-11-09, distinguish album item IDs from display positions, correlate progress
  and completion events by request, and guard against duplicate active downloads.
  [`7d7f7ec`](https://github.com/orfadida2000/TelegramDownloader/commit/7d7f7ece96ace5653dfbe531e7ae64741ddd65e3)

---

**Historical basis.** The first ten commits through [`fd9e3aa`](https://github.com/orfadida2000/TelegramDownloader/commit/fd9e3aa768db235e17d21534e104f258839fe964) are grouped by
the version recorded in `manifest.json`. Each heading dates the first commit with
that version in UTC. Later changes made under the same version appear in that section.
These dates describe repository history and do not assert Chrome Web Store publication.
