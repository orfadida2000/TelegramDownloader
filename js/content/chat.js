/**
 * @fileoverview Chat feature module of Telegram Local Downloader.
 * Runs in Chrome's isolated world. Media byte retrieval takes place in the page-world script.
 * @requires TelegramLocalDownloader
 */
(() => {
  "use strict";
  const ns = globalThis.TelegramLocalDownloader;
  const i18 = ns.i18;
  /** UI feature reference; registered earlier in manifest order. @private */
  const createDownloadBtn = ns.ui.createDownloadBtn;
  /** UI feature reference; registered earlier in manifest order. @private */
  const creatDownloadCheckBox = ns.ui.creatDownloadCheckBox;
  /** UI feature reference; registered earlier in manifest order. @private */
  const injectDownloadButton = ns.ui.injectDownloadButton;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const getChatMediaIdentity = ns.utils.getChatMediaIdentity;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const sleep = ns.utils.sleep;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const getMediaNodeSrc = ns.utils.getMediaNodeSrc;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const findKAudioSource = ns.utils.findKAudioSource;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const waitForContainerAudioSrc = ns.utils.waitForContainerAudioSrc;
  /** Utility feature reference; registered earlier in manifest order. @private */
  const waitForAudioPreload = ns.utils.waitForAudioPreload;
  /** Download feature reference; registered earlier in manifest order. @private */
  const triggerEvent = ns.downloads.triggerEvent;
  /** Album feature reference; registered earlier in manifest order. @private */
  const handleAlbumItem = ns.albums.handleAlbumItem;
  /** Establish the exact DOM target for a viewer fallback if needed. */
  const markFallbackTarget = ns.utils.markFallbackTarget;
  /** Album feature reference; registered earlier in manifest order. @private */
  const mediaDownload = ns.albums.mediaDownload;

  /** @type {WeakSet<Element>} Prevent repeat submissions while a group is queued. */
  const busyGroups = new WeakSet();

  /**
   * Retrieve only the media-selection checkboxes in this group, in DOM order.
   * @param {Element} container
   * @returns {NodeListOf<HTMLInputElement>}
   */
  const getGroupCheckboxes = (container) => /** @type {NodeListOf<HTMLInputElement>} */ (
    container.querySelectorAll(
      ".album-item > input.download-check-item, .document-container > input.download-check-item",
    )
  );

  /**
   * Count the same checkboxes the download handler uses. Avoid DOM writes on
   * unchanged scans, since Telegram and the sidebar observe DOM mutations.
   * @param {Element} container
   */
  const refreshGroupButton = (container) => {
    const button = /** @type {HTMLButtonElement|null} */ (
      container.querySelector("button.download-checkbox-all")
    );
    if (!button) return;
    const boxes = getGroupCheckboxes(container);
    let selected = 0;
    for (const box of boxes) {
      if (!box.disabled && box.checked) selected++;
    }
    const label = `${i18.t("dialog.butAllFile")} (${selected}/${boxes.length})`;
    if (button.textContent !== label) button.textContent = label;
    const disabled = selected === 0 || busyGroups.has(container);
    if (button.disabled !== disabled) button.disabled = disabled;
  };

  /**
   * Update the selection without downloading or changing already-correct checkboxes.
   * @param {Element} container
   * @param {"all"|"none"|"invert"} action
   */
  const updateGroupSelection = (container, action) => {
    getGroupCheckboxes(container).forEach((checkbox) => {
      if (checkbox.disabled) return;
      const nextChecked = action === "all" ? true : action === "none" ? false : !checkbox.checked;
      if (checkbox.checked !== nextChecked) checkbox.checked = nextChecked;
    });
    // Assigning .checked programmatically does not fire a change event.
    refreshGroupButton(container);
  };

  /**
   * A file may share the bubble's peer, but must supply its own message ID.
   * @param {Element} card
   * @returns {TelegramMediaIdentity}
   */
  const getDocumentIdentity = (card) => ({
    pid: card.getAttribute("data-peer-id") || card.closest(".bubble")?.getAttribute("data-peer-id") || "",
    mid: card.getAttribute("data-mid") || "",
  });

  /**
   * Only queue stable, identifiable files. Keep the raw Web K ID for lookup.
   * @param {TelegramMediaIdentity} identity
   */
  const usableDocument = ({pid, mid}) =>
    /^-?\d+$/.test(pid) && Number.isSafeInteger(Number(pid)) && Number(pid) !== 0 &&
    ns.ui.displayMessageId(mid) !== "";

  /**
   * Snapshot the selected identities before waiting. Web K may recycle cards as
   * the user scrolls. Never pass a document's preview URL or a viewer locator.
   * @param {Element} container
   * @param {HTMLInputElement[]} boxes
   */
  async function downloadDocuments(container, boxes) {
    const queue = boxes.flatMap((box, index) => {
      if (box.disabled || !box.checked) return [];
      const card = box.closest(".document-container");
      return [{number: index + 1, identity: card && getDocumentIdentity(card)}];
    });
    container.querySelector(".tvd-document-errors")?.remove();
    const failed = [];
    for (const {number, identity} of queue) {
      try {
        if (identity && usableDocument(identity) &&
            await triggerEvent("single", "", number, "document", container, {
              ...identity,
              waitForComplete: true,
            })) continue;
      } catch (error) {
        console.warn("[Telegram Downloader] Document request failed.", error);
      }
      failed.push(number);
    }
    if (failed.length && container.querySelector(".document-container > input.download-check-item")) {
      const status = document.createElement("div");
      status.className = "tvd-document-errors";
      status.setAttribute("role", "status");
      status.textContent = `${i18.t("dialog.failedFiles")}: ${failed.join(", ")}`;
      container.appendChild(status);
    }
  }

  /**
   * Keep the existing photo and video resolution paths for normal albums.
   * @param {Element} container
   * @param {HTMLInputElement[]} boxes
   */
  async function downloadAlbum(container, boxes) {
    const selected = boxes.map((box, index) => ({box, index})).filter(({box}) => box.checked);
    for (const {box, index} of selected) {
      const item = box.closest(".album-item");
      if (!item) continue;
      if (item.querySelector(".video-time")) {
        await handleAlbumItem(box, index, container);
      } else {
        const image = item.querySelector("img.media-photo");
        const url = image ? getMediaNodeSrc(image) : "";
        await triggerEvent("single", url, index + 1, "image", container, {
          ...getChatMediaIdentity(item),
          source_pending: !url,
          fallback_selector: markFallbackTarget(item),
          waitForComplete: true,
          downloadTimeout: 60000,
        });
      }
    }
  }

  /**
   * Install one toolbar for the current group. Re-check the item type on
   * every click since Telegram can reuse the outer bubble.
   * @param {Element} container
   */
  function installGroupToolbar(container) {
    const toolbar = createDownloadBtn("", true);
    injectDownloadButton(container, "downloadAll", toolbar, container);
    toolbar.querySelectorAll("button.album-selection-action").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const action = button.getAttribute("data-album-selection-action");
        if (action === "all" || action === "none" || action === "invert") {
          updateGroupSelection(container, action);
        }
      });
    });
    toolbar.querySelector(".download-checkbox-all")?.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (busyGroups.has(container)) return;
      const boxes = Array.from(getGroupCheckboxes(container));
      busyGroups.add(container);
      refreshGroupButton(container);
      try {
        if (boxes.some((box) => box.closest(".document-container"))) {
          await downloadDocuments(container, boxes);
        } else {
          await downloadAlbum(container, boxes);
        }
      } catch (error) {
        console.warn("[Telegram Downloader] Group download failed.", error);
      } finally {
        busyGroups.delete(container);
        refreshGroupButton(container);
      }
    });
  }

  /**
   * Attach an asynchronous download handler to a standalone media button.
   * @param {HTMLElement} container
   * @param {Element|null} element
   * @param {"music"|"img"|"video"} type
   * @param {number} conIndx
   */
  const handleDownload = async (container, element, type, conIndx) => {
    const downloadButton = container.querySelector(`.down_btn_${type}`);
    if (downloadButton) {
      downloadButton.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (type === "music") {
          const downloadBtn = /** @type {HTMLElement|null} */ (
            container.querySelector(".down_btn_music")
          );
          const audio_play = /** @type {HTMLCollectionOf<HTMLElement>} */ (
            container.getElementsByClassName("audio-play-icon")
          );
          if (!downloadBtn || !audio_play.length) return;
          const identity = getChatMediaIdentity(container);
          const downloadId = identity.mid || String(conIndx + 1);
          try {
            downloadBtn.textContent = i18.t("dialog.downloading");
            audio_play[0].click();
            await sleep(500);
            await waitForAudioPreload();
            let audioSrc = await waitForContainerAudioSrc(container, 10000);
            if (!audioSrc) {
              audioSrc = findKAudioSource(
                container,
                audio_play[0],
                document.querySelectorAll("audio"),
              );
            }
            await triggerEvent("single", audioSrc || "", downloadId, type, container, {
              ...identity,
              source_pending: !audioSrc,
              waitForComplete: true,
              downloadTimeout: 120000,
            });
          } finally {
            var _audio_play$;
            if (
              (_audio_play$ = audio_play[0]) !== null &&
              _audio_play$ !== void 0 &&
              (_audio_play$ = _audio_play$.parentElement) !== null &&
              _audio_play$ !== void 0 &&
              (_audio_play$ = _audio_play$.classList) !== null &&
              _audio_play$ !== void 0 &&
              _audio_play$.contains("playing")
            ) {
              audio_play[0].click();
            }
            downloadBtn.textContent = i18.t("dialog.butMusic");
          }
        } else {
          await triggerEvent("single", getMediaNodeSrc(element), conIndx + 1, type, container, {
            ...getChatMediaIdentity(container),
            fallback_selector: markFallbackTarget(container),
            waitForComplete: true,
            downloadTimeout: type === "img" ? 60000 : 180000,
          });
        }
      });
    }
  };

  /**
   * Scan visible chat bubbles and reconcile standalone, album and file controls.
   */
  const initialButtonsDownload = () => {
    const elements = document.querySelectorAll(".bubble-content-wrapper");
    elements.forEach((container, conIndx) => {
      ns.ui.refreshMessageBadges(container);
      // A grouped BMP thumbnail also matches img.media-photo. Classify the
      // group before any standalone photo, video or audio handlers run.
      const cards = container.querySelectorAll(".document-container");
      const documentGroup = cards.length > 1 || container.closest(".is-multiple-documents") !== null ||
        container.querySelector(".document-container.grouped-item") !== null;
      const groupItems = documentGroup ? cards : container.querySelectorAll(".album-item");
      const isGroup = documentGroup || groupItems.length > 0;
      // A reused wrapper can still contain the standalone button created
      // before Web K marked the files as a group, or the previous toolbar.
      if (isGroup) {
        for (const button of container.querySelectorAll(".down_btn_img, .down_btn_video, .down_btn_music")) {
          button.closest(".content-teleram-script")?.remove();
        }
      }
      if (!documentGroup) {
        container.querySelector(".tvd-document-errors")?.remove();
        for (const box of container.querySelectorAll(".document-container > input.download-check-item")) {
          box.remove();
        }
      }
      if (!groupItems.length) container.querySelector(".check-all-download")?.remove();
      const imgElement = container.querySelector("img.media-photo");
      const standaloneButton = container.querySelector(".down_btn_img, .down_btn_video, .down_btn_music");
      const videoElement = container.querySelector("video.media-video");
      const videoTime = container.querySelector(".video-time");
      const source_music = container.getElementsByClassName("audio");

      // Inject the download button if it does not exist in the parent container
      if (
        standaloneButton === null &&
        !isGroup &&
        (imgElement !== null || videoElement !== null) &&
        source_music.length === 0
      ) {
        if (videoElement !== null) {
          // Video download button
          injectDownloadButton(container, "video", createDownloadBtn("video", false), "attachment");
          handleDownload(/** @type {HTMLElement} */ (container), videoElement, "video", conIndx);
        } else if (videoTime !== null) {
          // Video without a video element
          injectDownloadButton(container, "video", createDownloadBtn("video", false), "attachment");
          container.querySelector(".down_btn_video")?.addEventListener("click", async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await mediaDownload(conIndx + 1, container);
          });
        } else {
          // Image download button
          injectDownloadButton(container, "img", createDownloadBtn("image", false), "attachment");
          handleDownload(/** @type {HTMLElement} */ (container), imgElement, "img", conIndx);
        }
      }

      // Audio/Voice: Yes .audio and no .media-video，No more requests .audio-title
      if (!isGroup && source_music && source_music.length > 0 && !videoElement) {
        const voiceDocs = container.querySelectorAll(".spoilers-container .document-container");
        /** @param {Element} item */
        const injectAudioTarget = (item) => {
          if (item.querySelector(".down_btn_music")) return;
          injectDownloadButton(item, "music", createDownloadBtn("music", false), "attachment");
          if (item instanceof HTMLElement) handleDownload(item, null, "music", conIndx);
        };
        if (voiceDocs.length > 0) {
          voiceDocs.forEach((item) => injectAudioTarget(item));
        } else {
          injectAudioTarget(container);
        }
      }

      groupItems.forEach((item, index) => {
        let checkbox = /** @type {HTMLInputElement|null} */ (
          item.querySelector(":scope > input.download-check-item")
        );
        if (!checkbox) {
          checkbox = creatDownloadCheckBox();
          checkbox.addEventListener("click", (event) => event.stopPropagation());
          checkbox.addEventListener("change", () => refreshGroupButton(container));
          injectDownloadButton(item, "check", checkbox, item);
        }
        if (documentGroup) {
          const identity = getDocumentIdentity(item);
          const label = `${i18.t("dialog.selectFile")} ${index + 1}`;
          if (checkbox.getAttribute("aria-label") !== label) checkbox.setAttribute("aria-label", label);
          const disabled = !usableDocument(identity) ||
            !!item.closest(".is-sending, .is-ephemeral, .is-error");
          if (checkbox.disabled !== disabled) {
            checkbox.disabled = disabled;
            checkbox.checked = !disabled;
          }
        }
      });

      const existingButton = container.querySelector(".download-checkbox-all");
      if (!existingButton && groupItems.length) installGroupToolbar(container);
      if (groupItems.length || existingButton) refreshGroupButton(container);
    });
  };

  /** Public feature interface, used only by sibling content-script modules. */
  ns.chat = { handleDownload, initialButtonsDownload };
})();
