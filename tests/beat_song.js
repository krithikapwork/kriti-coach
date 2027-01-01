// Veena-like songs with a known beat, for the metronome tests.
function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const SA = 150, SCALE = [0, 2, 4, 5, 7, 9, 11, 12];
function song(seed, { bpm = 70, drift = 0.07, miss = 0.15, off = 0.4, jit = 0.012, free = false, dur = 50, sr = 16000 } = {}) {
  const r = rng(seed), y = new Float32Array(dur * sr), beats = [], notes = []; let t = 0.6;
  while (t < dur - 1.5) {
    const P = 60 / bpm * (1 + drift * Math.sin(t / 9)), f = () => SA * 2 ** (SCALE[Math.floor(r() * 8)] / 12);
    if (free) { notes.push([t, f(), 0.2]); t += 0.3 + r() * r() * 2.2; continue; }
    beats.push(t); if (r() > miss) notes.push([t + (r() - 0.5) * 2 * jit, f(), 0.2 + 0.06 * r()]); if (r() < off) notes.push([t + P / 2, f(), 0.14]); t += P;
  }
  notes.forEach(([t, f, a], k) => { const i0 = Math.round(t * sr), i1 = Math.min(y.length, k + 1 < notes.length ? Math.round(notes[k + 1][0] * sr) : y.length); for (let i = i0; i < i1; i++) { const s = (i - i0) / sr, end = Math.min(1, (i1 - i) / 60, (i - i0) / 20); let v = 0; for (let h = 1; h < 8; h++) v += Math.sin(2 * Math.PI * f * h * s) * Math.exp(-s * (0.8 + 0.4 * h)) / h; y[i] = a * v * end; } });
  return { y, beats, notes };
}
function wav(y, sr = 16000) { const b = Buffer.alloc(44 + y.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + y.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(y.length * 2, 40); y.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); return b; }
module.exports = { song, wav, SA };
