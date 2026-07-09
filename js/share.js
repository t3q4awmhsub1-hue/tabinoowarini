"use strict";
/* =========================================================
   たびのおわりに — share.js
   旅の記録カードを生成し、Xやネイティブ共有へ渡す。
   「スコア」ではなく「ホシのことを、だれかに つたえる」体験。
   カードは Canvas で手続き的に描画(画像アセットなし)。
   ========================================================= */

// 旅人のタイプ定義
const TRAVELER_TYPES = {
  love:     { title: "あいを そそいだ ひと", accent: "#ffb0c8",
              line: "ホシを なんども なで、みんなを たすけた。\nあなたの てのひらは、あたたかかった。" },
  gentle:   { title: "やさしい ひと", accent: "#ffd0a0",
              line: "こまってる こを、ひとりも\nおいて いかなかった ひと。" },
  kind:     { title: "まっすぐで やさしい ひと", accent: "#ffe0a8",
              line: "だれも みていなくても、\nそっと てを さしのべた ひと。" },
  quiet:    { title: "しずかな ひと", accent: "#a8d8ff",
              line: "たちどまり、みみを すませ、\nただ そばに いた ひと。" },
  brave:    { title: "おそれない ひと", accent: "#b0c4ff",
              line: "くらいみちも、あめの なかも、\nまっすぐ まえへ すすんだ ひと。" },
  watcher:  { title: "みまもる ひと", accent: "#c8c0ff",
              line: "そっと となりに いて、\nじっと みつめて いた ひと。" },
  dreamer:  { title: "ゆめみる ひと", accent: "#c0ffe0",
              line: "けしきの まえで、じかんを\nわすれて いた ひと。" },
  together: { title: "ともに あるいた ひと", accent: "#fff0c0",
              line: "はじめから おわりまで、\nホシと ともに あるいた ひと。" },
};

