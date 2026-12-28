import { useEffect, useState } from "react";
import AudioEditor from "@openlibsdev/audio-editor";

// two seconds of a 440 Hz tone, when no file is given
function tone() {
  const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
  const b = ctx.createBuffer(1, 44100 * 2, 44100), ch = b.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / 44100);
  return b;
}

export default function AudioPreview({ file = null, seconds = 2 }) {
  const [buffer, setBuffer] = useState(null);
  const [out, setOut] = useState(null);   // { label, blob }
  const [url, setUrl] = useState(null);

  // decode the file (or make the tone) and keep its start
  useEffect(() => {
    let live = true;
    (async () => {
      const b = file ? await AudioEditor.decodeAudio(await file.arrayBuffer()) : tone();
      if (!live) return;
      const part = AudioEditor.sliceAudioBuffer(b, 0, Math.min(seconds, b.duration));
      setBuffer(part);
      setOut({ label: "WAV", blob: AudioEditor.audioBufferToWav(part) });
    })();
    return () => { live = false; };
  }, [file, seconds]);

  // a URL for the player, freed when the file changes
  useEffect(() => {
    if (!out) return;
    const u = URL.createObjectURL(out.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [out]);

  async function mp3() {
    setOut({ label: "MP3", blob: await AudioEditor.encodeToFormat(buffer, "mp3", 192) });
  }

  return (
    <>
      <button disabled={!buffer} onClick={mp3}>Encode as MP3</button>
      {out && url && <p>{out.label}: {out.blob.size} bytes<br /><audio controls src={url} /></p>}
    </>
  );
}
