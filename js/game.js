"use strict";
/* =========================================================
   たびのおわりに — game.js
   ゲーム本体: 入力・会話・イベント・記録・フィナーレ
   ========================================================= */

// ---------- ゲーム状態 ----------
const G = {
  state: "title",   // title | play | ascend | end | epilogue
  player: { x: 200, facing: 1, moving: false, walkPhase: 0, warming: false },
  hoshi: { x: 1050, y: 0, glow: 0.45, glowTarget: 0.9, petBounce: 0, following: false },
  camX: 330, camElev: 0,   // タイトルでは旅人を画面左寄りに見せる(開始後カメラが静かに追従する)
  chapter: 0,
  maxX: 200,
  entities: [],
  particles: [],
  darkness: 0,
  fade: 0,   // タイトル画面では世界を透かして見せる(開始時に各モードが 1 に設定し直す)
  bubble: { text: "", alpha: 0, queue: [], timer: 0 },
  chapterCard: { text: "", alpha: 0, timer: 0 },
  endCard: { text: "", alpha: 0 },
  nearEntity: null,
  carryingBird: false,
  frozen: true,
  warmth: 1, warmZone: false, hoshiDark: false,
  finalStar: 0,
  epilogue: false,
  cine: { t: 0, said: false, ended: false },
  idleTimer: 0,
  rain: 0, snow: 0,
  meetTimerOn: false, meetTimer: 0,
  forestTimerOn: false,
};

const PET_LINES = ["ふふ。", "くすぐったい。", "えへへ。", "……もっと。", "あったかい ゆび。"];
// たくさん なでてくれた ひとにだけ、すこし ふかい ことば
const PET_LINES_MANY = [
  "……きみの て、もう おぼえたよ。",
  "なんかいでも、いいよ。",
  "……ずっと こうして いられたら いいのに。",
];
const VISTAS = [{ x: 6800, r: 260 }, { x: 21900, r: 280 }, { x: 24050, r: 300 }];

// ---------- 会話エンジン ----------
const Dlg = {
  box: null, textEl: null, nextEl: null,
  lines: [], idx: 0, shown: 0, active: false, cb: null,

  init() {
    this.box = document.getElementById("dialogue-box");
    this.textEl = document.getElementById("dialogue-text");
    this.nextEl = document.getElementById("dialogue-next");
    this.box.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.advance(); });
  },
  play(lines, cb) {
    this.lines = lines; this.idx = 0; this.shown = 0;
    this.active = true; this.cb = cb || null;
    G.frozen = true;
    this.box.classList.remove("hidden");
    this.applyLine();
  },
  applyLine() {
    const ln = this.lines[this.idx];
    this.textEl.style.color = ln.who === "n" ? "#a8b0cc" : "#dfe5f5";
    this.textEl.style.fontStyle = "normal";
    this.shown = 0;
  },
  update(dt) {
    if (!this.active) return;
    const full = this.lines[this.idx].t;
    if (this.shown < full.length) {
      this.shown = Math.min(full.length, this.shown + dt * 32);
      this.textEl.textContent = full.slice(0, Math.floor(this.shown));
      this.nextEl.style.visibility = "hidden";
    } else {
      this.textEl.textContent = full;
      this.nextEl.style.visibility = "visible";
    }
  },
  advance() {
    if (!this.active) return;
    const full = this.lines[this.idx].t;
    if (this.shown < full.length) { this.shown = full.length; return; }
    Aud.tick();
    this.idx++;
    if (this.idx >= this.lines.length) {
      this.active = false;
      this.box.classList.add("hidden");
      G.frozen = false;
      const cb = this.cb; this.cb = null;
      if (cb) cb();
    } else {
      this.applyLine();
    }
  },
};

// ---------- 選択肢 ----------
const Choice = {
  active: false,
  show(def, cb) {
    this.active = true;
    G.frozen = true;
    const box = document.getElementById("choice-box");
    const txt = document.getElementById("choice-text");
    const btns = document.getElementById("choice-buttons");
    txt.textContent = def.text;
    btns.innerHTML = "";
    [def.a, def.b].forEach((label, i) => {
      const b = document.createElement("button");
      b.className = "soft-btn";
      b.textContent = label;
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", () => {
        Aud.tick();
        box.classList.add("hidden");
        this.active = false;
        G.frozen = false;
        cb(i);
      });
      btns.appendChild(b);
    });
    box.classList.remove("hidden");
  },
};

