/*!
 * audio-editor — engine of a multitrack audio editor (ESM).
 *
 * Logic only, no DOM: cutting and joining AudioBuffers (snapped to a zero
 * crossing, with a short fade against clicks), fade and volume scheduling,
 * live playback and mixdown to a file through Tone.js, WAV/MP3 encoding,
 * project storage in IndexedDB.
 *
 * Dependencies are bare specifiers resolved by the page's import map:
 *   "tone"                - the only audio engine: live playback and export
 *                           use the same nodes (Player -> Panner -> Gain);
 *   "@breezystack/lamejs" - MP3 encoder; loaded on the first MP3 export only,
 *                           so the editor and WAV export do not depend on it.
 *
 * License: MIT (lamejs - LGPL-3.0, loaded as a separate module).
 *
 * Live demo:     https://openlibs.dev/en/app/audio-editor/
 * Documentation: https://openlibs.dev/en/lib/audio-editor/
 * Source:        https://github.com/OpenLibsDev/audio-editor
 */
import * as Tone from "tone";

var DECLICK_MS = 5; // length of the short fade at cut points, to remove clicks

// ---- Shared audio context for decoding files ----
var _decodeCtx = null;
function decodeCtx() {
  if (!_decodeCtx) _decodeCtx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  return _decodeCtx;
}

function decodeAudio(arrayBuffer) {
  return decodeCtx().decodeAudioData(arrayBuffer);
}

