# AudioEditor

**Engine of a multitrack audio editor: decoding, cutting and joining audio without clicks, fades and volume, live playback, mixdown and export to WAV or MP3, projects in the browser storage.**

[Live demo](https://openlibs.dev/en/app/audio-editor/) · [Documentation](https://openlibs.dev/en/lib/audio-editor/) · [npm](https://www.npmjs.com/package/@openlibsdev/audio-editor) · [All packages of @openlibsdev](https://www.npmjs.com/org/openlibsdev) · [All OpenLibs libraries](https://openlibs.dev/en/lib/)

An ES module without a UI, the engine of the free [Audio editor app](https://openlibs.dev/en/app/audio-editor/) on OpenLibs. It runs in the browser; files are processed locally and are not uploaded anywhere. The library has no interface texts, so the language of your UI is up to you.

## Install

```sh
npm install @openlibsdev/audio-editor
```

```js
import AudioEditor from "@openlibsdev/audio-editor";
```

Or straight in a page, without a build step (jsDelivr resolves the dependencies):

```html
<script type="module">
  import AudioEditor from "https://cdn.jsdelivr.net/npm/@openlibsdev/audio-editor@1.0.0/+esm";
</script>
```

## Usage

```js
import AudioEditor from "@openlibsdev/audio-editor";

const file = document.querySelector("input[type=file]").files[0];
const buffer = await AudioEditor.decodeAudio(await file.arrayBuffer());
const part = AudioEditor.sliceAudioBuffer(buffer, 0, Math.min(2, buffer.duration));
const wav = AudioEditor.audioBufferToWav(part);           // a Blob
const mp3 = await AudioEditor.encodeToFormat(part, "mp3", 192);
```

## API

- `AudioEditor.decodeAudio(arrayBuffer)` — Decodes an audio file (ArrayBuffer) into an AudioBuffer.
- `AudioEditor.sliceAudioBuffer(buffer, startSec, endSec)` — Cuts out a piece from start to end (seconds) as a new AudioBuffer; the edges get a short fade against clicks.
- `AudioEditor.spliceOutRange(buffer, startSec, endSec)` — Removes a piece and joins the rest.
- `AudioEditor.computePeak(buffer)` — Highest sample level, 0–1.
- `AudioEditor.audioBufferToWav(buffer)` — Encodes an AudioBuffer to a WAV Blob.
- `AudioEditor.audioBufferToMp3(buffer, kbps)` — Encodes an AudioBuffer to an MP3 Blob at the given bitrate.
- `AudioEditor.encodeToFormat(audioBuffer, format, bitrate)` — Encodes to "wav" or "mp3".
- `AudioEditor.renderMixdown(tracks, opts)` — Mixes tracks into one AudioBuffer, with their position, pan, volume, fades, mute and solo.
- `AudioEditor.renderSingleTrack(track, opts)` — Renders one track with its volume and fades.
- `AudioEditor.startAudio()` — Starts the audio context; call it from a user action (a click).
- `AudioEditor.startLive(track, opts)` — Plays a track live.
- `AudioEditor.stopLive(live)` — Stops live playback.
- `AudioEditor.saveProjectToDb(project)` — Saves a project to the browser storage (IndexedDB).
- `AudioEditor.loadProjectFromDb(id)` — Loads a saved project by its id.
- `AudioEditor.now()` — Current time of the audio clock in seconds (the time base for startLive and scheduleTrackFades).
- `AudioEditor.scheduleTrackFades(gainParam, track, startAtCtxTime, segmentStartOffsetInTrack, segmentDuration, audible, masterVolume)` — Schedules a track's volume on a gain parameter: fade in, fade out, track volume and master volume, or silence when the track is muted.
- `AudioEditor.APP` — Name and version of the library: {name, version}.


The full reference, in 29 languages: https://openlibs.dev/en/lib/audio-editor/ · TypeScript types: `index.d.ts`.


## Dependencies

| Package | Version | License |
|---|---|---|

| `@breezystack/lamejs` | `^1.2.7` | LGPL-3.0 |
| `tone` | `^15.0.0` | MIT |


Every third-party component and its license: https://openlibs.dev/en/licenses/


## Browser support

Current Chrome, Edge, Firefox and Safari (desktop and mobile). The library is an ES module and needs a browser or a bundler that resolves bare imports.


## License

MIT © OpenLibsDev. Third-party dependencies keep their own licenses (listed above).