// ---------- ヒント・つぶやき ----------
let hintTimer = 0;
function showHint(text, dur) {
  const el = document.getElementById("hint");
  el.textContent = text;
  el.classList.remove("hidden");
  el.style.opacity = 1;
  hintTimer = dur || 6;
}
function updateHint(dt) {
  if (hintTimer > 0) {
    hintTimer -= dt;
    if (hintTimer <= 0) document.getElementById("hint").style.opacity = 0;
  }
}
function say(text, dur) {
  G.bubble.queue.push({ text, dur: dur || 3.6 });
}
function sayLines(lines) { for (const l of lines) say(l.t, 4.2); }
function updateBubble(dt) {
  const b = G.bubble;
  if (b.timer > 0) {
    b.timer -= dt;
    b.alpha = Math.min(1, b.alpha + dt * 3);
    if (b.timer <= 0.6) b.alpha = Math.max(0, b.timer / 0.6);
  } else if (b.queue.length > 0 && !Dlg.active) {
    const nx = b.queue.shift();
    b.text = nx.text; b.timer = nx.dur; b.alpha = 0;
  } else {
    b.alpha = Math.max(0, b.alpha - dt * 3);
  }
}

// ---------- エンティティ ----------
function buildEntities() {
  const E = [];
  // 花のつぼみ(1章)
  for (const fx of [4050, 4400, 4750, 5050, 5600, 6150, 6550, 7300]) {
    E.push({ type: "flower", x: fx, state: "bud", prompt: true, promptH: 30, id: "fl" + fx });
  }
  E.push({ type: "beetle", x: 5300, state: "flip", prompt: true, promptH: 22, id: "beetle" });
  E.push({ type: "vista", x: 6800, state: "", id: "vista1" });
  E.push({ type: "sign", x: 7950, state: "", id: "sign1" });
  // 森の灯り
  for (const lx of [9200, 10100, 11900, 12700]) {
    E.push({ type: "lantern", x: lx, state: "unlit", prompt: true, promptH: 66, id: "ln" + lx });
  }
  E.push({ type: "bird", x: 10800, state: "ground", prompt: true, promptH: 22, id: "bird" });
  E.push({ type: "nest", x: 11650, state: "empty", prompt: false, promptH: 130, id: "nest" });
  E.push({ type: "shelter", x: 14400, state: "", id: "shelter" });
  E.push({ type: "snail", x: 15800, state: "wait", prompt: true, promptH: 20, id: "snail" });
  E.push({ type: "vista", x: 21900, state: "", id: "vista2" });
  G.entities = E;
}
function ent(id) { return G.entities.find(e => e.id === id); }

// エンティティに触れたとき
function interact(e) {
  const s = Memory.stats;
  switch (e.type) {
    case "flower":
      if (e.state === "bud") {
        e.state = "bloomed"; e.prompt = false;
        s.flowersBloomed++;
        Aud.bloom();
        burst(e.x, elev(e.x) + 18, "spark", 6);
        if (!Memory.flags.firstBloom) {
          Memory.flags.firstBloom = true;
          sayLines(SCRIPT.firstBloom);
        }
      }
      break;
    case "beetle":
      if (e.state === "flip") {
        e.state = "helped"; e.prompt = false;
        s.helpedBeetle = true;
        Aud.chirp();
        setTimeout(() => { e.state = "gone"; }, 2500);
        sayLines(SCRIPT.beetleHelped);
      }
      break;
    case "lantern":
      if (e.state === "unlit") {
        e.state = "lit"; e.prompt = false;
        s.lanternsLit++;
        Aud.lantern();
        if (!Memory.flags.firstLantern) {
          Memory.flags.firstLantern = true;
          sayLines(SCRIPT.lanternFirst);
        }
      }
      break;
    case "bird":
      if (e.state === "ground") {
        e.state = "carried"; e.prompt = false;
        G.carryingBird = true;
        const nest = ent("nest");
        nest.prompt = true;
        sayLines(SCRIPT.birdCarry);
      }
      break;
    case "nest":
      if (G.carryingBird) {
        G.carryingBird = false;
        e.state = "returned"; e.prompt = false;
        s.helpedBird = true;
        Aud.chirp();
        Dlg.play(SCRIPT.birdReturn);
      }
      break;
    case "snail":
      if (e.state === "wait") {
        e.state = "helped"; e.prompt = false;
        s.helpedSnail = true;
        Aud.bloom();
        sayLines(SCRIPT.snailHelped);
      }
      break;
  }
}

