import { STORAGE_KEYS } from './config';

/**
 * Zero-dependency Web Audio synthesizer for crisp cartoon SFX + light campus groove.
 * Unlocks automatically on the first user gesture (required by iOS / WeChat / Chrome).
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private comboCount = 0;
  private lastChipTime = 0;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmPlaying = false;

  constructor() {
    this.muted = localStorage.getItem(STORAGE_KEYS.muted) === '1';
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem(STORAGE_KEYS.muted, this.muted ? '1' : '0');
    if (this.muted) {
      this.stopBgmLoop();
    } else if (this.bgmPlaying) {
      this.ensureContext();
      this.startBgmLoop();
    }
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public startBgm(): void {
    this.bgmPlaying = true;
    if (!this.muted) {
      this.ensureContext();
      this.startBgmLoop();
    }
  }

  public stopBgm(): void {
    this.bgmPlaying = false;
    this.stopBgmLoop();
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) return;
    // Bright cheerful 132 BPM pentatonic campus marimba loop
    const melody = [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33];
    const bass = [261.63, 0, 196.0, 0, 220.0, 0, 196.0, 0];

    this.bgmTimer = window.setInterval(() => {
      if (this.muted || !this.bgmPlaying) return;
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') return;

      const idx = this.bgmStep % melody.length;
      const now = ctx.currentTime;

      // Soft marimba pluck
      this.playTone(melody[idx], 'triangle', 0.11, 0.032, now);
      if (bass[idx] > 0) {
        this.playTone(bass[idx], 'sine', 0.16, 0.038, now);
      }

      this.bgmStep++;
    }, 225);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private playTone(
    freq: number,
    type: OscillatorType,
    duration: number,
    volume: number,
    startTime?: number,
    endFreq?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = startTime ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playLaneSwitch(): void {
    this.playTone(320, 'sine', 0.09, 0.09, undefined, 510);
  }

  public playJump(): void {
    this.playTone(280, 'triangle', 0.19, 0.14, undefined, 680);
  }

  public playRoll(): void {
    this.playTone(390, 'sawtooth', 0.13, 0.06, undefined, 160);
  }

  public playChip(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastChipTime < 650) {
      this.comboCount = Math.min(this.comboCount + 1, 8);
    } else {
      this.comboCount = 0;
    }
    this.lastChipTime = nowMs;

    const semitoneFactor = Math.pow(2, this.comboCount / 12);
    const base = 740 * semitoneFactor;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(base, 'sine', 0.09, 0.11, t);
    this.playTone(base * 1.25, 'triangle', 0.13, 0.09, t + 0.045);
  }

  public playPowerup(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, 'triangle', 0.14, 0.12, t + i * 0.055);
    });
  }

  public playShieldBreak(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(620, 'sawtooth', 0.22, 0.13, t, 180);
    this.playTone(940, 'triangle', 0.18, 0.1, t + 0.03, 310);
  }

  public playMilestone(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(587.33, 'triangle', 0.12, 0.11, t);
    this.playTone(880, 'triangle', 0.2, 0.12, t + 0.09);
  }

  public playCrash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(210, 'sawtooth', 0.28, 0.16, t, 65);
    this.playTone(150, 'square', 0.34, 0.12, t + 0.05, 50);
  }
}
