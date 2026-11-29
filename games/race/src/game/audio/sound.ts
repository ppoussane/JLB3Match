import { mulberry32 } from '../world/rng';

// All sounds are synthesised with the Web Audio API: no audio files, nothing
// to license. The engine is a looped "combustion pulse" buffer whose playback
// rate follows the RPM.

export type Sfx =
  | 'coin'
  | 'fuel'
  | 'repair'
  | 'thud'
  | 'crash'
  | 'bonus'
  | 'beep'
  | 'over'
  | 'start'
  | 'buy'
  | 'upgrade'
  | 'denied'
  | 'shiftUp'
  | 'shiftDown'
  | 'light'
  | 'go';

/** How loud and how bright the engine sounds in each gear (index 0 = reverse/neutral). */
const GEAR_VOICE = [
  { gain: 1.0, bright: 1.0, q: 2.2 },
  { gain: 1.12, bright: 1.15, q: 3.2 },
  { gain: 1.05, bright: 1.05, q: 2.6 },
  { gain: 1.0, bright: 1.0, q: 2.0 },
  { gain: 0.94, bright: 0.92, q: 1.5 },
  { gain: 0.88, bright: 0.85, q: 1.1 },
];

const IDLE_RPM = 900;

function makeEngineBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const fire = 30; // firing pulses per second at idle
  const cycles = 24;
  const len = Math.round((sr * cycles) / fire);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = mulberry32(9);
  for (let c = 0; c < cycles; c++) {
    const start = Math.round((c * len) / cycles);
    const end = Math.round(((c + 1) * len) / cycles);
    const amp = 0.75 + rand() * 0.35;
    for (let i = start; i < end; i++) {
      const t = (i - start) / sr;
      const env = Math.exp(-t * 42);
      const s = Math.sin(2 * Math.PI * 74 * t) * 0.55 + Math.sin(2 * Math.PI * 150 * t + 0.7) * 0.25 + (rand() * 2 - 1) * 0.3;
      d[i] = amp * env * s;
    }
  }
  let peak = 0;
  for (let i = 0; i < len; i++) {
    d[i] += Math.sin((2 * Math.PI * fire * i) / sr) * 0.18;
    peak = Math.max(peak, Math.abs(d[i]));
  }
  for (let i = 0; i < len; i++) d[i] = (d[i] / peak) * 0.9;
  return buf;
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const rand = mulberry32(3);
  for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1;
  return buf;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engineSrc: AudioBufferSourceNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private whine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private muted = false;
  private streak = 0;
  private lastCoin = 0;

  /** Browsers only allow audio after a user gesture, so call this from a click. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(ctx.destination);
      this.noise = makeNoise(ctx);

      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 900;
      this.engineFilter.Q.value = 0.8;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineSrc = ctx.createBufferSource();
      this.engineSrc.buffer = makeEngineBuffer(ctx);
      this.engineSrc.loop = true;
      this.engineSrc.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
      this.engineSrc.start();

      // Gearbox whine: its pitch follows the driveshaft, so it changes with every gear.
      this.whine = ctx.createOscillator();
      this.whine.type = 'triangle';
      this.whine.frequency.value = 200;
      const whineFilter = ctx.createBiquadFilter();
      whineFilter.type = 'bandpass';
      whineFilter.frequency.value = 900;
      whineFilter.Q.value = 0.7;
      this.whineGain = ctx.createGain();
      this.whineGain.gain.value = 0;
      this.whine.connect(whineFilter).connect(this.whineGain).connect(this.master);
      this.whine.start();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  /**
   * Called every frame. `on` = engine running and audible; `pitch` gives each car class its
   * own voice; `gear` (0 = reverse/neutral) changes the tone; `shifting` dips the engine
   * while the clutch is open.
   */
  setEngine(on: boolean, rpm: number, throttle: number, pitch = 1, gear = 0, shifting = false): void {
    const { ctx, engineSrc, engineFilter, engineGain, whine, whineGain } = this;
    if (!ctx || !engineSrc || !engineFilter || !engineGain) return;
    const t = ctx.currentTime;
    const voice = GEAR_VOICE[Math.max(0, Math.min(GEAR_VOICE.length - 1, gear))];
    engineSrc.playbackRate.setTargetAtTime(Math.max(0.6, rpm / IDLE_RPM) * pitch, t, 0.03);
    engineFilter.frequency.setTargetAtTime((450 + rpm * 0.42 + throttle * 1500) * voice.bright, t, 0.05);
    engineFilter.Q.setTargetAtTime(voice.q, t, 0.1);
    const level = (0.14 + throttle * 0.2) * voice.gain * (shifting ? 0.45 : 1);
    engineGain.gain.setTargetAtTime(on ? level : 0, t, on ? 0.04 : 0.15);
    if (whine && whineGain) {
      // Lower gears turn the gearbox faster for the same road speed; reverse whines loudest.
      const shaft = (rpm / 60) * (gear === 0 ? 9 : 14 / Math.max(1, gear) + 4);
      whine.frequency.setTargetAtTime(Math.max(60, shaft) * pitch, t, 0.05);
      const loud = gear === 0 ? 0.05 : 0.018 / Math.max(1, gear * 0.7);
      whineGain.gain.setTargetAtTime(on ? loud * (0.3 + throttle) : 0, t, 0.08);
    }
  }

  play(name: Sfx, intensity = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const now = ctx.currentTime;
    switch (name) {
      case 'coin': {
        const real = performance.now();
        this.streak = real - this.lastCoin < 400 ? Math.min(this.streak + 1, 10) : 0;
        this.lastCoin = real;
        const base = 900 * Math.pow(2, (this.streak * 2) / 12);
        this.tone(base, now, 0.06, 'triangle', 0.18);
        this.tone(base * 1.5, now + 0.045, 0.12, 'triangle', 0.16);
        break;
      }
      case 'fuel':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(f, now + i * 0.06, 0.14, 'sine', 0.22));
        break;
      case 'repair':
        // A few ratchet clicks, then a bright two-note chime.
        for (let i = 0; i < 4; i++) this.burst(now + i * 0.055, 0.025, 'highpass', 2600, 0.3);
        this.tone(784, now + 0.24, 0.12, 'triangle', 0.2);
        this.tone(1175, now + 0.32, 0.22, 'triangle', 0.18);
        break;
      case 'buy':
        [880, 1320, 1760].forEach((f, i) => this.tone(f, now + i * 0.06, 0.16, 'triangle', 0.18));
        this.burst(now, 0.12, 'highpass', 5000, 0.12);
        break;
      case 'upgrade':
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, now + i * 0.045, 0.12, 'square', 0.05));
        break;
      case 'denied':
        this.tone(170, now, 0.16, 'square', 0.08, 120);
        break;
      case 'shiftUp':
      case 'shiftDown':
        // A mechanical clunk and click; upshifts also let out a little "pssh".
        this.burst(now, 0.07, 'lowpass', 360, 0.5);
        this.burst(now + 0.012, 0.025, 'highpass', 3200, 0.22);
        if (name === 'shiftUp') this.burst(now + 0.03, 0.22, 'bandpass', 1900, 0.06);
        break;
      case 'light':
        this.tone(520, now, 0.18, 'square', 0.08);
        break;
      case 'go':
        this.tone(1040, now, 0.5, 'square', 0.09);
        break;
      case 'bonus':
        [660, 880, 1175, 1320].forEach((f, i) => this.tone(f, now + i * 0.07, 0.12, 'square', 0.06));
        break;
      case 'start':
        this.tone(440, now, 0.12, 'square', 0.07);
        this.tone(660, now + 0.14, 0.2, 'square', 0.07);
        break;
      case 'beep':
        this.tone(920, now, 0.08, 'square', 0.06);
        break;
      case 'thud':
        this.burst(now, 0.2, 'lowpass', 170, 0.55 * intensity);
        this.tone(75, now, 0.18, 'sine', 0.35 * intensity, 38);
        break;
      case 'crash':
        this.burst(now, 0.35, 'bandpass', 900, 0.45 * intensity);
        this.burst(now, 0.28, 'lowpass', 220, 0.6 * intensity);
        this.tone(120, now, 0.25, 'sawtooth', 0.12 * intensity, 50);
        break;
      case 'over':
        this.tone(520, now, 0.7, 'triangle', 0.2, 130);
        break;
    }
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, endFreq?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.master!);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  private burst(at: number, dur: number, type: BiquadFilterType, freq: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gain), at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(at);
    src.stop(at + dur + 0.02);
  }

  pause(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}

export const sound = new SoundEngine();
