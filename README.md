# Telegram Local Downloader

A build-free Manifest V3 Chrome extension for **Telegram Web K** (`https://web.telegram.org/k/`). It adds download buttons for supported chat photos/videos/audio, photo/video albums, media sidebar entries, and stories. It uses Web K's logged-in client session to retrieve media without a separate backend or transcoding.

There is no runtime npm dependency, telemetry, licensing system, or credential prompt. This extension currently targets **Web K only**, not Web A (`/a/`).

## Install

1. Clone the repository or extract its ZIP to a permanent directory. Do not load the ZIP itself.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the directory containing `manifest.json`.
3. Open or reload `https://web.telegram.org/k/` while signed in.
4. Use the extension's download buttons beside supported messages, in albums, or in the sidebar.

If an earlier unpacked copy is installed, disable or remove the old extension before loading the new directory to avoid duplicate controls.

## Chat download controls

Standalone messages show **Download photo**, **Download video**, or **Download audio**.
The controls use the browser's language, with English, Hebrew, and Simplified Chinese available.

Each album starts with all items checked. The button below the album shows how many
items are selected out of the total in that album. For example, **Download (3/8)**
downloads the three checked items in their original order. **Download (0/8)** is disabled.

Individual checkboxes and **Select all**, **Deselect all**, and **Invert selection**
update the count immediately. These controls affect only their own album and never
start a download.

## Message ID badges

A translucent black badge at the bottom left of each chat photo or video shows its
Telegram message ID. Each album tile has its own number, opposite the selection
checkbox. The badge stays visible whether the item is selected or not. Clicking
through it still opens the media as usual.

For example, **104330** corresponds to the `.m.104330` in
`photo.p.2h.m.104330.jpg`. The badge uses the same decimal ID as the filename
and Web K's **Copy Message Link** when available. The extension removes Web K's
channel offset for display and retains the original ID for downloads.

File cards, including grouped documents and audio rendered as documents, show
the number below the file details. This leaves the controls accessible and
does not add a download button to unsupported file types.

A missing or invalid item ID leaves the badge hidden. The extension never uses
an album's parent ID for an unidentified tile. Badges update as Web K reuses
chat elements, using only information already on the page.

## Downloaded filenames

For chat photos/videos with a valid peer and permanent message ID, the extension names files as:

`<prefix>.p.<pid>.m.<mid>[.g.<gid>].<extension>`

- **Prefix:** the original Telegram filename without its extension when available (including embedded periods); otherwise `photo` or `video` (or `audio` for audio). Unsafe filename characters are replaced.
- **`p`:** the signed Telegram peer ID encoded as **ZigZag + variable-length lowercase Base36**, without padding.
- **`m`:** the **decimal Telegram server message ID**, using Web K's `getServerMessageId` normalization. The Web K channel/supergroup offset of `2^32` is removed. Internal Web K IDs are still used for lookup and downloads. Negative IDs retain their leading `-`. For supported messages, this matches the message ID in Web K's **Copy Message Link** URLs.
- **`g`:** the media album's `message.grouped_id` encoded in the same ZigZag + lowercase Base36 format, present only when reliable album metadata is available.
- **Extension:** retain the original extension when that specific download source supplies its filename; otherwise derive it from the downloaded MIME type. A fallback source can still use the Telegram metadata basename without misleadingly adopting its original extension.

Examples (`-45` encodes as `2h`; other IDs are illustrative):

- `photo.p.2h.m.104330.jpg`
- `holiday.clip.p.2h.m.104331.g.3xsdgob0m.mp4`

The encoding maps signed integers to nonnegative integers using ZigZag (`n >= 0` maps to `2n`; `n < 0` maps to `-2n - 1`), then writes the shortest lowercase Base36 string (`0–9`, `a–z`). It is canonical, exactly reversible, and has no case-folding collisions for encoded IDs on default case-insensitive NTFS or case-sensitive ext4. For the entire signed 64-bit range, each encoded `pid`/`gid` is **1–13 characters**; small IDs are much shorter. Input must be exact (decimal string, BigInt, or safe JavaScript integer); unsafe numbers are **not** silently rounded. Existing files using the earlier fixed-width Base64url convention are not renamed automatically and require the earlier decoding rules.

The decimal `mid` remains easy to compare: consecutive values within the same chat reflect adjacent message-ID positions, not necessarily membership in one album; compare `gid` for that. Literal dots plus the `p`, `m`, and `g` field markers separate identifiers, which themselves contain no dots. Because `pid` and `gid` are variable-length, unnamed filenames no longer have a single typical fixed length; they can reach approximately 56 characters with 13-character identifiers, an 11-character signed `mid`, a five-character prefix, and a five-character extension. Original filenames may be longer.

Fallbacks without a trustworthy message/peer pair keep a media-type or provided filename **without invented identifiers**. If album metadata cannot be obtained, the `g` component is omitted.

