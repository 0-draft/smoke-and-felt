/**
 * Every sound is synthesized: a card is a filtered noise flick, a chip a pair
 * of short resonant clicks. The room tone is brown noise with a crackle (the
 * speakeasy's gramophone) or a low wind (the saloon). Nothing to license.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let ambience: AudioNode[] = [];
let muted = false;

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function noiseBuffer(c: AudioContext, seconds: number, brown = false): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = w;
  }
  return buf;
}

export function card() {
  const c = ac();
  if (!c || !master) return;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 0.09);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2600 + Math.random() * 800;
  bp.Q.value = 0.8;
  const g = c.createGain();
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
  src.connect(bp).connect(g).connect(master);
  src.start();
}

export function chip(n = 1) {
  const c = ac();
  if (!c || !master) return;
  for (let k = 0; k < Math.min(n, 4); k++) {
    const t = c.currentTime + k * 0.045 + Math.random() * 0.01;
    for (const f of [3200 + Math.random() * 400, 5100 + Math.random() * 500]) {
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + 0.06);
    }
  }
}

export function shuffle() {
  const c = ac();
  if (!c || !master) return;
  for (let k = 0; k < 18; k++) {
    setTimeout(card, k * 35 + Math.random() * 15);
  }
}

export function ambient(kind: "saloon" | "speakeasy" | "city") {
  stopAmbient();
  const c = ac();
  if (!c || !master) return;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 4, true);
  src.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = kind === "saloon" ? 500 : kind === "city" ? 900 : 280;
  const g = c.createGain();
  g.gain.value = kind === "saloon" ? 0.05 : kind === "city" ? 0.035 : 0.04;
  src.connect(lp).connect(g).connect(master);
  src.start();
  ambience = [src, g];
  if (kind === "city") {
    // Slot machines somewhere across the floor: a little rising chime now and then.
    const cg = c.createGain();
    cg.gain.value = 0.025;
    cg.connect(master);
    ambience.push(cg);
    const chime = () => {
      if (!ambience.includes(cg) || !ctx || !master) return;
      const t0 = c.currentTime;
      const root = [523.25, 587.33, 659.25, 783.99][Math.floor(Math.random() * 4)];
      for (let i = 0; i < 4; i++) {
        const o = c.createOscillator();
        const e = c.createGain();
        o.type = "triangle";
        o.frequency.value = root * [1, 1.25, 1.5, 2][i];
        e.gain.setValueAtTime(0, t0 + i * 0.09);
        e.gain.linearRampToValueAtTime(1, t0 + i * 0.09 + 0.01);
        e.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.09 + 0.35);
        o.connect(e).connect(cg);
        o.start(t0 + i * 0.09);
        o.stop(t0 + i * 0.09 + 0.4);
      }
      setTimeout(chime, 2500 + Math.random() * 6000);
    };
    setTimeout(chime, 1500);
  }
  if (kind === "speakeasy") {
    // Record crackle: sparse clicks.
    const crackle = c.createBufferSource();
    const buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() < 0.0006 ? (Math.random() - 0.5) * 0.8 : 0;
    crackle.buffer = buf;
    crackle.loop = true;
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1500;
    const cg = c.createGain();
    cg.gain.value = 0.12;
    crackle.connect(hp).connect(cg).connect(master);
    crackle.start();
    ambience.push(crackle, cg);
  }
}

export function stopAmbient() {
  for (const n of ambience) {
    if (n instanceof AudioBufferSourceNode) n.stop();
    n.disconnect();
  }
  ambience = [];
}

export function setMuted(m: boolean) {
  muted = m;
  if (m) {
    stopAmbient();
    void ctx?.suspend();
  } else void ctx?.resume();
}

export const isMuted = () => muted;
