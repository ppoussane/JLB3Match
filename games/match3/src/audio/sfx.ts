/**
 * Placeholder sound effects synthesised with the Web Audio API, so the prototype needs no audio files.
 * Swap these for recorded sounds (crowd, whistle, voice) when real audio is ready.
 */
class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, opts: { slide?: number; delay?: number; attack?: number } = {}): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slide), t + dur);
    const attack = opts.attack ?? 0.006;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(dur: number, freq: number, q: number, vol: number, opts: { type?: BiquadFilterType; sweep?: number; delay?: number; attack?: number } = {}): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuf) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(freq, t);
    if (opts.sweep) filter.frequency.exponentialRampToValueAtTime(opts.sweep, t + dur);
    filter.Q.value = q;
    const gain = ctx.createGain();
    const attack = opts.attack ?? 0.01;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this.master!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  click(): void {
    this.tone(660, 0.06, 'triangle', 0.18);
  }

  select(): void {
    this.tone(880, 0.05, 'sine', 0.1);
  }

  swap(): void {
    this.noise(0.14, 2400, 1.2, 0.12, { sweep: 700 });
  }

  invalid(): void {
    this.tone(220, 0.16, 'square', 0.08, { slide: 150 });
  }

  pop(combo: number): void {
    const f = 520 * Math.pow(1.122, Math.min(combo - 1, 10));
    this.tone(f, 0.14, 'triangle', 0.22);
    this.tone(f * 2, 0.09, 'sine', 0.08, { delay: 0.02 });
  }

  land(): void {
    this.tone(150, 0.06, 'sine', 0.06);
  }

  /** A piece reaching its goal. */
  collect(): void {
    this.tone(1180, 0.07, 'sine', 0.07, { slide: 1560 });
  }

  special(): void {
    [660, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.14, { delay: i * 0.05 }));
  }

  line(): void {
    this.tone(1500, 0.3, 'sawtooth', 0.07, { slide: 180 });
    this.noise(0.3, 3000, 0.8, 0.1, { sweep: 500 });
  }

  bomb(): void {
    this.noise(0.6, 900, 0.6, 0.45, { type: 'lowpass', sweep: 70 });
    this.tone(110, 0.5, 'sine', 0.4, { slide: 35 });
  }

  golden(): void {
    this.tone(400, 0.7, 'sine', 0.18, { slide: 1800 });
    [1200, 1500, 1800, 2400].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.06, { delay: 0.15 + i * 0.07 }));
  }

  /** Referee whistle: two detuned tones with the trill of the pea. */
  whistle(blasts = 1, long = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    for (let i = 0; i < blasts; i++) {
      const t = ctx.currentTime + i * 0.32;
      const dur = long ? 0.95 : 0.2;
      for (const base of [2850, 2990]) {
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const gain = ctx.createGain();
        osc.frequency.value = base;
        lfo.frequency.value = 32;
        lfoGain.gain.value = 70;
        lfo.connect(lfoGain).connect(osc.frequency);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
        gain.gain.setValueAtTime(0.07, t + dur - 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain).connect(this.master!);
        osc.start(t);
        lfo.start(t);
        osc.stop(t + dur + 0.05);
        lfo.stop(t + dur + 0.05);
      }
      this.noise(dur, 3200, 2, 0.03, { delay: i * 0.32 });
    }
  }

  /** Crowd roar: layered filtered noise that swells and fades. */
  crowd(intensity = 1, dur = 2.2): void {
    this.noise(dur, 700, 0.5, 0.28 * intensity, { attack: 0.25 });
    this.noise(dur * 0.9, 1500, 0.7, 0.16 * intensity, { attack: 0.3 });
    this.noise(dur * 0.7, 300, 0.5, 0.18 * intensity, { attack: 0.2, type: 'lowpass' });
  }

  goal(): void {
    this.crowd(1.3, 2.6);
    this.tone(523, 0.18, 'square', 0.06);
    this.tone(784, 0.4, 'square', 0.06, { delay: 0.15 });
  }

  combo(level: number): void {
    const base = 440 * Math.pow(1.06, level);
    [1, 1.25, 1.5].forEach((m, i) => this.tone(base * m, 0.18, 'triangle', 0.12, { delay: i * 0.06 }));
    if (level >= 4) this.crowd(0.6, 1.2);
  }

  tick(): void {
    this.tone(1250, 0.035, 'square', 0.05);
  }

  star(i: number): void {
    this.tone(784 * [1, 1.26, 1.5][i % 3], 0.3, 'triangle', 0.22);
    this.tone(1568 * [1, 1.26, 1.5][i % 3], 0.2, 'sine', 0.08, { delay: 0.03 });
  }

  coin(): void {
    this.tone(1320, 0.07, 'square', 0.06);
    this.tone(1760, 0.18, 'square', 0.06, { delay: 0.07 });
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.2, { delay: i * 0.12 }));
    this.crowd(1.1, 3);
  }

  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.18, { delay: i * 0.18 }));
  }

  /** Ice cracking: a bright glassy tick with a little crunch. */
  crack(): void {
    this.noise(0.12, 5200, 3, 0.22, { type: 'highpass' });
    this.tone(2400, 0.08, 'triangle', 0.08, { slide: 1500 });
  }

  /** A stone taking a hit. */
  thud(): void {
    this.noise(0.18, 420, 1.2, 0.35, { type: 'lowpass', sweep: 160 });
    this.tone(110, 0.16, 'sine', 0.22, { slide: 60 });
  }

  /** The bus losing a defender, or driving off when `off` is set. */
  horn(off = false): void {
    this.tone(330, off ? 0.5 : 0.16, 'square', 0.07);
    this.tone(415, off ? 0.5 : 0.16, 'square', 0.06);
    if (off) this.tone(330, 0.3, 'square', 0.06, { delay: 0.55 });
  }

  booster(): void {
    this.tone(500, 0.3, 'sine', 0.16, { slide: 1500 });
  }
}

export const sfx = new Sfx();