## How media retrieval works

**Photos sent as photos:** Look up the Telegram message using the peer ID and message ID; select the largest non-placeholder variant in `message.media.photo.sizes`; ask Web K's `apiFileManager.downloadMediaURL` for that exact variant. If unavailable, try an opened-on-demand viewer (waiting for the target dimensions) and finally the chat DOM image URL. Telegram's own upload-time photo compression cannot be reversed. A 2560-pixel photo stored by Telegram cannot be turned back into the original 5184-pixel PNG.

**Videos:** Prefer the message's primary `media.document`, which is generally the original/uploaded video file, and request its bytes through Telegram Web K's stream endpoint. Alternative-quality documents, when available, are attempted after a failed primary download. Existing DOM source and lastly a viewer-based source are retained as fallbacks. Merely finding a URL does not count as a successful download; fetching its bytes must also succeed. No re-encoding or remuxing occurs.

**Files sent as documents:** The page-world resolver preserves the original document filename and MIME when a request for the document is available. The UI still follows the media-element detection supported in the original extension; **it does not yet add a general-purpose download button to arbitrary `.txt`, PDF, or other document message bubbles**.

**Audio and special media:** The existing chat and sidebar detection paths have been retained where applicable. Some Telegram content types and UI layouts may require additional selectors.

Downloads use browser-native `download` links, byte-range verification where supported, and request-specific progress/completion events. The completion event confirms that the browser save was initiated, **not** that the operating system finished writing the file.

## Structure

| Path | Purpose |
|---|---|
| `manifest.json` | Chrome permissions, script order, CSS, and accessible assets |
| `js/content/core.js` | Shared isolated-world namespace and state |
| `js/content/locales.js` | Preserved English, Hebrew, and Chinese UI text |
| `js/content/utils.js` | DOM discovery, message identification, fallback locators |
| `js/content/ui.js` | Download controls, message ID badges and progress elements |
| `js/content/downloads.js` | Correlated download requests and completion monitoring |
| `js/content/viewer.js` | Viewer/DOM helper functions |
| `js/content/albums.js` | Album-item downloading and batch coordination |
| `js/content/chat.js` | Chat message controls, image, video, and audio |
| `js/content/sidebar.js` | Media sidebar and story controls |
| `js/content/main.js` | **Only** startup entry point; installs observers and injects the page script once |
| `js/telegram-contextScript.js` | **Single MAIN-world script**; Telegram managers, quality selection, binary downloader |
| `css/telegram-downloader.css` | Scoped UI styles |
| `types/globals.d.ts`, `jsconfig.json` | Type-aware JSDoc editing support; no emitted build files |
| `tests/*.test.cjs` | Node.js regression tests using simulated browser/Telegram objects |

All `js/content/*.js` files run in Chrome's isolated content-script world, in the exact order listed in the manifest. They share only the `globalThis.TelegramLocalDownloader` namespace. The entry point `main.js` injects `js/telegram-contextScript.js` into Telegram's MAIN world so it can use Web K's internal `window.rootScope.managers` proxies. The two worlds exchange DOM `CustomEvent` messages; no ordinary ES module imports or bundler are required.

The source has JSDoc for public module interfaces, nontrivial functions, request/event contracts, asynchronous manager calls, and binary-safety invariants. `jsconfig.json` enables JavaScript type checking in compatible editors.

## Validation

With Node.js installed, from the extracted extension root:

```sh
node --test tests/*.test.cjs
```

To check the JSDoc and cross-module interfaces with **strict** JavaScript type checking, run `tsc -p jsconfig.json` if TypeScript is installed. The included `jsconfig.json` sets `strict: true` and includes `types/globals.d.ts`; a successful check produces no diagnostics. VS Code also uses this configuration when analyzing the JavaScript project. None of these development tools is required to run the extension in Chrome. The current `package.json` does not define the test runner as an npm script; use the `node --test` command above.

## Boundaries and limitations

- **Live Telegram verification is still required.** The supplied source was refactored and the new downloader was checked with mock Telegram APIs, but the extension has not been run in a signed-in production Telegram Web K browser here. Telegram's private managers and DOM may change over time.
- Alternate video-quality documents are not available for every video. The primary document is assumed to be the preferred original source; Telegram may expose different metadata for some videos.
- Even the largest photo variant is limited by Telegram's own upload/storage processing. Documents generally preserve the file's original encoded bytes.
- The fallback viewer uses Web K's current DOM structure. It is invoked only after direct sources cannot be fetched, and it does not deliberately close a viewer that was already open.
- Downloaded files are buffered in browser memory; large files require substantial free RAM. There is no resume across browser restarts.
- Downloading protected content is not guaranteed; follow Telegram and the content owner's permissions. The extension does not claim to override server-side restrictions.
- The extension does not change how Telegram handles file sending or uploads.

## License

See the included `LICENSE` from the supplied original project.