// ---------- 自動イベント(x座標を越えたら一度だけ発火) ----------
const AUTO_EVENTS = [
  {
    x: 3650, id: "hanaEnter",
    fn() { sayLines(SCRIPT.hanaEnter); showHint(SCRIPT.hintInteract, 6); }
  },
  {
    x: 6600, id: "vistaHint",
    fn() { showHint(SCRIPT.vistaHint, 5); }
  },
  {
    x: 7900, id: "fork",
    fn() {
      Choice.show(SCRIPT.forkChoice, (i) => {
        Memory.stats.forkChoice = i === 0 ? "dark" : "light";
        sayLines(i === 0 ? SCRIPT.forkShort : SCRIPT.forkLong);
      });
    }
  },
  {
    x: 8450, id: "moriEnter",
    fn() { Dlg.play(SCRIPT.moriEnter); }
  },
  {
    x: 12900, id: "moriObserve",
    fn() {
      const hes = Memory.stats.hesitationForest >= 2;
      Dlg.play(hes ? SCRIPT.moriObserveHesitant : SCRIPT.moriObserveBold);
    }
  },
  {
    x: 13300, id: "ameEnter",
    fn() { Dlg.play(SCRIPT.ameEnter); }
  },
  {
    x: 14300, id: "shelter",
    fn() {
      Choice.show(SCRIPT.shelterChoice, (i) => {
        if (i === 0) {
          Memory.stats.rainChoice = "wait";
          G.frozen = true;
          fadeTo(0.75, 1.6, () => {
            setTimeout(() => {
              fadeTo(0, 2.2, null);
              Dlg.play(SCRIPT.shelterWait);
            }, 1800);
          });
        } else {
          Memory.stats.rainChoice = "go";
          Dlg.play(SCRIPT.shelterGo);
        }
      });
    }
  },
  {
    x: 17300, id: "ameEnd",
    fn() { sayLines(SCRIPT.ameEnd); }
  },
  {
    x: 17900, id: "yukiEnter",
    fn() {
      Dlg.play(SCRIPT.yukiEnter, () => {
        showHint(SCRIPT.warmHint, 9);
        G.warmZone = true;
      });
    }
  },
  {
    x: 16600, id: "midMemory",
    fn() { Cut.play("midMemory"); }
  },
  {
    x: 21950, id: "summit",
    fn() { G.warmZone = false; G.player.warming = false; Cut.play("summit"); }
  },
  {
    x: 22700, id: "misakiEnter",
    fn() { Dlg.play(SCRIPT.misakiEnter); }
  },
  {
    x: WORLD.capeTip - 60, id: "finale",
    fn() { startFinale(); }
  },
];

// ---------- フィナーレ ----------
function startFinale() {
  G.frozen = true;
  G.player.moving = false;
  const reflection = Memory.buildReflection();
  // 個人化された「わたしは しってる」台詞を、ホシのクローズアップに載せる
  const reflectPanel = Object.assign({}, FINALE.reflectHead, {
    captions: FINALE.reflectIntro.concat(reflection),
  });
  // 真実の紙芝居(アングルが次々に変わる)
  const seq = []
    .concat(FINALE.arrive)
    .concat(FINALE.reveal1)
    .concat(FINALE.reveal2)
    .concat(FINALE.reveal3)
    .concat([reflectPanel])
    .concat(FINALE.farewell);
  Cut.play(seq, () => {
    // 紙芝居の黒から、岬の景色へそっと戻す
    G.fade = 1;
    fadeTo(0, 2.2, () => {
      Choice.show(SCRIPT.finaleChoice, (i) => {
        Memory.stats.finaleAnswer = i === 0 ? "accept" : "refuse";
        Dlg.play(i === 0 ? SCRIPT.finaleAccept : SCRIPT.finaleRefuse, () => {
          Dlg.play(SCRIPT.finale3, () => {
            beginAscend();
          });
        });
      });
    });
  });
}

function beginAscend() {
  G.state = "ascend";
  G.frozen = true;
  G.hoshi.following = false;
  G.cine = { t: 0, said: false, ended: false };
  Aud.ascend();
}

function updateAscend(dt) {
  const c = G.cine;
  c.t += dt;
  const h = G.hoshi;
  // ゆっくり空へ
  h.y += dt * (14 + c.t * 3.2);
  h.glowTarget = 1.4;
  h.x += (G.player.x + 30 - h.x) * dt * 0.3;
  // 光の尾
  if (Math.random() < 0.7) {
    G.particles.push({
      type: "stardust", x: h.x + (Math.random() - 0.5) * 24, y: h.y - 8,
      vx: (Math.random() - 0.5) * 8, vy: -18 - Math.random() * 12,
      life: 2.4, maxLife: 2.4, seed: Math.random(),
    });
  }
  if (c.t > 5.5 && !c.said) {
    c.said = true;
    say(SCRIPT.ascendLast, 4);
  }
  if (c.t > 9) G.finalStar = Math.min(1, G.finalStar + dt * 0.15);
  if (c.t > 13 && !c.ended) {
    c.ended = true;
    fadeTo(1, 5, () => beginEndCards());
  }
}

function beginEndCards() {
  G.state = "end";
  Memory.markCompleted();
  let i = 0;
  const showCard = () => {
    const card = SCRIPT.endCards[i];
    G.endCard.text = card;
    animateCard(() => {
      i++;
      if (i < SCRIPT.endCards.length) showCard();
      else {
        // 最後のカードを永久に残す
        G.endCard.text = SCRIPT.endCards[SCRIPT.endCards.length - 1];
        G.endCard.alpha = 0;
        finalHold();
      }
    });
  };
  showCard();
}
function animateCard(done) {
  G.endCard.alpha = 0;
  let phase = 0, t = 0;
  const iv = setInterval(() => {
    t += 0.05;
    if (phase === 0) {
      G.endCard.alpha = Math.min(1, t / 1.6);
      if (t >= 1.6) { phase = 1; t = 0; }
    } else if (phase === 1) {
      if (t >= 3.2) { phase = 2; t = 0; }
    } else {
      G.endCard.alpha = Math.max(0, 1 - t / 1.4);
      if (t >= 1.4) { clearInterval(iv); done(); }
    }
  }, 50);
}
function finalHold() {
  // 最後: 暗闇にひとつの星と、最後のカード
  let t = 0;
  const iv = setInterval(() => {
    t += 0.05;
    G.endCard.alpha = Math.min(1, t / 2);
    G.finalStar = 1;
    if (t > 2) clearInterval(iv);
  }, 50);
  // しばらくして、そっと「つたえる」を差し出す(物語の余韻を壊さないよう遅れて)
  setTimeout(() => { if (window.Share) Share.show(); }, 7000);
}

