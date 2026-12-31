// Sintetizador Web Audio API 100% procedural (sin archivos externos)
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.masterGain = null;
    this.compressor = null;
    this.masterVolume = 0.75;
    this.sfxVolume = 0.9;
    this.muted = false;
    this.lastDistantShotMs = 0;
    this.lastShellBounceMs = 0;
  }

  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume * this.sfxVolume;
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4.5;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.14;
        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
      } else {
        this.masterGain.connect(this.ctx.destination);
      }
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolumes({ master, sfx, muted }) {
    if (typeof master === 'number') this.masterVolume = master;
    if (typeof sfx === 'number') this.sfxVolume = sfx;
    if (typeof muted === 'boolean') this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume * this.sfxVolume, this.ctx.currentTime, 0.02);
    }
  }

  createNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  noiseBurst(dur, filterFreq, q = 1.0, vol = 0.3, type = 'bandpass', startOffset = 0) {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + startOffset;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(filterFreq, now);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.002, vol), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.025);
  }

  tone(freqStart, freqEnd, dur, vol = 0.2, wave = 'sine', startOffset = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) osc.frequency.exponentialRampToValueAtTime(Math.max(18, freqEnd), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.002, vol), now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.025);
  }

  playShot(category = 'ar', suppressed = false, distant = false) {
    if (distant) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastDistantShotMs < 52) return;
      this.lastDistantShotMs = nowMs;
    }
    this.unlock();
    const pitchJit = 0.96 + Math.random() * 0.08;
    const volScale = distant ? 0.28 : suppressed ? 0.36 : 0.72;
    if (suppressed) {
      // Silenced puff: mechanical bolt click + dampened gas hiss + short low thump
      this.tone(240 * pitchJit, 72, 0.055, 0.24 * volScale, 'triangle');
      this.noiseBurst(0.072, 2350 * pitchJit, 1.9, 0.34 * volScale, 'bandpass');
      this.noiseBurst(0.032, 4200 * pitchJit, 2.8, 0.14 * volScale, 'highpass', 0.012);
      return;
    }
    switch (category) {
      case 'sniper':
        // Layer 1: deep chest punch | Layer 2: supersonic crack | Layer 3: outdoor echo tail
        this.tone(155 * pitchJit, 34, 0.24, 0.62 * volScale, 'sine');
        this.tone(210 * pitchJit, 52, 0.16, 0.36 * volScale, 'sawtooth');
        this.noiseBurst(0.11, 2400 * pitchJit, 0.9, 0.72 * volScale, 'highpass');
        this.noiseBurst(0.32, 680 * pitchJit, 0.65, 0.85 * volScale, 'lowpass');
        this.noiseBurst(0.36, 920 * pitchJit, 1.1, 0.26 * volScale, 'bandpass', 0.09);
        break;
      case 'shotgun':
        this.tone(128 * pitchJit, 32, 0.22, 0.64 * volScale, 'sine');
        this.tone(168 * pitchJit, 48, 0.14, 0.40 * volScale, 'square');
        this.noiseBurst(0.26, 920 * pitchJit, 0.6, 0.92 * volScale, 'lowpass');
        this.noiseBurst(0.10, 2600 * pitchJit, 1.0, 0.46 * volScale, 'highpass');
        this.noiseBurst(0.22, 740 * pitchJit, 1.0, 0.24 * volScale, 'bandpass', 0.07);
        break;
      case 'smg':
        this.tone(275 * pitchJit, 82, 0.052, 0.30 * volScale, 'triangle');
        this.noiseBurst(0.055, 2050 * pitchJit, 1.15, 0.52 * volScale, 'bandpass');
        this.noiseBurst(0.036, 3600 * pitchJit, 1.6, 0.22 * volScale, 'highpass');
        break;
      case 'lmg':
        this.tone(162 * pitchJit, 46, 0.11, 0.44 * volScale, 'sawtooth');
        this.noiseBurst(0.13, 1120 * pitchJit, 0.75, 0.66 * volScale, 'lowpass');
        this.noiseBurst(0.07, 2500 * pitchJit, 1.1, 0.32 * volScale, 'highpass');
        this.noiseBurst(0.16, 860 * pitchJit, 1.1, 0.18 * volScale, 'bandpass', 0.045);
        break;
      case 'pistol':
        this.tone(245 * pitchJit, 74, 0.068, 0.32 * volScale, 'triangle');
        this.noiseBurst(0.075, 1780 * pitchJit, 1.05, 0.48 * volScale, 'bandpass');
        this.noiseBurst(0.04, 3400 * pitchJit, 1.4, 0.24 * volScale, 'highpass');
        break;
      case 'dmr':
        this.tone(185 * pitchJit, 46, 0.14, 0.46 * volScale, 'sawtooth');
        this.noiseBurst(0.17, 1040 * pitchJit, 0.78, 0.70 * volScale, 'lowpass');
        this.noiseBurst(0.085, 2700 * pitchJit, 0.95, 0.38 * volScale, 'highpass');
        this.noiseBurst(0.22, 820 * pitchJit, 1.0, 0.20 * volScale, 'bandpass', 0.055);
        break;
      default: // ar
        this.tone(198 * pitchJit, 56, 0.085, 0.36 * volScale, 'sawtooth');
        this.noiseBurst(0.095, 1520 * pitchJit, 0.85, 0.58 * volScale, 'bandpass');
        this.noiseBurst(0.048, 3100 * pitchJit, 1.2, 0.28 * volScale, 'highpass');
        this.noiseBurst(0.14, 900 * pitchJit, 1.1, 0.16 * volScale, 'bandpass', 0.04);
        break;
    }
  }

  playMelee() {
    this.unlock();
    this.noiseBurst(0.12, 1850, 2.2, 0.28, 'bandpass');
    this.tone(360, 140, 0.08, 0.12, 'triangle', 0.01);
  }

  playReload() {
    this.unlock();
    // Mag release click -> mag pull/out -> fresh mag slam -> bolt rack metallic snap
    this.tone(520, 280, 0.042, 0.18, 'square', 0);
    this.noiseBurst(0.055, 2900, 2.4, 0.16, 'bandpass', 0.025);
    this.noiseBurst(0.075, 1400, 1.8, 0.22, 'bandpass', 0.22);
    this.tone(240, 150, 0.05, 0.20, 'triangle', 0.24);
    this.tone(680, 390, 0.048, 0.22, 'square', 0.46);
    this.noiseBurst(0.06, 3600, 2.6, 0.22, 'highpass', 0.50);
  }

  playShellBounce(isPistol = false) {
    if (!this.ctx || this.muted) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastShellBounceMs < 65) return;
    this.lastShellBounceMs = nowMs;
    const base = isPistol ? 3900 : 3200;
    const jit = 0.90 + Math.random() * 0.22;
    this.tone(base * jit, base * jit * 0.86, 0.032, 0.048, 'triangle');
    this.noiseBurst(0.02, 5200 * jit, 4.0, 0.028, 'highpass');
  }

  playFireSelector() {
    this.unlock();
    this.tone(920, 560, 0.026, 0.16, 'square', 0);
    this.noiseBurst(0.025, 3800, 3.2, 0.16, 'bandpass', 0.008);
  }

  playEmpty() {
    this.unlock();
    this.tone(900, 400, 0.03, 0.14, 'square');
  }

  playHitmarker(headshot = false, kill = false) {
    this.unlock();
    if (headshot) {
      this.tone(1480, 1980, 0.09, 0.3, 'triangle');
      this.tone(2200, 1650, 0.07, 0.16, 'sine', 0.02);
    } else {
      this.noiseBurst(0.04, 3400, 2.6, 0.28, 'bandpass');
    }
    if (kill) {
      this.tone(620, 940, 0.11, 0.24, 'triangle', 0.04);
    }
  }

  playDamageTaken() {
    this.unlock();
    this.tone(120, 48, 0.12, 0.32, 'sawtooth');
  }

  playExplosion() {
    this.unlock();
    // Deep sub-bass boom + concussive blast + debris rumble
    this.tone(78, 22, 0.62, 0.82, 'sine');
    this.tone(118, 28, 0.38, 0.44, 'triangle');
    this.noiseBurst(0.75, 380, 0.5, 0.96, 'lowpass');
    this.noiseBurst(0.28, 1650, 0.8, 0.48, 'bandpass');
    this.noiseBurst(0.55, 560, 0.9, 0.28, 'lowpass', 0.18);
  }

  playMolotov() {
    this.unlock();
    // Glass bottle shatter -> ignition whoosh -> sustained crackle bed
    this.tone(4200, 1900, 0.055, 0.24, 'triangle', 0);
    this.tone(5400, 2600, 0.045, 0.18, 'sine', 0.018);
    this.noiseBurst(0.18, 4200, 1.8, 0.46, 'highpass', 0);
    this.noiseBurst(0.42, 740, 0.7, 0.42, 'lowpass', 0.04);
    this.noiseBurst(0.95, 1150, 1.3, 0.24, 'bandpass', 0.12);
    this.noiseBurst(0.70, 2600, 2.2, 0.14, 'highpass', 0.24);
  }

  playFlashbang() {
    this.unlock();
    this.noiseBurst(0.22, 2800, 0.8, 0.65, 'bandpass');
    this.tone(3600, 3200, 1.6, 0.22, 'sine', 0.05);
  }

  playStim() {
    this.unlock();
    this.tone(420, 980, 0.22, 0.24, 'triangle');
    this.tone(640, 1280, 0.18, 0.18, 'sine', 0.08);
  }

  playStep(slide = false) {
    if (!this.ctx || this.muted) return;
    if (slide) {
      this.noiseBurst(0.22, 850, 0.9, 0.2, 'bandpass');
    } else {
      this.noiseBurst(0.05, 420, 1.2, 0.09, 'lowpass');
    }
  }

  playPickup() {
    this.unlock();
    this.tone(660, 1080, 0.12, 0.2, 'triangle');
  }

  playRoundStart() {
    this.unlock();
    this.tone(110, 68, 0.9, 0.32, 'sawtooth', 0);
    this.tone(165, 92, 0.85, 0.26, 'sawtooth', 0.18);
  }

  playUav() {
    this.unlock();
    this.tone(880, 1320, 0.14, 0.2, 'sine', 0);
    this.tone(1320, 1760, 0.18, 0.16, 'sine', 0.12);
  }

  playUiClick() {
    this.unlock();
    this.tone(720, 520, 0.035, 0.1, 'triangle');
  }
}

export const audio = new AudioEngine();
