/*!
 * audio-editor_ui - binds the audio-editor.html markup to the audio-editor.js
 * engine. Re-exports audio-editor.js (default and named exports).
 *
 * Interface only: the track list and its controls, the waveform
 * (wavesurfer.js) with region selection and fade handles, the time ruler,
 * undo/redo, the on-page journal, UI text in the page language
 * (locales/<lang>.json). All audio work is done by engine calls.
 *
 * init({ lang }) -> Promise<App-Kit app>: texts (also data-i18n-html and the <template>s), intro, help, journal
 * (console messages too), autosave (the tracks) and shortcuts come from App-Kit; the undo of track actions and the
 * project saved in the browser stay this page's own.
 *
 * License: MIT (wavesurfer.js - BSD-3-Clause).
 */
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin from "wavesurfer.js/dist/plugins/regions.esm.js";
import TimelinePlugin from "wavesurfer.js/dist/plugins/timeline.esm.js";
import { createApp } from "@openlibsdev/app-kit";
import { block as tplBlock } from "@openlibsdev/app-kit/shared/tpl.js";
import { saveFile } from "@openlibsdev/image-forge";
import AudioEditor, {
  computePeak, sliceAudioBuffer, spliceOutRange, decodeAudio,
  audioBufferToWav, encodeToFormat, renderMixdown, renderSingleTrack,
  startAudio, now, startLive, stopLive
} from "./audio-editor.js";

/* this module: the library (all of it, by name and in the default export) and the app's interface, init() */
export * from "./audio-editor.js";
export default Object.assign({ init: init }, AudioEditor);
export { init };

/* The <head> is built from the shared template, so this module adds its
   own stylesheet at load time instead of a static <link> in the page. */
(function injectOwnCss() {
  if (document.querySelector('link[href$="audio-editor.css"]')) return;
  var link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("./audio-editor.css", import.meta.url).href;   // next to this module, wherever the page is
  document.head.appendChild(link);
})();

var _inited = false;

/* ---- UI text (App-Kit: locales/<lang>.json, the page language, intro, help, journal, autosave, shortcuts) ---- */
var app = null;
function t(key, params) { return app ? app.t(key, params) : key; }
// Static text: data-i18n -> textContent, data-i18n-html -> innerHTML,
// data-i18n-title -> title. Also applied inside <template> content, so new
// track rows are created in the current language.
function applyStatic(root) {
  root.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
  root.querySelectorAll("[data-i18n-html]").forEach(function (el) { el.innerHTML = t(el.getAttribute("data-i18n-html")); });
  root.querySelectorAll("[data-i18n-title]").forEach(function (el) { el.title = t(el.getAttribute("data-i18n-title")); });
  root.querySelectorAll("template").forEach(function (tpl) { applyStatic(tpl.content); });
}

function init(opts) {
  if (_inited) return Promise.reject(new Error("audio-editor: init() was already called"));
  _inited = true;
  opts = opts || {};
  var api = null;   // what start() returns: getWork, restoreWork, refreshText
  return createApp({
    slug: "audio-editor", name: AudioEditor.APP.name, version: AudioEditor.APP.version, base: new URL("./", import.meta.url), lang: opts.lang || "en",
    template: opts.template || new URL("./audio-editor_tpl.html", import.meta.url), mount: opts.mount,
    features: { undo: "own", project: false },     // undo steps are actions on the tracks; the project is saved by this page
    work: { get: function () { return api ? api.getWork() : null; }, restore: function (saved) { if (api) api.restoreWork(saved); } },
    onText: function () { applyStatic(document); if (api) api.refreshText(); }
  }).then(function (a) {
    app = a;
    applyStatic(document);
    api = start(function () { app.touch(); });
    return app;
  });
}

