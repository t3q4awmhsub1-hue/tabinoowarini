"use strict";
/* =========================================================
   たびのおわりに — render.js
   シルエット調の世界をすべてCanvasで手続き的に描く。
   画像アセットは一切使わない。
   ========================================================= */

// ---------- 地形 ----------
function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function hash1(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

// 地面の標高(worldX → 高さ)。山は4章で隆起する。
function elev(x) {
  let e = 30 * Math.sin(x * 0.0011 + 1) + 18 * Math.sin(x * 0.0027 + 2) + 8 * Math.sin(x * 0.0063);
  e += 250 * smoothstep(17800, 21900, x);   // 雪山の登り
  e -= 210 * smoothstep(21900, 24000, x);   // 岬への下り
  e -= 430 * smoothstep(24650, 25150, x);   // 岬の先端: 星の海へ落ちる崖
  return e;
}

// ---------- パレット補間 ----------
const _rgbCache = {};
function hexRgb(h) {
  if (_rgbCache[h]) return _rgbCache[h];
  const v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  _rgbCache[h] = v; return v;
}
function mixHex(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  const r = Math.round(A[0] + (B[0] - A[0]) * t);
  const g = Math.round(A[1] + (B[1] - A[1]) * t);
  const bl = Math.round(A[2] + (B[2] - A[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
// "#rrggbb" と "rgb(r,g,b)" の両方を受けて補間する
function rgbParse(c) {
  if (c[0] === "#") return hexRgb(c);
  const m = c.match(/\d+/g);
  return [+m[0], +m[1], +m[2]];
}
function mixColor(a, b, t) {
  const A = rgbParse(a), B = rgbParse(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

// x地点の色世界(チャプター境界の手前700pxからなめらかに変わる)
function palAt(x) {
  let i = 0;
  for (let k = CHAPTERS.length - 1; k >= 0; k--) {
    if (x >= CHAPTERS[k].x0) { i = k; break; }
  }
  const cur = PALETTES[i];
  const next = PALETTES[Math.min(i + 1, PALETTES.length - 1)];
  const nx0 = (i + 1 < CHAPTERS.length) ? CHAPTERS[i + 1].x0 : Infinity;
  const t = nx0 === Infinity ? 0 : smoothstep(nx0 - 700, nx0, x);
  return {
    top: mixHex(cur.top, next.top, t),
    bot: mixHex(cur.bot, next.bot, t),
    far: mixHex(cur.far, next.far, t),
    near: mixHex(cur.near, next.near, t),
    ground: mixHex(cur.ground, next.ground, t),
    stars: cur.stars + (next.stars - cur.stars) * t,
    glow: mixHex(cur.glow, next.glow, t),
    cloud: mixHex(cur.cloud, next.cloud, t),
    cloudA: cur.cloudA + (next.cloudA - cur.cloudA) * t,
  };
}

// ---------- レンダラ ----------
const R = {
  cv: null, cx: null,
  W: 0, H: 0, dpr: 1, zoom: 1,
  stars: [],
  time: 0,

  init(canvas) {
    this.cv = canvas;
    this.cx = canvas.getContext("2d");
    // 星空(固定シードで生成)
    for (let i = 0; i < 260; i++) {
      this.stars.push({
        x: hash1(i * 3 + 1), y: hash1(i * 7 + 2) * 0.75,
        s: 0.5 + hash1(i * 13 + 3) * 1.6,
        tw: hash1(i * 17 + 4) * 6.28,
        spd: 0.5 + hash1(i * 23 + 5) * 1.5,
      });
    }
    this.resize();
    window.addEventListener("resize", () => this.resize());
  },

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.cv.width = this.W * this.dpr;
    this.cv.height = this.H * this.dpr;
    this.zoom = Math.max(0.7, Math.min(1.6, this.H / WORLD.designH));
  },

  // world → screen
  sx(wx, G) { return (wx - G.camX) * this.zoom + this.W * 0.42; },
  sy(wy, G) { return this.H * 0.70 - (wy - G.camElev) * this.zoom; },
  groundY(wx, G) { return this.sy(elev(wx), G); },

  /* ============== メイン描画 ============== */
  draw(G, dt) {
    this.time += dt;
    const cx = this.cx;
    cx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.W, H = this.H;
    // エピローグは静かな星夜に固定
    const pal = G.epilogue
      ? { top: "#04060e", bot: "#101c3a", far: "#0b1226", near: "#070d1c", ground: "#0a0f22", stars: 0.9, glow: "#aac4ff", cloud: "#101c3a", cloudA: 0 }
      : palAt(G.player.x);

    // --- 空 ---
    const sky = cx.createLinearGradient(0, 0, 0, H * 0.85);
    sky.addColorStop(0, pal.top);
    sky.addColorStop(1, pal.bot);
    cx.fillStyle = sky;
    cx.fillRect(0, 0, W, H);

    // --- 星 ---
    if (pal.stars > 0.01) {
      const n = Math.floor(this.stars.length * pal.stars);
      for (let i = 0; i < n; i++) {
        const st = this.stars[i];
        const tw = 0.55 + 0.45 * Math.sin(this.time * st.spd + st.tw);
        cx.globalAlpha = pal.stars * tw;
        cx.fillStyle = "#dfe8ff";
        const px = ((st.x * W * 2 - G.camX * 0.02) % W + W) % W;
        cx.beginPath();
        cx.arc(px, st.y * H, st.s, 0, 6.28);
        cx.fill();
      }
      cx.globalAlpha = 1;
    }

    // --- 月(夜明けの野原にだけ、西の空に沈みかけの三日月) ---
    this.moon(G, pal);

    // --- 流れる雲(2層パララックス) ---
    this.clouds(G, pal);

    // --- 遠くの丘(2層パララックス) ---
    this.hills(G, 0.25, 90, 0.55, pal.far, 0.003);
    this.hills(G, 0.55, 60, 0.63, pal.near, 0.005);

    // --- 背景の木々(森を中心に) ---
    this.bgTrees(G, pal);

    // --- 星の海(終章: 岬の下にひろがる) ---
    this.sea(G, pal);

    // --- 地面 ---
    cx.fillStyle = pal.ground;
    cx.beginPath();
    cx.moveTo(0, H);
    for (let px = 0; px <= W + 8; px += 8) {
      const wx = G.camX + (px - W * 0.42) / this.zoom;
      cx.lineTo(px, this.groundY(wx, G));
    }
    cx.lineTo(W, H);
    cx.closePath();
    cx.fill();

    // --- 草・雪面のきらめきなどの地表ディテール ---
    this.groundDetail(G, pal);

    // --- エンティティ(花・灯り・生き物・建物) ---
    for (const e of G.entities) this.entity(e, G, pal);

    // --- プレイヤーとホシ ---
    this.player(G);
    if (!G.epilogue) this.hoshi(G, pal);

    // --- 手前を流れる川(あめの かわべ) ---
    if (!G.epilogue) this.river(G, pal);

    // --- パーティクル ---
    this.particles(G);

    // --- 森の暗さ(ホシの光が道をつくる) ---
    if (G.darkness > 0.01) {
      cx.fillStyle = `rgba(2,4,10,${0.62 * G.darkness})`;
      cx.fillRect(0, 0, W, H);
      const hx = this.sx(G.hoshi.x, G), hy = this.sy(G.hoshi.y, G);
      const r = (150 + G.hoshi.glow * 220) * this.zoom;
      const light = cx.createRadialGradient(hx, hy, 0, hx, hy, r);
      light.addColorStop(0, `rgba(255,240,200,${0.34 * G.darkness})`);
      light.addColorStop(1, "rgba(255,240,200,0)");
      cx.globalCompositeOperation = "lighter";
      cx.fillStyle = light;
      cx.fillRect(hx - r, hy - r, r * 2, r * 2);
      cx.globalCompositeOperation = "source-over";
    }

    // --- ホシの頭上のつぶやき(非ブロッキング台詞) ---
    if (G.bubble.alpha > 0.01) {
      cx.globalAlpha = G.bubble.alpha;
      cx.fillStyle = "#e8edfa";
      cx.font = `${Math.round(15 * this.zoom)}px "Hiragino Maru Gothic ProN","Yu Gothic",sans-serif`;
      cx.textAlign = "center";
      cx.shadowColor = "rgba(0,0,0,0.7)"; cx.shadowBlur = 6;
      const bx = this.sx(G.hoshi.x, G);
      const by = this.sy(G.hoshi.y, G) - 46 * this.zoom;
      const lines = G.bubble.text.split("\n");
      lines.forEach((ln, i) => cx.fillText(ln, bx, by + i * 22 * this.zoom));
      cx.shadowBlur = 0;
      cx.globalAlpha = 1;
    }

    // --- 章タイトル ---
    if (G.chapterCard.alpha > 0.01) {
      cx.globalAlpha = G.chapterCard.alpha;
      cx.fillStyle = "#e8edfa";
      cx.font = `${Math.round(22 * this.zoom)}px "Hiragino Maru Gothic ProN","Yu Gothic",sans-serif`;
      cx.textAlign = "center";
      cx.shadowColor = "rgba(0,0,0,0.6)"; cx.shadowBlur = 8;
      cx.fillText(G.chapterCard.text, W / 2, H * 0.24);
      cx.shadowBlur = 0;
      cx.globalAlpha = 1;
    }

    // --- 画面全体のフェード(演出用) ---
    if (G.fade > 0.001) {
      cx.fillStyle = `rgba(3,4,10,${G.fade})`;
      cx.fillRect(0, 0, W, H);
    }

    // --- 空にのぼった、ひとつの星 ---
    if (G.finalStar > 0.01) {
      const fx = W * 0.63, fy = H * 0.20;
      let tw = 0.8 + 0.2 * Math.sin(this.time * 1.3);
      // まばたき(エピローグ: すっと暗くなり、ふわっと明るく戻る)
      if (G.starWink > 0) {
        const t = 2.4 - G.starWink;
        tw *= t < 0.9
          ? 1 - 0.8 * Math.sin((t / 0.9) * Math.PI)
          : 1 + 0.9 * Math.sin(((t - 0.9) / 1.5) * Math.PI);
      }
      cx.globalCompositeOperation = "lighter";
      const fg = cx.createRadialGradient(fx, fy, 0, fx, fy, 44 * this.zoom);
      fg.addColorStop(0, `rgba(255,240,200,${0.85 * G.finalStar * tw})`);
      fg.addColorStop(1, "rgba(255,240,200,0)");
      cx.fillStyle = fg;
      cx.fillRect(fx - 44 * this.zoom, fy - 44 * this.zoom, 88 * this.zoom, 88 * this.zoom);
      cx.fillStyle = `rgba(255,252,240,${G.finalStar})`;
      cx.beginPath(); cx.arc(fx, fy, 2.8 * this.zoom * tw, 0, 6.28); cx.fill();
      cx.globalCompositeOperation = "source-over";
    }

    // --- エンドカード ---
    if (G.endCard.alpha > 0.01) {
      cx.globalAlpha = G.endCard.alpha;
      cx.fillStyle = "#dfe5f5";
      cx.font = `${Math.round(20 * this.zoom)}px "Hiragino Maru Gothic ProN","Yu Gothic",sans-serif`;
      cx.textAlign = "center";
      const lines = G.endCard.text.split("\n");
      lines.forEach((ln, i) => cx.fillText(ln, W / 2, H * 0.46 + i * 34 * this.zoom));
      cx.globalAlpha = 1;
    }

    // --- ビネット ---
    const vg = cx.createRadialGradient(W / 2, H * 0.55, H * 0.4, W / 2, H * 0.55, H * 0.95);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.32)");
    cx.fillStyle = vg;
    cx.fillRect(0, 0, W, H);
  },

  // ---------- 月(序章の夜明けにだけ見える三日月) ----------
  moon(G, pal) {
    const a = G.epilogue ? 0 : 1 - smoothstep(2200, 3800, G.player.x);
    if (a < 0.01) return;
    const cx = this.cx, W = this.W, H = this.H;
    const mx = W * 0.76 - G.camX * 0.022 * this.zoom;
    const my = H * 0.16;
    const r = 24 * this.zoom;
    // 淡い光輪
    cx.globalCompositeOperation = "lighter";
    const g = cx.createRadialGradient(mx, my, 0, mx, my, r * 3.2);
    g.addColorStop(0, `rgba(244,240,222,${0.16 * a})`);
    g.addColorStop(1, "rgba(244,240,222,0)");
    cx.fillStyle = g;
    cx.fillRect(mx - r * 3.2, my - r * 3.2, r * 6.4, r * 6.4);
    cx.globalCompositeOperation = "source-over";
    // 本体
    cx.globalAlpha = a * 0.9;
    cx.fillStyle = "#ece8d4";
    cx.beginPath(); cx.arc(mx, my, r, 0, 6.28); cx.fill();
    // 影側を月の円の内側だけ空の色に沈めて、三日月にする
    cx.save();
    cx.beginPath(); cx.arc(mx, my, r, 0, 6.28); cx.clip();
    cx.globalAlpha = a * 0.94;
    cx.fillStyle = mixColor(pal.top, pal.bot, Math.min(1, my / (H * 0.85)));
    cx.beginPath(); cx.arc(mx - r * 0.46, my - r * 0.14, r * 0.92, 0, 6.28); cx.fill();
    cx.restore();
    cx.globalAlpha = 1;
  },

  // ---------- 流れる雲(2層パララックス・章の色でトーンが変わる) ----------
  clouds(G, pal) {
    if (pal.cloudA < 0.015) return;
    const cx = this.cx, W = this.W, H = this.H;
    for (let layer = 0; layer < 2; layer++) {
      const par = layer === 0 ? 0.06 : 0.13;      // 奥の層ほど遅い
      const speed = 5 + layer * 4;                 // 風で流れる速さ
      const off = G.camX * par + this.time * speed;
      const step = layer === 0 ? 470 : 360;
      const x0 = Math.floor((off - 400 / this.zoom) / step) * step;
      const x1 = off + (W + 400) / this.zoom;
      for (let cwx = x0; cwx < x1; cwx += step) {
        const h = hash1(cwx * 0.917 + layer * 55.3);
        if (h > 0.62) continue;
        const px = (cwx - off) * this.zoom;
        if (px < -260 || px > W + 260) continue;
        const py = H * (0.07 + h * 0.30) + Math.sin(cwx * 3.1) * H * 0.02;
        const s = (0.65 + h * 0.9) * this.zoom * (layer ? 1.2 : 0.8);
        const w0 = 74 * s;
        cx.globalAlpha = pal.cloudA * (0.16 + h * 0.15) * (layer ? 1 : 0.72);
        cx.fillStyle = pal.cloud;
        cx.beginPath();
        cx.ellipse(px, py, w0, w0 * 0.30, 0, 0, 6.28);
        cx.ellipse(px - w0 * 0.68, py + w0 * 0.08, w0 * 0.58, w0 * 0.21, 0, 0, 6.28);
        cx.ellipse(px + w0 * 0.64, py + w0 * 0.06, w0 * 0.52, w0 * 0.19, 0, 0, 6.28);
        cx.ellipse(px + w0 * 0.12, py - w0 * 0.16, w0 * 0.48, w0 * 0.22, 0, 0, 6.28);
        cx.fill();
      }
    }
    cx.globalAlpha = 1;
  },

  // ---------- 星の海(終章: そらと うみの さかいめが わからない) ----------
  sea(G, pal) {
    const a = G.epilogue ? 0 : smoothstep(22400, 23200, G.player.x);
    if (a < 0.01) return;
    const cx = this.cx, W = this.W, H = this.H;
    const hz = H * 0.58;

    // 海面(境目は透明で、空に溶ける)
    const g = cx.createLinearGradient(0, hz, 0, H);
    g.addColorStop(0, "rgba(6,10,24,0)");
    g.addColorStop(0.3, `rgba(7,11,26,${0.75 * a})`);
    g.addColorStop(1, `rgba(3,5,14,${0.95 * a})`);
    cx.fillStyle = g;
    cx.fillRect(0, hz, W, H - hz);

    // 空と海の境目の、ほのかな光の帯
    cx.globalCompositeOperation = "lighter";
    const bg = cx.createLinearGradient(0, hz - H * 0.05, 0, hz + H * 0.08);
    bg.addColorStop(0, "rgba(140,170,255,0)");
    bg.addColorStop(0.5, `rgba(140,170,255,${0.055 * a})`);
    bg.addColorStop(1, "rgba(140,170,255,0)");
    cx.fillStyle = bg;
    cx.fillRect(0, hz - H * 0.05, W, H * 0.13);

    // 海に映る星(ゆっくり またたく)
    for (let i = 0; i < 110; i++) {
      const h = hash1(i * 4.7 + 9);
      const px = ((h * W * 2 - G.camX * 0.015) % W + W) % W;
      const depth = hash1(i * 6.1 + 3);
      const py = hz + 8 + depth * (H - hz - 14);
      const tw = 0.5 + 0.5 * Math.sin(this.time * (0.7 + depth * 0.9) + i * 2.3);
      cx.globalAlpha = a * (0.14 + 0.4 * tw) * (0.45 + 0.55 * depth);
      cx.fillStyle = "#c8d6ff";
      const r = 1.1 + depth * 0.8;
      cx.beginPath();
      cx.ellipse(px, py, r, r * 0.7, 0, 0, 6.28);
      cx.fill();
    }
    cx.globalCompositeOperation = "source-over";
    cx.globalAlpha = 1;
  },

  // ---------- 川(3章: 画面手前を流れる。岸を歩いている見え方) ----------
  river(G, pal) {
    const a = smoothstep(13400, 14000, G.player.x) * (1 - smoothstep(17000, 17700, G.player.x));
    if (a < 0.01) return;
    const cx = this.cx, W = this.W, H = this.H;
    const top = H * 0.815;

    // 岸の縁(うっすら明るいライン)
    cx.globalAlpha = 0.35 * a;
    cx.strokeStyle = "#4c6488";
    cx.lineWidth = 1.5;
    cx.beginPath(); cx.moveTo(0, top); cx.lineTo(W, top); cx.stroke();

    // 水面
    const g = cx.createLinearGradient(0, top, 0, H);
    g.addColorStop(0, `rgba(30,46,72,${0.88 * a})`);
    g.addColorStop(1, `rgba(8,14,26,${0.96 * a})`);
    cx.globalAlpha = 1;
    cx.fillStyle = g;
    cx.fillRect(0, top, W, H - top);

    // ホシの光の反射(水際からにじむ光 + ゆらぐ光の欠片)
    const hx = this.sx(G.hoshi.x, G);
    if (hx > -80 && hx < W + 80) {
      const gl = 0.35 + G.hoshi.glow * 0.65;
      cx.globalCompositeOperation = "lighter";
      const rr = (H - top) * 1.15;
      const rg = cx.createRadialGradient(hx, top + 4, 0, hx, top + 4, rr);
      rg.addColorStop(0, `rgba(255,226,160,${0.26 * a * gl})`);
      rg.addColorStop(1, "rgba(255,226,160,0)");
      cx.fillStyle = rg;
      cx.fillRect(hx - rr, top, rr * 2, H - top);
      for (let k = 0; k < 7; k++) {
        const py = top + 10 + (k / 7) * (H - top - 16);
        const wob = Math.sin(this.time * 1.8 + k * 1.7) * (5 + k * 3);
        const lw = (12 + k * 5) * this.zoom * (0.7 + 0.3 * Math.sin(this.time * 2.3 + k));
        cx.globalAlpha = Math.max(0, a * (0.22 - k * 0.02) * gl);
        cx.strokeStyle = "#ffe2a0";
        cx.lineWidth = 2;
        cx.beginPath();
        cx.moveTo(hx + wob - lw / 2, py);
        cx.lineTo(hx + wob + lw / 2, py);
        cx.stroke();
      }
      cx.globalAlpha = 1;
      cx.globalCompositeOperation = "source-over";
    }

    // ながれる波紋(横に流れる短い光の線)
    for (let k = 0; k < 22; k++) {
      const h = hash1(k * 5.7 + 1);
      const spd = 26 + h * 40;
      const px = ((h * W * 1.7 + this.time * spd + G.camX * -0.06) % (W + 80) + W + 80) % (W + 80) - 40;
      const py = top + 4 + hash1(k * 9.1) * (H - top - 10);
      const len = (10 + h * 26) * this.zoom;
      const depth = (py - top) / (H - top);
      cx.globalAlpha = a * (0.16 + 0.20 * depth) * (0.6 + 0.4 * Math.sin(this.time * 1.5 + k * 2.2));
      cx.strokeStyle = "#9fb6d8";
      cx.lineWidth = 1.2;
      cx.beginPath(); cx.moveTo(px, py); cx.lineTo(px + len, py); cx.stroke();
    }

    // 雨が水面につくる輪
    if (G.rain > 0.05) {
      for (let k = 0; k < 14; k++) {
        const cyc = this.time * 0.9 + hash1(k * 7.3);
        const t = cyc % 1;
        const seed = Math.floor(cyc) * 13.7 + k * 3.1;
        const px = hash1(seed) * W;
        const py = top + 6 + hash1(seed + 0.5) * (H - top - 14);
        const depth = (py - top) / (H - top);
        const r = (2 + t * 14) * (0.5 + depth) * this.zoom;
        cx.globalAlpha = a * (1 - t) * 0.35;
        cx.strokeStyle = "#b8cce8";
        cx.lineWidth = 1;
        cx.beginPath();
        cx.ellipse(px, py, r, r * 0.32, 0, 0, 6.28);
        cx.stroke();
      }
    }
    cx.globalAlpha = 1;
  },

  // ---------- パララックスの丘 ----------
  hills(G, par, amp, baseFrac, color, freq) {
    const cx = this.cx, W = this.W, H = this.H;
    cx.fillStyle = color;
    cx.beginPath();
    cx.moveTo(0, H);
    for (let px = 0; px <= W + 12; px += 12) {
      const wx = G.camX * par + px / this.zoom;
      const y = H * baseFrac
        - (Math.sin(wx * freq + par * 7) * amp + Math.sin(wx * freq * 2.7 + 1) * amp * 0.4) * this.zoom * 0.5;
      cx.lineTo(px, y);
    }
    cx.lineTo(W, H);
    cx.closePath();
    cx.fill();
  },

  // ---------- 背景の木々 ----------
  bgTrees(G, pal) {
    const cx = this.cx;
    // 森(2章)は密に、他はまばらに
    const x0 = G.camX - this.W; const x1 = G.camX + this.W;
    const step = 130;
    for (let wx = Math.floor(x0 / step) * step; wx < x1; wx += step) {
      const h = hash1(wx * 0.777);
      const inForest = wx > 8200 && wx < 13400;
      const density = inForest ? 0.85 : (wx > 3400 && wx < 8400 ? 0.16 : 0.05);
      if (h > density) continue;
      if (wx > 17600) continue; // 雪山から先は木がない
      const tx = wx + h * 90;
      const px = this.sx(tx, G);
      if (px < -80 || px > this.W + 80) continue;
      const gy = this.groundY(tx, G);
      const th = (70 + h * 90) * this.zoom;
      const tw = th * 0.42;
      cx.fillStyle = pal.near;
      // 幹
      cx.fillRect(px - 2 * this.zoom, gy - th * 0.55, 4 * this.zoom, th * 0.55);
      // 葉(重なった円)
      cx.beginPath();
      cx.arc(px, gy - th * 0.62, tw * 0.55, 0, 6.28);
      cx.arc(px - tw * 0.3, gy - th * 0.45, tw * 0.42, 0, 6.28);
      cx.arc(px + tw * 0.3, gy - th * 0.47, tw * 0.44, 0, 6.28);
      cx.fill();
    }
  },

  // ---------- 地表ディテール(草/雪のきらめき/岬の光) ----------
  groundDetail(G, pal) {
    const cx = this.cx;
    const x0 = G.camX - this.W; const x1 = G.camX + this.W;
    for (let wx = Math.floor(x0 / 26) * 26; wx < x1; wx += 26) {
      const h = hash1(wx * 1.317);
      if (h > 0.6) continue;
      const px = this.sx(wx + h * 20, G);
      if (px < -20 || px > this.W + 20) continue;
      const gy = this.groundY(wx + h * 20, G);
      if (wx > 17600 && wx < 22800) {
        // 雪のきらめき
        const tw = 0.4 + 0.6 * Math.sin(this.time * 2 + h * 40);
        cx.globalAlpha = 0.5 * tw;
        cx.fillStyle = "#ffffff";
        cx.fillRect(px, gy - 2, 2, 2);
        cx.globalAlpha = 1;
      } else if (wx >= 22800) {
        // 岬: 地面に星の光の粒
        const tw = 0.3 + 0.7 * Math.sin(this.time * 1.4 + h * 40);
        cx.globalAlpha = 0.45 * tw;
        cx.fillStyle = "#9fb8ff";
        cx.beginPath(); cx.arc(px, gy - 3 * this.zoom, 1.6 * this.zoom, 0, 6.28); cx.fill();
        cx.globalAlpha = 1;
      } else {
        // 草(風に揺れる)
        const sway = Math.sin(this.time * 1.6 + wx * 0.05) * 2.5;
        const gh = (5 + h * 9) * this.zoom;
        cx.strokeStyle = pal.ground;
        cx.lineWidth = 1.4 * this.zoom;
        cx.beginPath();
        cx.moveTo(px, gy + 1);
        cx.quadraticCurveTo(px + sway * 0.5, gy - gh * 0.6, px + sway, gy - gh);
        cx.stroke();
      }
    }

    // 雪面の足あと(じぶんが あるいた ところにだけ 残る)
    if (!G.epilogue && G.maxX > 17950) {
      const fx1 = Math.min(G.maxX - 26, 22600, G.camX + this.W);
      const fx0 = Math.max(17950, G.camX - this.W);
      cx.fillStyle = "#7e92b0";
      for (let wx = Math.floor(fx0 / 46) * 46; wx < fx1; wx += 46) {
        const h = hash1(wx * 0.531);
        const fwx = wx + h * 10;
        const px = this.sx(fwx, G);
        if (px < -24 || px > this.W + 24) continue;
        const gy = this.groundY(fwx, G);
        cx.globalAlpha = 0.5;
        cx.beginPath();
        cx.ellipse(px, gy + 1.5, 3.6 * this.zoom, 1.6 * this.zoom, 0, 0, 6.28);
        cx.ellipse(px + 10 * this.zoom, gy + 2.2, 3.6 * this.zoom, 1.6 * this.zoom, 0, 0, 6.28);
        cx.fill();
      }
      cx.globalAlpha = 1;
    }
  },

  // ---------- エンティティ ----------
  entity(e, G, pal) {
    const cx = this.cx;
    const px = this.sx(e.x, G);
    if (px < -160 || px > this.W + 160) return;
    const gy = this.groundY(e.x, G);
    const z = this.zoom;

    switch (e.type) {
      case "flower": {
        const sway = Math.sin(this.time * 1.8 + e.x) * 1.5;
        cx.strokeStyle = "#1b2a25";
        cx.lineWidth = 1.6 * z;
        cx.beginPath();
        cx.moveTo(px, gy);
        cx.quadraticCurveTo(px + sway, gy - 10 * z, px + sway, gy - 18 * z);
        cx.stroke();
        const hx = px + sway, hy = gy - 18 * z;
        if (e.state === "bloomed") {
          cx.globalCompositeOperation = "lighter";
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * 6.28 + this.time * 0.2;
            cx.fillStyle = "rgba(255,190,220,0.85)";
            cx.beginPath();
            cx.ellipse(hx + Math.cos(a) * 4.5 * z, hy + Math.sin(a) * 4.5 * z, 3.4 * z, 2.2 * z, a, 0, 6.28);
            cx.fill();
          }
          cx.fillStyle = "rgba(255,250,210,0.95)";
          cx.beginPath(); cx.arc(hx, hy, 2.4 * z, 0, 6.28); cx.fill();
          cx.globalCompositeOperation = "source-over";
        } else {
          cx.fillStyle = "#3f5a50";
          cx.beginPath(); cx.arc(hx, hy, 3.2 * z, 0, 6.28); cx.fill();
        }
        break;
      }
      case "lantern": {
        cx.fillStyle = "#0b0e18";
        cx.fillRect(px - 2 * z, gy - 52 * z, 4 * z, 52 * z);
        cx.fillRect(px - 9 * z, gy - 58 * z, 18 * z, 8 * z);
        if (e.state === "lit") {
          cx.globalCompositeOperation = "lighter";
          const g = cx.createRadialGradient(px, gy - 50 * z, 0, px, gy - 50 * z, 46 * z);
          g.addColorStop(0, "rgba(255,210,130,0.75)");
          g.addColorStop(1, "rgba(255,210,130,0)");
          cx.fillStyle = g;
          cx.fillRect(px - 46 * z, gy - 96 * z, 92 * z, 92 * z);
          cx.globalCompositeOperation = "source-over";
          cx.fillStyle = "#ffd98a";
          cx.beginPath(); cx.arc(px, gy - 50 * z, 3.5 * z, 0, 6.28); cx.fill();
        } else {
          cx.fillStyle = "#1a2030";
          cx.beginPath(); cx.arc(px, gy - 50 * z, 3.5 * z, 0, 6.28); cx.fill();
        }
        break;
      }
      case "beetle": {
        if (e.state === "gone") break;
        const flip = e.state !== "helped";
        const wig = flip ? Math.sin(this.time * 14) * 2.5 : 0;
        cx.fillStyle = "#141821";
        cx.beginPath();
        cx.ellipse(px, gy - 4 * z, 7 * z, 4.5 * z, 0, 0, 6.28);
        cx.fill();
        cx.strokeStyle = "#141821";
        cx.lineWidth = 1.2 * z;
        for (let i = -1; i <= 1; i++) {
          cx.beginPath();
          if (flip) {
            cx.moveTo(px + i * 4 * z, gy - 7 * z);
            cx.lineTo(px + i * 4 * z + wig, gy - 12 * z);
          } else {
            cx.moveTo(px + i * 4 * z, gy - 2 * z);
            cx.lineTo(px + i * 4 * z, gy);
          }
          cx.stroke();
        }
        break;
      }
      case "bird": {
        if (e.state === "carried" || e.state === "returned") break;
        const hop = Math.abs(Math.sin(this.time * 5)) * 2 * z;
        cx.fillStyle = "#1a1e2c";
        cx.beginPath(); cx.arc(px, gy - 5 * z - hop, 4.5 * z, 0, 6.28); cx.fill();
        cx.beginPath(); cx.arc(px + 3.4 * z, gy - 8 * z - hop, 2.8 * z, 0, 6.28); cx.fill();
        break;
      }
      case "nest": {
        // 大きな木と巣
        cx.fillStyle = "#0a0d16";
        cx.fillRect(px - 7 * z, gy - 150 * z, 14 * z, 150 * z);
        cx.beginPath();
        cx.arc(px, gy - 165 * z, 55 * z, 0, 6.28);
        cx.arc(px - 40 * z, gy - 140 * z, 38 * z, 0, 6.28);
        cx.arc(px + 40 * z, gy - 142 * z, 40 * z, 0, 6.28);
        cx.fill();
        // 巣
        cx.fillStyle = "#2a2418";
        cx.beginPath();
        cx.ellipse(px + 26 * z, gy - 118 * z, 12 * z, 5 * z, 0, 0, 6.28);
        cx.fill();
        if (e.state === "returned") {
          cx.fillStyle = "#1a1e2c";
          cx.beginPath(); cx.arc(px + 26 * z, gy - 122 * z, 3.5 * z, 0, 6.28); cx.fill();
        }
        break;
      }
      case "snail": {
        if (e.state === "helped") break;
        cx.fillStyle = "#232a3a";
        cx.beginPath();
        cx.ellipse(px, gy - 3 * z, 6 * z, 3 * z, 0, 0, 6.28);
        cx.fill();
        cx.strokeStyle = "#2e3a52";
        cx.lineWidth = 2 * z;
        cx.beginPath();
        cx.arc(px + 1 * z, gy - 6 * z, 4 * z, 0, 5.5);
        cx.stroke();
        break;
      }
      case "shelter": {
        cx.fillStyle = "#0a0e1a";
        cx.fillRect(px - 40 * z, gy - 60 * z, 6 * z, 60 * z);
        cx.fillRect(px + 34 * z, gy - 60 * z, 6 * z, 60 * z);
        cx.beginPath();
        cx.moveTo(px - 60 * z, gy - 58 * z);
        cx.lineTo(px, gy - 84 * z);
        cx.lineTo(px + 60 * z, gy - 58 * z);
        cx.closePath();
        cx.fill();
        break;
      }
      case "sign": {
        cx.fillStyle = "#0b0e18";
        cx.fillRect(px - 2 * z, gy - 34 * z, 4 * z, 34 * z);
        cx.fillRect(px - 16 * z, gy - 44 * z, 32 * z, 12 * z);
        break;
      }
      case "vista": {
        // 見晴らしの小さな石standing stone
        cx.fillStyle = "#10141f";
        cx.beginPath();
        cx.moveTo(px - 8 * z, gy);
        cx.lineTo(px - 4 * z, gy - 22 * z);
        cx.lineTo(px + 5 * z, gy - 20 * z);
        cx.lineTo(px + 8 * z, gy);
        cx.closePath();
        cx.fill();
        break;
      }
    }

    // 近づいたときの合図(ふわふわ光る点)
    if (e.prompt && G.nearEntity === e) {
      const py = gy - (e.promptH || 30) * z - Math.sin(this.time * 3) * 3 * z;
      cx.globalCompositeOperation = "lighter";
      cx.fillStyle = "rgba(255,240,200,0.9)";
      cx.beginPath(); cx.arc(px, py, 3.2 * z, 0, 6.28); cx.fill();
      const g = cx.createRadialGradient(px, py, 0, px, py, 14 * z);
      g.addColorStop(0, "rgba(255,240,200,0.5)");
      g.addColorStop(1, "rgba(255,240,200,0)");
      cx.fillStyle = g;
      cx.fillRect(px - 14 * z, py - 14 * z, 28 * z, 28 * z);
      cx.globalCompositeOperation = "source-over";
    }
  },

  // ---------- プレイヤー ----------
  player(G) {
    const cx = this.cx, z = this.zoom;
    const p = G.player;
    const px = this.sx(p.x, G);
    const gy = this.groundY(p.x, G);
    const bob = Math.abs(Math.sin(p.walkPhase)) * 2.2 * z * (p.moving ? 1 : 0);
    const baseY = gy - bob;
    const dir = p.facing;
    // 雪の上では明るい地面に対して濃く、それ以外は少し明るめの黒
    cx.fillStyle = "#0c0f1a";
    cx.strokeStyle = "#0c0f1a";

    // 脚
    const legSwing = Math.sin(p.walkPhase) * 7 * z * (p.moving ? 1 : 0.1);
    cx.lineWidth = 3.4 * z;
    cx.lineCap = "round";
    cx.beginPath();
    cx.moveTo(px, baseY - 22 * z);
    cx.lineTo(px + legSwing, baseY);
    cx.moveTo(px, baseY - 22 * z);
    cx.lineTo(px - legSwing, baseY);
    cx.stroke();

    // 体(マント姿)
    cx.beginPath();
    cx.moveTo(px - 9 * z, baseY - 20 * z);
    cx.quadraticCurveTo(px - 7 * z, baseY - 46 * z, px, baseY - 48 * z);
    cx.quadraticCurveTo(px + 7 * z, baseY - 46 * z, px + 9 * z, baseY - 20 * z);
    cx.closePath();
    cx.fill();

    // 頭とフード
    cx.beginPath();
    cx.arc(px + dir * 1.5 * z, baseY - 52 * z, 7.5 * z, 0, 6.28);
    cx.fill();

    // マフラー(風になびく)— 世界で唯一の暖色をプレイヤーに
    const flow = Math.sin(this.time * 3) * 3 * z;
    cx.strokeStyle = "#b8524a";
    cx.lineWidth = 3.6 * z;
    cx.beginPath();
    cx.moveTo(px + dir * 2 * z, baseY - 45 * z);
    cx.quadraticCurveTo(px - dir * 10 * z, baseY - 43 * z + flow * 0.4, px - dir * 17 * z, baseY - 38 * z + flow);
    cx.stroke();

    // ホシを温めているとき: 手のひらを前に
    if (p.warming) {
      cx.fillStyle = "#0c0f1a";
      cx.beginPath();
      cx.arc(px + dir * 13 * z, baseY - 34 * z, 4 * z, 0, 6.28);
      cx.arc(px + dir * 17 * z, baseY - 31 * z, 4 * z, 0, 6.28);
      cx.fill();
    }

    // 鳥を運んでいるとき
    if (G.carryingBird) {
      cx.fillStyle = "#1a1e2c";
      cx.beginPath();
      cx.arc(px + dir * 12 * z, baseY - 36 * z, 4 * z, 0, 6.28);
      cx.fill();
    }
  },

  // ---------- ホシ ----------
  hoshi(G, pal) {
    const cx = this.cx, z = this.zoom;
    const h = G.hoshi;
    const px = this.sx(h.x, G);
    const py = this.sy(h.y, G);
    const glow = h.glow; // 0..1
    const r = (26 + glow * 30) * z * (1 + 0.06 * Math.sin(this.time * 2.4));

    cx.globalCompositeOperation = "lighter";
    // 外側の光
    const g = cx.createRadialGradient(px, py, 0, px, py, r * 2.2);
    g.addColorStop(0, `rgba(255,236,180,${0.55 * (0.25 + glow * 0.75)})`);
    g.addColorStop(0.5, `rgba(255,214,140,${0.18 * (0.25 + glow * 0.75)})`);
    g.addColorStop(1, "rgba(255,214,140,0)");
    cx.fillStyle = g;
    cx.fillRect(px - r * 2.2, py - r * 2.2, r * 4.4, r * 4.4);

    // 十字のきらめき(ゆっくり回る)
    const a = this.time * 0.5;
    cx.strokeStyle = `rgba(255,246,214,${0.35 + glow * 0.4})`;
    cx.lineWidth = 1.6 * z;
    const sr = r * 0.85;
    cx.beginPath();
    cx.moveTo(px + Math.cos(a) * sr, py + Math.sin(a) * sr);
    cx.lineTo(px - Math.cos(a) * sr, py - Math.sin(a) * sr);
    cx.moveTo(px + Math.cos(a + 1.57) * sr, py + Math.sin(a + 1.57) * sr);
    cx.lineTo(px - Math.cos(a + 1.57) * sr, py - Math.sin(a + 1.57) * sr);
    cx.stroke();

    // 核
    cx.fillStyle = `rgba(255,252,240,${0.75 + glow * 0.25})`;
    cx.beginPath();
    cx.arc(px, py, (5 + glow * 3.5) * z * (1 + (h.petBounce || 0) * 0.4), 0, 6.28);
    cx.fill();

    cx.globalCompositeOperation = "source-over";
  },

  // ---------- パーティクル ----------
  particles(G) {
    const cx = this.cx, z = this.zoom;
    for (const pt of G.particles) {
      const px = this.sx(pt.x, G);
      const py = this.sy(pt.y, G);
      if (px < -40 || px > this.W + 40 || py < -40 || py > this.H + 40) continue;
      const lifeT = pt.life / pt.maxLife;
      switch (pt.type) {
        case "petal":
          cx.globalAlpha = 0.7 * lifeT;
          cx.fillStyle = "#f2c4d8";
          cx.beginPath();
          cx.ellipse(px, py, 3 * z, 1.8 * z, pt.rot, 0, 6.28);
          cx.fill();
          break;
        case "firefly": {
          const tw = 0.3 + 0.7 * Math.abs(Math.sin(this.time * 2 + pt.seed * 20));
          cx.globalCompositeOperation = "lighter";
          cx.globalAlpha = tw * lifeT;
          cx.fillStyle = "#c8ffa8";
          cx.beginPath(); cx.arc(px, py, 1.8 * z, 0, 6.28); cx.fill();
          cx.globalCompositeOperation = "source-over";
          break;
        }
        case "rain":
          cx.globalAlpha = 0.35;
          cx.strokeStyle = "#8fa8cc";
          cx.lineWidth = 1;
          cx.beginPath();
          cx.moveTo(px, py);
          cx.lineTo(px - 2 * z, py + 12 * z);
          cx.stroke();
          break;
        case "snow":
          cx.globalAlpha = 0.8 * lifeT;
          cx.fillStyle = "#eef2fa";
          cx.beginPath(); cx.arc(px, py, pt.size * z, 0, 6.28); cx.fill();
          break;
        case "spark":
          cx.globalCompositeOperation = "lighter";
          cx.globalAlpha = lifeT;
          cx.fillStyle = "#ffe9b0";
          cx.beginPath(); cx.arc(px, py, 2.2 * z * lifeT, 0, 6.28); cx.fill();
          cx.globalCompositeOperation = "source-over";
          break;
        case "stardust":
          cx.globalCompositeOperation = "lighter";
          cx.globalAlpha = 0.6 * lifeT;
          cx.fillStyle = "#ffedbe";
          cx.beginPath(); cx.arc(px, py, 1.6 * z * lifeT, 0, 6.28); cx.fill();
          cx.globalCompositeOperation = "source-over";
          break;
        case "breath": {
          const gr = 1 - lifeT; // ひろがりながら きえる
          cx.globalAlpha = 0.5 * lifeT;
          cx.fillStyle = "#ffffff";
          cx.beginPath();
          cx.arc(px, py, (2.2 + gr * 6) * z, 0, 6.28);
          cx.arc(px + 4 * z * (pt.vx > 0 ? 1 : -1) * gr, py - 2 * z * gr, (1.6 + gr * 4) * z, 0, 6.28);
          cx.fill();
          break;
        }
      }
      cx.globalAlpha = 1;
    }
  },
};
