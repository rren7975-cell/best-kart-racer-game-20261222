// NEON DRIFT GP — fully synthesized WebAudio. No audio files.
// Engine hum tracks speed; drift, items, countdown and fanfare are
// little oscillator recipes. M mutes; everything is lazy-initialised
// on the first user gesture so browsers never complain.
let ctx = null, master = null, engineOsc = null, engineGain = null;
export let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 900;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(master);
    engineOsc.start();
  } catch { ctx = null; }
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function engine(speedPct, boosting) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(60 + speedPct * (boosting ? 340 : 260), t, 0.05);
  engineGain.gain.setTargetAtTime(speedPct > 0.02 ? 0.05 + speedPct * 0.05 : 0, t, 0.1);
}

function tone(freq, dur, type = 'square', vol = 0.16, slideTo = null, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol = 0.12, freq = 1200, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(master); src.start(t0);
}

export const sfx = {
  count: () => tone(440, 0.18, 'square', 0.18),
  go: () => { tone(880, 0.5, 'square', 0.2); tone(1320, 0.5, 'triangle', 0.14, null, 0.02); },
  drift: () => noise(0.25, 0.05, 2400),
  boost: (tier) => { noise(0.5, 0.16, 700); tone(300 + tier * 120, 0.45, 'sawtooth', 0.12, 900 + tier * 300); },
  pickup: () => { tone(990, 0.1, 'triangle', 0.16); tone(1480, 0.16, 'triangle', 0.16, null, 0.08); },
  missile: () => { noise(0.7, 0.14, 1800); tone(1200, 0.6, 'sawtooth', 0.06, 300); },
  boom: () => { noise(0.6, 0.3, 220); tone(90, 0.55, 'sine', 0.3, 40); },
  shield: () => tone(660, 0.35, 'sine', 0.16, 990),
  slip: () => tone(700, 0.5, 'square', 0.12, 140),
  bump: () => { noise(0.15, 0.18, 400); tone(120, 0.15, 'sine', 0.2, 60); },
  lap: () => { tone(784, 0.14, 'triangle', 0.18); tone(1046, 0.22, 'triangle', 0.18, null, 0.13); },
  overtake: () => tone(1175, 0.12, 'triangle', 0.1, 1568),
  fanfare: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 0.34, 'triangle', 0.2, null, i * 0.16)),
  click: () => tone(700, 0.06, 'triangle', 0.1),
};