function start(onChange) {

  // ---- Journal (src/app-kit/app-kit.js (createJournal), the same window in every module): console messages and errors,
  //      for debugging without DevTools ----
  var journal = app.journal;
  function logToPanel(level, args) {
    journal.add(level, Array.prototype.map.call(args, function (a) {
      if (a instanceof Error) return a.message;
      if (typeof a === "object") { try { return JSON.stringify(a); } catch (e) { return String(a); } }
      return String(a);
    }).join(" "));
  }
  ["log", "warn", "error"].forEach(function (level) {
    var original = console[level].bind(console);
    console[level] = function () { original.apply(console, arguments); logToPanel(level, arguments); };
  });
  window.addEventListener("error", function (e) { logToPanel("error", [t("err_generic", { msg: e.message })]); });
  window.addEventListener("unhandledrejection", function (e) {
    logToPanel("error", [t("err_unhandled", { msg: e.reason && e.reason.message ? e.reason.message : e.reason })]);
  });

  var $loadError = document.getElementById("loadError");
  var $loadErrorText = document.getElementById("loadErrorText");
  function showError(msg) {
    $loadErrorText.textContent = msg;
    $loadError.classList.remove("d-none");
    $loadError.classList.add("show");
    console.error(msg);
  }

  // ---- Track model ----
  var tracks = [];
  var trackIdCounter = 0;

  var tracksContainer = document.getElementById("tracksContainer");
  var emptyHint = document.getElementById("emptyHint");

  function updateEmptyHint() {
    emptyHint.classList.toggle("d-none", tracks.length > 0);
  }

  function formatTime(sec) {
    sec = Math.max(0, sec || 0);
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return (m < 10 ? "0" + m : m) + ":" + (s < 10 ? "0" + s : s);
  }

  function totalDuration() {
    var max = 0;
    tracks.forEach(function (t) {
      if (!t.buffer) return;
      var end = t.start + (t.cueout - t.cuein);
      if (end > max) max = end;
    });
    return max;
  }

  function anySoloed() {
    return tracks.some(function (t) { return t.soloed; });
  }

  function isAudible(t) {
    return anySoloed() ? t.soloed : !t.muted;
  }

  // ---- Undo / redo ----
  var undoStack = [];
  var redoStack = [];
  var btnUndo = document.getElementById("undoBtn");
  var btnRedo = document.getElementById("redoBtn");

  function updateUndoRedoButtons() {
    btnUndo.disabled = undoStack.length === 0;
    btnRedo.disabled = redoStack.length === 0;
  }

  function pushUndo(action) {
    undoStack.push(action);
    redoStack = [];
    updateUndoRedoButtons();
    onChange();
  }

  function doUndo() {
    var action = undoStack.pop();
    if (!action) return;
    action.undo();
    redoStack.push(action);
    updateUndoRedoButtons();
    console.log(t("log_undone", { label: action.label }));
  }

  function doRedo() {
    var action = redoStack.pop();
    if (!action) return;
    action.redo();
    undoStack.push(action);
    updateUndoRedoButtons();
    console.log(t("log_redone", { label: action.label }));
  }

  btnUndo.addEventListener("click", doUndo);
  btnRedo.addEventListener("click", doRedo);
  window.addEventListener("keydown", function (e) {
    var tag = (document.activeElement && document.activeElement.tagName) || "";
    var inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (e.ctrlKey || e.metaKey) {
      var key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); doRedo(); }
      return;
    }

    if (inField) return; // do not interfere with typing in fields

    if (e.code === "Space") {
      e.preventDefault();
      if (isPlaying) pausePlayback(); else playAll();
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      seekTo((isPlaying ? transportPosition + (now() - playbackStartCtxTime) : transportPosition) + 5);
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      seekTo((isPlaying ? transportPosition + (now() - playbackStartCtxTime) : transportPosition) - 5);
    }
  });

  // ---- Shared time ruler above all tracks ----
  function renderSharedRuler() {
    onChange(); // the ruler is redrawn when tracks are added, removed, trimmed or moved
    var ruler = document.getElementById("sharedRuler");
    ruler.innerHTML = "";
    var pxPerSec = Number(document.getElementById("zoomRange").value);
    var dur = Math.max(10, totalDuration() + 5);
    var interval = pxPerSec < 40 ? 5 : (pxPerSec < 100 ? 2 : 1);
    for (var t = 0; t <= dur; t += interval) {
      var tick = app.piece("ruler-tick");   // the template's piece: its look is there
      tick.style.left = (t * pxPerSec) + "px";
      tick.textContent = formatTime(t);
      ruler.appendChild(tick);
    }
    ruler.style.width = (dur * pxPerSec) + "px";
  }

  // ---- Adding a track ----
  var mediaRecorder = null;
  var recordedChunks = [];
  var isRecording = false;

  function updateRecordButton() {
    var btn = document.getElementById("btnRecord"), on = isRecording ? "on" : "off";
    app.state(btn, on); app.state(btn.querySelector("i"), on);   // the look of each state: the template's data-ol-states
    btn.querySelector("[data-rec=text]").textContent = t(isRecording ? "rec_stop" : "rec_start");
  }

  // ---- Microphone choice ----
  // Without a choice the browser uses the "default" device, which is not
  // always a real microphone (on a laptop it may be an empty jack input:
  // recording runs but is almost silent). The choice is remembered.
  var MIC_KEY = "audio-editor:mic";
  var micSelect = document.getElementById("micSelect");
  function savedMic() { try { return localStorage.getItem(MIC_KEY) || ""; } catch (e) { return ""; } }
  function refreshMics() {
    // no device list in this browser: the default microphone only (the list's place is never left empty)
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { app.refill(micSelect, { mics: [] }); return; }
    navigator.mediaDevices.enumerateDevices().then(function (list) {
      var mics = list.filter(function (d) { return d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications"; });
      var want = micSelect.value || savedMic();
      // the template's {mics}, again each time the device list changes
      app.refill(micSelect, { mics: mics.map(function (d, i) { return { value: d.deviceId, text: d.label || t("mic_n", { n: i + 1 }) }; }) });
      micSelect.value = mics.some(function (d) { return d.deviceId === want; }) ? want : "";
    }).catch(function () { app.refill(micSelect, { mics: [] }); });
  }
  micSelect.addEventListener("change", function () { try { localStorage.setItem(MIC_KEY, micSelect.value); } catch (e) {} });
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener("devicechange", refreshMics);
  refreshMics();

  function openMic() {
    var id = micSelect.value;
    if (!id) return navigator.mediaDevices.getUserMedia({ audio: true });
    return navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id } } }).catch(function (err) {
      if (err.name !== "OverconstrainedError" && err.name !== "NotFoundError") throw err;
      console.warn(t("mic_fallback"));
      return navigator.mediaDevices.getUserMedia({ audio: true });
    });
  }

  document.getElementById("btnRecord").addEventListener("click", function () {
    if (isRecording) {
      mediaRecorder.stop();
      return;
    }
    // Browsers give microphone access only on a secure page: https:// or
    // localhost / 127.0.0.1. On http://<lan-address> navigator.mediaDevices
    // does not exist; without this check the button silently did nothing.
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError(window.isSecureContext
        ? t("mic_no_support")
        : t("mic_insecure", { origin: location.origin }));
      return;
    }
    openMic().then(function (stream) {
      refreshMics(); // after permission the browser also gives device names
      recordedChunks = [];
      // Recording diagnostics to the on-page journal: which device the browser gave and its state.
      stream.getAudioTracks().forEach(function (at) {
        var st = at.getSettings ? at.getSettings() : {};
        console.log(t("mic_diag", { label: at.label, muted: at.muted, enabled: at.enabled, state: at.readyState,
          rate: st.sampleRate, ch: st.channelCount, agc: st.autoGainControl, ns: st.noiseSuppression, ec: st.echoCancellation }));
        at.onmute = function () { console.warn(t("mic_muted")); };
        at.onended = function () { console.warn(t("mic_ended")); };
      });
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = function (e) {
        if (e.data && e.data.size > 0) recordedChunks.push(e.data);
      };
      mediaRecorder.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        var blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
        var stamp = new Date().toLocaleTimeString().replace(/:/g, "-");
        var file = new File([blob], t("rec_file", { stamp: stamp }) + ".webm", { type: blob.type });
        console.log(t("rec_info", { type: blob.type, size: blob.size, chunks: recordedChunks.length }));
        blob.arrayBuffer().then(decodeAudio).then(function (buf) {
          var peak = computePeak(buf);
          console.log(t("rec_stats", { dur: buf.duration.toFixed(2), ch: buf.numberOfChannels, peak: (peak * 100).toFixed(2) }) +
            (peak < 0.001 ? " " + t("rec_silent") : "") + (peak < 0.05 ? " " + t("rec_quiet") : ""));
        }).catch(function (err) { console.warn(t("rec_parse_fail", { msg: err.message })); });
        addTrack(file);
        isRecording = false;
        updateRecordButton();
        console.log(t("rec_added"));
      };
      mediaRecorder.start();
      isRecording = true;
      updateRecordButton();
      console.log(t("rec_started"));
    }).catch(function (err) {
      var hint = "";
      if (err.name === "NotAllowedError" || /denied/i.test(err.message)) {
        hint = " " + t("mic_denied_hint");
      } else if (err.name === "NotFoundError") {
        hint = " " + t("mic_notfound_hint");
      }
      showError(t("mic_fail", { msg: err.message }) + hint);
    });
  });

  function addTrack(file, savedParams) {
    var id = "track" + (++trackIdCounter);
    var url = URL.createObjectURL(file);

    var row = tplBlock(document.querySelector("[data-ol-app]"), "track").firstElementChild;   // the template's "track" block
    row.id = id;
    row.querySelector(".track-name").textContent = file.name;
    tracksContainer.appendChild(row);

    var ws = WaveSurfer.create({
      container: row.querySelector(".track-waveform"),
      waveColor: "#8ea9c1",
      progressColor: "#2b6cb0",
      cursorColor: "#dc3545",
      height: 80,
      url: url,
      fillParent: false,
      minPxPerSec: Number(document.getElementById("zoomRange").value)
    });
    ws.registerPlugin(TimelinePlugin.create({
      height: 16,
      timeInterval: 1,
      primaryLabelInterval: 5,
      style: { fontSize: "9px", color: "#6c757d" }
    }));
    var regions = ws.registerPlugin(RegionsPlugin.create());
    regions.enableDragSelection({ color: "rgba(220,53,69,0.15)" });

    var track = {
      id: id, file: file, url: url, name: file.name,
      row: row, ws: ws, regions: regions, pendingRegion: null,
      buffer: null, duration: 0,
      start: 0, cuein: 0, cueout: 0,
      gainValue: 1, pan: 0, fadeIn: 0, fadeOut: 0,
      muted: false, soloed: false,
      originalBuffer: null, originalUrl: url,
      live: null // { player, gainNode, panNode } while playing
    };
    tracks.push(track);
    updateEmptyHint();

    var selStatus = row.querySelector(".sel-status");
    var trimStatus = row.querySelector(".trim-status");
    var maskLeft = row.querySelector(".mask-left");
    var maskRight = row.querySelector(".mask-right");
    var waveformWrap = row.querySelector(".track-waveform-wrap");
    var startValueLabel = row.querySelector(".start-value");

    function updateTrimMask() {
      if (!track.duration) return;
      var leftPct = (track.cuein / track.duration) * 100;
      var rightPct = 100 - (track.cueout / track.duration) * 100;
      maskLeft.style.width = Math.max(0, leftPct) + "%";
      maskRight.style.width = Math.max(0, rightPct) + "%";
    }

    function currentPxPerSec() {
      return Number(document.getElementById("zoomRange").value);
    }

    function updateStartOffset() {
      waveformWrap.style.marginLeft = (track.start * currentPxPerSec()) + "px";
      startValueLabel.textContent = t("sec", { v: track.start.toFixed(1) });
      row.querySelector(".in-start").value = track.start.toFixed(1);
      renderSharedRuler();
      updateTimeDisplay();
    }
    track.updateStartOffset = updateStartOffset;

    // ---- Draggable fade handles on the waveform ----
    var fadeInHandle = row.querySelector(".fade-in-handle");
    var fadeOutHandle = row.querySelector(".fade-out-handle");
    var fadeInTriangle = row.querySelector(".fade-in-triangle");
    var fadeOutTriangle = row.querySelector(".fade-out-triangle");

    function updateFadeHandles() {
      if (!track.duration) return;
      var px = track.duration * currentPxPerSec();
      var fadeInPx = track.fadeIn * currentPxPerSec();
      var fadeOutPx = track.fadeOut * currentPxPerSec();
      fadeInHandle.style.left = fadeInPx + "px";
      fadeOutHandle.style.left = (px - fadeOutPx) + "px";
      fadeInTriangle.style.left = "0px";
      fadeInTriangle.style.width = fadeInPx + "px";
      fadeOutTriangle.style.right = "0px";
      fadeOutTriangle.style.width = fadeOutPx + "px";
    }
    track.updateFadeHandles = updateFadeHandles;

    function setupFadeDrag(handle, isFadeIn) {
      var dragging = false, before = 0;
      handle.addEventListener("pointerdown", function (e) {
        dragging = true;
        before = isFadeIn ? track.fadeIn : track.fadeOut;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener("pointermove", function (e) {
        if (!dragging || !track.duration) return;
        var wrapRect = waveformWrap.getBoundingClientRect();
        var x = e.clientX - wrapRect.left;
        var pxPerSec = currentPxPerSec();
        var maxDur = track.duration;
        if (isFadeIn) {
          var tIn = Math.max(0, Math.min(x / pxPerSec, maxDur - track.fadeOut));
          track.fadeIn = tIn;
          row.querySelector(".in-fadein").value = tIn.toFixed(2);
        } else {
          var tOut = Math.max(0, Math.min(maxDur - x / pxPerSec, maxDur - track.fadeIn));
          track.fadeOut = tOut;
          row.querySelector(".in-fadeout").value = tOut.toFixed(2);
        }
        updateFadeHandles();
      });
      function endDrag() {
        if (!dragging) return;
        dragging = false;
        var afterVal = isFadeIn ? track.fadeIn : track.fadeOut;
        pushUndo({
          label: t(isFadeIn ? "act_fadein" : "act_fadeout", { name: track.name }),
          undo: (function (v) { return function () { if (isFadeIn) track.fadeIn = v; else track.fadeOut = v; updateFadeHandles(); row.querySelector(isFadeIn ? ".in-fadein" : ".in-fadeout").value = v.toFixed(2); }; })(before),
          redo: (function (v) { return function () { if (isFadeIn) track.fadeIn = v; else track.fadeOut = v; updateFadeHandles(); row.querySelector(isFadeIn ? ".in-fadein" : ".in-fadeout").value = v.toFixed(2); }; })(afterVal)
        });
      }
      handle.addEventListener("pointerup", endDrag);
      handle.addEventListener("pointercancel", endDrag);
    }
    setupFadeDrag(fadeInHandle, true);
    setupFadeDrag(fadeOutHandle, false);

    // ---- Dragging a track along the shared time ruler ----
    var dragHandle = row.querySelector(".drag-handle");
    var dragStartX = null, dragStartValue = 0;
    dragHandle.addEventListener("pointerdown", function (e) {
      dragStartX = e.clientX;
      dragStartValue = track.start;
      dragHandle.setPointerCapture(e.pointerId);
    });
    dragHandle.addEventListener("pointermove", function (e) {
      if (dragStartX === null) return;
      var deltaPx = e.clientX - dragStartX;
      var deltaSec = deltaPx / currentPxPerSec();
      track.start = Math.max(0, dragStartValue + deltaSec);
      updateStartOffset();
    });
    function endDrag(e) {
      if (dragStartX === null) return;
      dragStartX = null;
      pushUndo({
        label: t("act_move", { name: track.name }),
        undo: (function (oldVal) { return function () { track.start = oldVal; updateStartOffset(); }; })(dragStartValue),
        redo: (function (newVal) { return function () { track.start = newVal; updateStartOffset(); }; })(track.start)
      });
    }
    dragHandle.addEventListener("pointerup", endDrag);
    dragHandle.addEventListener("pointercancel", endDrag);

    regions.on("region-created", function (region) {
      console.log(t("log_region", { name: track.name, a: region.start.toFixed(2), b: region.end.toFixed(2) }));
      var existing = regions.getRegions ? regions.getRegions() : [];
      existing.forEach(function (r) { if (r !== region) r.remove(); });
      track.pendingRegion = region;
      selStatus.textContent = t("range", { a: region.start.toFixed(2), b: region.end.toFixed(2) });
    });
    regions.on("region-updated", function (region) {
      if (region !== track.pendingRegion) return;
      selStatus.textContent = t("range", { a: region.start.toFixed(2), b: region.end.toFixed(2) });
    });

    fetch(url).then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return decodeAudio(ab); })
      .then(function (buffer) {
        track.buffer = buffer;
        track.originalBuffer = buffer;
        track.duration = buffer.duration;
        track.cuein = 0;
        track.cueout = buffer.duration;
        if (savedParams) {
          track.start = savedParams.start || 0;
          applyGain(savedParams.gainValue != null ? savedParams.gainValue : 1);
          applyPan(savedParams.pan || 0);
          track.fadeIn = savedParams.fadeIn || 0;
          track.fadeOut = savedParams.fadeOut || 0;
          row.querySelector(".in-fadein").value = track.fadeIn;
          row.querySelector(".in-fadeout").value = track.fadeOut;
          if (savedParams.muted) { track.muted = true; row.querySelector(".btn-mute").classList.add("active"); }
          if (savedParams.soloed) { track.soloed = true; row.querySelector(".btn-solo").classList.add("active"); }
          refreshMuteVisuals();
          applyLiveAudibility();
          updateStartOffset();
        }
        updateTrimMask();
        updateFadeHandles();
        renderSharedRuler();
        updateTimeDisplay();
      })
      .catch(function (err) {
        showError(t("decode_fail", { name: file.name, msg: err.message }));
      });

    // ---- control events ----
    row.querySelector(".btn-remove").addEventListener("click", function () {
      stopTrackLive(track);
      ws.destroy();
      URL.revokeObjectURL(url);
      tracks = tracks.filter(function (t) { return t !== track; });
      row.remove();
      updateEmptyHint();
      renderSharedRuler();
    });

    row.querySelector(".btn-move-up").addEventListener("click", function () {
      var prev = row.previousElementSibling;
      if (!prev) return;
      tracksContainer.insertBefore(row, prev);
      var idx = tracks.indexOf(track);
      tracks.splice(idx, 1);
      tracks.splice(idx - 1, 0, track);
    });

    row.querySelector(".btn-move-down").addEventListener("click", function () {
      var next = row.nextElementSibling;
      if (!next) return;
      tracksContainer.insertBefore(next, row);
      var idx = tracks.indexOf(track);
      tracks.splice(idx, 1);
      tracks.splice(idx + 1, 0, track);
    });

    row.querySelector(".btn-duplicate").addEventListener("click", function () {
      var wavBlob = audioBufferToWav(track.buffer);
      var dupFile = new File([wavBlob], t("copy_of", { name: track.name }), { type: "audio/wav" });
      addTrack(dupFile, {
        start: track.start, gainValue: track.gainValue, pan: track.pan,
        fadeIn: track.fadeIn, fadeOut: track.fadeOut, muted: track.muted, soloed: track.soloed
      });
      console.log(t("log_duplicated", { name: track.name }));
    });

    row.querySelector(".btn-mute").addEventListener("click", function () {
      var before = track.muted;
      track.muted = !track.muted;
      this.classList.toggle("active", track.muted);
      row.classList.toggle("opacity-50", track.muted && !track.soloed);
      applyLiveAudibility();
      pushUndo({
        label: "mute «" + track.name + "»",
        undo: function () { track.muted = before; applyLiveAudibility(); },
        redo: function () { track.muted = !before; applyLiveAudibility(); }
      });
    });

    row.querySelector(".btn-solo").addEventListener("click", function () {
      var before = track.soloed;
      track.soloed = !track.soloed;
      this.classList.toggle("active", track.soloed);
      refreshMuteVisuals();
      applyLiveAudibility();
      pushUndo({
        label: "solo «" + track.name + "»",
        undo: function () { track.soloed = before; applyLiveAudibility(); },
        redo: function () { track.soloed = !before; applyLiveAudibility(); }
      });
    });

    var gainValueLabel = row.querySelector(".gain-value");
    var panValueLabel = row.querySelector(".pan-value");
    var gainBefore = track.gainValue, panBefore = track.pan, startBefore = track.start;
    var fadeInBefore = track.fadeIn, fadeOutBefore = track.fadeOut;

    function applyGain(v) {
      track.gainValue = v;
      row.querySelector(".range-gain").value = Math.round(v * 100);
      gainValueLabel.textContent = Math.round(v * 100) + "%";
      if (track.live && track.live.gainNode) {
        track.live.gainNode.gain.rampTo(isAudible(track) ? v : 0, 0.05);
      }
    }
    // Redraws this row's generated text after a language change.
    track.refreshText = function () {
      startValueLabel.textContent = t("sec", { v: track.start.toFixed(1) });
      var pv = track.pan || 0;
      panValueLabel.textContent = pv === 0 ? t("pan_center") : t(pv < 0 ? "pan_l" : "pan_r", { v: Math.round(Math.abs(pv) * 100) });
      var r = track.pendingRegion;
      selStatus.textContent = r ? t("range", { a: r.start.toFixed(2), b: r.end.toFixed(2) }) : t("sel_none");
      trimStatus.textContent = (!track.buffer || track.buffer === track.originalBuffer) ?
        t("clip_whole") : t("clip_part", { v: track.buffer.duration.toFixed(2) });
    };
    function applyPan(v) {
      track.pan = v;
      row.querySelector(".range-pan").value = Math.round(v * 100);
      panValueLabel.textContent = v === 0 ? t("pan_center") : t(v < 0 ? "pan_l" : "pan_r", { v: Math.round(Math.abs(v) * 100) });
      if (track.live && track.live.panNode) {
        track.live.panNode.pan.rampTo(v, 0.05);
      }
    }

    row.querySelector(".range-gain").addEventListener("input", function (e) {
      applyGain(Number(e.target.value) / 100);
    });
    row.querySelector(".range-gain").addEventListener("pointerdown", function () { gainBefore = track.gainValue; });
    row.querySelector(".range-gain").addEventListener("change", function () {
      pushUndo({
        label: t("act_gain", { name: track.name }),
        undo: (function (v) { return function () { applyGain(v); }; })(gainBefore),
        redo: (function (v) { return function () { applyGain(v); }; })(track.gainValue)
      });
    });

    row.querySelector(".btn-normalize").addEventListener("click", function () {
      var peak = computePeak(track.buffer);
      if (peak <= 0.0001) {
        showError(t("norm_silent"));
        return;
      }
      var target = Math.min(1.5, 1 / peak);
      var before = track.gainValue;
      applyGain(target);
      pushUndo({
        label: t("act_normalize", { name: track.name }),
        undo: (function (v) { return function () { applyGain(v); }; })(before),
        redo: (function (v) { return function () { applyGain(v); }; })(target)
      });
      console.log(t("log_normalized", { name: track.name, db: (20 * Math.log10(peak)).toFixed(1), pct: Math.round(target * 100) }));
    });

    row.querySelector(".range-pan").addEventListener("input", function (e) {
      applyPan(Number(e.target.value) / 100);
    });
    row.querySelector(".range-pan").addEventListener("pointerdown", function () { panBefore = track.pan; });
    row.querySelector(".range-pan").addEventListener("change", function () {
      pushUndo({
        label: t("act_pan", { name: track.name }),
        undo: (function (v) { return function () { applyPan(v); }; })(panBefore),
        redo: (function (v) { return function () { applyPan(v); }; })(track.pan)
      });
    });

    row.querySelector(".in-start").addEventListener("focus", function () { startBefore = track.start; });
    row.querySelector(".in-start").addEventListener("input", function (e) {
      track.start = Math.max(0, Number(e.target.value) || 0);
      updateStartOffset();
    });
    row.querySelector(".in-start").addEventListener("change", function () {
      pushUndo({
        label: t("act_start", { name: track.name }),
        undo: (function (v) { return function () { track.start = v; updateStartOffset(); }; })(startBefore),
        redo: (function (v) { return function () { track.start = v; updateStartOffset(); }; })(track.start)
      });
    });

    row.querySelector(".in-fadein").addEventListener("focus", function () { fadeInBefore = track.fadeIn; });
    row.querySelector(".in-fadein").addEventListener("input", function (e) {
      track.fadeIn = Math.max(0, Number(e.target.value) || 0);
      updateFadeHandles();
    });
    row.querySelector(".in-fadein").addEventListener("change", function () {
      pushUndo({
        label: t("act_fadein", { name: track.name }),
        undo: (function (v) { return function () { track.fadeIn = v; row.querySelector(".in-fadein").value = v; updateFadeHandles(); }; })(fadeInBefore),
        redo: (function (v) { return function () { track.fadeIn = v; row.querySelector(".in-fadein").value = v; updateFadeHandles(); }; })(track.fadeIn)
      });
    });

    row.querySelector(".in-fadeout").addEventListener("focus", function () { fadeOutBefore = track.fadeOut; });
    row.querySelector(".in-fadeout").addEventListener("input", function (e) {
      track.fadeOut = Math.max(0, Number(e.target.value) || 0);
      updateFadeHandles();
    });
    row.querySelector(".in-fadeout").addEventListener("change", function () {
      pushUndo({
        label: t("act_fadeout", { name: track.name }),
        undo: (function (v) { return function () { track.fadeOut = v; row.querySelector(".in-fadeout").value = v; updateFadeHandles(); }; })(fadeOutBefore),
        redo: (function (v) { return function () { track.fadeOut = v; row.querySelector(".in-fadeout").value = v; updateFadeHandles(); }; })(track.fadeOut)
      });
    });

    function setBufferState(state) {
      track.buffer = state.buffer;
      track.duration = state.buffer.duration;
      track.cuein = 0;
      track.cueout = state.buffer.duration;
      track.url = state.url;
      ws.load(state.url);
      track.pendingRegion = null;
      regions.clearRegions();
      // fades must not be longer than the new clip
      if (track.fadeIn + track.fadeOut > track.duration) {
        var scale = track.duration / (track.fadeIn + track.fadeOut || 1);
        track.fadeIn *= scale;
        track.fadeOut *= scale;
        row.querySelector(".in-fadein").value = track.fadeIn.toFixed(2);
        row.querySelector(".in-fadeout").value = track.fadeOut.toFixed(2);
      }
      selStatus.textContent = t("sel_none");
      trimStatus.textContent = (state.buffer === track.originalBuffer) ?
        t("clip_whole") : t("clip_part", { v: state.buffer.duration.toFixed(2) });
      updateTrimMask();
      updateFadeHandles();
      renderSharedRuler();
      updateTimeDisplay();
    }

    row.querySelector(".btn-apply-trim").addEventListener("click", function () {
      if (!track.pendingRegion) {
        showError(t("sel_first_trim", { name: track.name }));
        return;
      }
      var start = Math.max(0, track.pendingRegion.start);
      var end = Math.min(track.duration, track.pendingRegion.end);
      if (end - start < 0.02) {
        showError(t("sel_small"));
        return;
      }

      var oldState = { buffer: track.buffer, url: track.url };
      var sliced = sliceAudioBuffer(track.buffer, start, end);
      var newState = { buffer: sliced, url: URL.createObjectURL(audioBufferToWav(sliced)) };

      setBufferState(newState);
      pushUndo({
        label: t("act_keep", { name: track.name }),
        undo: function () { setBufferState(oldState); },
        redo: function () { setBufferState(newState); }
      });
      console.log(t("log_kept", { name: track.name, v: sliced.duration.toFixed(2) }));
    });

    row.querySelector(".btn-cut-selection").addEventListener("click", function () {
      if (!track.pendingRegion) {
        showError(t("sel_first_cut", { name: track.name }));
        return;
      }
      var start = Math.max(0, track.pendingRegion.start);
      var end = Math.min(track.duration, track.pendingRegion.end);
      if (end - start < 0.02) {
        showError(t("sel_small"));
        return;
      }

      var oldState = { buffer: track.buffer, url: track.url };
      var spliced = spliceOutRange(track.buffer, start, end);
      var newState = { buffer: spliced, url: URL.createObjectURL(audioBufferToWav(spliced)) };

      setBufferState(newState);
      pushUndo({
        label: t("act_cut", { name: track.name }),
        undo: function () { setBufferState(oldState); },
        redo: function () { setBufferState(newState); }
      });
      console.log(t("log_cut", { name: track.name, cut: (end - start).toFixed(2), len: spliced.duration.toFixed(2) }));
    });

    row.querySelector(".btn-reset-trim").addEventListener("click", function () {
      var oldState = { buffer: track.buffer, url: track.url };
      var newState = { buffer: track.originalBuffer, url: track.originalUrl };

      setBufferState(newState);
      pushUndo({
        label: t("act_reset", { name: track.name }),
        undo: function () { setBufferState(oldState); },
        redo: function () { setBufferState(newState); }
      });
      console.log(t("log_reset", { name: track.name }));
    });
  }

  function refreshMuteVisuals() {
    tracks.forEach(function (t) {
      var muteBtn = t.row.querySelector(".btn-mute");
      var soloBtn = t.row.querySelector(".btn-solo");
      muteBtn.classList.toggle("active", t.muted);
      soloBtn.classList.toggle("active", t.soloed);
      t.row.classList.toggle("opacity-50", !isAudible(t));
    });
  }

  function applyLiveAudibility() {
    refreshMuteVisuals();
    tracks.forEach(function (t) {
      if (t.live && t.live.gainNode) {
        t.live.gainNode.gain.rampTo(isAudible(t) ? t.gainValue : 0, 0.05);
      }
    });
  }

  // ---- Adding files (drag & drop / picker) ----
  var dropZone = document.getElementById("dropZone");
  var fileInput = document.getElementById("fileInput");

  function handleFiles(fileList) {
    Array.prototype.forEach.call(fileList, function (file) {
      if (file.type && file.type.indexOf("audio") !== 0 && file.type.indexOf("video") !== 0) return;   // a video gives its sound
      addTrack(file);
    });
  }
  dropZone.addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", function (e) { handleFiles(e.target.files); e.target.value = ""; });
  ["dragenter", "dragover"].forEach(function (evt) {
    dropZone.addEventListener(evt, function (e) { e.preventDefault(); dropZone.classList.add("drag-enter"); });
  });
  ["dragleave", "drop"].forEach(function (evt) {
    dropZone.addEventListener(evt, function (e) { e.preventDefault(); dropZone.classList.remove("drag-enter"); });
  });
  dropZone.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
  });

  document.getElementById("exportFormat").addEventListener("change", function (e) {
    document.getElementById("mp3Bitrate").classList.toggle("d-none", e.target.value !== "mp3");
  });

  // State of all loaded tracks: the edited audio (WAV) and parameters.
  // The same data goes to "Save project" and to getWork() (autosave).
  function collectTracks() {
    return tracks.filter(function (t) { return t.buffer; }).map(function (t) {
      return {
        name: t.name, blob: audioBufferToWav(t.buffer),
        start: t.start, gainValue: t.gainValue, pan: t.pan,
        fadeIn: t.fadeIn, fadeOut: t.fadeOut, muted: t.muted, soloed: t.soloed
      };
    });
  }

  // Replaces the current tracks with saved ones (project or autosave).
  function applyTracks(trackData) {
    stopAllLive();
    tracks.forEach(function (t) { t.ws.destroy(); URL.revokeObjectURL(t.url); });
    tracks = [];
    tracksContainer.innerHTML = "";
    undoStack = [];
    redoStack = [];
    updateUndoRedoButtons();

    trackData.forEach(function (td) {
      var file = new File([td.blob], td.name, { type: "audio/wav" });
      addTrack(file, td);
    });
    updateEmptyHint();
  }

  // Work for the page's autosave: null while there are no tracks, so opening
  // the page never overwrites earlier work.
  function getWork() {
    var data = collectTracks();
    return data.length ? { tracks: data } : null;
  }
  function restoreWork(saved) {
    if (!saved || !saved.tracks || !saved.tracks.length) return;
    applyTracks(saved.tracks);
    console.log(t("log_restored", { n: saved.tracks.length }));
  }

  // "Save project": a file { app, version, savedAt, tracks } with each track's edited audio as a WAV data URL.
  // "Open project" reads that file back; autosave in the browser is the separate "Restore" item.
  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }
  // a button at work: the template's piece "busy" (a spinner and a text) instead of its content until done()
  function busyOn(btn) {
    var original = Array.prototype.slice.call(btn.childNodes), b = app.piece("busy"), text = b.querySelector("[data-busy=text]");
    btn.disabled = true;
    btn.replaceChildren(b);
    return { say: function (s) { text.textContent = s; }, done: function () { btn.disabled = false; btn.replaceChildren.apply(btn, original); } };
  }
  function busyButton(btn, textKey) {
    var b = busyOn(btn);
    b.say(t(textKey));
    return b.done;
  }

  // Export > Save project: the tracks with their sound, in one file (the same button as in every app)
  document.getElementById("exportSaveBtn").addEventListener("click", function () {
    var trackData = collectTracks();
    if (!trackData.length) { showError(t("nothing_to_save")); return; }
    var done = busyButton(this, "saving");
    Promise.all(trackData.map(function (td) {
      return blobToDataUrl(td.blob).then(function (url) {
        var copy = Object.assign({}, td); delete copy.blob; copy.wav = url; return copy;
      });
    })).then(function (list) {
      var data = { app: "audio-editor", version: AudioEditor.APP.version, savedAt: Date.now(), tracks: list };
      app.saveFile(new Blob([JSON.stringify(data)], { type: "application/json" }), "audio-editor-project.json");
      console.log(t("log_saved", { n: list.length }));
    }).catch(function (err) {
      showError(t("save_fail", { msg: err.message }));
    }).finally(done);
  });

  // Import > Load: the project file chosen in the window (the same window as in every app)
  var projectInput = document.getElementById("importProject");
  document.getElementById("importSaveBtn").addEventListener("click", function () {
    var file = projectInput.files[0];
    if (!file) return;
    projectInput.value = "";   // the same file can be loaded again
    var done = busyButton(document.getElementById("importSaveBtn"), "loading");
    file.text().then(function (text) {
      var project = JSON.parse(text);
      if (!project || project.app !== "audio-editor" || !Array.isArray(project.tracks) || !project.tracks.length) {
        showError(t("bad_project", { name: file.name }));
        return;
      }
      return Promise.all(project.tracks.map(function (td) {
        return fetch(td.wav).then(function (r) { return r.blob(); }).then(function (blob) {
          var copy = Object.assign({}, td); delete copy.wav; copy.blob = blob; return copy;
        });
      })).then(function (list) {
        applyTracks(list);
        console.log(t("log_loaded", { n: list.length, date: new Date(project.savedAt || Date.now()).toLocaleString(app.lang()) }));
      });
    }).catch(function (err) {
      showError(t("load_fail", { msg: err.message }));
    }).finally(done);
  });

  document.getElementById("clearTracks").addEventListener("click", function () {
    stopAllLive();
    tracks.forEach(function (t) { t.ws.destroy(); URL.revokeObjectURL(t.url); });
    tracks = [];
    tracksContainer.innerHTML = "";
    updateEmptyHint();
    transportPosition = 0;
    updateTimeDisplay();
    renderSharedRuler();
  });

  // ---- Zoom ----
  document.getElementById("zoomRange").addEventListener("input", function (e) {
    var px = Number(e.target.value);
    document.getElementById("zoomValue").textContent = t("zoom_value", { v: px });
    tracks.forEach(function (tk) {
      try { tk.ws.zoom(px); } catch (err) { console.error(t("zoom_fail", { name: tk.name, msg: err.message })); }
      if (tk.updateStartOffset) tk.updateStartOffset();
      if (tk.updateFadeHandles) tk.updateFadeHandles();
    });
    renderSharedRuler();
  });

  // ---- Master volume (multiplied over each track volume) ----
  var masterVolume = 1;
  document.getElementById("masterVolume").addEventListener("input", function (e) {
    masterVolume = Number(e.target.value) / 100;
    tracks.forEach(function (t) {
      if (t.live && t.live.gainNode) {
        t.live.gainNode.gain.rampTo(isAudible(t) ? t.gainValue * masterVolume : 0, 0.05);
      }
    });
  });

  // ---- Live playback (audio through the audio-editor.js engine) ----
  var isPlaying = false;
  var playbackStartCtxTime = 0;
  var transportPosition = 0;
  var rafId = null;

  function playAll() {
    if (isPlaying) return;
    if (!tracks.some(function (t) { return t.buffer; })) {
      showError(t("no_tracks"));
      return;
    }
    startAudio().then(function () {
      isPlaying = true;
      playbackStartCtxTime = now() + 0.05;
      var fromPosition = transportPosition;
      var solo = anySoloed();

      tracks.forEach(function (track) {
        if (!track.buffer) return;
        var trackDur = track.cueout - track.cuein;
        var trackEnd = track.start + trackDur;
        if (fromPosition >= trackEnd) return;

        var delay = Math.max(0, track.start - fromPosition);
        var segmentStartOffsetInTrack = Math.max(0, fromPosition - track.start);
        var bufferOffset = track.cuein + segmentStartOffsetInTrack;
        var segmentDuration = trackEnd - Math.max(fromPosition, track.start);
        if (segmentDuration <= 0.001) return;

        var audible = solo ? track.soloed : !track.muted;

        var startAt = playbackStartCtxTime + delay;
        console.log(t("log_play", { name: track.name, off: bufferOffset.toFixed(2), dur: segmentDuration.toFixed(2), aud: audible, gain: track.gainValue }));
        track.live = startLive(track, {
          startAt: startAt, bufferOffset: bufferOffset, segmentDuration: segmentDuration,
          segmentStartOffsetInTrack: segmentStartOffsetInTrack, audible: audible, masterVolume: masterVolume
        });
      });

      updatePlayheads();
      updateVuMeters();
    }).catch(function (err) { showError(t("play_fail", { msg: err.message })); });
  }

  function stopTrackLive(track) {
    if (!track.live) return;
    stopLive(track.live);
    track.live = null;
    var bar = track.row.querySelector(".vu-meter-bar");
    if (bar) bar.style.width = "0%";
  }

  function stopAllLive() {
    tracks.forEach(stopTrackLive);
    isPlaying = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (vuRafId) { cancelAnimationFrame(vuRafId); vuRafId = null; }
  }

  var vuRafId = null;
  function updateVuMeters() {
    if (!isPlaying) return;
    tracks.forEach(function (t) {
      if (!t.live || !t.live.meter) return;
      var level = t.live.meter.getValue(); // dB, usually -Infinity to ~0
      var db = (typeof level === "number") ? level : -100;
      var pct = Math.max(0, Math.min(100, (db + 60) / 60 * 100)); // -60 dB..0 dB -> 0..100%
      var bar = t.row.querySelector(".vu-meter-bar");
      if (bar) bar.style.width = pct + "%";
    });
    vuRafId = requestAnimationFrame(updateVuMeters);
  }

  function pausePlayback() {
    if (!isPlaying) return;
    transportPosition = transportPosition + (now() - playbackStartCtxTime);
    transportPosition = Math.max(0, Math.min(transportPosition, totalDuration()));
    stopAllLive();
    updateTimeDisplay();
  }

  function stopPlayback() {
    stopAllLive();
    transportPosition = 0;
    updateTimeDisplay();
    tracks.forEach(function (t) { try { t.ws.setTime(0); } catch (e) {} });
  }

  function setAllPlayheads(time) {
    tracks.forEach(function (t) {
      if (!t.buffer) return;
      var localTime = t.cuein + (time - t.start);
      var clamped = Math.max(t.cuein, Math.min(t.cueout, localTime));
      try { t.ws.setTime(clamped); } catch (e) {}
    });
  }

  function seekTo(time) {
    var wasPlaying = isPlaying;
    stopAllLive();
    transportPosition = Math.max(0, Math.min(time, totalDuration()));
    setAllPlayheads(transportPosition);
    updateTimeDisplay();
    if (wasPlaying) playAll();
  }

  document.getElementById("sharedRuler").addEventListener("click", function (e) {
    var rect = this.getBoundingClientRect();
    var x = e.clientX - rect.left;
    var pxPerSec = Number(document.getElementById("zoomRange").value);
    seekTo(Math.max(0, x / pxPerSec));
  });

  function updateTimeDisplay() {
    var elapsed = isPlaying ? transportPosition + (now() - playbackStartCtxTime) : transportPosition;
    document.getElementById("timePos").textContent = formatTime(elapsed) + " / " + formatTime(totalDuration());
  }

  function updatePlayheads() {
    if (!isPlaying) return;
    var elapsed = transportPosition + (now() - playbackStartCtxTime);
    var allDone = elapsed >= totalDuration();

    tracks.forEach(function (t) {
      if (!t.buffer) return;
      var localTime = t.cuein + (elapsed - t.start);
      if (elapsed >= t.start && localTime <= t.cueout) {
        try { t.ws.setTime(localTime); } catch (e) {}
      }
    });
    updateTimeDisplay();

    if (allDone) {
      stopAllLive();
      transportPosition = 0;
      updateTimeDisplay();
      tracks.forEach(function (t) { t.ws.setTime(0); });
      return;
    }
    rafId = requestAnimationFrame(updatePlayheads);
  }

  document.getElementById("btnPlay").addEventListener("click", playAll);
  document.getElementById("btnPause").addEventListener("click", pausePlayback);
  document.getElementById("btnStop").addEventListener("click", stopPlayback);


  function sanitizeFilename(name) {
    return name.replace(/\.[^/.]+$/, "").replace(/[^\p{L}\p{N}_\- ]/gu, "_").slice(0, 60) || "track";
  }

  var exportBtn = document.getElementById("exportWav");
  exportBtn.addEventListener("click", function () {
    var loaded = tracks.filter(function (t) { return t.buffer; });
    if (!loaded.length) { showError(t("no_tracks_export")); return; }

    var format = document.getElementById("exportFormat").value;
    var bitrate = Number(document.getElementById("mp3Bitrate").value);
    var stems = document.getElementById("exportStems").checked;

    var busy = busyOn(exportBtn);

    if (stems) {
      var i = 0;
      function next() {
        if (i >= loaded.length) {
          busy.done();
          console.log(t("log_stems_done"));
          return;
        }
        var track = loaded[i++];
        busy.say(t("stem_progress", { i: i, n: loaded.length }));
        renderSingleTrack(track, { masterVolume: masterVolume }).then(function (audioBuffer) {
          return encodeToFormat(audioBuffer, format, bitrate);
        }).then(function (blob) {
          var filename = sanitizeFilename(track.name) + "." + format;
          saveFile(blob, filename);
          console.log(t("log_downloaded", { file: filename }));
          setTimeout(next, 500); // pause between downloads so the browser does not block several files in a row
        }).catch(function (err) {
          showError(t("stem_fail", { name: track.name, msg: err.message }));
          setTimeout(next, 200);
        });
      }
      next();
    } else {
      busy.say(t("export_progress", { fmt: format.toUpperCase() }));
      console.log(t("log_export_start", { n: loaded.length, fmt: format.toUpperCase() }));
      renderMixdown(loaded, { duration: totalDuration() + 0.2, solo: anySoloed(), masterVolume: masterVolume }).then(function (audioBuffer) {
        return encodeToFormat(audioBuffer, format, bitrate);
      }).then(function (blob) {
        var filename = "mix." + format;
        saveFile(blob, filename);
        console.log(t("log_export_done", { file: filename }));
      }).catch(function (err) {
        showError(t("export_fail", { fmt: format.toUpperCase(), msg: err.message }));
      }).finally(function () {
        busy.done();
      });
    }
  });

  // The texts this page sets itself (App-Kit changes the language and the data-i18n texts).
  function refreshText() {
    updateRecordButton();
    document.getElementById("zoomValue").textContent = t("zoom_value", { v: document.getElementById("zoomRange").value });
    tracks.forEach(function (tr) { if (tr.refreshText) tr.refreshText(); });
  }

  updateEmptyHint();
  updateTimeDisplay();
  renderSharedRuler();
  updateRecordButton();
  document.getElementById("zoomValue").textContent = t("zoom_value", { v: document.getElementById("zoomRange").value });
  return { getWork: getWork, restoreWork: restoreWork, refreshText: refreshText };
}