// ---------- フェード ----------
let fadeAnim = null;
function fadeTo(target, dur, cb) {
  fadeAnim = { from: G.fade, to: target, t: 0, dur, cb };
}
function updateFade(dt) {
  if (!fadeAnim) return;
  fadeAnim.t += dt;
  const t = Math.min(1, fadeAnim.t / fadeAnim.dur);
  G.fade = fadeAnim.from + (fadeAnim.to - fadeAnim.from) * t;
  if (t >= 1) {
    const cb = fadeAnim.cb; fadeAnim = null;
    if (cb) cb();
  }
}

// ---------- パーティクル ----------
function burst(x, y, type, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28;
    G.particles.push({
      type, x, y,
      vx: Math.cos(a) * 30, vy: Math.sin(a) * 30 + 20,
      life: 0.9, maxLife: 0.9, seed: Math.random(),
    });
  }
}

function updateParticles(dt) {
  const px = G.player.x;
  // 天候・環境ごとの生成
  if (G.state === "play" || G.state === "ascend") {
    // 花びら(1章)
    if (px > 3600 && px < 8400 && Math.random() < dt * 2.5) {
      G.particles.push({
        type: "petal", x: px + (Math.random() - 0.5) * 900, y: elev(px) + 200 + Math.random() * 120,
        vx: -12 - Math.random() * 10, vy: -14 - Math.random() * 8,
        rot: Math.random() * 6.28,
        life: 9, maxLife: 9, seed: Math.random(),
      });
    }
    // 咲かせた花から、ときどき花びらが ひとひら 舞う
    if (Math.random() < dt * 1.1) {
      const blooms = G.entities.filter(e => e.type === "flower" && e.state === "bloomed" && Math.abs(e.x - px) < 700);
      if (blooms.length) {
        const f = blooms[Math.floor(Math.random() * blooms.length)];
        G.particles.push({
          type: "petal", x: f.x, y: elev(f.x) + 20,
          vx: -8 - Math.random() * 12, vy: 4 + Math.random() * 8,
          rot: Math.random() * 6.28,
          life: 3.2, maxLife: 3.2, seed: Math.random(),
        });
      }
    }
    // 蛍(森)
    if (G.darkness > 0.3 && Math.random() < dt * 3) {
      G.particles.push({
        type: "firefly", x: px + (Math.random() - 0.5) * 800, y: elev(px) + 20 + Math.random() * 120,
        vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 8,
        life: 7, maxLife: 7, seed: Math.random(),
      });
    }
    // 雨
    if (G.rain > 0.05) {
      const n = Math.floor(G.rain * 130 * dt);
      for (let i = 0; i < n; i++) {
        const wx = px + (Math.random() - 0.5) * 1100;
        G.particles.push({
          type: "rain", x: wx, y: elev(px) + 320,
          vx: -30, vy: -420,
          life: 1.2, maxLife: 1.2, seed: Math.random(),
        });
      }
    }
    // 雪
    if (G.snow > 0.05) {
      if (Math.random() < dt * G.snow * 26) {
        G.particles.push({
          type: "snow", x: px + (Math.random() - 0.5) * 1100, y: elev(px) + 330,
          vx: -8 - Math.random() * 14, vy: -22 - Math.random() * 16,
          size: 1 + Math.random() * 1.8,
          life: 12, maxLife: 12, seed: Math.random(),
        });
      }
    }
    // 白い吐息(雪山)
    G.breathTimer = (G.breathTimer || 0) + dt;
    if (G.snow > 0.4 && G.breathTimer > 2.2 + Math.random() * 0.8) {
      G.breathTimer = 0;
      G.particles.push({
        type: "breath", x: G.player.x + G.player.facing * 6, y: elev(G.player.x) + 52,
        vx: G.player.facing * 10, vy: 9,
        life: 1.5, maxLife: 1.5, seed: Math.random(),
      });
    }
    // 岬の星屑(のぼっていく光)
    if (px > 22600 && Math.random() < dt * 4) {
      G.particles.push({
        type: "stardust", x: px + (Math.random() - 0.5) * 900, y: elev(px) - 5 + Math.random() * 30,
        vx: (Math.random() - 0.5) * 6, vy: 14 + Math.random() * 14,
        life: 5, maxLife: 5, seed: Math.random(),
      });
    }
    // ホシの尾(移動中)
    if (G.hoshi.following && G.player.moving && Math.random() < dt * 14) {
      G.particles.push({
        type: "stardust", x: G.hoshi.x, y: G.hoshi.y,
        vx: (Math.random() - 0.5) * 10, vy: -6 - Math.random() * 8,
        life: 1.4, maxLife: 1.4, seed: Math.random(),
      });
    }
  }

  // 更新
  for (let i = G.particles.length - 1; i >= 0; i--) {
    const p = G.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.type === "petal") {
      p.vy = -14 + Math.sin(p.life * 3 + p.seed * 10) * 10;
      p.rot += dt * 2;
    }
    if (p.type === "snow") {
      p.vx = -12 + Math.sin(p.life * 1.5 + p.seed * 10) * 10;
    }
    // 蛍は、ホシの光に ゆっくり ひきよせられる
    if (p.type === "firefly" && G.hoshi.following) {
      const dx = G.hoshi.x - p.x, dy = G.hoshi.y - p.y;
      if (Math.abs(dx) < 320) {
        p.vx += Math.sign(dx) * 14 * dt;
        p.vy += Math.sign(dy) * 8 * dt;
        p.vx = Math.max(-30, Math.min(30, p.vx));
        p.vy = Math.max(-20, Math.min(20, p.vy));
      }
    }
    if (p.type === "rain" && p.y < elev(p.x) + 2) { G.particles.splice(i, 1); continue; }
    if (p.type === "petal" && p.y < elev(p.x) + 2) { G.particles.splice(i, 1); continue; }
    if (p.life <= 0 || p.y < -100) G.particles.splice(i, 1);
  }
  if (G.particles.length > 450) G.particles.splice(0, G.particles.length - 450);
}

