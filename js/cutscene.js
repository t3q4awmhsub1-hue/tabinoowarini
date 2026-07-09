"use strict";
/* =========================================================
   たびのおわりに — cutscene.js
   要所での紙芝居(シネマティック)演出。
   アングルの違う手描き調パネルを、レターボックス+ケンバーンズで見せる。
   すべて手続き的に描画(画像アセットなし)。
   ========================================================= */

function cutEase(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
function cutHash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

const Cut = {
  active: false,
  seq: [],
  idx: 0,
  capIdx: 0,
  shown: 0,
  panelClock: 0,
  letterbox: 0,        // 0..1
  panelAlpha: 0,       // 0..1
  phase: "idle",       // "in" | "live" | "out" | "endout"
  cb: null,
  prevState: "play",
  starField: null,

  play(seqOrName, cb) {
    this.seq = typeof seqOrName === "string" ? CUTSCENES[seqOrName] : seqOrName;
    if (!this.seq || !this.seq.length) { if (cb) cb(); return; }
    this.idx = 0; this.capIdx = 0; this.shown = 0;
    this.panelClock = 0; this.panelAlpha = 0;
    this.phase = "in";
    this.cb = cb || null;
    this.prevState = (G.state === "cutscene") ? this.prevState : G.state;
    this.active = true;
    G.state = "cutscene";
    // 画面上のDOM表示(ヒント等)を隠す
    const hintEl = document.getElementById("hint");
    if (hintEl) hintEl.style.opacity = 0;
    if (!this.starField) {
      this.starField = [];
      for (let i = 0; i < 150; i++) {
        this.starField.push({ x: cutHash(i * 3 + 1), y: cutHash(i * 7 + 2), r: cutHash(i * 5 + 3), t: cutHash(i * 11 + 4) });
      }
    }
    if (window.Aud) Aud.pluck(midiHz(69), 0.05);
  },

  cur() { return this.seq[this.idx]; },
  curCaption() {
    const p = this.cur();
    return p && p.captions ? p.captions[this.capIdx] : null;
  },

  update(dt) {
    if (!this.active) return;
    // レターボックス
    const lbTarget = (this.phase === "endout") ? 0 : 1;
    this.letterbox += (lbTarget - this.letterbox) * Math.min(1, dt * 3.5);

    if (this.phase === "in") {
      this.panelAlpha = Math.min(1, this.panelAlpha + dt * 1.8);
      if (this.panelAlpha >= 1) this.phase = "live";
    } else if (this.phase === "out") {
      this.panelAlpha = Math.max(0, this.panelAlpha - dt * 2.6);
      if (this.panelAlpha <= 0) this.nextPanel();
    } else if (this.phase === "endout") {
      this.panelAlpha = Math.max(0, this.panelAlpha - dt * 1.6);
      if (this.panelAlpha <= 0 && this.letterbox < 0.03) this.finish();
    }

    this.panelClock += dt;

    // キャプションのタイプ表示
    const cap = this.curCaption();
    if (cap && (this.phase === "live" || this.phase === "in")) {
      if (this.shown < cap.t.length) this.shown = Math.min(cap.t.length, this.shown + dt * 30);
    }
  },

  advance() {
    if (!this.active) return;
    if (this.phase !== "live" && this.phase !== "in") return;
    const cap = this.curCaption();
    if (cap && this.shown < cap.t.length) { this.shown = cap.t.length; return; }
    if (window.Aud) Aud.tick();
    const p = this.cur();
    // 同じパネル内の次のキャプションへ
    if (p.captions && this.capIdx < p.captions.length - 1) {
      this.capIdx++; this.shown = 0;
      return;
    }
    // パネルを送る
    this.phase = "out";
  },

  nextPanel() {
    this.idx++;
    this.capIdx = 0; this.shown = 0; this.panelClock = 0;
    if (this.idx >= this.seq.length) {
      this.phase = "endout";
    } else {
      this.phase = "in";
      this.panelAlpha = 0;
      if (window.Aud) Aud.pluck(midiHz(72), 0.045);
    }
  },

  finish() {
    this.active = false;
    this.phase = "idle";
    G.state = this.prevState;
    const cb = this.cb; this.cb = null;
    if (cb) cb();
  },

  /* =========================================================
     描画
     ========================================================= */
  render() {
    const cx = R.cx, W = R.W, H = R.H;
    cx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    cx.fillStyle = "#04050b";
    cx.fillRect(0, 0, W, H);

    const p = this.cur();
    if (p && this.panelAlpha > 0.001) {
      cx.save();
      cx.globalAlpha = this.panelAlpha;
      // ケンバーンズ
      const kb = p.kb || [1, 1];
      const s = kb[0] + (kb[1] - kb[0]) * (1 - Math.exp(-this.panelClock / 5.5));
      cx.translate(W / 2, H / 2); cx.scale(s, s); cx.translate(-W / 2, -H / 2);
      const fn = PANELS[p.type] || PANELS.fieldWide;
      fn(cx, W, H, this.panelClock, p);
      cx.restore();

      // ビネット
      const vg = cx.createRadialGradient(W / 2, H * 0.5, H * 0.35, W / 2, H * 0.5, H * 0.85);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.5)");
      cx.globalAlpha = this.panelAlpha;
      cx.fillStyle = vg;
      cx.fillRect(0, 0, W, H);
      cx.globalAlpha = 1;
    }

    // レターボックス
    const barH = H * 0.12 * this.letterbox;
    cx.fillStyle = "#000";
    cx.fillRect(0, 0, W, barH);
    cx.fillRect(0, H - barH, W, barH);

    // キャプション
    const cap = this.curCaption();
    if (cap && this.panelAlpha > 0.4 && this.letterbox > 0.5) {
      const txt = cap.t.slice(0, Math.floor(this.shown));
      cx.globalAlpha = Math.min(1, (this.panelAlpha - 0.4) / 0.5);
      cx.fillStyle = cap.who === "h" ? "#f2e7d0" : "#c8cee4";
      const fs = Math.round(Math.min(26, H * 0.036));
      cx.font = `${fs}px "Hiragino Maru Gothic ProN","BIZ UDGothic","Yu Gothic",sans-serif`;
      cx.textAlign = "center";
      cx.shadowColor = "rgba(0,0,0,0.8)"; cx.shadowBlur = 8;
      const lines = txt.split("\n");
      const baseY = H - barH - lines.length * fs * 1.5 - 10;
      lines.forEach((ln, i) => cx.fillText(ln, W / 2, baseY + i * fs * 1.5 + fs));
      cx.shadowBlur = 0;
      // 送り記号
      const full = cap.t;
      if (this.shown >= full.length) {
        cx.fillStyle = "rgba(200,208,232,0.6)";
        cx.font = `${Math.round(fs * 0.7)}px sans-serif`;
        cx.fillText("▾", W / 2, H - barH - 6);
      }
      cx.globalAlpha = 1;
    }
  },
};

