/**
 * Web Audio API による効果音（外部アセットなし・すべて合成）。
 * ブラウザの自動再生制限のため、最初のユーザー操作で unlock() を呼ぶこと。
 */

type Wave = OscillatorType;

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private lastFlipAt = 0;

  constructor(muted = false) {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.35;
  }

  /** ユーザー操作のハンドラ内で呼ぶ。 */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return null;
    return { ctx: this.ctx, out: this.master };
  }

  private tone(freq: number, duration: number, wave: Wave = 'sine', volume = 0.5, slideTo?: number, delay = 0): void {
    const r = this.ready();
    if (!r) return;
    const t0 = r.ctx.currentTime + delay;
    const osc = r.ctx.createOscillator();
    const gain = r.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(r.out);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noise(duration: number, filterFreq: number, volume = 0.6): void {
    const r = this.ready();
    if (!r) return;
    if (!this.noiseBuffer) {
      const len = Math.floor(r.ctx.sampleRate * 1.0);
      this.noiseBuffer = r.ctx.createBuffer(1, len, r.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    const t0 = r.ctx.currentTime;
    const src = r.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = r.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(80, t0 + duration);
    const gain = r.ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(gain).connect(r.out);
    src.start(t0);
    src.stop(t0 + duration);
  }

  // ---- 効果音 -------------------------------------------------------------

  place(): void {
    this.tone(220, 0.09, 'triangle', 0.6, 140);
  }

  /** 連鎖反転。combo が増えるごとに半音ずつ上昇（2 オクターブで頭打ち）。 */
  flip(combo: number): void {
    const now = performance.now();
    if (now - this.lastFlipAt < 25) return; // 大連鎖で音が団子にならないよう間引き
    this.lastFlipAt = now;
    const semitone = Math.min(combo - 1, 24);
    this.tone(523.25 * Math.pow(2, semitone / 12), 0.12, 'square', 0.18);
  }

  crack(): void {
    this.tone(1400, 0.05, 'sawtooth', 0.15, 600);
    this.noise(0.08, 4000, 0.25);
  }

  explode(): void {
    this.noise(0.45, 1800, 0.8);
    this.tone(110, 0.35, 'sine', 0.6, 40);
  }

  tactics(): void {
    this.tone(330, 0.25, 'sawtooth', 0.2, 990);
  }

  /** 強化: 金属的な上昇音。 */
  fortify(): void {
    this.tone(523.25, 0.12, 'square', 0.15);
    this.tone(783.99, 0.2, 'triangle', 0.3, undefined, 0.08);
  }

  /** 解除: 力の抜ける下降音。 */
  defuse(): void {
    this.tone(880, 0.3, 'sine', 0.3, 220);
  }

  /** 手札交換: カードをめくる軽い連続音。 */
  redraw(): void {
    [0, 0.06, 0.12].forEach((d) => this.tone(1000 + d * 2000, 0.05, 'triangle', 0.2, undefined, d));
  }

  select(): void {
    this.tone(660, 0.05, 'sine', 0.2);
  }

  error(): void {
    this.tone(160, 0.15, 'square', 0.15);
  }

  pass(): void {
    this.tone(440, 0.12, 'triangle', 0.3, 330);
    this.tone(330, 0.16, 'triangle', 0.3, 220, 0.12);
  }

  gameOver(win: boolean): void {
    const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63];
    notes.forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.35, undefined, i * 0.15));
  }
}