// ---------- 入力 ----------
const Input = {
  keys: {},
  ptrDown: false, ptrX: 0, ptrY: 0,

  init() {
    window.addEventListener("keydown", (e) => {
      this.keys[e.key] = true;
      if (Cut.active) {
        if (e.key === " " || e.key === "Enter" || e.key === "e" || e.key === "E" || e.key === "ArrowRight") Cut.advance();
        return;
      }
      if (e.key === " " || e.key === "Enter" || e.key === "e" || e.key === "E") {
        if (Dlg.active) { Dlg.advance(); return; }
        if (Choice.active) return;
        if (G.nearEntity) interact(G.nearEntity);
        else if (!Memory.flags.met) tryMeet();
      }
    });
    window.addEventListener("keyup", (e) => { this.keys[e.key] = false; });

    const cv = document.getElementById("game");
    cv.addEventListener("pointerdown", (e) => {
      this.ptrDown = true; this.ptrX = e.clientX; this.ptrY = e.clientY;
      if (Cut.active) { Cut.advance(); return; }
      if (Dlg.active) { Dlg.advance(); return; }
      if (Choice.active) return;
      this.tap(e.clientX, e.clientY);
    });
    window.addEventListener("pointermove", (e) => { this.ptrX = e.clientX; this.ptrY = e.clientY; });
    window.addEventListener("pointerup", () => { this.ptrDown = false; });
    window.addEventListener("pointercancel", () => { this.ptrDown = false; });
    document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
  },

  tap(x, y) {
    if (G.state !== "play" && G.state !== "epilogue") return;
    // ホシをなでる
    const hx = R.sx(G.hoshi.x, G), hy = R.sy(G.hoshi.y, G);
    const dh = Math.hypot(x - hx, y - hy);
    // エンティティへのタップ
    if (G.nearEntity) {
      const ex = R.sx(G.nearEntity.x, G);
      const ey = R.groundY(G.nearEntity.x, G) - (G.nearEntity.promptH || 30) * R.zoom;
      if (Math.hypot(x - ex, y - ey) < 90) { interact(G.nearEntity); return; }
    }
    if (dh < 60 && G.hoshi.following) { petHoshi(); return; }
    if (dh < 80 && !G.hoshi.following && G.state === "play") {
      // 出会いのイベント
      tryMeet();
      return;
    }
  },

  // 移動入力: -1/0/+1
  moveDir() {
    let d = 0;
    if (this.keys["ArrowLeft"] || this.keys["a"] || this.keys["A"]) d -= 1;
    if (this.keys["ArrowRight"] || this.keys["d"] || this.keys["D"]) d += 1;
    if (d === 0 && this.ptrDown && !Dlg.active && !Choice.active) {
      const px = R.sx(G.player.x, G);
      if (this.ptrX < px - 50) d = -1;
      else if (this.ptrX > px + 50) d = 1;
    }
    return d;
  },

  warmHold() {
    return this.keys[" "] || this.ptrDown;
  },
};

