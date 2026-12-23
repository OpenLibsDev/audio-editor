# Changelog

## 1.1.0

- The library is unchanged; the package now holds the app.
- The app in the package: its interface (`src/audio-editor_ui.js`, `import { init } from "@openlibsdev/audio-editor/ui"`), its HTML template (`src/audio-editor_tpl.html`), styles and texts in 29 languages, a demo page (`demo/index.html`) and types (`ui.d.ts`). `init({ template })` takes a template of your own. The app is built on [`@openlibsdev/app-kit`](https://github.com/OpenLibsDev/app-kit).
- Release notes: https://openlibs.dev/en/blog/library-updates-1-1-0/#audio-editor

## 1.0.1

- No changes in the library code: the version number follows the app on openlibs.dev, whose 1.0.1 shows the app's own name in the Journal window.

## 1.0.0

First release as a separate package (ES module) on npm and GitHub.

Documentation: https://openlibs.dev/en/lib/audio-editor/
