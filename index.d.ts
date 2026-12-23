// Type definitions for @openlibsdev/audio-editor 1.1.0: the library (src/audio-editor.js).
// Made from the library's own exports. Documentation: https://openlibs.dev/en/lib/audio-editor/

/** Engine of a multitrack audio editor: decoding, cutting and joining audio without clicks, fades and volume, live playback, mixdown and export to WAV or MP3, projects in the browser storage. */
declare const AudioEditor: {
  /** Name and version of the library: {name, version}. */
  readonly APP: { readonly name: string; readonly version: string; readonly created?: string; readonly [key: string]: any };
  /** Encodes an AudioBuffer to an MP3 Blob at the given bitrate. */
  readonly audioBufferToMp3: (buffer?: any, kbps?: any) => any;
  /** Encodes an AudioBuffer to a WAV Blob. */
  readonly audioBufferToWav: (buffer?: any) => any;
  /** Highest sample level, 0–1. */
  readonly computePeak: (buffer?: any) => any;
  /** Decodes an audio file (ArrayBuffer) into an AudioBuffer. */
  readonly decodeAudio: (arrayBuffer?: any) => any;
  /** Encodes to "wav" or "mp3". */
  readonly encodeToFormat: (audioBuffer?: any, format?: any, bitrate?: any) => any;
  /** Loads a saved project by its id. */
  readonly loadProjectFromDb: (id?: any) => any;
  /** Current time of the audio clock in seconds (the time base for startLive and scheduleTrackFades). */
  readonly now: () => any;
  /** Mixes tracks into one AudioBuffer, with their position, pan, volume, fades, mute and solo. */
  readonly renderMixdown: (tracks?: any, opts?: any) => any;
  /** Renders one track with its volume and fades. */
  readonly renderSingleTrack: (track?: any, opts?: any) => any;
  /** Saves a project to the browser storage (IndexedDB). */
  readonly saveProjectToDb: (project?: any) => any;
  /** Schedules a track's volume on a gain parameter: fade in, fade out, track volume and master volume, or silence when the track is muted. */
  readonly scheduleTrackFades: (gainParam?: any, track?: any, startAtCtxTime?: any, segmentStartOffsetInTrack?: any, segmentDuration?: any, audible?: any, masterVolume?: any) => any;
  /** Cuts out a piece from start to end (seconds) as a new AudioBuffer; the edges get a short fade against clicks. */
  readonly sliceAudioBuffer: (buffer?: any, startSec?: any, endSec?: any) => any;
  /** Removes a piece and joins the rest. */
  readonly spliceOutRange: (buffer?: any, startSec?: any, endSec?: any) => any;
  /** Starts the audio context; call it from a user action (a click). */
  readonly startAudio: () => any;
  /** Plays a track live. */
  readonly startLive: (track?: any, opts?: any) => any;
  /** Stops live playback. */
  readonly stopLive: (live?: any) => any;
};
export default AudioEditor;

export declare const APP: typeof AudioEditor["APP"];
export declare const audioBufferToMp3: typeof AudioEditor["audioBufferToMp3"];
export declare const audioBufferToWav: typeof AudioEditor["audioBufferToWav"];
export declare const computePeak: typeof AudioEditor["computePeak"];
export declare const decodeAudio: typeof AudioEditor["decodeAudio"];
export declare const encodeToFormat: typeof AudioEditor["encodeToFormat"];
export declare const loadProjectFromDb: typeof AudioEditor["loadProjectFromDb"];
export declare const now: typeof AudioEditor["now"];
export declare const renderMixdown: typeof AudioEditor["renderMixdown"];
export declare const renderSingleTrack: typeof AudioEditor["renderSingleTrack"];
export declare const saveProjectToDb: typeof AudioEditor["saveProjectToDb"];
export declare const scheduleTrackFades: typeof AudioEditor["scheduleTrackFades"];
export declare const sliceAudioBuffer: typeof AudioEditor["sliceAudioBuffer"];
export declare const spliceOutRange: typeof AudioEditor["spliceOutRange"];
export declare const startAudio: typeof AudioEditor["startAudio"];
export declare const startLive: typeof AudioEditor["startLive"];
export declare const stopLive: typeof AudioEditor["stopLive"];