function petHoshi() {
  const s = Memory.stats;
  s.petCount++;
  G.hoshi.petBounce = 1;
  Aud.chirp();
  burst(G.hoshi.x, G.hoshi.y, "spark", 5);
  if (s.petCount === 1) {
    say("……!", 2);
  } else if (s.petCount % 4 === 0) {
    const pool = (s.petCount >= 12 && Math.random() < 0.5) ? PET_LINES_MANY : PET_LINES;
    say(pool[Math.floor(Math.random() * pool.length)], 2.8);
  }
}

// ---------- 出会い ----------
function tryMeet() {
  if (Memory.flags.met || G.epilogue || G.state !== "play") return;
  if (Math.abs(G.player.x - G.hoshi.x) > 140) return;
  Memory.flags.met = true;
  Memory.stats.meetHesitation = Math.round(G.meetTimer * 10) / 10;
  G.meetTimerOn = false;
  // 出会いの紙芝居(指が光にふれる)→ 会話
  Cut.play("meeting", () => startMeetDialogue());
}
function startMeetDialogue() {
  Dlg.play(SCRIPT.meet1, () => {
    Choice.show(SCRIPT.meetChoice, (i) => {
      Memory.stats.firstAnswer = i === 0 ? "yes" : "unsure";
      Dlg.play(i === 0 ? SCRIPT.meetYes : SCRIPT.meetNo, () => {
        Dlg.play(SCRIPT.meet2, () => {
          G.hoshi.following = true;
          G.hoshi.glowTarget = 0.9;
          showHint(SCRIPT.hintPet, 6);
          Memory.save(G.player.x, 0);
        });
      });
    });
  });
}