/* =========================================================
   共通の小道具
   ========================================================= */
function cutStars(cx, W, H, clock, count, alpha, region) {
  const top = region ? region[0] : 0;
  const bot = region ? region[1] : H * 0.75;
  cx.fillStyle = "#dfe8ff";
  for (let i = 0; i < count; i++) {
    const st = Cut.starField[i % Cut.starField.length];
    const x = st.x * W;
    const y = top + st.y * (bot - top);
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(clock * (0.6 + st.t) + st.t * 20));
    cx.globalAlpha = alpha * tw;
    cx.beginPath(); cx.arc(x, y, 0.5 + st.r * 1.6, 0, 6.28); cx.fill();
  }
  cx.globalAlpha = 1;
}

function cutHills(cx, W, H, baseFrac, amp, color, seed) {
  cx.fillStyle = color;
  cx.beginPath();
  cx.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) {
    const y = H * baseFrac - Math.sin(x * 0.004 + seed) * amp - Math.sin(x * 0.011 + seed * 2) * amp * 0.4;
    cx.lineTo(x, y);
  }
  cx.lineTo(W, H); cx.closePath(); cx.fill();
}

// 小さな人影(scarf: 赤マフラー / back: 後ろ姿)
function cutFigure(cx, x, footY, h, color, opt) {
  opt = opt || {};
  const w = h * 0.32;
  cx.fillStyle = color;
  // 脚
  cx.fillRect(x - w * 0.28, footY - h * 0.42, w * 0.2, h * 0.42);
  cx.fillRect(x + w * 0.08, footY - h * 0.42, w * 0.2, h * 0.42);
  // 体(マント)
  cx.beginPath();
  cx.moveTo(x - w * 0.5, footY - h * 0.4);
  cx.quadraticCurveTo(x - w * 0.4, footY - h * 0.9, x, footY - h * 0.94);
  cx.quadraticCurveTo(x + w * 0.4, footY - h * 0.9, x + w * 0.5, footY - h * 0.4);
  cx.closePath(); cx.fill();
  // 頭
  cx.beginPath();
  cx.arc(x, footY - h, h * 0.17, 0, 6.28); cx.fill();
  // マフラー
  if (opt.scarf) {
    cx.strokeStyle = "#b8524a";
    cx.lineWidth = h * 0.07;
    cx.lineCap = "round";
    cx.beginPath();
    if (opt.back) {
      cx.moveTo(x - w * 0.1, footY - h * 0.82);
      cx.quadraticCurveTo(x, footY - h * 0.7, x + w * 0.12, footY - h * 0.55);
    } else {
      const dir = opt.facing || 1;
      cx.moveTo(x + dir * w * 0.15, footY - h * 0.82);
      cx.quadraticCurveTo(x - dir * w * 0.35, footY - h * 0.78, x - dir * w * 0.55, footY - h * 0.62);
    }
    cx.stroke();
  }
}

