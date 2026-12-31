// Brawl music: original synthwave made live with Web Audio. Nothing to download, no licences.
// Two loops (calm "menu" and driving "battle"), a win and a loss jingle, and short fight hits.
// Off until the player turns it on (browsers block sound before a tap); the choice is remembered.
const KEY = 'brawl.music.v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

let st = Object.assign({ on: false, vol: 0.55, sfx: true }, read());
let ctx = null, master = null, musicBus = null, sfxBus = null, delay = null;
let mood = 'menu', timer = null, step = 0, nextAt = 0;

const hz = m => 440 * 2 ** ((m - 69) / 12);
// Chord roots (MIDI) and chord shapes per mood. A minor family, PulseChain neon feel.
const SONGS = {
  menu: { bpm: 92, roots: [57, 53, 48, 55], shape: [0, 3, 7, 10], lead: [0, 7, 10, 12, 10, 7, 3, 5], kick: [0, 8], snare: [], hat: [4, 12], arpEvery: 2 },
  battle: { bpm: 128, roots: [57, 57, 53, 55], shape: [0, 3, 7, 12], lead: [12, 10, 7, 10, 15, 12, 10, 7], kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], arpEvery: 1 }
};

function boot() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = st.vol; master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.32; musicBus.connect(comp);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(comp);
  delay = ctx.createDelay(1); delay.delayTime.value = 0.36;
  const fb = ctx.createGain(); fb.gain.value = 0.28; const wet = ctx.createGain(); wet.gain.value = 0.35;
  delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(musicBus);
  return true;
}

function voice(type, freq, t, len, gain, bus = musicBus, { cutoff = 0, echo = false, glide = 0 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  let node = o;
  if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 6; o.connect(f); node = f; }
  node.connect(g); g.connect(bus); if (echo) g.connect(delay);
  o.start(t); o.stop(t + len + 0.05);
}
function noise(t, len, gain, hp, bus = musicBus) {
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  n.buffer = b; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  n.connect(f); f.connect(g); g.connect(bus); n.start(t);
}
const kick = t => voice('sine', 150, t, 0.28, 0.9, musicBus, { glide: 42 });

// One 16th-note step of the current song; a bar is 16 steps, the chord changes each bar.
function play(t) {
  const s = SONGS[mood], bar = Math.floor(step / 16) % s.roots.length, i = step % 16, root = s.roots[bar];
  if (s.kick.includes(i)) kick(t);
  if (s.snare.includes(i)) { noise(t, 0.16, 0.35, 1800); voice('triangle', 190, t, 0.1, 0.25); }
  if (s.hat.includes(i) || (mood === 'battle' && i % 2)) noise(t, 0.04, mood === 'battle' ? 0.12 : 0.08, 7000);
  if (i % 4 === 0 || (mood === 'battle' && i % 2 === 0)) voice('sawtooth', hz(root - 24), t, mood === 'battle' ? 0.22 : 0.5, 0.22, musicBus, { cutoff: 520 });
  if (i === 0) s.shape.forEach(x => voice('sawtooth', hz(root + x), t, 60 / s.bpm * 4 * 0.95, 0.045, musicBus, { cutoff: 1400 }));   // pad
  if (i % s.arpEvery === 0) voice('square', hz(root + 12 + s.shape[(i / s.arpEvery) % s.shape.length]), t, 0.11, 0.05, musicBus, { cutoff: 2600, echo: true });
  if (bar % 2 === 1 && i % 4 === 2) voice('triangle', hz(root + 12 + s.lead[(i / 2) % s.lead.length]), t, 0.3, 0.09, musicBus, { echo: true });
}
function loop() {
  if (!ctx) return;
  const sp = 60 / SONGS[mood].bpm / 4;
  while (nextAt < ctx.currentTime + 0.15) { play(nextAt); nextAt += sp; step++; }
}
function start() {
  if (!boot()) return;
  ctx.resume?.(); nextAt = ctx.currentTime + 0.08;
  if (!timer) timer = setInterval(loop, 40);
}
function stop() { clearInterval(timer); timer = null; ctx?.suspend?.(); }

function jingle(won) {
  if (!st.on || !boot()) return;
  const t = ctx.currentTime + 0.05, notes = won ? [69, 72, 76, 81, 84] : [69, 67, 64, 60];
  notes.forEach((m, k) => voice(won ? 'square' : 'triangle', hz(m), t + k * 0.12, won && k === notes.length - 1 ? 0.7 : 0.18, 0.12, sfxBus, { echo: true, cutoff: 3200 }));
}

export const music = {
  get on() { return st.on; },
  get sfxOn() { return st.sfx; },
  toggle() { st.on = !st.on; save(st); st.on ? start() : stop(); return st.on; },
  toggleSfx() { st.sfx = !st.sfx; save(st); return st.sfx; },
  // Called on every screen change: battles get the driving loop.
  mood(m) { if (m === mood || !SONGS[m]) return; mood = m; step = 0; if (ctx) nextAt = ctx.currentTime + 0.05; },
  // A browser may only start sound after a tap; resume on the first one if it was left on.
  wake() { if (st.on && (!timer || ctx?.state === 'suspended')) start(); },
  win() { jingle(true); }, lose() { jingle(false); },
  // Short fight sounds for the battle screen.
  hit(crit = false) { if (!st.on || !st.sfx || !ctx) return; const t = ctx.currentTime; noise(t, crit ? 0.18 : 0.09, crit ? 0.5 : 0.3, crit ? 900 : 1600, sfxBus); voice('square', crit ? 220 : 160, t, 0.12, 0.18, sfxBus, { glide: 60 }); },
  ko() { if (!st.on || !st.sfx || !ctx) return; const t = ctx.currentTime; voice('sawtooth', 300, t, 0.5, 0.2, sfxBus, { glide: 40, cutoff: 1800 }); noise(t, 0.35, 0.35, 400, sfxBus); }
};
