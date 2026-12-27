// Opening an output device can block the main thread for seconds. Let the
// first activation finish and its panel appear. Share one context between
// the chimes and the sky, even as the music is switched off and on.
let device: AudioContext | null = null;
let activated = false, warming = false;
let pendingBell: (() => void) | undefined;

function resume() {
  if (device?.state === 'suspended') void device.resume().catch(() => { /* try again on the next gesture */ });
}

function warmDevice() {
  if (warming || device) return;
  warming = true;
  requestAnimationFrame(() => setTimeout(() => {
    warming = false;
    const bell = pendingBell;
    pendingBell = undefined;
    if (!ambience.on && !bell) return;
    try { device = new AudioContext(); } catch { return; }
    resume();
    ambience.start();
    bell?.();
  }, 350));
}

/* A small chime box: the ledger modules call audio.stinger() on big moments. Wyrmhodl answers
 * with a struck bell, synthesised (no samples), and only after the warden has touched the page. */
class Chimes {
  muted = false;
  bell(freq = 523.25, gain = 0.25, decay = 2.4) {
    if (this.muted || !activated) return;
    if (!device) {
      pendingBell ??= () => this.bell(freq, gain, decay);
      warmDevice();
      return;
    }
    const ac = device;
    const t = ac.currentTime;
    for (const [mult, g] of [[1, 1], [2.76, 0.45], [5.4, 0.2], [0.5, 0.35]] as const) {
      const o = ac.createOscillator(), v = ac.createGain();
      o.type = 'sine'; o.frequency.value = freq * mult;
      v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(gain * g, t + 0.01); v.gain.exponentialRampToValueAtTime(0.0001, t + decay / mult ** 0.3);
      o.connect(v).connect(ac.destination); o.start(t); o.stop(t + decay + 0.1);
    }
  }
  stinger(name: 'youExploded' | 'vulnerable' | 'secure' | 'alpha', gain = 0.8) {
    const f = { youExploded: 196, vulnerable: 293.66, secure: 523.25, alpha: 659.25 }[name];
    this.bell(f, 0.22 * gain);
  }
}
/* The sky's own music: a slow modal pad that drifts through four chords, with bells falling now
 * and then like drops of alpha. Synthesised, quiet, and only after the warden touches the page. */
class Ambience {
  private master: GainNode | null = null;
  private timers: number[] = [];
  private voices: { o: OscillatorNode[]; g: GainNode }[] = [];
  on: boolean;
  private listeners = new Set<() => void>();
  constructor() { let v: string | null = null; try { v = localStorage.getItem('wyrmhold.music'); } catch { /* none */ } this.on = v !== 'off'; }
  onChange(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  toggle() {
    this.on = !this.on;
    try { localStorage.setItem('wyrmhold.music', this.on ? 'on' : 'off'); } catch { /* memory only */ }
    if (this.on) this.start(); else this.stop();
    this.listeners.forEach((f) => f());
  }
  start() {
    if (!activated || !this.on || this.master) return;
    if (!device) { warmDevice(); return; }
    const ac = device;
    const master = ac.createGain(); master.gain.value = 0; master.gain.linearRampToValueAtTime(0.055, ac.currentTime + 6);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.6;
    const lfo = ac.createOscillator(), lfoG = ac.createGain(); lfo.frequency.value = 0.05; lfoG.gain.value = 500; lfo.connect(lfoG).connect(lp.frequency); lfo.start();
    // a long, soft echo
    const delay = ac.createDelay(2); delay.delayTime.value = 0.62; const fb = ac.createGain(); fb.gain.value = 0.38;
    lp.connect(master); lp.connect(delay); delay.connect(fb).connect(delay); delay.connect(master);
    master.connect(ac.destination);
    this.master = master;
    // D dorian, wandering: Dm9 · Fmaj7 · Cadd9 · Am7
    const CHORDS = [[146.83, 220, 261.63, 329.63], [174.61, 220, 261.63, 329.63], [130.81, 196, 293.66, 329.63], [110, 196, 261.63, 329.63]];
    let i = 0;
    const play = () => {
      const now = ac.currentTime;
      const g = ac.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + 3.5); g.gain.linearRampToValueAtTime(0, now + 11);
      const os = CHORDS[i % CHORDS.length].flatMap((f) => [f, f * 1.003].map((fr, k) => {
        const o = ac.createOscillator(); o.type = k ? 'triangle' : 'sine'; o.frequency.value = fr;
        const v = ac.createGain(); v.gain.value = 0.18; o.connect(v).connect(g); o.start(now); o.stop(now + 11.5); return o;
      }));
      g.connect(lp);
      this.voices.push({ o: os, g });
      if (this.voices.length > 3) this.voices.shift();
      i++;
    };
    play();
    this.timers.push(window.setInterval(play, 8000));
    const bell = () => {
      const scale = [587.33, 659.25, 698.46, 880, 987.77, 1174.66];
      const f = scale[Math.floor(Math.random() * scale.length)];
      const t = ac.currentTime, o = ac.createOscillator(), v = ac.createGain();
      o.type = 'sine'; o.frequency.value = f;
      v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.09, t + 0.01); v.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      o.connect(v).connect(delay); o.connect(v); v.connect(master); o.start(t); o.stop(t + 3.3);
      this.timers.push(window.setTimeout(bell, 2500 + Math.random() * 6000));
    };
    this.timers.push(window.setTimeout(bell, 3000));
  }
  stop() {
    this.timers.forEach((t) => { clearInterval(t); clearTimeout(t); }); this.timers = [];
    const master = this.master; this.master = null;
    if (!device || !master) return;
    const now = device.currentTime, level = master.gain.value;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(level, now);
    master.gain.linearRampToValueAtTime(0, now + 1.2);
    setTimeout(() => master.disconnect(), 1400);
    this.voices = [];
  }
}

export const audio = new Chimes();
export const ambience = new Ambience();

/** A real click (including a tap) or keyboard activation unlocks the sky.
 * Some browsers still require a direct gesture for a suspended context,
 * so offer resume on subsequent gestures without starting a second song. */
export function listenForSound() {
  const activate = (e: MouseEvent | KeyboardEvent) => {
    if (!e.isTrusted) return;
    if (e instanceof KeyboardEvent && (e.repeat || e.ctrlKey || e.altKey || e.metaKey ||
        (e.key !== 'Enter' && e.key !== ' ') || (e.target as Element)?.closest?.('input, textarea, [contenteditable]'))) return;
    if (device) { resume(); return; }
    activated = true;
    if (ambience.on) warmDevice();
  };
  document.addEventListener('click', activate, true);
  document.addEventListener('keydown', activate, true);
}
