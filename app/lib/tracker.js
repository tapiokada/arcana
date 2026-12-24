'use strict';
// 1試合分の集計（デイリー・クエストや実績の判定用）。ルールには一切手を加えない。
// - ゲーム本体を持つ場合（AI戦・ホスト）は、Game インスタンスのメソッドを包んで正確に数える
// - 持たない場合（ゲスト）は、届いた画面情報（view）の差分から数える
const { emptyCounters } = require('./meta');

/** 直前の画面のログ（末尾60行）から増えた行だけを返す */
function newLogLines(prev, cur) {
  for (let s = 0; s <= prev.length; s++) {
    const rest = prev.slice(s);
    if (rest.length <= cur.length && rest.every((l, i) => l === cur[i])) return cur.slice(rest.length);
  }
  return cur;
}

class MatchTracker {
  constructor(me = 0) {
    this.me = me;
    this.c = emptyCounters();
    this.colors = new Set();
    this.oppColors = new Set();
    this.turnDamage = {};
    this.myTurnNums = new Set();
    this.attached = false;
    this.prev = null;
  }

  addDamage(turn, amt, creature) {
    this.c.damage += amt;
    if (creature) this.c.creatureDamage += amt;
    this.turnDamage[turn] = (this.turnDamage[turn] || 0) + amt;
    this.c.maxTurnDamage = Math.max(this.c.maxTurnDamage, this.turnDamage[turn]);
  }

  addCast(def) {
    this.c.spells++;
    if ((def.types || []).includes('Creature')) this.c.creatureSpells++;
    for (const col of def.colors || []) this.colors.add(col);
  }

  /** Game インスタンスに集計用のフックを付ける（元の処理はそのまま呼ぶ） */
  attach(game) {
    this.attached = true;
    const me = this.me;
    const t = this;
    const { doCast, doPlayLand, dealDamage, applyEffects } = game;
    let resolving = null; // 解決中のスタック・オブジェクト（呪文・能力の発生源のコントローラーを知るため）
    game.applyEffects = function (item, legal) {
      const prev = resolving;
      resolving = item;
      try { return applyEffects.call(this, item, legal); } finally { resolving = prev; }
    };
    game.doCast = function (p, a) {
      const card = this.cards[a.cardId];
      const def = card && this.def(card);
      const r = doCast.call(this, p, a);
      if (p === me && def && !(r && r.error)) t.addCast(def);
      return r;
    };
    game.doPlayLand = function (p, a) {
      const r = doPlayLand.call(this, p, a);
      if (p === me && !(r && r.error)) t.c.lands++;
      return r;
    };
    game.dealDamage = function (srcId, to, amt, combat, snap) {
      const src = this.cards[srcId];
      const ctrl = resolving && !combat ? resolving.controller : src ? src.controller : snap && snap.controller !== undefined ? snap.controller : null;
      const before = to && to[0] === 'p' ? this.players[Number(to.slice(1))].life : null;
      const r = dealDamage.call(this, srcId, to, amt, combat, snap);
      if (before !== null && Number(to.slice(1)) !== me && ctrl === me) {
        const dealt = before - this.players[Number(to.slice(1))].life;
        const d = src || snap ? (src ? this.def(src) : this.def(snap)) : null;
        if (dealt > 0) t.addDamage(this.turn, dealt, !!(d && d.types.includes('Creature')));
      }
      return r;
    };
  }

  /** 画面情報ごとに呼ぶ。ターン数・相手の色は常に、その他はゲーム本体がない場合だけ数える */
  observe(v) {
    const me = v.you;
    if (v.turn > 0 && v.active === me) this.myTurnNums.add(v.turn);
    this.c.myTurns = this.myTurnNums.size;
    const seen = [...v.battlefield, ...v.stack.map((s) => s.card).filter(Boolean), ...v.players.flatMap((p) => p.graveyard)];
    for (const c of seen) if (c.controller !== undefined ? c.controller !== me : c.owner !== me) for (const col of c.colors || []) this.oppColors.add(col);
    const prev = this.prev;
    this.prev = v;
    if (this.attached || !prev) return;
    const pm = prev.players[me], nm = v.players[me];
    // landsPlayed はそのターンのアクティブ・プレイヤーだけ 0 に戻る
    this.c.lands += v.turn !== prev.turn && v.active === me ? nm.landsPlayed : Math.max(0, nm.landsPlayed - pm.landsPlayed);
    const fresh = newLogLines(prev.log, v.log);
    // 呪文はすぐ解決されてスタックに残らないことがあるので、ログの「〜は○○を唱えた」から数える
    const head = `${nm.name} は `;
    const known = [...v.stack.map((x) => x.card).filter(Boolean), ...v.battlefield, ...nm.graveyard, ...nm.exile];
    for (const l of fresh) {
      if (!l.startsWith(head)) continue;
      const mt = /^(.+) を唱えた/.exec(l.slice(head.length));
      if (!mt) continue;
      const card = known.find((c) => c.name === mt[1]);
      if (card) this.addCast(card); else this.c.spells++;
    }
    const op = 1 - me;
    const lost = prev.players[op].life - v.players[op].life;
    if (lost > 0) this.addDamage(v.turn, lost, fresh.some((l) => l.startsWith('戦闘ダメージ:')));
  }

  counters() { return { ...this.c, colors: [...this.colors] }; }
}

module.exports = { MatchTracker, newLogLines };