// 光(ホシ)
function cutStar(cx, x, y, r, clock, warm) {
  cx.globalCompositeOperation = "lighter";
  const c = warm ? "255,236,180" : "200,220,255";
  const g = cx.createRadialGradient(x, y, 0, x, y, r * 2.4);
  g.addColorStop(0, `rgba(${c},0.85)`);
  g.addColorStop(0.5, `rgba(${c},0.25)`);
  g.addColorStop(1, `rgba(${c},0)`);
  cx.fillStyle = g;
  cx.fillRect(x - r * 2.4, y - r * 2.4, r * 4.8, r * 4.8);
  const a = clock * 0.5;
  cx.strokeStyle = `rgba(255,246,220,0.5)`;
  cx.lineWidth = Math.max(1, r * 0.06);
  cx.beginPath();
  cx.moveTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6);
  cx.lineTo(x - Math.cos(a) * r * 1.6, y - Math.sin(a) * r * 1.6);
  cx.moveTo(x + Math.cos(a + 1.57) * r * 1.6, y + Math.sin(a + 1.57) * r * 1.6);
  cx.lineTo(x - Math.cos(a + 1.57) * r * 1.6, y - Math.sin(a + 1.57) * r * 1.6);
  cx.stroke();
  cx.fillStyle = "rgba(255,253,244,0.95)";
  cx.beginPath(); cx.arc(x, y, r * 0.55, 0, 6.28); cx.fill();
  cx.globalCompositeOperation = "source-over";
}

/* =========================================================
   パネル(アングル)ごとの描画
   ========================================================= */
