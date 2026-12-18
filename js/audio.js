(function () {
  'use strict';

  // Lightweight zero-asset procedural WAV synthesizer + WeChat Mini Game Audio & Haptics manager
  const SAMPLE_RATE = 11025;
  const cachedPaths = {};
  const lastPlayed = {};
  const sfxPools = {};
  const sfxCursor = {};
  let bgmCtx = null;
  let initialized = false;
  let suspendedBySystem = false;

  function buildWavBuffer(notes) {
    const totalSamples = Math.max(1, Math.floor(notes.reduce((s, n) => s + n.dur, 0) * SAMPLE_RATE));
    const dataBytes = totalSamples * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buf);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 0;
    for (const n of notes) {
      const len = Math.floor(n.dur * SAMPLE_RATE);
      const f0 = n.freq || 0;
      const f1 = n.freqEnd !== undefined ? n.freqEnd : f0;
      const vol = n.vol !== undefined ? n.vol : 0.28;
      const wave = n.wave || 'tri';
      for (let i = 0; i < len && offset < totalSamples; i++, offset++) {
        const t = i / SAMPLE_RATE;
        const p = i / Math.max(1, len);
        const freq = f0 + (f1 - f0) * p;
        const env = (p < 0.08 ? p / 0.08 : 1) * Math.pow(1 - p, 1.35);
        let sample = 0;
        if (freq > 0) {
          const phase = (t * freq) % 1;
          if (wave === 'sq') sample = phase < 0.5 ? 0.65 : -0.65;
          else if (wave === 'noise') sample = (Math.random() * 2 - 1) * 0.5;
          else if (wave === 'sine') sample = Math.sin(2 * Math.PI * t * freq);
          else sample = 4 * Math.abs(phase - 0.5) - 1; // warm triangle wave
        }
        const pcm = Math.max(-1, Math.min(1, sample * env * vol));
        view.setInt16(44 + offset * 2, Math.round(pcm * 32767), true);
      }
    }
    return buf;
  }

  const SFX_RECIPES = {
    deploy: [
      { freq: 440, dur: 0.055, vol: 0.25, wave: 'tri' },
      { freq: 660, dur: 0.08, vol: 0.28, wave: 'tri' }
    ],
    shoot: [
      { freq: 720, freqEnd: 340, dur: 0.055, vol: 0.16, wave: 'tri' }
    ],
    hit: [
      { freq: 880, freqEnd: 1120, dur: 0.055, vol: 0.2, wave: 'sine' }
    ],
    // 8 阶五声音阶连击递增音效：随连击攀升音高，营造清脆上扬的连射爽感
    hit0: [{ freq: 587.3, freqEnd: 740.0, dur: 0.052, vol: 0.19, wave: 'tri' }],
    hit1: [{ freq: 659.3, freqEnd: 830.6, dur: 0.052, vol: 0.2, wave: 'tri' }],
    hit2: [{ freq: 740.0, freqEnd: 932.3, dur: 0.052, vol: 0.21, wave: 'tri' }],
    hit3: [{ freq: 880.0, freqEnd: 1108.7, dur: 0.052, vol: 0.22, wave: 'tri' }],
    hit4: [{ freq: 987.8, freqEnd: 1244.5, dur: 0.052, vol: 0.23, wave: 'tri' }],
    hit5: [{ freq: 1174.7, freqEnd: 1480.0, dur: 0.054, vol: 0.24, wave: 'sine' }],
    hit6: [{ freq: 1318.5, freqEnd: 1661.2, dur: 0.054, vol: 0.25, wave: 'sine' }],
    hit7: [
      { freq: 1480.0, freqEnd: 1864.7, dur: 0.05, vol: 0.25, wave: 'sine' },
      { freq: 1760.0, dur: 0.032, vol: 0.16, wave: 'tri' }
    ],
    comboUp: [
      { freq: 587.3, dur: 0.055, vol: 0.24, wave: 'tri' },
      { freq: 740.0, dur: 0.06, vol: 0.26, wave: 'tri' },
      { freq: 880.0, freqEnd: 1174.7, dur: 0.11, vol: 0.28, wave: 'sine' }
    ],
    comboFever: [
      { freq: 659.3, dur: 0.05, vol: 0.25, wave: 'tri' },
      { freq: 830.6, dur: 0.055, vol: 0.27, wave: 'tri' },
      { freq: 987.8, dur: 0.06, vol: 0.28, wave: 'tri' },
      { freq: 1318.5, freqEnd: 1661.2, dur: 0.14, vol: 0.3, wave: 'sine' }
    ],
    comboDrop: [
      { freq: 523.2, freqEnd: 392.0, dur: 0.09, vol: 0.18, wave: 'tri' },
      { freq: 349.2, freqEnd: 293.7, dur: 0.11, vol: 0.16, wave: 'sine' }
    ],
    armorBreak: [
      { freq: 320, freqEnd: 190, dur: 0.07, vol: 0.3, wave: 'sq' },
      { freq: 587, dur: 0.08, vol: 0.28, wave: 'tri' },
      { freq: 880, dur: 0.12, vol: 0.3, wave: 'tri' }
    ],
    rotate: [
      { freq: 360, freqEnd: 540, dur: 0.09, vol: 0.24, wave: 'sine' }
    ],
    flip: [
      { freq: 480, freqEnd: 260, dur: 0.06, vol: 0.14, wave: 'noise' },
      { freq: 520, dur: 0.04, vol: 0.12, wave: 'sine' }
    ],
    win: [
      { freq: 523.25, dur: 0.1, vol: 0.28, wave: 'tri' },
      { freq: 659.25, dur: 0.1, vol: 0.28, wave: 'tri' },
      { freq: 783.99, dur: 0.1, vol: 0.3, wave: 'tri' },
      { freq: 1046.5, dur: 0.28, vol: 0.32, wave: 'tri' }
    ],
    lose: [
      { freq: 392, dur: 0.14, vol: 0.25, wave: 'tri' },
      { freq: 311, dur: 0.22, vol: 0.24, wave: 'tri' }
    ],
    // Gentle fairy-tale music-box loop (16 notes, ~4.8s seamless loop)
    bgm: [
      { freq: 523.25, dur: 0.3, vol: 0.11, wave: 'sine' },
      { freq: 659.25, dur: 0.3, vol: 0.11, wave: 'sine' },
      { freq: 783.99, dur: 0.3, vol: 0.12, wave: 'sine' },
      { freq: 659.25, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 880.0, dur: 0.3, vol: 0.12, wave: 'sine' },
      { freq: 783.99, dur: 0.3, vol: 0.11, wave: 'sine' },
      { freq: 659.25, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 587.33, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 523.25, dur: 0.3, vol: 0.11, wave: 'sine' },
      { freq: 587.33, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 659.25, dur: 0.3, vol: 0.11, wave: 'sine' },
      { freq: 783.99, dur: 0.3, vol: 0.12, wave: 'sine' },
      { freq: 659.25, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 587.33, dur: 0.3, vol: 0.1, wave: 'sine' },
      { freq: 523.25, dur: 0.6, vol: 0.11, wave: 'sine' }
    ]
  };

  function ensureSoundFile(name) {
    if (cachedPaths[name]) return cachedPaths[name];
    if (typeof wx === 'undefined' || !wx.getFileSystemManager || !wx.env || !wx.env.USER_DATA_PATH) return null;
    try {
      const fs = wx.getFileSystemManager();
      const filePath = `${wx.env.USER_DATA_PATH}/sp_sfx_${name}_v1.wav`;
      try {
        fs.accessSync(filePath);
      } catch (_) {
        fs.writeFileSync(filePath, buildWavBuffer(SFX_RECIPES[name]));
      }
      cachedPaths[name] = filePath;
      return filePath;
    } catch (_) {
      return null;
    }
  }

  function acquireSfxInstance(name, src, volume) {
    const poolSize = (name === 'hit' || name === 'shoot') ? 4 : 2;
    let pool = sfxPools[name];
    if (!pool) {
      pool = [];
      sfxPools[name] = pool;
      sfxCursor[name] = 0;
    }
    if (pool.length < poolSize) {
      const audio = wx.createInnerAudioContext();
      audio.src = src;
      audio.volume = volume;
      audio.onError?.(() => {});
      pool.push(audio);
      return audio;
    }
    const idx = sfxCursor[name] % pool.length;
    sfxCursor[name] = (idx + 1) % pool.length;
    const audio = pool[idx];
    audio.volume = volume;
    try {
      audio.stop?.();
      audio.seek?.(0);
    } catch (_) {}
    return audio;
  }

  function playSfx(name, settings) {
    if (!settings || !settings.sfx || !SFX_RECIPES[name]) return;
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) return;
    const now = Date.now();
    const isHit = name === 'hit' || name.startsWith('hit');
    const throttleKey = isHit ? 'hit' : name;
    const minGap = isHit ? 50 : (name === 'shoot' ? 65 : 40);
    if (lastPlayed[throttleKey] && now - lastPlayed[throttleKey] < minGap) return;
    lastPlayed[throttleKey] = now;
    try {
      const src = ensureSoundFile(name);
      if (!src) return;
      const volume = isHit || name === 'shoot' ? 0.56 : 0.76;
      const audio = acquireSfxInstance(name, src, volume);
      audio.play();
    } catch (_) {}
  }

  function playComboHit(combo, settings) {
    const c = Math.max(1, Number(combo) || 1);
    const step = c <= 8 ? (c - 1) : (4 + ((c - 1) % 4));
    playSfx(`hit${Math.min(7, Math.max(0, step))}`, settings);
  }

  function clearSfxPools() {
    for (const key of Object.keys(sfxPools)) {
      const pool = sfxPools[key];
      if (Array.isArray(pool)) {
        pool.forEach((a) => { try { a.destroy?.(); } catch (_) {} });
      }
      delete sfxPools[key];
      delete sfxCursor[key];
    }
  }

  function syncBgm(settings) {
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) return;
    try {
      if (!settings || !settings.bgm) {
        suspendedBySystem = false;
        if (bgmCtx) bgmCtx.pause();
        return;
      }
      if (!bgmCtx) {
        const src = ensureSoundFile('bgm');
        if (!src) return;
        bgmCtx = wx.createInnerAudioContext();
        bgmCtx.src = src;
        bgmCtx.loop = true;
        bgmCtx.volume = 0.35;
      }
      suspendedBySystem = false;
      if (!initialized) initialized = true;
      bgmCtx.play();
    } catch (_) {}
  }

  function pauseBgm() {
    try {
      if (bgmCtx) {
        suspendedBySystem = true;
        bgmCtx.pause();
      }
    } catch (_) {}
  }

  function resumeBgm(settings) {
    if (!suspendedBySystem) return;
    suspendedBySystem = false;
    if (!settings || !settings.bgm) return;
    syncBgm(settings);
  }

  function vibrate(type, settings) {
    if (!settings || !settings.vibrate) return;
    if (typeof wx === 'undefined' || !wx.vibrateShort) return;
    try {
      wx.vibrateShort({ type: type || 'light' });
    } catch (_) {}
  }

  const audioApi = { playSfx, playComboHit, syncBgm, pauseBgm, resumeBgm, clearSfxPools, vibrate };
  if (typeof module === 'object' && module.exports) module.exports = audioApi;
  else if (typeof window !== 'undefined') window.PrincessAudio = audioApi;
}());
