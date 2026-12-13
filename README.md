# Telegram Local Downloader

A build-free Manifest V3 Chrome extension for **Telegram Web K** (`https://web.telegram.org/k/`). It adds download buttons for supported chat photos/videos/audio, photo/video albums, media sidebar entries, and stories. It uses Web K's logged-in client session to retrieve media without a separate backend or transcoding.

There is no runtime npm dependency, telemetry, licensing system, or credential prompt. This extension currently targets **Web K only**, not Web A (`/a/`).

## Install

1. Clone the repository or extract its ZIP to a permanent directory. Do not load the ZIP itself.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the directory containing `manifest.json`.
3. Open or reload `https://web.telegram.org/k/` while signed in.
4. Use the extension's download buttons beside supported messages, in albums, or in the sidebar.

If an earlier unpacked copy is installed, disable or remove the old extension before loading the new directory to avoid duplicate controls.

## Album selection

For grouped photo/video albums, every media item starts selected. Three compact controls
above **FORCE DOWNLOAD** operate only on that album's item checkboxes:
**Select all**, **Deselect all**, and **Invert selection**. They change selection only;
none starts a download. A redundant Select all or Deselect all is a harmless no-op.
**FORCE DOWNLOAD** continues downloading only the checked items in their original order.

## Downloaded filenames

For chat photos/videos with a valid peer and permanent message ID, the extension names files as:

`<prefix>.p.<pid>.m.<mid>[.g.<gid>].<extension>`

- **Prefix:** the original Telegram filename without its extension when available (including embedded periods); otherwise `photo` or `video` (or `audio` for audio). Unsafe filename characters are replaced.
- **`p`:** the peer ID encoded as an unpadded, fixed-width 8-byte **Base64url** string (11 characters).
- **`m`:** the **decimal Telegram server message ID**, using Web K's `getServerMessageId` normalization. The Web K channel/supergroup offset of `2^32` is removed. Internal Web K IDs are still used for lookup and downloads.
- **`g`:** the media album's `message.grouped_id` encoded in the same Base64url format, present only when reliable album metadata is available.
- **Extension:** retain the original extension when that specific download source supplies its filename; otherwise derive it from the downloaded MIME type. A fallback source can still use the Telegram metadata basename without misleadingly adopting its original extension.

Examples (identifiers are illustrative):

- `photo.p._________9M.m.104330.jpg`
- `holiday.clip.p._________9M.m.104331.g.AAAFDYDqWOM.mp4`

The 64-bit encodings use big-endian, signed two's-complement integer bytes. They are reversible provided the original ID is available exactly (as a decimal string, BigInt, or safe integer); unsafe JavaScript numbers are **not** silently rounded. Base64url is case-sensitive, including on typically case-insensitive Windows filesystems. The decimal `mid` remains easy to compare: consecutive values within one chat reflect adjacent message-ID positions, not necessarily membership in one album; compare `gid` for that.

Fallbacks without a trustworthy message/peer pair keep a media-type or provided filename **without invented identifiers**. If album metadata cannot be obtained, the `g` component is omitted. For an unnamed ordinary album item, the usual filename is around 51–52 characters at most (5-character prefix, three 14-character ID components and a 4–5-character extension). An original filename may be longer.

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
| `js/content/ui.js` | Download controls and progress elements |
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
