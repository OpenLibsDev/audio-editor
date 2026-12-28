<script>
  import AudioEditor from "@openlibsdev/audio-editor";

  let { file = null, seconds = 2 } = $props();
  let buffer = $state(null);
  let out = $state(null);   // { label, blob }

  // two seconds of a 440 Hz tone, when no file is given
  function tone() {
    const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
    const b = ctx.createBuffer(1, 44100 * 2, 44100), ch = b.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / 44100);
    return b;
  }

  // decode the file (or make the tone) and keep its start
  $effect(() => {
    const f = file, s = seconds;
    let live = true;
    (async () => {
      const b = f ? await AudioEditor.decodeAudio(await f.arrayBuffer()) : tone();
      if (!live) return;
      const part = AudioEditor.sliceAudioBuffer(b, 0, Math.min(s, b.duration));
      buffer = part;
      out = { label: "WAV", blob: AudioEditor.audioBufferToWav(part) };
    })();
    return () => { live = false; };
  });

  // a URL for the player, freed when the file changes
  let url = $derived(out && URL.createObjectURL(out.blob));
  $effect(() => {
    const u = url;
    return () => u && URL.revokeObjectURL(u);
  });

  async function mp3() {
    out = { label: "MP3", blob: await AudioEditor.encodeToFormat(buffer, "mp3", 192) };
  }
</script>

<button disabled={!buffer} onclick={mp3}>Encode as MP3</button>
{#if out}
  <p>{out.label}: {out.blob.size} bytes<br /><audio controls src={url}></audio></p>
{/if}