const PANELS = {

  // 夜空から星が落ちる(見上げるアングル)
  skyFall(cx, W, H, clock) {
    const g = cx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#060a1a"); g.addColorStop(1, "#0e1430");
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 130, 0.7, [0, H * 0.85]);
    // 流れ星
    const fp = Math.min(1, clock / 2.6);
    const sx = W * 0.72 - (W * 0.34) * fp;
    const sy = H * 0.08 + (H * 0.6) * cutEase(fp);
    cx.globalCompositeOperation = "lighter";
    const grad = cx.createLinearGradient(sx + 60, sy - 100, sx, sy);
    grad.addColorStop(0, "rgba(255,240,200,0)");
    grad.addColorStop(1, "rgba(255,240,200,0.8)");
    cx.strokeStyle = grad; cx.lineWidth = 2.5;
    cx.beginPath(); cx.moveTo(sx + 55, sy - 92); cx.lineTo(sx, sy); cx.stroke();
    cutStar(cx, sx, sy, 8 + 6 * (1 - fp), clock, true);
    cx.globalCompositeOperation = "source-over";
    cutHills(cx, W, H, 0.9, 26, "#080c1e", 1);
  },

  // 野原で目覚める(引きのワイド)
  fieldWide(cx, W, H, clock) {
    const g = cx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#131a33"); g.addColorStop(0.7, "#3a3350"); g.addColorStop(1, "#c97b5e");
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 50, 0.4, [0, H * 0.4]);
    cutHills(cx, W, H, 0.78, 30, "#2a3352", 2);
    cutHills(cx, W, H, 0.9, 22, "#12172e", 5);
    const gy = H * 0.9;
    cutFigure(cx, W * 0.5, gy, H * 0.13, "#0c0f1a", { scarf: true, facing: 1 });
    cutStar(cx, W * 0.5 + 60, gy - 12, 7, clock, true);
  },

  // 指が光にふれる(極端なクローズアップ)
  handReach(cx, W, H, clock) {
    cx.fillStyle = "#070a16"; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 40, 0.35, [0, H]);
    // ホシ(大きく)
    const hx = W * 0.4, hy = H * 0.44;
    cutStar(cx, hx, hy, Math.min(W, H) * 0.09, clock, true);
    // 手(下から伸びる大きな影)
    const drift = Math.sin(clock * 0.6) * 6;
    cx.fillStyle = "#0a0d18";
    cx.beginPath();
    const bx = W * 0.62, by = H * 1.05;
    cx.moveTo(bx - W * 0.2, H);
    cx.quadraticCurveTo(bx - W * 0.05, H * 0.72, bx - W * 0.02 + drift, H * 0.56 + drift);
    // 指先
    cx.quadraticCurveTo(hx + W * 0.06 + drift, hy + H * 0.06 + drift, hx + W * 0.03 + drift, hy + H * 0.02 + drift);
    cx.quadraticCurveTo(hx + W * 0.08 + drift, hy + H * 0.11 + drift, bx + W * 0.06, H * 0.6);
    cx.quadraticCurveTo(bx + W * 0.18, H * 0.8, bx + W * 0.2, H);
    cx.closePath(); cx.fill();

    // ホシの光が、指の輪郭を照らす(リムライト。時間とともに強く)
    const lit = Math.min(1, clock / 3);
    cx.globalCompositeOperation = "lighter";
    cx.strokeStyle = `rgba(255,214,150,${0.2 + 0.4 * lit})`;
    cx.lineWidth = 2.6;
    cx.lineCap = "round";
    cx.beginPath();
    cx.moveTo(bx - W * 0.02 + drift, H * 0.56 + drift);
    cx.quadraticCurveTo(hx + W * 0.06 + drift, hy + H * 0.06 + drift, hx + W * 0.03 + drift, hy + H * 0.02 + drift);
    cx.stroke();

    // ふれた ところから、ちいさな ひかりの 粒が のぼる
    const born = Math.min(1, Math.max(0, (clock - 1.2) / 1.5));
    if (born > 0) {
      const tipX = hx + W * 0.03 + drift, tipY = hy + H * 0.02 + drift;
      cx.fillStyle = "#ffe9b8";
      for (let i = 0; i < 9; i++) {
        const t = (clock * 0.45 + cutHash(i * 7 + 2)) % 1;
        const ang = cutHash(i * 13 + 5) * 6.28;
        cx.globalAlpha = (1 - t) * 0.7 * born;
        cx.beginPath();
        cx.arc(tipX + Math.cos(ang) * (8 + t * 30), tipY - t * 46, 1.4 + (1 - t) * 1.2, 0, 6.28);
        cx.fill();
      }
      cx.globalAlpha = 1;
    }
    cx.globalCompositeOperation = "source-over";
  },

  // ふたりの後ろ姿(丘の上、大きな空)
  fromBehind(cx, W, H, clock, p) {
    const faded = p && p.faded;
    const g = cx.createLinearGradient(0, 0, 0, H);
    if (faded) { g.addColorStop(0, "#1a1622"); g.addColorStop(1, "#3a2f36"); }
    else { g.addColorStop(0, "#0a1024"); g.addColorStop(1, "#1a2748"); }
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    // 月
    cx.globalCompositeOperation = "lighter";
    const mg = cx.createRadialGradient(W * 0.66, H * 0.28, 0, W * 0.66, H * 0.28, H * 0.16);
    mg.addColorStop(0, "rgba(240,238,220,0.6)"); mg.addColorStop(1, "rgba(240,238,220,0)");
    cx.fillStyle = mg; cx.fillRect(W * 0.5, H * 0.12, W * 0.32, H * 0.32);
    cx.fillStyle = "rgba(245,244,228,0.85)";
    cx.beginPath(); cx.arc(W * 0.66, H * 0.28, H * 0.05, 0, 6.28); cx.fill();
    cx.globalCompositeOperation = "source-over";
    cutStars(cx, W, H, clock, faded ? 30 : 70, faded ? 0.3 : 0.6, [0, H * 0.55]);
    cutHills(cx, W, H, 0.82, 34, faded ? "#241d26" : "#0c1226", 3);
    // 後ろ姿
    const gy = H * 0.86;
    cutFigure(cx, W * 0.46, gy, H * 0.14, faded ? "#181119" : "#070b18", { scarf: true, back: true });
    cutStar(cx, W * 0.54, gy - H * 0.14, 8, clock, !faded);
    if (faded) {
      // 色あせた記憶: セピア+粒子
      cx.fillStyle = "rgba(120,90,60,0.22)"; cx.fillRect(0, 0, W, H);
      cx.fillStyle = "rgba(255,240,220,0.05)";
      for (let i = 0; i < 60; i++) {
        const gx = (cutHash(i * 4 + clock * 0.3) * W);
        const gyy = (cutHash(i * 9 + 2) * H);
        cx.fillRect(gx, gyy, 1.5, 1.5);
      }
    }
  },

  // 雪の頂上(超ワイド、見上げ)
  summitWide(cx, W, H, clock) {
    const g = cx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#04060e"); g.addColorStop(1, "#1a2440");
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 140, 0.8, [0, H * 0.7]);
    // 山
    cx.fillStyle = "#c3cde0";
    cx.beginPath();
    cx.moveTo(0, H);
    cx.lineTo(W * 0.5, H * 0.34);
    cx.lineTo(W, H);
    cx.closePath(); cx.fill();
    cx.fillStyle = "rgba(150,170,205,0.5)";
    cx.beginPath();
    cx.moveTo(W * 0.5, H * 0.34);
    cx.lineTo(W * 0.58, H * 0.5);
    cx.lineTo(W * 0.46, H * 0.56);
    cx.closePath(); cx.fill();
    // 頂上の小さなふたり
    cutFigure(cx, W * 0.5, H * 0.35, H * 0.05, "#0c0f1a", { scarf: true, back: true });
    cutStar(cx, W * 0.53, H * 0.31, 4, clock, true);
    // しずかに降る雪
    cx.fillStyle = "#eef2fa";
    for (let i = 0; i < 60; i++) {
      const spd = 0.022 + cutHash(i * 3.3) * 0.03;
      const x = ((cutHash(i * 7.1) + clock * 0.006 + 1) % 1) * W + Math.sin(clock * 0.6 + i) * 8;
      const y = ((cutHash(i * 5.7) + clock * spd) % 1) * H;
      cx.globalAlpha = 0.35 + cutHash(i * 9.2) * 0.5;
      cx.beginPath();
      cx.arc(x, y, 1 + cutHash(i * 4.4) * 1.7, 0, 6.28);
      cx.fill();
    }
    cx.globalAlpha = 1;
  },

  // 星の海(岬、水面に映る星)
  seaOfStars(cx, W, H, clock) {
    const hor = H * 0.6;
    const g = cx.createLinearGradient(0, 0, 0, hor);
    g.addColorStop(0, "#04060e"); g.addColorStop(1, "#101c3a");
    cx.fillStyle = g; cx.fillRect(0, 0, W, hor);
    cutStars(cx, W, H, clock, 150, 0.9, [0, hor]);
    // 水面
    const wg = cx.createLinearGradient(0, hor, 0, H);
    wg.addColorStop(0, "#0a1430"); wg.addColorStop(1, "#050a1c");
    cx.fillStyle = wg; cx.fillRect(0, hor, W, H - hor);
    // 映り込み
    cx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 60; i++) {
      const st = Cut.starField[i];
      const x = st.x * W;
      const y = hor + (hor - st.y * hor) * 0.7;
      const wob = Math.sin(clock * 1.5 + i) * 2;
      cx.globalAlpha = 0.25 * (0.5 + 0.5 * Math.sin(clock + i));
      cx.fillStyle = "#aac4ff";
      cx.fillRect(x + wob, y, 1.5, 3);
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = "source-over";
    // 岬の先のふたり
    cx.fillStyle = "#050912";
    cx.beginPath();
    cx.moveTo(W * 0.3, H); cx.lineTo(W * 0.42, hor + 8); cx.lineTo(W * 0.62, hor + 8); cx.lineTo(W * 0.7, H);
    cx.closePath(); cx.fill();
    cutFigure(cx, W * 0.5, hor + 10, H * 0.11, "#04060e", { scarf: true, back: true });
    cutStar(cx, W * 0.57, hor - H * 0.06, 9, clock, false);
  },

  // ホシのクローズアップ(主人公は手前・横顔)
  starCloseup(cx, W, H, clock) {
    const g = cx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#060a18"); g.addColorStop(1, "#0e1830");
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 60, 0.4, [0, H]);
    // ホシ(大)
    cutStar(cx, W * 0.62, H * 0.42, Math.min(W, H) * 0.12, clock, true);
    // 主人公の横顔(左手前の影)
    const gy = H * 1.02, x = W * 0.2;
    cx.fillStyle = "#05070f";
    cx.beginPath();
    cx.moveTo(x - W * 0.2, H);
    cx.quadraticCurveTo(x - W * 0.05, H * 0.5, x, H * 0.44);
    cx.arc(x, H * 0.36, H * 0.09, 1.6, 4.9, false);
    cx.quadraticCurveTo(x + W * 0.06, H * 0.6, x + W * 0.08, H);
    cx.closePath(); cx.fill();
    // マフラー
    cx.strokeStyle = "#8f3f3a"; cx.lineWidth = H * 0.03; cx.lineCap = "round";
    cx.beginPath();
    cx.moveTo(x + W * 0.02, H * 0.46);
    cx.quadraticCurveTo(x - W * 0.08, H * 0.5, x - W * 0.12, H * 0.62);
    cx.stroke();

    // ホシの光が、横顔の輪郭を あたたかく照らす(リムライト)
    cx.globalCompositeOperation = "lighter";
    const rimA = 0.26 + 0.08 * Math.sin(clock * 1.6);
    cx.strokeStyle = `rgba(255,214,150,${rimA})`;
    cx.lineWidth = H * 0.008;
    cx.lineCap = "round";
    cx.beginPath();
    cx.arc(x, H * 0.36, H * 0.088, -0.5, 1.15, false);
    cx.stroke();
    cx.beginPath();
    cx.moveTo(x + W * 0.045, H * 0.5);
    cx.quadraticCurveTo(x + W * 0.06, H * 0.62, x + W * 0.078, H * 0.92);
    cx.stroke();
    cx.globalCompositeOperation = "source-over";
  },

  // 見上げ:ホシが空へのぼる(低いアングル)
  ascendLow(cx, W, H, clock) {
    const g = cx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#04060e"); g.addColorStop(1, "#0c1330");
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cutStars(cx, W, H, clock, 150, 0.9, [0, H]);
    const rise = Math.min(1, clock / 6);
    const sy = H * 0.7 - H * 0.5 * cutEase(rise);
    // 光の尾
    cx.globalCompositeOperation = "lighter";
    const tg = cx.createLinearGradient(0, sy, 0, H * 0.75);
    tg.addColorStop(0, "rgba(255,236,180,0.5)");
    tg.addColorStop(1, "rgba(255,236,180,0)");
    cx.fillStyle = tg;
    cx.fillRect(W * 0.5 - 6, sy, 12, H * 0.75 - sy);
    cx.globalCompositeOperation = "source-over";
    cutStar(cx, W * 0.5, sy, 10, clock, true);
    // 地上の主人公(小さく)
    cutHills(cx, W, H, 0.92, 18, "#070b18", 4);
    cutFigure(cx, W * 0.5, H * 0.94, H * 0.08, "#05070f", { scarf: true, facing: 1 });
  },
};
