# Roadmap to 2.0.0

[README](README.md) · [Architecture](ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [Manual checks](TESTING.md)

Patch 0 establishes the development workflow. Patches 1–10 describe planned work.
The release target is **2.0.0 after Patch 10**. Throughout this cycle, download
history stays in the current browser session. Settings and window geometry may
persist independently. Design for a later persistent history store from the outset.

## Patch sequence

Targets are provisional. A patch number identifies a unit of work and does not
imply a version bump. Finish testing each patch before starting the next.

| Patch | Target | Scope and acceptance criteria |
|---|---|---|
| 0 | 1.1.2 | Record the existing history, add the roadmap and architecture, align npm metadata and run all development checks through one command. Leave runtime behavior unchanged. |
| 1 | 1.2.0 | Download original standalone documents with or without previews. Add proportional purple progress fill with readable localized text. Test successive files and unknown sizes. |
| 2 | 1.2.0 if internal only | Introduce the service worker, versioned messages and records, validated boundaries, error categories, and storage interfaces. Test restart recovery of coordination state. |
| 3 | 1.3.0 | Correlate each request with a Chrome download, distinguish retrieving from saving, verify completion and handle cancellation, blocked saves and tab loss. Test identical filenames and simultaneous saves. |
| 4 | 1.4.0 | Use one queue across supported tabs and media sources. Limit concurrency, reorder pending jobs, pause dispatch, cancel jobs or groups and retry failures. Verify cleanup and recovery. |
| 5 | 1.5.0 | Add persistent, validated settings with defaults, migrations, reset and live updates. Keep the settings backend usable while the manager window is closed. |
| 6 | 1.6.0 | Show per-file and selection progress, position, bytes, speed, optional ETA and in-chat cancel/retry controls. Check narrow albums, localization and unknown totals. |
| 7 | 1.7.0 | Introduce bounded session history, optional Telegram context, a versioned JSON export, filtering, paging and deletion. Test quota errors without interrupting downloads. |
| 8 | 1.8.0 | Flag verified prior downloads, allow redownloads and restore selections across DOM recycling. Isolate accounts and chats and handle edited media. |
| 9 | 1.9.0 | Deliver a single resizable manager window with Downloads, History and Settings. Test reconnection, keyboard navigation, both themes and RTL layout. |
| 10 | 2.0.0 | Validate the integrated extension in signed-in Web K, address regressions, measure resource use and finalize release documentation. |

Patch 9 can be split into window/navigation, Downloads, History and Settings
patches. Each should remain independently usable and have its own changelog entry.

## Product decisions

- Keep chat controls usable with the manager closed. The window opens from the
  extension icon, focuses an existing instance and restores usable position and size.
- **Downloads** shows active and queued files, per-file and aggregate metrics, and
  controls for queue ordering, pause, cancellation and retry.
- **History** supports search, filters, sorting, pagination, removal and JSON export.
  Offer copy filename, copy message link and open original message when supported.
  Keep technical Telegram metadata out of normal rows.
- **Settings** covers appearance, badges, selection defaults, progress details,
  concurrency, retry limits and recording of completed, cancelled and failed attempts.
  Start with automatic language, system theme, badges and selection controls enabled,
  all eligible items checked, speed and sizes visible, and ETA hidden.
- Use English, Hebrew and Simplified Chinese throughout. Review the in-chat layout
  and both manager themes before implementing the corresponding UI changes.
- Keep current filename encoding. Warn about prior downloads and allow an explicit
  redownload. Do not silently skip a file based on an old record.

## Versioning and changelog

Use the three-part version in `manifest.json` as the extension version. Bump the
patch number for released fixes and the minor number for compatible features.
Documentation, tests, tooling and behavior-preserving refactors can keep the
existing version. If a planned stage changes scope, revisit its target.

1. Every patch, including a correction, adds a concise entry to [CHANGELOG.md](CHANGELOG.md).
   For work without a version bump, add it under `## Unreleased`.
2. On a version bump, collect pending changes and the new work under a heading
   of the form `## X.Y.Z — YYYY-MM-DD`. Leave `## Unreleased` at the top.
   Keep older numbered sections intact.
3. Synchronize five files in that patch. Set the manifest and `package.json`
   versions, both `version` and `packages[""].version` in `package-lock.json`,
   the **Version X.Y.Z** label in [README.md](README.md), and the newest numbered
   heading in the changelog. The npm lockfile format and dependencies have their
   own versions. Do not change them just to bump the extension.
4. Include the updated lockfile in the patch. Run `npm run check` to validate all
   five files as well as the source and tests. No lockfile regeneration is needed
   by the person applying a complete patch.

## Patch workflow

- Start from the latest finalized commit on `main`, including any corrections.
  Deliver one patch at a time with its base SHA, suggested commit message, required
  commands, validation results and any live checks still outstanding.
- Update relevant docs and regression tests alongside the implementation. Check
  clean application and reversal with Git on both LF and CRLF checkouts.
- On a fresh checkout or after dependency changes, run `npm ci`. Then run
  `npm run check`. For runtime patches, reload the extension and Telegram tab
  and follow [TESTING.md](TESTING.md). Test corrections before advancing the base.
- For Patch 10, exercise multiple tabs and accounts, parallel large files, network
  loss, user cancellation, refresh and tab closure, worker restarts, storage pressure,
  window reopening, localization and settings migrations. Measure memory, event
  volume and object URL cleanup. Document limitations and outstanding issues.

## After 2.0.0

- Add opt-in IndexedDB history, migration and retention controls, import and
  restoration, cross-session duplicate detection and historical statistics.
- Decode saved filenames and reconstruct message links using optional history
  or live Telegram context. Investigate detecting deleted files.
- Evaluate automatic duplicate skipping, opening files and folders, durable queues,
  partial-file resume and continuing downloads after the source tab closes.
- **Optional** configurable filename templates, field inclusion, encoding choices,
  separators, conditional fields and live previews. Keep the current default and
  keep duplicate detection independent of filenames.