function computePeak(buffer) {
  var peak = 0;
  for (var c = 0; c < buffer.numberOfChannels; c++) {
    var data = buffer.getChannelData(c);
    for (var i = 0; i < data.length; i++) {
      var abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  return peak;
}

function applyEdgeFade(data, sampleRate, fadeInAtStart, fadeOutAtEnd) {
  var n = Math.min(Math.floor(data.length / 2), Math.round(sampleRate * DECLICK_MS / 1000));
  if (n <= 0) return;
  if (fadeInAtStart) {
    for (var i = 0; i < n; i++) data[i] *= i / n;
  }
  if (fadeOutAtEnd) {
    for (var j = 0; j < n; j++) data[data.length - 1 - j] *= j / n;
  }
}

// Find the nearest zero crossing around a sample (first channel): a cut
// exactly at zero gives the least audible click, on top of the short fade.
function snapToZeroCrossing(buffer, sampleIndex, searchWindow) {
  var data = buffer.getChannelData(0);
  var n = data.length;
  var start = Math.max(1, sampleIndex - searchWindow);
  var end = Math.min(n - 1, sampleIndex + searchWindow);
  var best = sampleIndex, bestDist = Infinity;
  for (var i = start; i <= end; i++) {
    if ((data[i - 1] >= 0 && data[i] < 0) || (data[i - 1] < 0 && data[i] >= 0)) {
      var dist = Math.abs(i - sampleIndex);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
  }
  return best;
}

function sliceAudioBuffer(buffer, startSec, endSec) {
  var sampleRate = buffer.sampleRate;
  var searchWindow = Math.round(sampleRate * 0.003); // search within ~3 ms
  var startSample = snapToZeroCrossing(buffer, Math.max(0, Math.floor(startSec * sampleRate)), searchWindow);
  var endSample = snapToZeroCrossing(buffer, Math.min(buffer.length, Math.floor(endSec * sampleRate)), searchWindow);
  var length = Math.max(1, endSample - startSample);
  var sliced = decodeCtx().createBuffer(buffer.numberOfChannels, length, sampleRate);
  for (var c = 0; c < buffer.numberOfChannels; c++) {
    var data = new Float32Array(buffer.getChannelData(c).subarray(startSample, startSample + length));
    applyEdgeFade(data, sampleRate, true, true); // a new standalone clip: fade on both edges
    sliced.getChannelData(c).set(data);
  }
  return sliced;
}

function spliceOutRange(buffer, startSec, endSec) {
  var sampleRate = buffer.sampleRate;
  var searchWindow = Math.round(sampleRate * 0.003);
  var startSample = snapToZeroCrossing(buffer, Math.max(0, Math.floor(startSec * sampleRate)), searchWindow);
  var endSample = snapToZeroCrossing(buffer, Math.min(buffer.length, Math.floor(endSec * sampleRate)), searchWindow);
  var removed = Math.max(0, endSample - startSample);
  var newLength = Math.max(1, buffer.length - removed);
  var spliced = decodeCtx().createBuffer(buffer.numberOfChannels, newLength, sampleRate);
  for (var c = 0; c < buffer.numberOfChannels; c++) {
    var oldData = buffer.getChannelData(c);
    var beforePart = new Float32Array(oldData.subarray(0, startSample));
    var afterPart = new Float32Array(oldData.subarray(endSample));
    applyEdgeFade(beforePart, sampleRate, false, true); // fade out before the joint
    applyEdgeFade(afterPart, sampleRate, true, false);  // fade in after the joint
    var newData = spliced.getChannelData(c);
    newData.set(beforePart, 0);
    newData.set(afterPart, startSample);
  }
  return spliced;
}

// ---- Volume and fade schedule on the gain parameter ----
// masterVolume is the overall volume (multiplied over the track volume).
function scheduleTrackFades(gainParam, track, startAtCtxTime, segmentStartOffsetInTrack, segmentDuration, audible, masterVolume) {
  if (masterVolume == null) masterVolume = 1;
  if (!audible) { gainParam.setValueAtTime(0, startAtCtxTime); return; }
  var target = track.gainValue * masterVolume;
  gainParam.cancelScheduledValues(startAtCtxTime);

  if (track.fadeIn > 0 && segmentStartOffsetInTrack < track.fadeIn) {
    var remainingFadeIn = track.fadeIn - segmentStartOffsetInTrack;
    var fadeInNow = target * (segmentStartOffsetInTrack / track.fadeIn);
    gainParam.setValueAtTime(fadeInNow, startAtCtxTime);
    gainParam.linearRampToValueAtTime(target, startAtCtxTime + Math.min(remainingFadeIn, segmentDuration));
  } else {
    gainParam.setValueAtTime(target, startAtCtxTime);
  }

  var trackDur = track.cueout - track.cuein;
  if (track.fadeOut > 0) {
    var fadeOutStartInTrack = trackDur - track.fadeOut;
    var fadeOutStartOffset = fadeOutStartInTrack - segmentStartOffsetInTrack;
    if (fadeOutStartOffset < segmentDuration) {
      var atCtx = startAtCtxTime + Math.max(0, fadeOutStartOffset);
      gainParam.setValueAtTime(target, atCtx);
      gainParam.linearRampToValueAtTime(0, startAtCtxTime + segmentDuration);
    }
  }
}

// ---- Live playback through Tone.js ----
function startAudio() {
  return Tone.start();
}

function now() {
  return Tone.now();
}

// Starts one track: Player -> Panner -> Gain -> (Meter, output).
// Returns the nodes so the caller can change volume/pan on the fly, read the
// level (meter.getValue()) and stop everything with stopLive().
function startLive(track, opts) {
  var meter = new Tone.Meter({ smoothing: 0.6 });
  var gainNode = new Tone.Gain(0).connect(meter).toDestination();
  var panNode = new Tone.Panner(track.pan).connect(gainNode);
  var player = new Tone.Player(track.buffer).connect(panNode);
  player.start(opts.startAt, opts.bufferOffset, opts.segmentDuration);
  scheduleTrackFades(gainNode.gain, track, opts.startAt, opts.segmentStartOffsetInTrack,
    opts.segmentDuration, opts.audible, opts.masterVolume);
  return { player: player, gainNode: gainNode, panNode: panNode, meter: meter, stopAt: opts.startAt + opts.segmentDuration };
}

function stopLive(live) {
  if (!live) return;
  try { live.player.stop(); } catch (e) {}
  ["player", "gainNode", "panNode", "meter"].forEach(function (key) {
    try { live[key].dispose(); } catch (e) {}
  });
}

// ---- Encoding the result ----
function audioBufferToWav(buffer) {
  var numChannels = buffer.numberOfChannels;
  var sampleRate = buffer.sampleRate;
  var bitDepth = 16;
  var length = buffer.length * numChannels;
  var interleaved = new Float32Array(length);
  var channels = [];
  for (var c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));
  for (var i = 0, idx = 0; i < buffer.length; i++) {
    for (var c2 = 0; c2 < numChannels; c2++, idx++) interleaved[idx] = channels[c2][i];
  }
  var dataLength = interleaved.length * (bitDepth / 8);
  var arrBuf = new ArrayBuffer(44 + dataLength);
  var view = new DataView(arrBuf);
  function writeStr(offset, str) { for (var k = 0; k < str.length; k++) view.setUint8(offset + k, str.charCodeAt(k)); }
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
  view.setUint16(32, numChannels * (bitDepth / 8), true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, "data");
  view.setUint32(40, dataLength, true);
  var offset = 44;
  for (var j = 0; j < interleaved.length; j++, offset += 2) {
    var s = Math.max(-1, Math.min(1, interleaved[j]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([arrBuf], { type: "audio/wav" });
}

// The MP3 encoder is loaded on demand: if its module is unavailable, only
// MP3 export fails, not the whole editor.
var _mp3EncoderPromise = null;
function loadMp3Encoder() {
  if (!_mp3EncoderPromise) {
    _mp3EncoderPromise = import("@breezystack/lamejs").then(function (mod) {
      var Mp3Encoder = mod.Mp3Encoder || (mod.default && mod.default.Mp3Encoder);
      if (!Mp3Encoder) throw new Error("Mp3Encoder not found in the lamejs module");
      return Mp3Encoder;
    }).catch(function (err) {
      _mp3EncoderPromise = null; // the next export attempt will try loading again
      throw err;
    });
  }
  return _mp3EncoderPromise;
}

function audioBufferToMp3(buffer, kbps) {
  return loadMp3Encoder().then(function (Mp3Encoder) {
    var channels = buffer.numberOfChannels;
    var sampleRate = buffer.sampleRate;
    var encoder = new Mp3Encoder(channels, sampleRate, kbps);
    var blockSize = 1152;
    var mp3Chunks = [];

    function floatTo16(data) {
      var out = new Int16Array(data.length);
      for (var i = 0; i < data.length; i++) {
        var s = Math.max(-1, Math.min(1, data[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }

    var left = floatTo16(buffer.getChannelData(0));
    var right = channels > 1 ? floatTo16(buffer.getChannelData(1)) : null;

    for (var i = 0; i < left.length; i += blockSize) {
      var leftChunk = left.subarray(i, i + blockSize);
      var mp3buf;
      if (right) {
        mp3buf = encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize));
      } else {
        mp3buf = encoder.encodeBuffer(leftChunk);
      }
      if (mp3buf.length > 0) mp3Chunks.push(mp3buf);
    }
    var last = encoder.flush();
    if (last.length > 0) mp3Chunks.push(last);

    return new Blob(mp3Chunks, { type: "audio/mp3" });
  });
}

// Always returns Promise<Blob>: WAV is encoded at once, MP3 after the
// encoder has loaded.
function encodeToFormat(audioBuffer, format, bitrate) {
  return format === "mp3" ? audioBufferToMp3(audioBuffer, bitrate) : Promise.resolve(audioBufferToWav(audioBuffer));
}

// ---- Mixdown to a file through Tone.Offline ----
// tracks: tracks with a loaded buffer; opts.duration: result length, s;
// opts.solo: whether any track is soloed; opts.masterVolume: overall volume.
// The file contains exactly what is heard during playback.
function renderMixdown(tracks, opts) {
  return Tone.Offline(function () {
    tracks.forEach(function (track) {
      var audible = opts.solo ? track.soloed : !track.muted;
      var trackDur = track.cueout - track.cuein;
      if (trackDur <= 0) return;
      var gainNode = new Tone.Gain(0).toDestination();
      var panNode = new Tone.Panner(track.pan).connect(gainNode);
      var player = new Tone.Player(track.buffer).connect(panNode);
      player.start(track.start, track.cuein, trackDur);
      scheduleTrackFades(gainNode.gain, track, track.start, 0, trackDur, audible, opts.masterVolume);
    });
  }, opts.duration, 2).then(function (toneBuffer) {
    return toneBuffer.get ? toneBuffer.get() : toneBuffer;
  });
}

function renderSingleTrack(track, opts) {
  var trackDur = track.cueout - track.cuein;
  var duration = track.start + trackDur + 0.2;
  return Tone.Offline(function () {
    var gainNode = new Tone.Gain(0).toDestination();
    var panNode = new Tone.Panner(track.pan).connect(gainNode);
    var player = new Tone.Player(track.buffer).connect(panNode);
    player.start(track.start, track.cuein, trackDur);
    scheduleTrackFades(gainNode.gain, track, track.start, 0, trackDur, true, opts && opts.masterVolume);
  }, duration, 2).then(function (toneBuffer) {
    return toneBuffer.get ? toneBuffer.get() : toneBuffer;
  });
}

// ---- Project save/load (IndexedDB; localStorage is too small for audio) ----
var DB_NAME = "multitrack-editor-db";
var STORE_NAME = "projects";
var dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(function (resolve, reject) {
    var req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = function (e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    req.onsuccess = function (e) { resolve(e.target.result); };
    req.onerror = function (e) { reject(e.target.error); };
  });
  return dbPromise;
}

function saveProjectToDb(project) {
  return openDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(project);
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function (e) { reject(e.target.error); };
    });
  });
}

function loadProjectFromDb(id) {
  return openDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, "readonly");
      var req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function (e) { reject(e.target.error); };
    });
  });
}

const APP = { name: "Audio-Editor", version: "1.0.0" };

var AudioEditor = {
  APP: APP,
  decodeAudio: decodeAudio,
  computePeak: computePeak,
  sliceAudioBuffer: sliceAudioBuffer,
  spliceOutRange: spliceOutRange,
  scheduleTrackFades: scheduleTrackFades,
  startAudio: startAudio,
  now: now,
  startLive: startLive,
  stopLive: stopLive,
  audioBufferToWav: audioBufferToWav,
  audioBufferToMp3: audioBufferToMp3,
  encodeToFormat: encodeToFormat,
  renderMixdown: renderMixdown,
  renderSingleTrack: renderSingleTrack,
  saveProjectToDb: saveProjectToDb,
  loadProjectFromDb: loadProjectFromDb
};

export default AudioEditor;
export {
  APP, decodeAudio, computePeak, sliceAudioBuffer, spliceOutRange, scheduleTrackFades,
  startAudio, now, startLive, stopLive,
  audioBufferToWav, audioBufferToMp3, encodeToFormat, renderMixdown, renderSingleTrack,
  saveProjectToDb, loadProjectFromDb
};