const Share = {
  panel: null,
  previewCanvas: null,
  lastCard: null,   // { blob, dataURL, type }

  // ---- タイプ診断 ----
  computeType(s) {
    const kindness = (s.helpedBeetle ? 1 : 0) + (s.helpedBird ? 1 : 0) + (s.helpedSnail ? 1 : 0);
    const courage = (s.forkChoice === "dark" ? 1 : 0) + (s.rainChoice === "go" ? 1 : 0);
    const calm = (s.rainChoice === "wait" ? 1 : 0) + (s.lingerTotal >= 8 ? 1 : 0);
    const affection = s.petCount;

    let key;
    if (affection >= 12 && kindness >= 2) key = "love";
    else if (kindness === 3 && affection >= 1) key = "gentle";
    else if (kindness === 3) key = "kind";
    else if (calm >= 2) key = "quiet";
    else if (courage === 2) key = "brave";
    else if (affection === 0 && kindness <= 1) key = "watcher";
    else if (s.lingerTotal >= 8) key = "dreamer";
    else key = "together";

    return Object.assign({ key }, TRAVELER_TYPES[key]);
  },

  // ---- 6つの星(章ごとの関わり) ----
  // それぞれ「そこで やさしさを えらんだか」で明るさが決まる
  constellation(s) {
    return [
      s.firstAnswer === "yes",           // 出会いに、まっすぐ うなずいた
      s.flowersBloomed >= 1,             // 花を さかせた
      s.helpedBeetle || s.helpedBird,    // 森で 生き物を たすけた
      s.lanternsLit >= 1,                // 灯りを ともした
      s.rainChoice === "wait",           // 雨の日、まった
      s.warmHoldTotal > 3,               // 雪山で 手を あたためた
    ];
  },

  // ---- ツイート本文(ネタバレなし) ----
  buildTweetText(s, type) {
    const marks = this.constellation(s).map(b => (b ? "✦" : "·")).join("");
    return [
      "たびのおわりに",
      "",
      `わたしは「${type.title}」だったみたい。`,
      marks,
      "",
      "ちいさな ほしと あるいた、いちどきりの たび。",
    ].join("\n");
  },

  shareURL() {
    // クエリやハッシュを除いた、デプロイ先の素のURL
    return location.origin + location.pathname;
  },

  /* =========================================================
     カード描画(1200 x 675, OG標準比)
     ========================================================= */
  renderCard(s, type) {
    const W = 1200, H = 675;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const cx = cv.getContext("2d");

    // 背景: 夜空
    const sky = cx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#04060e");
    sky.addColorStop(0.6, "#0a1024");
    sky.addColorStop(1, "#111a38");
    cx.fillStyle = sky;
    cx.fillRect(0, 0, W, H);

    // 遠くの丘
    cx.fillStyle = "#0c1430";
    cx.beginPath();
    cx.moveTo(0, H);
    for (let x = 0; x <= W; x += 20) {
      const y = H - 70 - Math.sin(x * 0.004 + 1) * 30 - Math.sin(x * 0.011) * 14;
      cx.lineTo(x, y);
    }
    cx.lineTo(W, H); cx.closePath(); cx.fill();

    // 散らばる星(固定配置)
    cx.fillStyle = "#dfe8ff";
    for (let i = 0; i < 90; i++) {
      const hx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hy = (Math.sin(i * 78.233) * 12543.987) % 1;
      const x = (Math.abs(hx) * W);
      const y = (Math.abs(hy) * (H - 140));
      const r = (Math.abs(Math.sin(i * 3.1)) * 1.4) + 0.4;
      cx.globalAlpha = 0.25 + Math.abs(Math.sin(i * 2.3)) * 0.5;
      cx.beginPath(); cx.arc(x, y, r, 0, 6.28); cx.fill();
    }
    cx.globalAlpha = 1;

    // ---- あなたの星座(6つ、ゆるやかな弧) ----
    const stars = this.constellation(s);
    const cxs = [];
    const baseY = 250, arc = 46;
    for (let i = 0; i < 6; i++) {
      const px = 250 + i * 140;
      const py = baseY - Math.sin((i / 5) * Math.PI) * arc + (i % 2) * 18;
      cxs.push({ x: px, y: py, on: stars[i] });
    }
    // 明るい星どうしを線でつなぐ
    cx.strokeStyle = "rgba(180,200,255,0.35)";
    cx.lineWidth = 1.5;
    cx.beginPath();
    let started = false;
    for (const p of cxs) {
      if (p.on) {
        if (!started) { cx.moveTo(p.x, p.y); started = true; }
        else cx.lineTo(p.x, p.y);
      }
    }
    cx.stroke();
    // 星本体
    for (const p of cxs) {
      if (p.on) {
        cx.globalCompositeOperation = "lighter";
        const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 26);
        g.addColorStop(0, type.accent);
        g.addColorStop(1, "rgba(0,0,0,0)");
        cx.fillStyle = g;
        cx.beginPath(); cx.arc(p.x, p.y, 26, 0, 6.28); cx.fill();
        cx.globalCompositeOperation = "source-over";
        cx.fillStyle = "#fffdf6";
        cx.beginPath(); cx.arc(p.x, p.y, 4.5, 0, 6.28); cx.fill();
      } else {
        cx.fillStyle = "rgba(150,165,200,0.35)";
        cx.beginPath(); cx.arc(p.x, p.y, 2.2, 0, 6.28); cx.fill();
      }
    }

    const font = '"Hiragino Maru Gothic ProN","BIZ UDGothic","Yu Gothic","Meiryo",sans-serif';
    cx.textAlign = "center";

    // タイトルラベル
    cx.fillStyle = "rgba(200,212,240,0.7)";
    cx.font = `24px ${font}`;
    cx.fillText("わたしは", W / 2, 372);

    // タイプ名(主役)
    cx.fillStyle = "#f2f5ff";
    cx.font = `52px ${font}`;
    cx.shadowColor = type.accent;
    cx.shadowBlur = 24;
    cx.fillText(`「${type.title}」`, W / 2, 436);
    cx.shadowBlur = 0;

    // 詩の一行
    cx.fillStyle = "rgba(198,208,235,0.9)";
    cx.font = `23px ${font}`;
    const lines = type.line.split("\n");
    lines.forEach((ln, i) => cx.fillText(ln, W / 2, 486 + i * 34));

    // フッター
    cx.fillStyle = "rgba(150,165,205,0.75)";
    cx.font = `22px ${font}`;
    cx.fillText("た び の お わ り に", W / 2, H - 42);
    cx.fillStyle = "rgba(120,135,175,0.6)";
    cx.font = `16px ${font}`;
    cx.fillText("ちいさな ほしと あるく、いちどきりの たび", W / 2, H - 16);

    return cv;
  },

  /* =========================================================
     表示と共有アクション
     ========================================================= */
  show() {
    if (!this.panel) this.build();
    const s = Memory.stats;
    const type = this.computeType(s);
    const cv = this.renderCard(s, type);
    this.lastCard = { type };

    // プレビューへ反映
    const ctx = this.previewCanvas.getContext("2d");
    this.previewCanvas.width = cv.width;
    this.previewCanvas.height = cv.height;
    ctx.drawImage(cv, 0, 0);

    // blob化(保存・ネイティブ共有用)
    cv.toBlob((blob) => { this.lastCard.blob = blob; }, "image/png");
    this.lastCard.dataURL = cv.toDataURL("image/png");

    // モバイルでファイル共有できるならネイティブボタンを見せる
    const canFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob()], "x.png")] }));
    this.panel.querySelector("#share-native").style.display = canFiles ? "" : "none";

    this.panel.classList.remove("hidden");
    requestAnimationFrame(() => this.panel.classList.add("visible"));
  },

  hide() {
    if (this.panel) this.panel.classList.remove("visible");
    setTimeout(() => { if (this.panel) this.panel.classList.add("hidden"); }, 800);
  },

  openX() {
    const s = Memory.stats;
    const type = this.lastCard ? this.lastCard.type : this.computeType(s);
    const text = this.buildTweetText(s, type);
    const url = "https://twitter.com/intent/tweet"
      + "?text=" + encodeURIComponent(text)
      + "&hashtags=" + encodeURIComponent("たびのおわりに")
      + "&url=" + encodeURIComponent(this.shareURL());
    window.open(url, "_blank", "noopener");
  },

  download() {
    if (!this.lastCard) return;
    const a = document.createElement("a");
    a.href = this.lastCard.dataURL;
    a.download = "tabi-no-owari.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  async shareNative() {
    if (!this.lastCard || !this.lastCard.blob) return;
    const s = Memory.stats;
    const type = this.lastCard.type;
    const file = new File([this.lastCard.blob], "tabi-no-owari.png", { type: "image/png" });
    try {
      await navigator.share({
        files: [file],
        text: this.buildTweetText(s, type),
        url: this.shareURL(),
      });
    } catch (e) { /* キャンセルは無視 */ }
  },

  build() {
    const p = document.createElement("div");
    p.id = "share-panel";
    p.className = "hidden";
    p.innerHTML = `
      <div class="share-inner">
        <p class="share-lead">ホシのことを、だれかに つたえますか?</p>
        <canvas id="share-preview"></canvas>
        <div class="share-buttons">
          <button id="share-x" class="soft-btn">X で つたえる</button>
          <button id="share-native" class="soft-btn">シェア</button>
          <button id="share-dl" class="soft-btn">カードを ほぞん</button>
        </div>
        <button id="share-close" class="share-close">とじる</button>
      </div>`;
    document.body.appendChild(p);
    this.panel = p;
    this.previewCanvas = p.querySelector("#share-preview");
    p.querySelector("#share-x").addEventListener("click", () => this.openX());
    p.querySelector("#share-native").addEventListener("click", () => this.shareNative());
    p.querySelector("#share-dl").addEventListener("click", () => this.download());
    p.querySelector("#share-close").addEventListener("click", () => this.hide());
  },
};

// const はレキシカルグローバルで window に載らないため、
// game.js の `if (window.Share)` ガードが常に偽になる。明示的に登録する。
window.Share = Share;
