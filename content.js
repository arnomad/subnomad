(function () {
  "use strict";

  /* ---- State ---- */
  let overlayActive = false;
  let subtitleTracks = [];
  let activeTrackIndex = -1;
  let timeOffset = 0;
  let overlayEl = null;
  let currentSubIndex = -1;
  let checkInterval = null;
  let settings = loadSettings();

  /* ---- Settings persistence ---- */
  function loadSettings() {
    try {
      return JSON.parse(localStorage.getItem("subnomad_settings")) || {
        fontSize: "font-medium",
        syncOffset: 0
      };
    } catch (e) {
      return { fontSize: "font-medium", syncOffset: 0 };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem("subnomad_settings", JSON.stringify(settings));
    } catch (e) { /* ignore */ }
  }

  /* ---- DOM helpers ---- */
  function q(sel, parent) {
    return (parent || document.body).querySelector(sel);
  }

  function qa(sel, parent) {
    return Array.from((parent || document.body).querySelectorAll(sel));
  }

  /* ---- Create overlay button ---- */
  function createButton() {
    if (q("#subnomad-btn")) return;

    const btn = document.createElement("button");
    btn.id = "subnomad-btn";
    btn.title = "SubNomad - Load subtitles";
    btn.textContent = "Sb";
    btn.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 2147483647;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #00a8e1;
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 12px rgba(0,0,0,0.5);
      font-size: 16px;
      font-weight: bold;
      color: white;
      transition: transform 0.15s, background 0.15s;
    `;
    btn.addEventListener("click", togglePanel);
    document.body.appendChild(btn);
  }

  /* ---- Create panel ---- */
  function createPanel() {
    if (q("#subnomad-panel")) return;

    const panel = document.createElement("div");
    panel.id = "subnomad-panel";
    panel.innerHTML = `
      <h3>SubNomad</h3>
      <div id="subnomad-drop-zone">
        Drop .srt / .vtt here<br>or click to browse
        <input type="file" id="subnomad-file-input" accept=".srt,.vtt" multiple />
      </div>
      <div id="subnomad-status">No subtitles loaded</div>
      <div id="subnomad-controls">
        <select id="subnomad-track-select"></select>
        <label><input type="checkbox" id="subnomad-toggle" /> Show subtitles</label>
        <div id="subnomad-offset-row">
          <span>Sync offset:</span>
          <input type="range" id="subnomad-sync-range" min="-30" max="30" step="0.5" value="0" style="flex:1;min-width:0" />
          <input type="number" id="subnomad-sync-input" step="0.5" value="0" style="width:64px" />
          <span>s</span>
        </div>
        <select id="subnomad-font-size">
          <option value="font-small">Small</option>
          <option value="font-medium">Medium</option>
          <option value="font-large">Large</option>
        </select>
        <button id="subnomad-remove">Remove all subtitles</button>
      </div>
    `;
    panel.style.cssText = `
      position: fixed;
      bottom: 84px;
      right: 24px;
      z-index: 2147483647;
      width: 320px;
      background: #1a1a2e;
      border-radius: 12px;
      padding: 20px;
      color: #eee;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.6);
      display: none;
    `;
    document.body.appendChild(panel);

    /* File input */
    var dropZone = panel.querySelector("#subnomad-drop-zone");
    var fileInput = panel.querySelector("#subnomad-file-input");
    dropZone.addEventListener("click", function () {
      fileInput.click();
    });
    dropZone.addEventListener("dragover", function (e) {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
    dropZone.addEventListener("dragleave", function () {
      dropZone.classList.remove("dragover");
    });
    dropZone.addEventListener("drop", function (e) {
      e.preventDefault();
      dropZone.classList.remove("dragover");
      handleFiles(e.dataTransfer.files);
    });
    fileInput.addEventListener("change", function () {
      handleFiles(fileInput.files);
      fileInput.value = "";
    });

    /* Track select */
    panel.querySelector("#subnomad-track-select").addEventListener("change", function (e) {
      activeTrackIndex = parseInt(e.target.value, 10) || -1;
      overlayActive = activeTrackIndex >= 0 && panel.querySelector("#subnomad-toggle").checked;
    });

    /* Toggle */
    panel.querySelector("#subnomad-toggle").addEventListener("change", function (e) {
      overlayActive = e.target.checked && activeTrackIndex >= 0;
    });

    /* Sync offset */
    var syncRange = panel.querySelector("#subnomad-sync-range");
    var syncInput = panel.querySelector("#subnomad-sync-input");
    timeOffset = settings.syncOffset || 0;
    syncRange.value = timeOffset;
    syncInput.value = timeOffset;

    function applyOffset(value) {
      var parsed = parseFloat(value);
      if (isNaN(parsed)) return;
      timeOffset = parsed;
      syncRange.value = parsed;
      syncInput.value = parsed;
      settings.syncOffset = parsed;
      saveSettings();
    }

    syncRange.addEventListener("input", function () {
      applyOffset(syncRange.value);
    });
    syncInput.addEventListener("change", function () {
      applyOffset(syncInput.value);
    });

    /* Font size */
    var fontSizeSel = panel.querySelector("#subnomad-font-size");
    fontSizeSel.value = settings.fontSize;
    fontSizeSel.addEventListener("change", function () {
      settings.fontSize = fontSizeSel.value;
      updateOverlayFont();
      saveSettings();
    });

    /* Remove */
    panel.querySelector("#subnomad-remove").addEventListener("click", removeAll);
  }

  /* ---- Inject overlay CSS ---- */
  var overlayCSSInjected = false;
  function injectOverlayCSS() {
    if (overlayCSSInjected) return;
    overlayCSSInjected = true;
    var style = document.createElement("style");
    style.textContent = `
      .sub-line {
        display: block;
        color: white;
        text-shadow: -2px -2px 2px #000, 2px -2px 2px #000, -2px 2px 2px #000, 2px 2px 2px #000, 0 -2px 2px #000, 0 2px 2px #000;
        font-size: 22px;
        font-weight: 600;
        line-height: 1.3;
        margin: 2px 0;
      }
      .font-small .sub-line { font-size: 18px; }
      .font-medium .sub-line { font-size: 22px; }
      .font-large .sub-line { font-size: 28px; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ---- Overlay ---- */
  function createOverlay() {
    if (overlayEl && overlayEl.isConnected) return;
    overlayEl = document.createElement("div");
    overlayEl.id = "subnomad-overlay-container";
    updateOverlayFont();
    overlayEl.style.cssText = `
      position: fixed;
      bottom: 10%;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483646;
      text-align: center;
      pointer-events: none;
      max-width: 70%;
    `;
    injectOverlayCSS();
  }

  function updateOverlayFont() {
    if (!overlayEl) return;
    overlayEl.className = settings.fontSize || "font-medium";
  }

  function showSubtitles(texts) {
    if (!overlayEl || !overlayEl.isConnected) {
      createOverlay();
      mountOverlay();
    }
    overlayEl.innerHTML = "";
    if (!texts || texts.length === 0) return;
    for (var i = 0; i < texts.length; i++) {
      var line = document.createElement("span");
      line.className = "sub-line";
      line.textContent = texts[i];
      overlayEl.appendChild(line);
    }
  }

  function hideSubtitles() {
    if (overlayEl) overlayEl.innerHTML = "";
  }

  /* ---- Fullscreen handling ---- */
  /* In fullscreen, the browser only renders the fullscreen element's subtree.
     Our overlay sits on <body>, so we must move it inside the fullscreen
     element to keep subtitles visible. The button/panel are hidden instead. */
  function isFullscreen() {
    return !!(document.fullscreenElement ||
              document.webkitFullscreenElement ||
              document.mozFullScreenElement);
  }

  function getFullscreenContainer() {
    var fsEl = document.fullscreenElement ||
               document.webkitFullscreenElement ||
               document.mozFullScreenElement;
    if (!fsEl) return document.body;
    /* A <video> can't host child elements visually, mount next to it */
    if (fsEl.tagName === "VIDEO") {
      return fsEl.parentElement || document.body;
    }
    /* Player may live inside a shadow root */
    if (fsEl.shadowRoot) return fsEl.shadowRoot;
    return fsEl;
  }

  /* Prime Video re-renders its player when entering fullscreen, which
     detaches our overlay. mountOverlay() is called on every sync tick to
     re-attach (or recreate) the overlay into the current fullscreen element. */
  function mountOverlay() {
    if (!overlayEl || !overlayEl.isConnected) {
      createOverlay();
    }
    var target = getFullscreenContainer();
    if (overlayEl.parentNode !== target) {
      target.appendChild(overlayEl);
    }
  }

  var panelWasOpen = false;
  function handleFullscreenChange() {
    if (overlayEl) mountOverlay();

    var btn = q("#subnomad-btn");
    var panel = q("#subnomad-panel");

    if (isFullscreen()) {
      if (panel && panel.style.display === "block") {
        panelWasOpen = true;
        panel.style.display = "none";
      }
      if (btn) btn.style.display = "none";
    } else {
      if (panel && panelWasOpen) {
        panel.style.display = "block";
        panelWasOpen = false;
      }
      if (btn) btn.style.display = "flex";
    }
  }

  /* ---- SRT Parser ---- */
  function parseSRT(text) {
    var blocks = text.trim().replace(/\r\n/g, "\n").split(/\n\n+/);
    var cues = [];
    for (var b = 0; b < blocks.length; b++) {
      var block = blocks[b];
      var lines = block.trim().split("\n");
      if (lines.length < 2) continue;

      var tsLine = null;
      var tsLineIdx = -1;
      for (var li = 0; li < lines.length; li++) {
        if (/\d{1,2}:[\d:]+[,.]\d+\s*-->/i.test(lines[li])) {
          tsLine = lines[li];
          tsLineIdx = li;
          break;
        }
      }
      if (!tsLine) continue;

      var parts = tsLine.split(/\s*-->\s*/);
      if (parts.length < 2) continue;

      var start = srtTimeToSeconds(parts[0]);
      var end = srtTimeToSeconds(parts[1]);
      var textLines = lines.slice(tsLineIdx + 1).map(cleanText);

      cues.push({ start: start, end: end, texts: textLines });
    }
    return cues;
  }

  function parseVTT(text) {
    text = text.replace(/^\uFEFF/, "").trim();
    text = text.replace(/^WEBVTT[^\n]*\n/, "");

    var blocks = text.split(/\n\n+/);
    var cues = [];
    for (var b = 0; b < blocks.length; b++) {
      var blines = blocks[b].trim().split("\n");
      if (blines.length === 0) continue;

      var tsLine = null;
      var tsLineIdx = -1;
      for (var li = 0; li < blines.length; li++) {
        if (/\d{1,2}:[\d:]+[,.]\d+\s*-->/i.test(blines[li])) {
          tsLine = blines[li];
          tsLineIdx = li;
          break;
        }
      }
      if (!tsLine) continue;

      var parts = tsLine.split(/\s*-->\s*/);
      if (parts.length < 2) continue;

      var start = srtTimeToSeconds(parts[0]);
      var end = srtTimeToSeconds(parts[1]);
      var textLines = blines.slice(tsLineIdx + 1).map(cleanText);
      cues.push({ start: start, end: end, texts: textLines });
    }
    return cues;
  }

  function srtTimeToSeconds(t) {
    t = t.trim().replace(",", ".");
    var parts = t.split(":");
    if (parts.length !== 3) return 0;
    return ((parseInt(parts[0], 10) || 0) * 3600) +
           ((parseInt(parts[1], 10) || 0) * 60) +
           (parseFloat(parts[2]) || 0);
  }

  function cleanText(t) {
    return t.replace(/<[^>]*>/g, "").trim();
  }

  function detectAndParse(text, filename) {
    var ext = filename.split(".").pop().toLowerCase();
    if (ext === "vtt") return parseVTT(text);
    return parseSRT(text);
  }

  /* ---- File handling ---- */
  function handleFiles(fileList) {
    var files = Array.from(fileList).filter(function (f) {
      var ext = f.name.split(".").pop().toLowerCase();
      if (ext !== "srt" && ext !== "vtt") {
        showStatus("Skip: only .srt and .vtt", true);
        return false;
      }
      return true;
    });

    if (files.length === 0) return;

    showStatus("Parsing " + files.length + " file(s)...");
    var loaded = 0;
    var errors = 0;

    for (var i = 0; i < files.length; i++) {
      (function (file) {
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var cues = detectAndParse(reader.result, file.name);
            if (cues.length === 0) {
              showStatus("No cues in " + file.name, true);
              errors++;
            } else {
              subtitleTracks.push({ name: file.name, cues: cues });
              showStatus(file.name + " (" + cues.length + " cues)", false);
            }
          } catch (err) {
            showStatus("Error: " + file.name + " - " + err.message, true);
            errors++;
          }
          loaded++;
          if (loaded === files.length) {
            updateUI();
          }
        };
        reader.readAsText(file);
      })(files[i]);
    }
  }

  /* ---- Video time sync ---- */
  function startChecking() {
    if (checkInterval) return;
    checkInterval = setInterval(syncWithVideo, 250);
  }

  function syncWithVideo() {
    if (!overlayActive || activeTrackIndex < 0) {
      hideSubtitles();
      currentSubIndex = -1;
      return;
    }

    mountOverlay();

    var video = findVideoElement();
    if (!video) return;

    var track = subtitleTracks[activeTrackIndex];
    if (!track) return;

    var time = video.currentTime + timeOffset;

    var found = -1;
    for (var i = 0; i < track.cues.length; i++) {
      if (time >= track.cues[i].start && time < track.cues[i].end) {
        found = i;
        break;
      }
    }

    if (found !== currentSubIndex) {
      currentSubIndex = found;
      if (found >= 0) {
        showSubtitles(track.cues[found].texts);
      } else {
        hideSubtitles();
      }
    }
  }

  function findVideoElement() {
    var videos = qa("video");
    for (var i = 0; i < videos.length; i++) {
      if (videos[i].readyState >= 2) return videos[i];
    }
    return videos.length > 0 ? videos[0] : null;
  }

  /* ---- UI helpers ---- */
  function togglePanel() {
    var panel = q("#subnomad-panel");
    if (!panel) return;
    panel.style.display = panel.style.display === "block" ? "none" : "block";
    if (panel.style.display === "block") {
      startChecking();
    }
  }

  function updateUI() {
    var select = q("#subnomad-track-select");
    var controls = q("#subnomad-controls");
    var status = q("#subnomad-status");

    if (!select || !controls || !status) return;

    if (subtitleTracks.length === 0) {
      status.textContent = "No subtitles loaded";
      status.style.color = "#aaa";
      controls.style.display = "none";
      return;
    }

    status.textContent = subtitleTracks.length + " subtitle(s) ready";
    status.style.color = "#4caf50";
    controls.style.display = "block";

    select.innerHTML = "";
    for (var i = 0; i < subtitleTracks.length; i++) {
      var opt = document.createElement("option");
      opt.value = i;
      opt.textContent = subtitleTracks[i].name;
      select.appendChild(opt);
    }

    if (activeTrackIndex < 0 || activeTrackIndex >= subtitleTracks.length) {
      activeTrackIndex = 0;
      select.value = 0;
      overlayActive = true;
      var toggle = q("#subnomad-toggle");
      if (toggle) toggle.checked = true;
    }
  }

  function showStatus(msg, isError) {
    var status = q("#subnomad-status");
    if (!status) return;
    status.textContent = msg;
    status.style.color = isError ? "#e74c3c" : "#aaa";
  }

  function removeAll() {
    subtitleTracks = [];
    activeTrackIndex = -1;
    overlayActive = false;
    currentSubIndex = -1;
    hideSubtitles();
    updateUI();
    showStatus("Removed", false);
  }

  /* ---- Init ---- */
  function init() {
    createButton();
    createPanel();
    startChecking();
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
