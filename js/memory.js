"use strict";
/* =========================================================
   たびのおわりに — memory.js
   プレイヤーの「癖」を静かに記録し、
   フィナーレで語り返す言葉を生成する。
   ========================================================= */

const SAVE_KEY = "tabi_no_owari_v1";

function defaultStats() {
  return {
    petCount: 0,
    flowersBloomed: 0,
    lanternsLit: 0,
    helpedBeetle: false,
    helpedBird: false,
    helpedSnail: false,
    passedBeetle: false,
    passedSnail: false,
    hesitationForest: 0,
    hesitationCave: 0,
    forkChoice: null,
    rainChoice: null,
    warmLapses: 0,
    warmHoldTotal: 0,
    lingerTotal: 0,
    backtrackDist: 0,
    meetHesitation: 0,
    firstAnswer: null,
    finaleAnswer: null,
  };
}

const Memory = {
  // ---- 記録される統計 ----
  stats: {
    petCount: 0,          // ホシをなでた回数
    flowersBloomed: 0,    // 咲かせた花の数
    lanternsLit: 0,       // ともした灯りの数
    helpedBeetle: false,  // カブトムシを助けたか
    helpedBird: false,    // ことりを巣に返したか
    helpedSnail: false,   // かたつむりを助けたか
    passedBeetle: false,  // 助けずに通り過ぎたか
    passedSnail: false,
    hesitationForest: 0,  // 森の入口で立ち止まった秒数
    hesitationCave: 0,    // ほらあなの前で立ち止まった秒数
    forkChoice: null,     // 'dark' | 'light'
    rainChoice: null,     // 'wait' | 'go'
    warmLapses: 0,        // 雪山でホシを消えかけさせた回数
    warmHoldTotal: 0,     // 温めた合計秒数
    lingerTotal: 0,       // 景色ポイントで佇んだ合計秒数
    backtrackDist: 0,     // 逆走した距離
    meetHesitation: 0,    // 出会いのとき、近づくまでにかかった秒数
    firstAnswer: null,    // 'yes' | 'unsure' 最初の返事
    finaleAnswer: null,   // 'accept' | 'refuse'
  },

  flags: {},   // イベント進行フラグ(1回きりの発火管理)

  // 新規スタート時にすべて初期化(古い途中セーブのフラグを持ち越さない)
  reset() {
    this.stats = defaultStats();
    this.flags = {};
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  },

  // ---- セーブ / ロード ----
  save(progressX, chapter) {
    try {
      const data = {
        completed: !!this.flags.completed,
        progressX: progressX || 0,
        chapter: chapter || 0,
        stats: this.stats,
        flags: this.flags,
        savedAt: Date.now(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (e) { /* プライベートモード等では黙って諦める */ }
  },

  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.stats) {
        Object.assign(this.stats, data.stats);
        Object.assign(this.flags, data.flags || {});
      }
      return data;
    } catch (e) { return null; }
  },

  markCompleted() {
    this.flags.completed = true;
    this.save(WORLD.capeTip, 5);
  },

  /* =========================================================
     フィナーレの個人化された台詞を生成する。
     「本当に見られていた」と感じる順番で、5〜7行を選ぶ。
     ========================================================= */
  buildReflection() {
    const s = this.stats;
    const lines = [];

    // 1. なでた回数 — 具体的な数字がいちばん刺さるので必ず入れる
    if (s.petCount === 0) {
      lines.push(REFLECT.pet0);
    } else if (s.petCount < 10) {
      lines.push(REFLECT.petFew.replace("{n}", String(s.petCount)));
    } else {
      lines.push(REFLECT.petMany.replace("{n}", String(s.petCount)));
    }

    // 2. やさしさ(助けた生き物)
    const helped = [];
    if (s.helpedBeetle) helped.push("カブトムシ");
    if (s.helpedBird) helped.push("ことり");
    if (s.helpedSnail) helped.push("かたつむり");
    if (helped.length === 3) {
      lines.push(REFLECT.kindAll);
    } else if (helped.length > 0) {
      lines.push(REFLECT.kindSome.replace("{names}", helped.join("と、")));
    } else {
      lines.push(REFLECT.kindNone);
    }

    // 3. ためらいの癖(森・ほらあなの前で合計2秒以上止まった人)
    if (s.hesitationForest + s.hesitationCave >= 2) {
      lines.push(REFLECT.hesitant);
    }

    // 4. 雨の日の選択
    if (s.rainChoice === "wait") lines.push(REFLECT.rainWait);
    else if (s.rainChoice === "go") lines.push(REFLECT.rainGo);

    // 5. 花(5つ以上咲かせた人だけ)
    if (s.flowersBloomed >= 5) {
      lines.push(REFLECT.flowers.replace("{n}", String(s.flowersBloomed)));
    }

    // 6. 雪山の手
    if (s.warmHoldTotal > 3) {
      lines.push(s.warmLapses === 0 ? REFLECT.warmSteady : REFLECT.warmRetry);
    }

    // 7. 佇む人(合計8秒以上、景色を見ていた人)
    if (s.lingerTotal >= 8) {
      lines.push(REFLECT.linger);
    }

    // 8. 道の選び方(行数が少ないときの補充)
    if (lines.length < 5 && s.forkChoice) {
      lines.push(s.forkChoice === "dark" ? REFLECT.forkDark : REFLECT.forkLight);
    }

    // 最大7行に抑える(長すぎると薄まる)
    return lines.slice(0, 7).map(t => ({ who: "h", t }));
  },
};
