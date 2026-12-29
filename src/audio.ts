import type { PlayerSettings, SoundEvent } from './types';

type SfxKey =
  | 'answer'
  | 'tap_perfect'
  | 'tap_great'
  | 'tap_good'
  | 'tap_ex'
  | 'break'
  | 'break_tap'
  | 'slide'
  | 'slide_break'
  | 'touch'
  | 'touch_hanabi'
  | 'track_start'
  | 'all_perfect';

const SFX_KEYS: SfxKey[] = [
  'answer',
  'tap_perfect',
  'tap_great',
  'tap_good',
  'tap_ex',
  'break',
  'break_tap',
  'slide',
  'slide_break',
  'touch',
  'touch_hanabi',
  'track_start',
  'all_perfect',
];

/**
 * Low-latency WebAudio engine for MaiTouch DX:
 * - Plays imported MP3/OGG/WAV audio tracks with accurate seeking & playbackRate
 * - Generates clean procedural electronic BGM for built-in practice charts
 * - Plays official arcade hitsound samples (`./sfx/*.mp3`) with zero-latency WebAudio buffers
 *   and seamless procedural fallback while buffers decode
 */
export class MaiAudioEngine {
  private ctx: AudioContext | null = null;
  private trackBuffer: AudioBuffer | null = null;
  private trackSource: AudioBufferSourceNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxLoadStarted = false;

  private isPlaying = false;
  private playbackRate = 1.0;
  private startedCtxTime = 0;
  private startedSongTime = 0;
  private pausedSongTime = 0;

  // Procedural synth BGM state (for built-in charts with no MP3)
  private synthEnabled = false;
  private synthBpm = 120;
  private synthPreset = 0;
  private synthOffset = 0;
  private lastSynthStep = -1;

