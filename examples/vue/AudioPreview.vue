<script setup>
import { ref, watch, watchEffect } from "vue";
import AudioEditor from "@openlibsdev/audio-editor";

const props = defineProps({ file: { type: File, default: null }, seconds: { type: Number, default: 2 } });
const buffer = ref(null);
const out = ref(null);   // { label, blob }
const url = ref(null);

// two seconds of a 440 Hz tone, when no file is given
function tone() {
  const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
  const b = ctx.createBuffer(1, 44100 * 2, 44100), ch = b.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / 44100);
  return b;
}

// decode the file (or make the tone) and keep its start
watchEffect(async onCleanup => {
  let live = true;
  onCleanup(() => { live = false; });
  const { file, seconds } = props;
  const b = file ? await AudioEditor.decodeAudio(await file.arrayBuffer()) : tone();
  if (!live) return;
  const part = AudioEditor.sliceAudioBuffer(b, 0, Math.min(seconds, b.duration));
  buffer.value = part;
  out.value = { label: "WAV", blob: AudioEditor.audioBufferToWav(part) };
});

// a URL for the player, freed when the file changes
watch(out, (o, _, onCleanup) => {
  if (!o) return;
  const u = URL.createObjectURL(o.blob);
  url.value = u;
  onCleanup(() => URL.revokeObjectURL(u));
});

async function mp3() {
  out.value = { label: "MP3", blob: await AudioEditor.encodeToFormat(buffer.value, "mp3", 192) };
}
</script>

<template>
  <button :disabled="!buffer" @click="mp3">Encode as MP3</button>
  <p v-if="out && url">{{ out.label }}: {{ out.blob.size }} bytes<br /><audio controls :src="url" /></p>
</template>
