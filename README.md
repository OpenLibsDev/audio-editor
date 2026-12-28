# Audio editor

[![npm](https://img.shields.io/npm/v/@openlibsdev/audio-editor?label=npm&color=0d6efd)](https://www.npmjs.com/package/@openlibsdev/audio-editor) [![CI](https://github.com/OpenLibsDev/audio-editor/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenLibsDev/audio-editor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-198754)](https://github.com/OpenLibsDev/audio-editor/blob/main/LICENSE) [![Texts in 29 languages](https://img.shields.io/badge/texts-29_languages-6f42c1)](https://openlibs.dev/en/lib/audio-editor/)

**Engine of a multitrack audio editor: decoding, cutting and joining audio without clicks, fades and volume, live playback, mixdown and export to WAV or MP3, projects in the browser storage.**

[Live app](https://openlibs.dev/en/app/audio-editor/) · [Documentation](https://openlibs.dev/en/lib/audio-editor/) · [Demo page](demo/index.html) · [npm](https://www.npmjs.com/package/@openlibsdev/audio-editor) · [All OpenLibs libraries](https://openlibs.dev/en/lib/)

<a href="https://openlibs.dev/en/app/audio-editor/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/OpenLibsDev/audio-editor/main/.github/screenshots/dark.png">
    <img src="https://raw.githubusercontent.com/OpenLibsDev/audio-editor/main/.github/screenshots/light.png" alt="Audio editor: the app" width="880">
  </picture>
</a>

`@openlibsdev/audio-editor` is the code of the free [Audio editor](https://openlibs.dev/en/app/audio-editor/) app on OpenLibs, in two parts:

- **the library** — `import AudioEditor from "@openlibsdev/audio-editor"`: an ES module with no interface and no texts, for your own UI;
- **the app** — `import { init } from "@openlibsdev/audio-editor/ui"`: the same app as on openlibs.dev, with its HTML template, styles, texts in 29 languages and a light and a dark theme, built on [App-Kit](https://github.com/OpenLibsDev/app-kit).

It runs in the browser: files are processed on the device and are not uploaded anywhere. Free, no sign-up.

**Documentation in 29 languages:** [العربية](https://openlibs.dev/ar/lib/audio-editor/) · [བོད་ཡིག](https://openlibs.dev/bo/lib/audio-editor/) · [Català](https://openlibs.dev/ca/lib/audio-editor/) · [Čeština](https://openlibs.dev/cs/lib/audio-editor/) · [Deutsch](https://openlibs.dev/de/lib/audio-editor/) · [English](https://openlibs.dev/en/lib/audio-editor/) · [Español](https://openlibs.dev/es/lib/audio-editor/) · [Euskara](https://openlibs.dev/eu/lib/audio-editor/) · [فارسی](https://openlibs.dev/fa/lib/audio-editor/) · [Français](https://openlibs.dev/fr/lib/audio-editor/) · [עברית](https://openlibs.dev/he/lib/audio-editor/) · [हिन्दी](https://openlibs.dev/hi/lib/audio-editor/) · [Hrvatski](https://openlibs.dev/hr/lib/audio-editor/) · [Magyar](https://openlibs.dev/hu/lib/audio-editor/) · [Bahasa Indonesia](https://openlibs.dev/id/lib/audio-editor/) · [Íslenska](https://openlibs.dev/is/lib/audio-editor/) · [Italiano](https://openlibs.dev/it/lib/audio-editor/) · [日本語](https://openlibs.dev/ja/lib/audio-editor/) · [한국어](https://openlibs.dev/ko/lib/audio-editor/) · [Polski](https://openlibs.dev/pl/lib/audio-editor/) · [Português](https://openlibs.dev/pt/lib/audio-editor/) · [Português (Brasil)](https://openlibs.dev/pt-BR/lib/audio-editor/) · [Română](https://openlibs.dev/ro/lib/audio-editor/) · [Русский](https://openlibs.dev/ru/lib/audio-editor/) · [Shqip](https://openlibs.dev/sq/lib/audio-editor/) · [Türkçe](https://openlibs.dev/tr/lib/audio-editor/) · [Українська](https://openlibs.dev/uk/lib/audio-editor/) · [简体中文](https://openlibs.dev/zh-Hans/lib/audio-editor/) · [繁體中文](https://openlibs.dev/zh-Hant/lib/audio-editor/)

## Install

```sh
npm install @openlibsdev/audio-editor
```

The app also needs `@openlibsdev/app-kit`, `@openlibsdev/image-forge`, `bootstrap` and `wavesurfer.js`:

```sh
npm install @openlibsdev/app-kit @openlibsdev/image-forge bootstrap wavesurfer.js
```

Or install nothing: the import maps below load everything from jsDelivr.

## The library

```js
import AudioEditor from "@openlibsdev/audio-editor";

const file = document.querySelector("input[type=file]").files[0];
const buffer = await AudioEditor.decodeAudio(await file.arrayBuffer());
const part = AudioEditor.sliceAudioBuffer(buffer, 0, Math.min(2, buffer.duration));
const wav = AudioEditor.audioBufferToWav(part);           // a Blob
const mp3 = await AudioEditor.encodeToFormat(part, "mp3", 192);
```

Without a build step:

```html
<script type="module">
  import AudioEditor from "https://cdn.jsdelivr.net/npm/@openlibsdev/audio-editor@1.1.0/+esm";
</script>
```

### API

- `AudioEditor.APP` — Name and version of the library: {name, version}.
- `AudioEditor.audioBufferToMp3(buffer, kbps)` — Encodes an AudioBuffer to an MP3 Blob at the given bitrate.
- `AudioEditor.audioBufferToWav(buffer)` — Encodes an AudioBuffer to a WAV Blob.
- `AudioEditor.computePeak(buffer)` — Highest sample level, 0–1.
- `AudioEditor.decodeAudio(arrayBuffer)` — Decodes an audio file (ArrayBuffer) into an AudioBuffer.
- `AudioEditor.encodeToFormat(audioBuffer, format, bitrate)` — Encodes to "wav" or "mp3".
- `AudioEditor.loadProjectFromDb(id)` — Loads a saved project by its id.
- `AudioEditor.now()` — Current time of the audio clock in seconds (the time base for startLive and scheduleTrackFades).
- `AudioEditor.renderMixdown(tracks, opts)` — Mixes tracks into one AudioBuffer, with their position, pan, volume, fades, mute and solo.
- `AudioEditor.renderSingleTrack(track, opts)` — Renders one track with its volume and fades.
- `AudioEditor.saveProjectToDb(project)` — Saves a project to the browser storage (IndexedDB).
- `AudioEditor.scheduleTrackFades(gainParam, track, startAtCtxTime, segmentStartOffsetInTrack, segmentDuration, audible, masterVolume)` — Schedules a track's volume on a gain parameter: fade in, fade out, track volume and master volume, or silence when the track is muted.
- `AudioEditor.sliceAudioBuffer(buffer, startSec, endSec)` — Cuts out a piece from start to end (seconds) as a new AudioBuffer; the edges get a short fade against clicks.
- `AudioEditor.spliceOutRange(buffer, startSec, endSec)` — Removes a piece and joins the rest.
- `AudioEditor.startAudio()` — Starts the audio context; call it from a user action (a click).
- `AudioEditor.startLive(track, opts)` — Plays a track live.
- `AudioEditor.stopLive(live)` — Stops live playback.

The full reference, in 29 languages: https://openlibs.dev/en/lib/audio-editor/ · TypeScript types: `index.d.ts`.

## React, Vue and Svelte

Ready components, one file each: they draw when they mount, follow new props and clean up when they unmount.

- React 18 and 19: [`examples/react/AudioPreview.jsx`](https://github.com/OpenLibsDev/audio-editor/blob/main/examples/react/AudioPreview.jsx)
- Vue 3 (`<script setup>`): [`examples/vue/AudioPreview.vue`](https://github.com/OpenLibsDev/audio-editor/blob/main/examples/vue/AudioPreview.vue)
- Svelte 5 (runes): [`examples/svelte/AudioPreview.svelte`](https://github.com/OpenLibsDev/audio-editor/blob/main/examples/svelte/AudioPreview.svelte)

Install the library with npm. With server rendering (Next.js, Nuxt, SvelteKit), show the component only in the browser. On the [documentation page](https://openlibs.dev/en/lib/audio-editor/#usage) each one opens as a ready Vite project on StackBlitz.

## The app

The whole app in a page of yours: Bootstrap 5.3 for the look, an import map for the modules, an element where the app goes.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Audio editor</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css">
  <script type="importmap">
  {
    "imports": {
      "@openlibsdev/audio-editor": "https://cdn.jsdelivr.net/npm/@openlibsdev/audio-editor@1.1.0/src/audio-editor.js",
      "@openlibsdev/audio-editor/ui": "https://cdn.jsdelivr.net/npm/@openlibsdev/audio-editor@1.1.0/src/audio-editor_ui.js",
      "@openlibsdev/audio-editor/": "https://cdn.jsdelivr.net/npm/@openlibsdev/audio-editor@1.1.0/",
      "@openlibsdev/app-kit": "https://cdn.jsdelivr.net/npm/@openlibsdev/app-kit@1.0.0/src/app-kit/app-kit.js",
      "@openlibsdev/app-kit/shared/": "https://cdn.jsdelivr.net/npm/@openlibsdev/app-kit@1.0.0/src/shared/",
      "@openlibsdev/image-forge": "https://cdn.jsdelivr.net/npm/@openlibsdev/image-forge@1.1.0/src/image-forge.js",
      "@openlibsdev/image-forge/ui": "https://cdn.jsdelivr.net/npm/@openlibsdev/image-forge@1.1.0/src/image-forge_ui.js",
      "@openlibsdev/image-forge/": "https://cdn.jsdelivr.net/npm/@openlibsdev/image-forge@1.1.0/",
      "@openlibsdev/text-to-speech": "https://cdn.jsdelivr.net/npm/@openlibsdev/text-to-speech@1.0.0/src/text-to-speech.js",
      "@openlibsdev/text-to-speech/ui": "https://cdn.jsdelivr.net/npm/@openlibsdev/text-to-speech@1.0.0/src/text-to-speech_ui.js",
      "@openlibsdev/text-to-speech/": "https://cdn.jsdelivr.net/npm/@openlibsdev/text-to-speech@1.0.0/",
      "@openlibsdev/font-forge": "https://cdn.jsdelivr.net/npm/@openlibsdev/font-forge@1.1.0/src/font-forge.js",
      "@openlibsdev/font-forge/ui": "https://cdn.jsdelivr.net/npm/@openlibsdev/font-forge@1.1.0/src/font-forge_ui.js",
      "@openlibsdev/font-forge/": "https://cdn.jsdelivr.net/npm/@openlibsdev/font-forge@1.1.0/",
      "@breezystack/lamejs": "https://esm.sh/@breezystack/lamejs@1.2.7",
      "@imagemagick/magick-wasm": "https://cdn.jsdelivr.net/npm/@imagemagick/magick-wasm@0.0.35/dist/index.js",
      "@imagemagick/magick-wasm/magick.wasm": "https://cdn.jsdelivr.net/npm/@imagemagick/magick-wasm@0.0.35/dist/magick.wasm",
      "@popperjs/core": "https://cdn.jsdelivr.net/npm/@popperjs/core@2.11.8/+esm",
      "@simonwep/pickr": "https://cdn.jsdelivr.net/npm/@simonwep/pickr@1.10.2/dist/pickr.min.mjs",
      "@simonwep/pickr/dist/themes/classic.min.css": "https://cdn.jsdelivr.net/npm/@simonwep/pickr@1.10.2/dist/themes/classic.min.css",
      "bootstrap": "https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/js/bootstrap.esm.min.js",
      "dejavu-fonts/": "https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/",
      "google-fonts/": "https://fonts.googleapis.com/",
      "harfbuzzjs": "https://cdn.jsdelivr.net/npm/harfbuzzjs@1.6.4/dist/index.mjs",
      "imagetracerjs": "https://cdn.jsdelivr.net/npm/imagetracerjs@1.2.6/+esm",
      "jspdf": "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/+esm",
      "tone": "https://esm.sh/tone@15.5.66",
      "wavesurfer.js": "https://cdn.jsdelivr.net/npm/wavesurfer.js@7.12.12/dist/wavesurfer.esm.js",
      "wavesurfer.js/dist/plugins/regions.esm.js": "https://cdn.jsdelivr.net/npm/wavesurfer.js@7.12.12/dist/plugins/regions.esm.js",
      "wavesurfer.js/dist/plugins/timeline.esm.js": "https://cdn.jsdelivr.net/npm/wavesurfer.js@7.12.12/dist/plugins/timeline.esm.js"
    }
  }
  </script>
</head>
<body>
  <main class="container py-3">
    <div data-ol-mount></div>
  </main>
  <script type="module">
    import { init } from "@openlibsdev/audio-editor/ui";
    const app = await init({ lang: "en" });
  </script>
</body>
</html>
```

`init(options)` builds the app and resolves with it (`App` in `ui.d.ts`):

- `lang` — the language of its texts, one of the 29 below; `"en"` by default;
- `mount` — where it goes: an element or a CSS selector; by default the element with `data-ol-mount`, else the end of `<body>`;
- `template` — the address of your own template (see below).

The running app: `app.setLang("de")`, `app.log("ok", "Done")`, `app.project()` (the project as an object), `app.exportProject()`, `app.openProject(data)`, `app.t(key)` …

### Language and theme

The texts come in 29 languages: `ar`, `bo`, `ca`, `cs`, `de`, `en`, `es`, `eu`, `fa`, `fr`, `he`, `hi`, `hr`, `hu`, `id`, `is`, `it`, `ja`, `ko`, `pl`, `pt`, `pt-BR`, `ro`, `ru`, `sq`, `tr`, `uk`, `zh-Hans`, `zh-Hant`. Switch without a reload with `app.setLang(code)` or with the event the OpenLibs apps listen to:

```js
document.dispatchEvent(new CustomEvent("app:lang", { detail: { code: "de" } }));
```

The app sets `<html lang dir>`: Arabic, Hebrew and Persian go right to left.

The light or dark look is Bootstrap's `data-bs-theme` on `<html>`. After you switch it, tell the app, so that what it draws itself (canvases, previews) follows:

```js
document.documentElement.setAttribute("data-bs-theme", "dark");
document.dispatchEvent(new CustomEvent("app:theme", { detail: { mode: "dark", dark: true } }));
```

### The template

The app's markup is `src/audio-editor_tpl.html`: blocks (`<template data-block="name">`) that go into App-Kit's frame — the title bar, the toolbar, the "Settings" and "Result" cards, the windows. Its texts are keys (`data-i18n="key"`), filled from `src/locales/<lang>.json`.

- **One block of your own**: put `<template data-block="name">…</template>` into your page; the app takes it instead of its own.
- **A template of your own**: copy `src/audio-editor_tpl.html`, change it, and pass its address: `init({ template: "/my/audio-editor_tpl.html" })`.
- **Only some blocks**: a template that builds on this one gives only the blocks it changes: `<template data-extends="@openlibsdev/audio-editor/src/audio-editor_tpl.html"></template>` and then its blocks (the address is found through the import map).

Keep the `id` and `data-*` attributes the code uses; the classes and the layout are yours. The common styles are `src/shared/layout.css` of App-Kit (linked by the app when the page does not), its own are in `src/audio-editor.css`.

### Working offline

The toolbar gets an **Offline** button: it keeps the app and everything it needs on the device, so the app opens and works without the network. It needs one file on your site, App-Kit's service worker: copy `src/app-kit/offline-worker.js` of `@openlibsdev/app-kit` next to your page as `sw.js` and register it there:

```html
<script>
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js");
</script>
```

Without it there is no button, so a page never shows one that cannot work. The worker serves only the files the button kept (your site's files from the network first, so an update is never mixed with old code; the kept copy only without the network); every other request of your site goes to the network as before. The button's texts come in the 29 languages.

### Demo

`demo/index.html` is a page with the app, a light / dark switch and a language menu. Serve the package folder and open it:

```sh
npx serve .
# then http://localhost:3000/demo/
```

It loads the package's own files from `../src/` and the rest from jsDelivr. Its `sw.js` is App-Kit's worker: the Offline button works there too.

## Dependencies

| Package | Version | License |
|---|---|---|
| [@breezystack/lamejs](https://github.com/gideonstele/lamejs#readme) | 1.2.7 | LGPL-3.0 |
| [@imagemagick/magick-wasm](https://github.com/dlemstra/magick-wasm) | 0.0.35 | Apache-2.0 |
| [@popperjs/core](https://github.com/floating-ui/floating-ui) | 2.11.8 | MIT |
| [@simonwep/pickr](https://github.com/simonwep/pickr#readme) | 1.10.2 | MIT |
| [bootstrap](https://getbootstrap.com/) | 5.3.9 | MIT |
| [bootstrap-icons](https://icons.getbootstrap.com/) | 1.11.3 | MIT |
| [dejavu-fonts-ttf](https://dejavu-fonts.github.io/) | 2.37.3 | Bitstream-Vera |
| [Google Fonts](https://fonts.google.com/) |  | OFL-1.1 (each font its own) |
| [harfbuzzjs](https://harfbuzz.github.io/harfbuzzjs) | 1.6.4 | MIT |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs#readme) | 1.2.6 | Unlicense |
| [jspdf](https://github.com/parallax/jsPDF) | 4.2.1 | MIT |
| [tone](https://github.com/Tonejs/Tone.js) | 15.5.66 | MIT |
| [wavesurfer.js](https://wavesurfer.xyz) | 7.12.12 | BSD-3-Clause |

Each is loaded from its own address (jsDelivr, esm.sh, unpkg or the import map you give); this package holds none of their files.

## Contributing

Bug reports, ideas and better translations are welcome: see [CONTRIBUTING.md](https://github.com/OpenLibsDev/audio-editor/blob/main/CONTRIBUTING.md). A security problem: please report it privately, as [SECURITY.md](https://github.com/OpenLibsDev/audio-editor/blob/main/SECURITY.md) says.

## License

MIT © 2026 OpenLibs team · [openlibs.dev](https://openlibs.dev)
