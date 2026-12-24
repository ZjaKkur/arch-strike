// Sintetizador Web Audio API 100% procedural (sin archivos externos)
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.masterGain = null;
    this.masterVolume = 0.75;
    this.sfxVolume = 0.9;
    this.muted = false;
    this.lastDistantShotMs = 0;
  }

  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume * this.sfxVolume;
      this.masterGain.connect(this.ctx.destination);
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
    g.gain.linearRampToValueAtTime(Math.max(0.002, vol), now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  tone(freqStart, freqEnd, dur, vol = 0.2, wave = 'sine', startOffset = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.002, vol), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playShot(category = 'ar', suppressed = false, distant = false) {
    if (distant) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastDistantShotMs < 52) return;
      this.lastDistantShotMs = nowMs;
    }
    this.unlock();
    const volScale = distant ? 0.28 : suppressed ? 0.34 : 0.72;
    if (suppressed) {
      this.noiseBurst(0.075, 2200, 1.8, 0.32 * volScale, 'bandpass');
      this.tone(260, 75, 0.06, 0.22 * volScale, 'triangle');
      return;
    }
    switch (category) {
      case 'sniper':
        this.noiseBurst(0.28, 700, 0.7, 0.85 * volScale, 'lowpass');
        this.noiseBurst(0.18, 2200, 0.9, 0.45 * volScale, 'highpass');
        this.tone(180, 38, 0.22, 0.55 * volScale, 'sawtooth');
        break;
      case 'shotgun':
        this.noiseBurst(0.24, 950, 0.6, 0.9 * volScale, 'lowpass');
        this.tone(140, 42, 0.18, 0.52 * volScale, 'square');
        break;
      case 'smg':
        this.noiseBurst(0.065, 1900, 1.0, 0.48 * volScale, 'bandpass');
        this.tone(280, 90, 0.055, 0.26 * volScale, 'sawtooth');
        break;
      case 'lmg':
        this.noiseBurst(0.12, 1150, 0.8, 0.6 * volScale, 'lowpass');
        this.tone(175, 58, 0.09, 0.35 * volScale, 'sawtooth');
        break;
      case 'pistol':
        this.noiseBurst(0.08, 1700, 1.1, 0.45 * volScale, 'bandpass');
        this.tone(260, 82, 0.065, 0.28 * volScale, 'triangle');
        break;
      case 'dmr':
        this.noiseBurst(0.16, 1050, 0.8, 0.68 * volScale, 'lowpass');
        this.tone(195, 52, 0.12, 0.38 * volScale, 'sawtooth');
        break;
      default: // ar
        this.noiseBurst(0.10, 1450, 0.8, 0.55 * volScale, 'bandpass');
        this.tone(215, 65, 0.08, 0.3 * volScale, 'sawtooth');
        break;
    }
  }

  playMelee() {
    this.unlock();
    this.noiseBurst(0.12, 1800, 2.2, 0.26, 'bandpass');
  }

  playReload() {
    this.unlock();
    this.tone(420, 240, 0.06, 0.18, 'square', 0);
    this.noiseBurst(0.06, 2600, 2.0, 0.18, 'bandpass', 0.22);
    this.tone(580, 320, 0.07, 0.2, 'square', 0.48);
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
    this.noiseBurst(0.65, 420, 0.5, 0.95, 'lowpass');
    this.tone(92, 24, 0.5, 0.65, 'sine');
  }

  playMolotov() {
    this.unlock();
    this.noiseBurst(0.32, 3200, 1.4, 0.42, 'highpass');
    this.noiseBurst(0.8, 680, 0.7, 0.32, 'bandpass', 0.08);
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
