# Telegram Local Downloader architecture

[Current behavior](README.md) · [Development stages](ROADMAP.md) · [Change history](CHANGELOG.md)

## Current implementation

Chrome loads the unpacked Manifest V3 extension directly on Telegram Web K.
There is no build step or runtime npm dependency. The manifest defines the
load order of the isolated-world scripts in `js/content/`.

1. `core.js` establishes the shared namespace. Feature modules register their
   interfaces before `main.js` starts DOM observation, periodic scans and page
   script injection. The UI attaches controls to the rendered chat and sidebar.
2. Chat controls capture the peer ID and the raw Web K message ID. Individual
   album tiles and grouped documents own their IDs. A visible position within
   a selection must never serve as a message ID.
3. `downloads.js` correlates DOM events by request ID. The injected
   `js/telegram-contextScript.js` can call Web K's internal managers and retrieve
   bytes using the logged-in page. A grouped file requires the original document.
   The [retrieval rules](README.md#how-media-retrieval-works) describe other media.
4. The page script validates byte ranges and assembles a Blob. It asks Chrome to
   save the file through a temporary object URL. The current completion event
   acknowledges this request. Chrome can still cancel or fail the save.

The current page owns active transfers. Closing or reloading it can interrupt
retrieval. Large files consume browser memory. Current controls coordinate work
within a group. Cross-tab scheduling and saved download history are planned.

## Planned component responsibilities

The following sections describe the target design for the [roadmap](ROADMAP.md).
Patch 0 leaves the runtime and permissions unchanged.

| Component | Responsibility |
|---|---|
| Telegram page script | Resolve media, validate and assemble bytes, report progress and handle retrieval cancellation. |
| Isolated content scripts | Capture selection and stable identity, validate page messages, relay requests and render in-chat controls. |
| Extension service worker | Coordinate scheduling across tabs, settings, browser download events and storage. Restore state after worker restart. |
| Manager window | Display the queue, history and settings. Send commands and reconnect to a fresh snapshot on reopen. |
| History manager | Own record validation, retention, search, export and storage access independently of the UI. |

Use explicit versioned message contracts and typed JSDoc declarations. Treat
page events as untrusted. Validate event kind, payload, request ownership and
originating tab before privileged actions. Derive the tab identity from Chrome's
message sender. Add permissions only when the corresponding feature needs them.

## Request identity and lifecycle

Maintain separate identities for a selection, a file attempt, the Telegram
message and the Chrome save. An item index is only a position in a selection.
Keep account, peer and message IDs separate. Use exact decimal strings for
potentially large Telegram IDs. Preserve the raw Web K message ID for lookup
and the normalized server ID for filenames, links and historical comparison.

| State | Meaning |
|---|---|
| `queued` | An eligible file is waiting for a slot. |
| `resolving` | The source tab is locating the requested media. |
| `downloading` | The page is retrieving and validating bytes. |
| `saving` | Retrieval finished and the browser save is being tracked. |
| `completed` | Chrome confirmed completion for the correlated download ID. |
| `failed` | A retrieval, validation or save error ended the attempt. |
| `cancelled` | The user cancelled the attempt. |
| `interrupted` | The attempt lost its execution context or cannot be reconciled. |

Before enabling completion tracking, verify reliable correlation for concurrent
saves, identical filenames, renamed files and cancelled dialogs. A filename or
a 100% progress event alone cannot establish completion. If a source tab closes
after handoff, check Chrome's state before marking the save interrupted.
Ignore duplicate terminal events. A retry receives a new attempt ID.

## Queue and progress

- Begin with FIFO dispatch, one active file, six parallel chunk requests per
  file and up to four attempts for transient requests. Bound total concurrency
  across all jobs. A queue pause prevents new starts while active transfers finish.
- Capture selected IDs at submission. Group actions must affect only their own
  jobs, even after scrolling or switching chats. Reject duplicate active requests.
- Store compact queue metadata across worker restarts. Reconcile it with live
  source tabs and browser downloads before dispatching another request. Never
  restart an uncertain save blindly. Restore any temporary tab discard preferences
  after the last dependent job finishes.
- Track bytes per attempt and throttle UI updates. Compute overall percentages
  from total received bytes divided by total expected bytes when all sizes are
  known. Otherwise show file counts and available per-file measurements.
  Keep the saving phase distinguishable from retrieval.
- Free request listeners, locks, buffers and object URLs on all terminal paths.
  Never send file contents through the history store or manager window.

## Storage and future persistence

| Data | Initial location | Lifetime |
|---|---|---|
| Validated settings and window geometry | `chrome.storage.local` | Across browser restarts |
| Queue metadata and bounded selection state | `chrome.storage.session` | Current extension session |
| Finished history records | A session-backed history store | Current extension session |
| Active byte buffers | Originating page | Active transfer and save handoff |
| Optional durable history | Future IndexedDB adapter | User-controlled retention after 2.0.0 |

Keep the history API independent of the storage engine. Callers should be able
to record and query attempts, page through results, look up possible duplicates,
delete records, clear history and export a versioned snapshot. Avoid loading the
entire archive for a single lookup. Keep schema versions separate from extension
versions so a later adapter can migrate records and recognize older exports.

### Proposed history fields

| Category | Fields |
|---|---|
| Correlation | `id`, `downloadId`, `accountId` |
| Telegram identity | `peerId`, `messageId`, `groupedId`, `mediaId` |
| Link context | `peerType`, `peerUsername`, `messageDate`, `threadId`, `topicId`, `channelPeerId`, `channelUsername`, `channelPostId`, `messageUrl` |
| File | `mediaType`, `originalFilename`, `generatedFilename`, `savedFilename`, `mimeType`, `fileSize` |
| Lifecycle | `startedAt`, `finishedAt`, `status`, `error` |

Collect optional context on a best-effort basis. Leave unavailable values null.
A Telegram message link is useful for later reconstruction. Media retrieval URLs,
access hashes, authentication material, whole message objects, thumbnails and file
contents must stay out of storage, error reports and exports. Store only the saved
basename when a full path is unnecessary. Keep technical context available to JSON
export and link actions without displaying it in routine history rows.

Start with provisional history limits of 2,000 finished records or 4 MiB,
whichever comes first. Measure actual storage usage, reserve room for queue
state and evict the oldest finished records first. Never evict active work or
rewrite history on every progress event. History failures must not block downloads.

Use completed records for duplicate warnings. Compare account, peer, normalized
message and media identifiers when available. A replaced attachment may have a
different media ID. Treat incomplete matches as uncertain and allow redownloads.
Selection state, deletion and duplicate indicators must remain consistent.

A future filename decoder can recover encoded IDs offline. Reconstructing a
public username, thread or channel comment may require history or live Telegram
context. Preserve the existing filename format and keep identity independent
of any future formatting preferences.