// ---------- メイン更新 ----------
function update(dt) {
  updateFade(dt);
  updateHint(dt);
  updateBubble(dt);
  Dlg.update(dt);
  Aud.update(dt);

  if (G.state === "ascend") { updateAscend(dt); updateHoshiVisual(dt); updateParticles(dt); updateCamera(dt); return; }
  if (G.state === "end") { updateParticles(dt); return; }
  if (G.state !== "play" && G.state !== "epilogue") return;

  const p = G.player;
  const s = Memory.stats;

  // --- 移動 ---
  let dir = 0;
  if (!G.frozen) dir = Input.moveDir();
  let speed = WORLD.playerSpeed;
  if (p.warming) speed *= 0.62;
  if (G.hoshiDark) speed *= 0.45;
  if (dir !== 0) {
    p.x += dir * speed * dt;
    p.facing = dir;
    p.moving = true;
    p.walkPhase += dt * 9;
    G.idleTimer = 0;
  } else {
    p.moving = false;
    G.idleTimer += dt;
  }

  // 移動範囲
  const maxRight = G.epilogue ? 2600 : WORLD.capeTip;
  p.x = Math.max(60, Math.min(maxRight, p.x));

  // ホシと出会うまでは、先へ進めない(素通り防止)
  if (!Memory.flags.met && !G.epilogue) {
    if (p.x > 1250) {
      p.x = 1250;
      if (!Memory.flags.meetWall) {
        Memory.flags.meetWall = true;
        Dlg.play([{ who: "n", t: "とおりすぎようとして、ふと ふりかえった。\nちいさな ひかりが、こちらを みている。" }]);
      }
    }
    if (!Memory.flags.meetNearHint && Math.abs(p.x - G.hoshi.x) < 150) {
      Memory.flags.meetNearHint = true;
      showHint("ちいさな ひかりに ふれてみる(タップ / Eキー)", 7);
    }
  }

  // 逆走の記録
  if (p.x > G.maxX) G.maxX = p.x;
  else if (dir < 0 && G.maxX - p.x > 200) s.backtrackDist += speed * dt;

  // --- 出会い前のタイマー ---
  if (G.meetTimerOn) G.meetTimer += dt;

  // --- 章の判定 ---
  let ch = 0;
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (p.x >= CHAPTERS[i].x0) { ch = i; break; }
  }
  if (ch !== G.chapter && !G.epilogue) {
    G.chapter = ch;
    G.chapterCard.text = CHAPTERS[ch].name;
    G.chapterCard.timer = 4.5;
    Aud.setMood(ch);
    Memory.save(CHAPTERS[ch].x0 + 20, ch);
  }
  // 章タイトルのフェード
  const cc = G.chapterCard;
  if (cc.timer > 0) {
    cc.timer -= dt;
    cc.alpha = cc.timer > 3.5 ? (4.5 - cc.timer) : Math.min(1, cc.timer / 1.2);
  } else cc.alpha = 0;

  // --- 環境(暗さ・雨・雪) ---
  G.darkness = smoothstep(8400, 8900, p.x) * (1 - smoothstep(12900, 13400, p.x));
  // 灯りがともっていれば、そのぶん森がやさしくなる
  G.darkness *= (1 - Memory.stats.lanternsLit * 0.12);

  const rainZone = smoothstep(13250, 13500, p.x) * (1 - smoothstep(17200, 17500, p.x));
  const rainStrength = Memory.stats.rainChoice === "wait" ? 0.4 : 1.0;
  G.rain = rainZone * (Memory.flags.ev_shelter ? rainStrength : 1.0);
  Aud.rainTarget = G.rain;

  G.snow = smoothstep(17800, 18200, p.x) * (1 - smoothstep(22300, 22700, p.x));
  Aud.windTarget = Math.max(G.snow, smoothstep(21000, 22000, p.x) * 0.4);

  // --- 森の入口のためらい測定 ---
  if (!G.forestTimerOn && !Memory.flags.hesForestDone && p.x > 8150 && p.x < 8450) G.forestTimerOn = true;
  if (G.forestTimerOn) {
    if (!p.moving && !Dlg.active && p.x < 8460) s.hesitationForest += dt;
    if (p.x > 8500) { G.forestTimerOn = false; Memory.flags.hesForestDone = true; }
  }

  // --- 景色ポイントの佇み ---
  for (const v of VISTAS) {
    if (Math.abs(p.x - v.x) < v.r && !p.moving && !Dlg.active && !Choice.active) {
      s.lingerTotal += dt;
    }
  }

  // --- 雪山の温め ---
  if (G.warmZone) {
    p.warming = Input.warmHold() && !G.frozen;
    if (p.warming) {
      G.warmth = Math.min(1, G.warmth + dt * 0.28);
      s.warmHoldTotal += dt;
      if (Math.random() < dt * 1.2) {
        const wl = SCRIPT.warmLines;
        if (Math.random() < 0.25) say(wl[Math.floor(Math.random() * wl.length)], 3);
      }
    } else {
      G.warmth = Math.max(0, G.warmth - dt * 0.06);
    }
    if (G.warmth <= 0 && !G.hoshiDark) {
      G.hoshiDark = true;
      s.warmLapses++;
      Dlg.play(SCRIPT.warmLapse);
    }
    if (G.hoshiDark && G.warmth > 0.35) G.hoshiDark = false;
    G.hoshi.glowTarget = G.hoshiDark ? 0.05 : 0.25 + G.warmth * 0.55;
  } else if (!G.epilogue) {
    G.warmth = 1;
    p.warming = false;
    // 章ごとの光の強さ
    if (G.rain > 0.3) G.hoshi.glowTarget = 0.45;
    else if (p.x > 22600) G.hoshi.glowTarget = 1.1;
    else if (G.hoshi.following) G.hoshi.glowTarget = 0.9;
  }

  // --- 自動イベント ---
  if (!Dlg.active && !Choice.active && !G.epilogue) {
    for (const ev of AUTO_EVENTS) {
      if (!Memory.flags["ev_" + ev.id] && p.x >= ev.x) {
        Memory.flags["ev_" + ev.id] = true;
        ev.fn();
        break;
      }
    }
  }

  // --- 歩きながらの、ホシのつぶやき(章ごとに一度ずつ) ---
  if (!G.epilogue && Memory.flags.met && !Dlg.active && !Choice.active && !G.frozen
      && p.moving && G.bubble.timer <= 0 && G.bubble.queue.length === 0) {
    G.ambientTimer = (G.ambientTimer || 0) + dt;
    if (G.ambientTimer > 16) {
      G.ambientTimer = 0;
      const pool = SCRIPT.ambient[G.chapter] || [];
      for (let i = 0; i < pool.length; i++) {
        if (!Memory.flags["amb_" + G.chapter + "_" + i]) {
          Memory.flags["amb_" + G.chapter + "_" + i] = true;
          // 行数に応じて、読み切れる長さだけ とどまる
          say(pool[i], 3.6 + pool[i].split("\n").length * 1.4);
          break;
        }
      }
    }
  }

  // --- 近くの interactable ---
  G.nearEntity = null;
  let best = 120;
  for (const e of G.entities) {
    if (!e.prompt) continue;
    const d = Math.abs(e.x - p.x);
    if (d < best) { best = d; G.nearEntity = e; }
  }

  // --- エピローグの特別処理 ---
  if (G.epilogue) updateEpilogue(dt);

  updateHoshiVisual(dt);
  updateParticles(dt);
  updateCamera(dt);
}

// ---------- ホシの動き ----------
function updateHoshiVisual(dt) {
  const h = G.hoshi;
  const p = G.player;
  h.glow += (h.glowTarget - h.glow) * Math.min(1, dt * 1.5);
  h.petBounce = Math.max(0, h.petBounce - dt * 2.5);

  if (G.state === "ascend") return;

  if (h.following) {
    let tx, ty;
    if (p.warming) {
      tx = p.x + p.facing * 16;
      ty = elev(p.x) + 32;
    } else {
      tx = p.x + p.facing * 46;
      ty = elev(tx) + 72 + Math.sin(performance.now() * 0.0016) * 7;
    }
    h.x += (tx - h.x) * Math.min(1, dt * 2.6);
    h.y += (ty - h.y) * Math.min(1, dt * 3.2);
  } else if (!Memory.flags.met) {
    // まだ草の中に落ちている
    h.y = elev(h.x) + 13 + Math.sin(performance.now() * 0.002) * 2;
    h.glowTarget = 0.4 + Math.sin(performance.now() * 0.0012) * 0.12;
  }
}

