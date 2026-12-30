/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
export const openingAudioExtensions = ['.wav', '.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.aiff', '.wma'] as const;
export type OpeningAudio = { path: string | null; overlapSong: boolean; fourClicks: boolean };

export const defaultClickBpm = 120;
export type CountIn = { start: number; beat: number };

/** Four beats, then the downbeat is the first sung word. */
export function countInBeat(bpm?: number) {
  return 60 / (typeof bpm === 'number' && Number.isFinite(bpm) && bpm > 0 ? Math.min(1000, Math.max(1, bpm)) : defaultClickBpm);
}

// A short, damped metronome pulse. Both the browser preview and FFmpeg use
// this mono PCM track so the length, level and sample times match.
export function clickTrack(beat: number): Uint8Array<ArrayBuffer> {
  if (!Number.isFinite(beat) || beat < .06 || beat > 60) throw new RangeError('Invalid count-in timing.');
  const rate = 24000, length = Math.round(3 * beat * rate) + Math.round(.04 * rate);
  const bytes = new Uint8Array(44 + length * 2);
  const wav = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => bytes.set(new TextEncoder().encode(value), offset);
  text(0, 'RIFF');
  wav.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  text(36, 'data');
  wav.setUint32(40, bytes.length - 44, true);
  for (let i = 0; i < 4; i++) {
    const start = Math.round(i * beat * rate);
    for (let j = 0; j < .04 * rate; j++) {
      const seconds = j / rate;
      const signal = Math.sin(2 * Math.PI * 1540 * seconds) * Math.exp(-160 * seconds);
      wav.setInt16(44 + 2 * (start + j), Math.round(15000 * signal), true);
    }
  }
  return bytes;
}
