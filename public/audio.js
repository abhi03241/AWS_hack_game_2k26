/**
 * Colour Strike - WebAudio Sound Effects
 * Generates all sounds programmatically, no external files needed
 */

const AudioEngine = (() => {
  let ctx = null;
  let unlocked = false;
  const gainNode = {};
  const masterGain = 0.3;

  // Initialize audio context
  function init() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    gainNode.master = ctx.createGain();
    gainNode.master.gain.value = masterGain;
    gainNode.master.connect(ctx.destination);
    gainNode.sfx = ctx.createGain();
    gainNode.sfx.gain.value = 0.5;
    gainNode.sfx.connect(gainNode.master);
    return ctx;
  }

  // Unlock audio on user interaction
  function unlock() {
    if (unlocked) return Promise.resolve();
    return init().resume().then(() => { unlocked = true; });
  }

  // Create a basic oscillator envelope
  function playTone(freq, duration, type = 'sine', options = {}) {
    if (!ctx) init();
    const { gain = 0.3, attack = 0.01, decay = 0.1, sustain = 0.3, release = 0.1, detune = 0, filter = null } = options;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    osc.connect(env);
    env.connect(gainNode.sfx);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.linearRampToValueAtTime(gain * sustain, now + attack + decay);
    env.gain.linearRampToValueAtTime(0, now + attack + decay + release);
    if (filter) {
      const filt = ctx.createBiquadFilter();
      filt.type = filter.type;
      filt.frequency.value = filter.freq;
      filt.Q.value = filter.Q || 1;
      osc.disconnect();
      osc.connect(filt);
      filt.connect(env);
    }
    osc.start(now);
    osc.stop(now + attack + decay + release + 0.05);
  }

  // Noise burst for impact/explosion
  function playNoise(duration, options = {}) {
    if (!ctx) init();
    const { gain = 0.2, attack = 0.005, decay = 0.1, filterFreq = 2000, filterType = 'lowpass' } = options;
    const now = ctx.currentTime;
    const bufferSize = ctx.sampleRate * duration;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.value = filterFreq;
    src.connect(filt);
    filt.connect(env);
    env.connect(gainNode.sfx);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  // ============ SOUND EFFECTS ============

  // Laser shoot sound
  function playShoot() {
    const now = ctx.currentTime;
    // Main laser tone - descending pitch
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(3000, now);
    filt.frequency.exponentialRampToValueAtTime(500, now + 0.15);
    osc1.type = 'square';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(800, now);
    osc1.frequency.exponentialRampToValueAtTime(200, now + 0.12);
    osc2.frequency.setValueAtTime(600, now);
    osc2.frequency.exponentialRampToValueAtTime(150, now + 0.12);
    osc1.detune.value = 10;
    osc2.detune.value = -10;
    osc1.connect(filt);
    osc2.connect(filt);
    filt.connect(env);
    env.connect(gainNode.sfx);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(0.25, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.16);
    osc2.stop(now + 0.16);
    // Add noise layer
    playNoise(0.08, { gain: 0.1, filterFreq: 4000, filterType: 'highpass' });
  }

  // Hit confirmation (hit enemy)
  function playHit() {
    playTone(880, 0.08, 'square', { gain: 0.3, attack: 0.001, decay: 0.02, sustain: 0.5, release: 0.05 });
    setTimeout(() => playTone(1320, 0.06, 'square', { gain: 0.25, attack: 0.001, decay: 0.01, release: 0.04 }), 40);
    setTimeout(() => playTone(1760, 0.05, 'sine', { gain: 0.2, attack: 0.001, release: 0.03 }), 80);
  }

  // Hit blocked (shield)
  function playShieldBlock() {
    playTone(400, 0.15, 'triangle', { gain: 0.3, attack: 0.01, decay: 0.05, sustain: 0.4, release: 0.1 });
    setTimeout(() => playTone(300, 0.1, 'sine', { gain: 0.2, attack: 0.01, release: 0.05 }), 50);
    playNoise(0.1, { gain: 0.15, filterFreq: 800, filterType: 'lowpass' });
  }

  // Player death
  function playDeath() {
    // Descending death chord
    const notes = [440, 330, 247, 165];
    notes.forEach((freq, i) => {
      setTimeout(() => {
        playTone(freq, 0.4, 'sawtooth', { gain: 0.25, attack: 0.02, decay: 0.1, sustain: 0.2, release: 0.3 });
        playNoise(0.3, { gain: 0.1, filterFreq: 600 - i * 100, filterType: 'lowpass' });
      }, i * 100);
    });
    // Low rumble
    setTimeout(() => playTone(60, 0.8, 'sine', { gain: 0.15, attack: 0.1, release: 0.5 }), 200);
  }

  // Power-up collected
  function playPowerUp(type) {
    if (type === 'DOUBLE') {
      // Rising major chord
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => playTone(f, 0.2, 'sine', { gain: 0.2, attack: 0.01, release: 0.15 }), i * 60));
    } else if (type === 'SHIELD') {
      // Shield - steady chord
      [440, 554, 659].forEach(f => playTone(f, 0.5, 'triangle', { gain: 0.15, attack: 0.05, decay: 0.1, sustain: 0.5, release: 0.2 }));
    } else if (type === 'MEDKIT') {
      [392, 523, 659, 784].forEach((f, i) => setTimeout(() => playTone(f, 0.16, 'sine', { gain: 0.18, attack: 0.01, release: 0.12 }), i * 55));
    } else {
      [330, 494, 740, 988].forEach((f, i) => setTimeout(() => playTone(f, 0.12, 'square', { gain: 0.14, attack: 0.002, release: 0.1 }), i * 45));
    }
    playNoise(0.2, { gain: 0.1, filterFreq: 3000, filterType: 'highpass' });
  }

  function playKillStreak() {
    [660, 880, 1175].forEach((f, i) => setTimeout(() => playTone(f, 0.14, 'triangle', { gain: 0.22, attack: 0.005, release: 0.1 }), i * 65));
  }

  // Power-up expired
  function playPowerUpExpired() {
    playTone(300, 0.2, 'sine', { gain: 0.2, attack: 0.02, release: 0.15 });
    setTimeout(() => playTone(200, 0.2, 'sine', { gain: 0.15, attack: 0.02, release: 0.15 }), 80);
  }

  // Reload start
  function playReloadStart() {
    playTone(200, 0.1, 'square', { gain: 0.2, attack: 0.01, release: 0.05 });
    playNoise(0.15, { gain: 0.15, filterFreq: 500, filterType: 'lowpass' });
  }

  // Reload complete
  function playReloadComplete() {
    playTone(600, 0.08, 'sine', { gain: 0.25, attack: 0.005, release: 0.05 });
    setTimeout(() => playTone(800, 0.08, 'sine', { gain: 0.2, attack: 0.005, release: 0.05 }), 60);
    setTimeout(() => playTone(1000, 0.1, 'sine', { gain: 0.2, attack: 0.005, release: 0.08 }), 120);
  }

  // Empty magazine click
  function playEmptyMag() {
    playTone(150, 0.05, 'square', { gain: 0.3, attack: 0.001, release: 0.03 });
    setTimeout(() => playTone(120, 0.05, 'square', { gain: 0.25, attack: 0.001, release: 0.03 }), 60);
  }

  // Game start
  function playGameStart() {
    [262, 330, 392, 523].forEach((f, i) => setTimeout(() => playTone(f, 0.15, 'sine', { gain: 0.2, attack: 0.01, release: 0.1 }), i * 80));
    setTimeout(() => playTone(659, 0.3, 'triangle', { gain: 0.25, attack: 0.02, release: 0.2 }), 400);
  }

  // Game win
  function playVictory() {
    const melody = [
      { f: 523, d: 0.15 }, { f: 659, d: 0.15 }, { f: 784, d: 0.15 },
      { f: 1047, d: 0.3 }, { f: 784, d: 0.15 }, { f: 1047, d: 0.5 }
    ];
    let t = 0;
    melody.forEach(n => {
      setTimeout(() => playTone(n.f, n.d, 'triangle', { gain: 0.25, attack: 0.01, release: n.d * 0.5 }), t);
      t += n.d * 1000 * 0.8;
    });
  }

  // Game lose
  function playDefeat() {
    [330, 294, 262, 220].forEach((f, i) => setTimeout(() => playTone(f, 0.3, 'sawtooth', { gain: 0.2, attack: 0.02, release: 0.2 }), i * 200));
  }

  // UI click
  function playClick() {
    playTone(1000, 0.04, 'sine', { gain: 0.15, attack: 0.001, release: 0.03 });
  }

  // Public API
  return {
    init,
    unlock,
    playShoot,
    playHit,
    playShieldBlock,
    playDeath,
    playPowerUp,
    playKillStreak,
    playPowerUpExpired,
    playReloadStart,
    playReloadComplete,
    playEmptyMag,
    playGameStart,
    playVictory,
    playDefeat,
    playClick,
    get unlocked() { return unlocked; },
    setMasterVolume: (v) => { if (gainNode.master) gainNode.master.gain.value = Math.max(0, Math.min(1, v)); }
  };
})();

// Auto-unlock on first touch
document.addEventListener('pointerdown', () => AudioEngine.unlock(), { once: true });
document.addEventListener('keydown', () => AudioEngine.unlock(), { once: true });