// ---------- カメラ ----------
function updateCamera(dt) {
  const p = G.player;
  const targetX = p.x + p.facing * 55;
  G.camX += (targetX - G.camX) * Math.min(1, dt * 2.2);
  const targetE = elev(p.x);
  G.camElev += (targetE - G.camElev) * Math.min(1, dt * 2.0);
}

// ---------- エピローグ ----------
function updateEpilogue(dt) {
  const p = G.player;
  if (!Memory.flags.epiStar && Math.abs(p.x - 1050) < 100) {
    Memory.flags.epiStar = true;
    // 台詞を閉じた瞬間、ほんとうに星がまばたきする
    Dlg.play([{ who: "n", t: SCRIPT.epilogueStar }], () => { G.starWink = 2.4; });
  }
  if (G.starWink > 0) G.starWink -= dt;
  if (!Memory.flags.epiSecret && G.idleTimer > 12) {
    Memory.flags.epiSecret = true;
    say(SCRIPT.epilogueSecret, 4.5);
    say(SCRIPT.epilogueSecret2, 5);
    // 再訪の余韻のあと、そっとカードを差し出す
    setTimeout(() => { if (window.Share && G.epilogue) Share.show(); }, 11000);
  }
  G.finalStar = 1;
  G.hoshi.glowTarget = 0;
  G.hoshi.glow = 0;
  // ささやきがプレイヤーの頭上あたりから聞こえるように
  G.hoshi.x = p.x;
  G.hoshi.y = elev(p.x) + 78;
}

// ---------- 起動 ----------
function boot() {
  R.init(document.getElementById("game"));
  Dlg.init();
  Input.init();
  buildEntities();

  const save = Memory.load();
  const titleBtn = document.getElementById("start-btn");
  const notice = document.querySelector(".notice");
  const subtitle = document.querySelector(".subtitle");

  let mode = "new";
  if (save && save.completed) {
    mode = "epilogue";
    titleBtn.textContent = "のはらへ";
    subtitle.textContent = "";
    notice.innerHTML = "たびは、もう おわっています。";
  } else if (save && save.progressX > 1500 && save.flags && save.flags.met) {
    mode = "resume";
    titleBtn.textContent = "つづきから";
  }

  titleBtn.addEventListener("click", () => {
    Aud.init();
    document.getElementById("title-screen").classList.add("fading");
    setTimeout(() => document.getElementById("title-screen").classList.add("hidden"), 2600);
    startGame(mode, save);
  });

  // タブを離れるときに進行を保存
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && G.state === "play" && !G.epilogue) {
      Memory.save(Math.max(200, CHAPTERS[G.chapter].x0 + 20), G.chapter);
    }
  });

  requestAnimationFrame(loop);
}

function startGame(mode, save) {
  if (mode === "epilogue") {
    G.state = "epilogue";
    G.epilogue = true;
    G.frozen = false;
    G.player.x = 400; G.camX = 400; G.maxX = 400;
    G.hoshi.following = false; G.hoshi.glow = 0; G.hoshi.glowTarget = 0;
    // ふたりが出会った場所に、咲いたままの花が残っている
    for (const fx of [1000, 1045, 1095]) {
      G.entities.push({ type: "flower", x: fx, state: "bloomed", prompt: false, id: "epi" + fx });
    }
    G.fade = 1;
    fadeTo(0, 4, () => Dlg.play(SCRIPT.epilogue));
    return;
  }

  if (mode === "resume") {
    G.state = "play";
    G.player.x = save.progressX;
    G.camX = save.progressX;
    G.maxX = save.progressX;
    G.chapter = save.chapter || 0;
    G.hoshi.following = !!Memory.flags.met;
    G.hoshi.x = G.player.x + 50;
    G.carryingBird = false;
    Aud.setMood(G.chapter, true);
    G.fade = 1;
    fadeTo(0, 3, () => {
      if (Memory.flags.met) Dlg.play(SCRIPT.resume);
      showHint(SCRIPT.hintMove, 6);
    });
    return;
  }

  // 新規(過去の途中データがあれば消して、まっさらに始める)
  Memory.reset();
  G.state = "play";
  G.fade = 1;
  // 序章の紙芝居(星が落ちる)→ 野原で目覚める
  Cut.play("prologue", () => {
    G.state = "play";
    G.fade = 1;
    fadeTo(0, 3.0, () => {
      Dlg.play(SCRIPT.wake, () => {
        showHint(SCRIPT.hintMove, 8);
        G.meetTimerOn = true;
      });
    });
  });
}

// ---------- メインループ ----------
let lastT = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  if (Cut.active) {
    Cut.update(dt);
    if (window.Aud) Aud.update(dt);
    Cut.render();
  } else {
    update(dt);
    R.draw(G, dt);
  }
  requestAnimationFrame(loop);
}

window.addEventListener("DOMContentLoaded", boot);
