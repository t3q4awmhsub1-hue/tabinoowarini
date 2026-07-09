"use strict";
/* =========================================================
   たびのおわりに — audio.js
   すべての音をWebAudioでコード生成する(外部ファイルなし)。
   章ごとの和音パッド + ペンタトニックの爪弾き + 雨 + 風 + SFX
   ========================================================= */

function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

// 章ごとの音世界: chord = パッドの和音(MIDI), scale = 爪弾き用音階(MIDI)
const MOODS = [
  { chord: [45, 52, 60], scale: [69, 72, 74, 76, 79, 81], pluckRate: 3.5 },  // 夜明け Am
  { chord: [48, 55, 64], scale: [72, 74, 76, 79, 81, 84], pluckRate: 2.8 },  // 花の丘 C
  { chord: [40, 47, 55], scale: [64, 67, 69, 71, 74, 76], pluckRate: 4.5 },  // 森 Em
  { chord: [38, 45, 53], scale: [62, 65, 67, 69, 72, 74], pluckRate: 5.5 },  // 雨 Dm
  { chord: [41, 48, 57], scale: [65, 67, 69, 72, 74, 77], pluckRate: 6.5 },  // 雪 F
  { chord: [45, 52, 61], scale: [69, 71, 73, 76, 78, 81], pluckRate: 3.0 },  // 岬 A
];

const Aud = {
  ctx: null,
  master: null,
  delay: null,
  pad: null,          // 現在のパッド { gain, oscs }
  rainGain: null,
  windGain: null,
  rainTarget: 0,
  windTarget: 0,
  mood: 0,
  pluckTimer: 2,
  enabled: false,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;

    this.master = c.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(c.destination);

    // 空間用ディレイ(爪弾きの残響)
    this.delay = c.createDelay(2.0);
    this.delay.delayTime.value = 0.42;
    const fb = c.createGain(); fb.gain.value = 0.32;
    const wet = c.createGain(); wet.gain.value = 0.35;
    this.delay.connect(fb); fb.connect(this.delay);
    this.delay.connect(wet); wet.connect(this.master);

    // 雨(ノイズ → バンドパス)
    const noiseBuf = this.makeNoise(2);
    const rainSrc = c.createBufferSource();
    rainSrc.buffer = noiseBuf; rainSrc.loop = true;
    const rainBp = c.createBiquadFilter();
    rainBp.type = "bandpass"; rainBp.frequency.value = 2200; rainBp.Q.value = 0.5;
    this.rainGain = c.createGain(); this.rainGain.gain.value = 0;
    rainSrc.connect(rainBp); rainBp.connect(this.rainGain); this.rainGain.connect(this.master);
    rainSrc.start();

    // 風(ノイズ → ローパス、ゆらぎ)
    const windSrc = c.createBufferSource();
    windSrc.buffer = noiseBuf; windSrc.loop = true;
    const windLp = c.createBiquadFilter();
    windLp.type = "lowpass"; windLp.frequency.value = 320;
    this.windGain = c.createGain(); this.windGain.gain.value = 0;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.13;
    const lfoAmp = c.createGain(); lfoAmp.gain.value = 0.35;
    lfo.connect(lfoAmp); lfoAmp.connect(this.windGain.gain);
    windSrc.connect(windLp); windLp.connect(this.windGain); this.windGain.connect(this.master);
    windSrc.start(); lfo.start();

    this.enabled = true;
    this.setMood(0, true);

    // タブが隠れたらミュート(音だけ流れ続けるのを防ぐ)
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else this.ctx.resume();
    });
  },

  makeNoise(seconds) {
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  },

  // ---- 章の切り替え(和音のクロスフェード) ----
  setMood(i, instant) {
    if (!this.enabled || (this.mood === i && this.pad)) return;
    this.mood = i;
    const c = this.ctx, now = c.currentTime;
    const fade = instant ? 0.1 : 6.0;

    if (this.pad) {
      const old = this.pad;
      old.gain.gain.setTargetAtTime(0, now, fade / 3);
      setTimeout(() => { try { old.oscs.forEach(o => o.stop()); } catch (e) {} }, fade * 1000 + 500);
    }

    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(0.05, now, fade / 3);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 640;
    g.connect(lp); lp.connect(this.master);

    const oscs = [];
    for (const m of MOODS[i].chord) {
      for (const det of [-4, 4]) {
        const o = c.createOscillator();
        o.type = "triangle";
        o.frequency.value = midiHz(m);
        o.detune.value = det;
        o.connect(g);
        o.start();
        oscs.push(o);
      }
    }
    this.pad = { gain: g, oscs };
  },

  // ---- 毎フレーム呼ばれる ----
  update(dt) {
    if (!this.enabled) return;
    const now = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(this.rainTarget * 0.06, now, 1.5);
    this.windGain.gain.setTargetAtTime(this.windTarget * 0.10, now, 1.5);

    // 爪弾きメロディ(まばらに、ランダムな音)
    this.pluckTimer -= dt;
    if (this.pluckTimer <= 0) {
      const mood = MOODS[this.mood];
      this.pluckTimer = mood.pluckRate * (0.6 + Math.random() * 1.2);
      const note = mood.scale[Math.floor(Math.random() * mood.scale.length)];
      this.pluck(midiHz(note), 0.045);
    }
  },

  pluck(freq, vol) {
    if (!this.enabled) return;
    const c = this.ctx, now = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine"; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
    o.connect(g); g.connect(this.master); g.connect(this.delay);
    o.start(now); o.stop(now + 2.4);
  },

  // ---- SFX ----
  // ホシをなでたときの「さえずり」— なでるたびに少し違う
  chirp() {
    if (!this.enabled) return;
    const base = 900 + Math.random() * 300;
    this.sweep(base, base * 1.6, 0.10, 0.05);
    setTimeout(() => this.sweep(base * 1.3, base * 2.0, 0.09, 0.04), 90);
  },

  bloom() { this.pluck(midiHz(88 + Math.floor(Math.random() * 5)), 0.06); },

  lantern() { this.pluck(midiHz(76), 0.07); setTimeout(() => this.pluck(midiHz(83), 0.05), 150); },

  tick() { this.sweep(600, 500, 0.05, 0.02); },

  sweep(f0, f1, dur, vol) {
    if (!this.enabled) return;
    const c = this.ctx, now = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.05);
    o.connect(g); g.connect(this.master);
    o.start(now); o.stop(now + dur + 0.1);
  },

  // フィナーレ: ホシが昇っていくときの、ゆっくり高く積み上がる和音
  ascend() {
    if (!this.enabled) return;
    const notes = [57, 64, 69, 73, 76, 81, 85, 88];
    notes.forEach((m, i) => {
      setTimeout(() => this.pluck(midiHz(m), 0.07), i * 900);
    });
  },
};

// const はレキシカルグローバルで window に載らないため、
// cutscene.js / game.js の `if (window.Aud)` ガードが常に偽になる。明示的に登録する。
window.Aud = Aud;
