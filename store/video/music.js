'use strict';
// Original soundtrack, generated from scratch: 100 BPM, so scene changes land on beats.
module.exports = (file, seconds) => {
  const R = 44100, N = Math.round(seconds * R), L = new Float32Array(N), Rr = new Float32Array(N);
  let s = 11; const noise = () => (s = s * 16807 % 2147483647) / 1073741823.5 - 1;
  const add = (t, len, pan, fn) => { const a = Math.round(t * R), n = Math.round(len * R); for (let i = 0; i < n && a + i < N; i++) { if (a + i < 0) continue; const v = fn(i / R, i / n); L[a + i] += v * (1 - pan) ; Rr[a + i] += v * (1 + pan); } };
  const hz = m => 440 * 2 ** ((m - 69) / 12), S = x => Math.sin(2 * Math.PI * x);
  const fade = p => Math.min(1, (1 - p) * 8);
  const pluck = (t, m, v, pan = 0) => { for (const [d, g] of [[0, 1], [.45, .25], [.9, .09]]) add(t + d, 1, d ? -pan : pan, (x, p) => v * g * fade(p) * Math.min(1, x * 400) * Math.exp(-x * 5) * (S(hz(m) * x) + .35 * S(2 * hz(m) * x) * Math.exp(-x * 6) + .12 * S(4 * hz(m) * x) * Math.exp(-x * 14))); };
  const pad = (t, len, m, v) => add(t, len, 0, (x, p) => v * Math.min(1, x * 3, (1 - p) * 5) * (S(hz(m) * x) + S(hz(m) * 1.003 * x) + .3 * S(hz(m) * 2 * x)));
  const kick = (t, v = .42) => add(t, .28, 0, (x, p) => v * fade(p) * Math.exp(-x * 13) * S(48 * x + 5.5 * (1 - Math.exp(-x * 28))));
  const hat = (t, v) => { let last = 0; add(t, .06, .25, x => { const n = noise(), h = n - last; last = n; return v * h * Math.exp(-x * 75); }); };
  const clap = t => add(t, .16, -.1, x => .09 * noise() * Math.exp(-x * 26));
  const whoosh = (t, len, v = .07) => { let y = 0; add(t, len, 0, (x, p) => { y += (.02 + .2 * p) * (noise() - y); return v * 3 * y * Math.sin(Math.PI * p) ** 2; }); };
  const thud = (t, v = .4) => add(t, .5, 0, (x, p) => fade(p) * Math.exp(-x * 9) * (v * S(62 * x + 3 * (1 - Math.exp(-x * 20))) + .12 * noise() * Math.exp(-x * 30)));
  const bell = (t, m, v) => pluck(t, m, v, .2);
  // Hook: a tidy tune, then it trips over itself.
  [72, 76, 79, 84, 79, 76].forEach((m, i) => pluck(i * .3, m, .16, i % 2 ? .3 : -.3));
  thud(1.8, .5); [75, 70, 66, 61, 56].forEach((m, i) => pluck(2 + i * .17, m, .13, .2)); thud(2.75, .25); thud(2.95, .2); whoosh(3.1, .6);
  // Main groove.
  const chords = [[48, 64, 67, 72], [43, 62, 67, 71], [45, 64, 69, 72], [41, 65, 69, 72]], arp = [1, 2, 3, 2, 1, 3, 2, 3];
  for (let bar = 0, t = 3.6; t < 36; bar++, t += 2.4) {
    const c = chords[bar % 4], calm = t > 30.9 && t < 34, full = t > 5.9 && !calm;
    c.slice(1).forEach(m => pad(t, 2.5, m - 12, .022)); pad(t, 2.5, c[0], .05);
    arp.forEach((k, i) => pluck(t + i * .3, c[k] + (i === 5 ? 12 : 0), calm ? .07 : .105, i % 2 ? .35 : -.35));
    if (full) for (let b = 0; b < 4; b++) { kick(t + b * .6); hat(t + b * .6 + .3, .05); if (b % 2) clap(t + b * .6);
      [0, .3].forEach(o => add(t + b * .6 + o, .28, 0, (x, p) => .13 * fade(p) * Math.exp(-x * 6) * Math.min(1, x * 200) * (S(hz(c[0] - 12) * x) + .4 * S(hz(c[0]) * x)))); }
  }
  // Cues that match the picture.
  whoosh(5.7, .7); bell(7.85, 88, .2); bell(7.99, 91, .2); add(9.4, .03, 0, x => .3 * noise() * Math.exp(-x * 220));
  whoosh(14.0, .7); whoosh(18.3, .7); whoosh(23.7, .7); whoosh(25.4, 1.2, .1);
  for (let t = 19.35; t < 23.1; t += .085 + .03 * Math.abs(noise())) add(t, .02, .1, x => .07 * noise() * Math.exp(-x * 300));
  [27.8, 28.4, 29].forEach(t => thud(t, .2)); [0, 1, 2, 3].forEach(i => bell(32.55 + i * .15, 84 + [0, 4, 7, 12][i], .09)); whoosh(34.1, 1.2, .09);
  [48, 60, 64, 67, 72, 76].forEach((m, i) => pluck(36 + i * .04, m, .14)); [48, 60, 64, 67].forEach(m => pad(36, 3, m, .03));
  let peak = 0; for (let i = 0; i < N; i++) { const f = Math.min(1, (N - i) / R / .8); L[i] = Math.tanh(L[i] * 1.5) * f; Rr[i] = Math.tanh(Rr[i] * 1.5) * f; peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rr[i])); }
  const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { b.writeInt16LE(L[i] / peak * 27000, 44 + i * 4); b.writeInt16LE(Rr[i] / peak * 27000, 46 + i * 4); }
  require('node:fs').writeFileSync(file, b);
};