  private settings: Pick<
    PlayerSettings,
    'vol_bgm' | 'vol_answer' | 'vol_judge' | 'vol_slide'
  > = {
    vol_bgm: 0.75,
    vol_answer: 0.55,
    vol_judge: 0.85,
    vol_slide: 0.8,
  };

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.settings.vol_bgm;
      this.sfxGain.gain.value = 1.0;
      this.bgmGain.connect(this.ctx.destination);
      this.sfxGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.sfxLoadStarted) {
      this.sfxLoadStarted = true;
      void this.preloadSfxBuffers(this.ctx);
    }
    return this.ctx;
  }

  private async preloadSfxBuffers(ctx: AudioContext): Promise<void> {
    await Promise.all(
      SFX_KEYS.map(async (key) => {
        try {
          const resp = await fetch(`./sfx/${key}.mp3`);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.sfxBuffers.set(key, decoded);
        } catch {
          // Graceful fallback to WebAudio synth
        }
      })
    );
  }

  private playSample(key: SfxKey, t: number, gain: number): boolean {
    if (!this.ctx || !this.sfxGain) return false;
    const buf = this.sfxBuffers.get(key);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1.5, gain));
    src.connect(g).connect(this.sfxGain);
    src.start(t);
    return true;
  }

  public updateVolumes(s: PlayerSettings): void {
    this.settings = {
      vol_bgm: s.vol_bgm,
      vol_answer: s.vol_answer,
      vol_judge: s.vol_judge,
      vol_slide: s.vol_slide,
    };
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(s.vol_bgm, this.ctx.currentTime, 0.02);
    }
  }

  public async loadTrackBlob(blob: Blob | null): Promise<number> {
    this.stopSource();
    this.trackBuffer = null;
    this.synthEnabled = false;
    if (!blob) return 0;

    const ctx = this.ensureContext();
    const arr = await blob.arrayBuffer();
    this.trackBuffer = await ctx.decodeAudioData(arr.slice(0));
    return this.trackBuffer.duration;
  }

  public async loadTrackUrl(url: string): Promise<number> {
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Failed to fetch audio (${resp.status})`);
    }
    const blob = await resp.blob();
    return this.loadTrackBlob(blob);
  }

  public enableSynthBgm(bpm: number, preset: number, firstOffset: number): void {
    this.stopSource();
    this.trackBuffer = null;
    this.synthEnabled = true;
    this.synthBpm = Math.max(40, bpm || 120);
    this.synthPreset = preset;
    this.synthOffset = firstOffset;
    this.lastSynthStep = -1;
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.25, Math.min(2.0, rate));
    if (Math.abs(clamped - this.playbackRate) < 1e-4) return;
    const current = this.getCurrentTime();
    this.playbackRate = clamped;
    if (this.isPlaying) {
      this.play(current);
    }
  }

  public play(fromSongTime?: number): void {
    const ctx = this.ensureContext();
    const target = fromSongTime !== undefined ? Math.max(0, fromSongTime) : this.pausedSongTime;
    this.stopSource();

    this.startedSongTime = target;
    this.startedCtxTime = ctx.currentTime;
    this.pausedSongTime = target;
    this.isPlaying = true;
    this.lastSynthStep = Math.floor(((target - this.synthOffset) / (60 / this.synthBpm)) * 2) - 1;

    if (this.trackBuffer && this.bgmGain) {
      const src = ctx.createBufferSource();
      src.buffer = this.trackBuffer;
      src.playbackRate.value = this.playbackRate;
      src.connect(this.bgmGain);
      if (target < this.trackBuffer.duration) {
        src.start(0, target);
      }
      this.trackSource = src;
    }
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedSongTime = this.getCurrentTime();
    this.stopSource();
    this.isPlaying = false;
  }

  public seek(songTime: number): void {
    const t = Math.max(0, songTime);
    this.pausedSongTime = t;
    if (this.isPlaying) {
      this.play(t);
    }
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getTrackDuration(): number {
    return this.trackBuffer ? this.trackBuffer.duration : 0;
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.pausedSongTime;
    }
    const elapsed = (this.ctx.currentTime - this.startedCtxTime) * this.playbackRate;
    return Math.max(0, this.startedSongTime + elapsed);
  }

  private stopSource(): void {
    if (this.trackSource) {
      try {
        this.trackSource.stop();
        this.trackSource.disconnect();
      } catch {
        // already stopped
      }
      this.trackSource = null;
    }
  }

  /** Called every frame when playing a built-in synth chart */
  public tickSynthBgm(songTime: number): void {
    if (!this.synthEnabled || !this.isPlaying || !this.ctx || !this.bgmGain) return;
    if (this.settings.vol_bgm <= 0.005) return;
    const rel = songTime - this.synthOffset;
    if (rel < -0.02) return;

    const eighthDur = 60 / this.synthBpm / 2;
    const step = Math.floor(rel / eighthDur);
    if (step <= this.lastSynthStep) return;
    this.lastSynthStep = step;

    const now = this.ctx.currentTime;
    const barStep = ((step % 16) + 16) % 16;
    const chordIdx = Math.floor(((step % 64) + 64) / 16) % 4;

    // Kick on every beat (even eighth steps)
    if (barStep % 2 === 0) {
      this.synthKick(now, 0.34);
    }
    // Crisp hi-hat on offbeats
    if (barStep % 2 === 1) {
      this.synthHat(now, 0.08);
    }
    // Snare/clap on beats 2 & 4
    if (barStep === 2 || barStep === 6 || barStep === 10 || barStep === 14) {
      this.synthSnare(now, 0.14);
    }

    // Musical bass + arpeggio tailored per preset
    const progressions = [
      [220.0, 174.61, 196.0, 164.81], // Am - F - G - Em
      [261.63, 196.0, 220.0, 174.61], // C - G - Am - F
      [293.66, 220.0, 233.08, 261.63], // Dm - A - Bb - C
      [329.63, 246.94, 261.63, 293.66], // Em - B - C - D
    ];
    const root = progressions[this.synthPreset % progressions.length][chordIdx];
    const arpMult = [1, 1.5, 2, 1.5, 1.25, 2, 1.5, 2.5][barStep % 8];

    if (barStep % 2 === 0) {
      this.synthTone(now, root * 0.5, 'sawtooth', 0.12, 0.16, 520);
    }
    this.synthTone(now, root * arpMult, 'triangle', 0.075, 0.13, 2200);
  }

  public playSounds(events: SoundEvent[]): void {
    if (!events.length) return;
    const ctx = this.ensureContext();
    const now = ctx.currentTime;

    // Deduplicate identical sounds within the exact same frame
    const seen = new Set<SoundEvent>();
    for (const ev of events) {
      if (seen.has(ev)) continue;
      seen.add(ev);
      switch (ev) {
        case 'Answer':
          if (this.settings.vol_answer > 0.01) {
            if (!this.playSample('answer', now, this.settings.vol_answer * 0.72)) {
              this.playAnswer(now, this.settings.vol_answer * 0.25);
            }
          }
          break;
        case 'Tap':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('tap_perfect', now, this.settings.vol_judge * 0.85)) {
              this.playTap(now, this.settings.vol_judge * 0.32);
            }
          }
          break;
        case 'TapGreat':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('tap_great', now, this.settings.vol_judge * 0.82)) {
              this.playTap(now, this.settings.vol_judge * 0.28);
            }
          }
          break;
        case 'TapGood':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('tap_good', now, this.settings.vol_judge * 0.8)) {
              this.playTap(now, this.settings.vol_judge * 0.24);
            }
          }
          break;
        case 'Ex':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('tap_ex', now, this.settings.vol_judge * 0.9)) {
              this.playEx(now, this.settings.vol_judge * 0.34);
            }
          }
          break;
        case 'Break':
          if (this.settings.vol_judge > 0.01) {
            const p1 = this.playSample('break_tap', now, this.settings.vol_judge * 0.95);
            const p2 = this.playSample('break', now, this.settings.vol_judge * 0.95);
            if (!p1 && !p2) {
              this.playBreak(now, this.settings.vol_judge * 0.42);
            }
          }
          break;
        case 'Touch':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('touch', now, this.settings.vol_judge * 0.85)) {
              this.playTouch(now, this.settings.vol_judge * 0.28);
            }
          }
          break;
        case 'Slide':
          if (this.settings.vol_slide > 0.01) {
            if (!this.playSample('slide', now, this.settings.vol_slide * 0.82)) {
              this.playSlide(now, this.settings.vol_slide * 0.28);
            }
          }
          break;
        case 'SlideBreak':
          if (this.settings.vol_slide > 0.01) {
            const p1 = this.playSample('slide_break', now, this.settings.vol_slide * 0.92);
            if (!p1) {
              this.playSlide(now, this.settings.vol_slide * 0.32);
            }
          }
          break;
        case 'Firework':
          if (this.settings.vol_judge > 0.01) {
            if (!this.playSample('touch_hanabi', now, this.settings.vol_judge * 0.78)) {
              this.playFirework(now, this.settings.vol_judge * 0.24);
            }
          }
          break;
        case 'Miss':
          break;
      }
    }
  }

  private playAnswer(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, t);
    osc.frequency.exponentialRampToValueAtTime(900, t + 0.032);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  private playTap(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Crisp arcade slap/tambourine pop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.06);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);

    // High transient click
    const osc2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    osc2.type = 'square';
    osc2.frequency.setValueAtTime(2400, t);
    osc2.frequency.exponentialRampToValueAtTime(1100, t + 0.018);
    g2.gain.setValueAtTime(vol * 0.35, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    osc2.connect(g2).connect(this.sfxGain);
    osc2.start(t);
    osc2.stop(t + 0.025);
  }

  private playEx(t: number, vol: number): void {
    this.playTap(t, vol * 0.85);
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1318.5, t);
    osc.frequency.exponentialRampToValueAtTime(2637.0, t + 0.09);
    g.gain.setValueAtTime(vol * 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private playBreak(t: number, vol: number): void {
    this.playTap(t, vol);
    if (!this.ctx || !this.sfxGain) return;
    // Iconic resonant metallic Break chord!
    const freqs = [880, 1318.5, 1760, 2349.3];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(vol * 0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  private playTouch(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, t);
    osc.frequency.exponentialRampToValueAtTime(1568.0, t + 0.055);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.085);
  }

  private playSlide(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Filtered noise swoosh + rising shimmer
    const len = Math.floor(this.ctx.sampleRate * 0.16);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(3400, t + 0.14);
    filter.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol * 0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    noise.connect(filter).connect(g).connect(this.sfxGain);
    noise.start(t);
  }

  private playFirework(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.8);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(t);
  }

  private synthKick(t: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g).connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  private synthHat(t: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.035);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    src.connect(hp).connect(g).connect(this.bgmGain);
    src.start(t);
  }

  private synthSnare(t: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.09);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(bp).connect(g).connect(this.bgmGain);
    src.start(t);
  }

  private synthTone(
    t: number,
    freq: number,
    type: OscillatorType,
    vol: number,
    dur: number,
    cutoff: number
  ): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp).connect(g).connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  // -------------------------------------------------------------------------
  // Official maimai DX-inspired Arcade UI Sound Effects
  // -------------------------------------------------------------------------

  public playUiTick(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, t);
    osc.frequency.exponentialRampToValueAtTime(1680, t + 0.032);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  public playUiDiff(slot: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const baseFreqs: Record<number, number> = {
      2: 523.25, // C5
      3: 587.33, // D5
      4: 659.25, // E5
      5: 783.99, // G5
      6: 987.77, // B5
    };
    const f = baseFreqs[slot] ?? 698.46;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.07);
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  public playUiDecide(): void {
    const ctx = this.ensureContext();
    if (!this.sfxGain) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // Bright C-major sparkle arpeggio
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.035;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.16, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.24);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(st);
      osc.stop(st + 0.25);
    });
  }

  public playTrackStart(): void {
    const ctx = this.ensureContext();
    if (!this.sfxGain) return;
    if (this.playSample('track_start', ctx.currentTime, 0.78)) {
      return;
    }
    const t = ctx.currentTime;
    // Rising prism sweep + chime
    const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const st = t + i * 0.04;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.15, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.34);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(st);
      osc.stop(st + 0.36);
    });
  }

  public playResultFanfare(isHighRank: boolean, isAllPerfect = false): void {
    const ctx = this.ensureContext();
    if (!this.sfxGain) return;
    if (isAllPerfect && this.playSample('all_perfect', ctx.currentTime, 0.85)) {
      return;
    }
    const t = ctx.currentTime;
    const chord = isHighRank
      ? [523.25, 659.25, 783.99, 987.77, 1318.51, 1567.98]
      : [440.0, 554.37, 659.25, 880.0];
    chord.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.055;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.14, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.55);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(st);
      osc.stop(st + 0.58);
    });
  }
}
