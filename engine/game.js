'use strict';
// ルールエンジン（ホスト権威型）。MTG総合ルールの主要部分を実装。

const { emptyPool, expandColors, planPayment, parseManaCost, MANA_TYPES } = require('./mana');
const { normalizeDef, typeLine, KEYWORD_JA } = require('./cards');

const STEPS = ['untap', 'upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers', 'declareBlockers',
  'firstStrikeDamage', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup'];
const STEP_JA = {
  untap: 'アンタップ', upkeep: 'アップキープ', draw: 'ドロー', main1: '第1メイン', beginCombat: '戦闘開始',
  declareAttackers: '攻撃クリーチャー指定', declareBlockers: 'ブロック・クリーチャー指定',
  firstStrikeDamage: '先制攻撃ダメージ', combatDamage: '戦闘ダメージ', endCombat: '戦闘終了', main2: '第2メイン',
  end: '終了', cleanup: 'クリンナップ',
};
const DEFAULT_STOPS = ['my_main1', 'my_main2', 'my_declareBlockers', 'opp_declareAttackers', 'opp_declareBlockers', 'opp_end'];
const HAND_SIZE = 7;
const START_LIFE = 20;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Game {
  /**
   * @param {object} opts { defs: {id: normalizedDef}, players: [{name, deck:[defId]}], seed }
   */
  constructor(opts) {
    this.defs = opts.defs;
    this.rand = mulberry32(opts.seed ?? Date.now());
    this.nextId = 1;
    this.cards = {};
    this.players = opts.players.map((p, i) => ({
      index: i, name: p.name, life: START_LIFE, library: [], hand: [], graveyard: [], exile: [],
      pool: emptyPool(), poolArt: emptyPool(), landsPlayed: 0, mulligans: 0, drewFromEmpty: false, lost: false,
      stops: new Set(p.stops || DEFAULT_STOPS),
    }));
    this.battlefield = [];
    this.phasedOut = []; // フェイズ・アウト中のパーマネント（存在しないものとして扱う）
    this.extraTurns = []; // 追加ターンを得たプレイヤー
    this.spellsThisTurn = [0, 0];
    this._condDepth = 0;
    this.stack = [];
    this.log = [];
    this.turn = 0;
    this.step = null;
    this.priority = null;
    this.passes = 0;
    this.decision = null;
    this.pendingDiscards = [];
    this.triggerQueue = [];
    this.events = [];
    this.combat = null;
    this.winner = null;
    this.version = 0;
    opts.players.forEach((p, i) => {
      for (const defId of p.deck) {
        if (!this.defs[defId]) throw new Error(`未知のカードID: ${defId}`);
        this.players[i].library.push(this.newCard({ defId, owner: i, zone: 'library' }).id);
      }
      this.shuffle(i);
    });
    this.startPlayer = Math.floor(this.rand() * 2);
    this.active = this.startPlayer;
    this.addLog(`${this.players[this.startPlayer].name} が先攻です`);
    for (const p of this.players) this.draw(p.index, 7);
    this.mulliganQueue = [this.startPlayer, 1 - this.startPlayer];
    this.decision = { kind: 'mulligan', player: this.mulliganQueue[0] };
  }

  // ---------- 基本ユーティリティ ----------
  addLog(msg) {
    this.log.push(msg);
    if (this.log.length > 200) this.log.shift();
  }
  shuffle(p) {
    const a = this.players[p].library;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  }
  newCard(props) {
    const c = {
      id: 'c' + this.nextId++, defId: null, tokenDef: null, owner: 0, controller: props.owner, zone: 'library',
      tapped: false, sick: true, damage: 0, dt: false, counters: 0, temp: [], attachedTo: null, isToken: false,
      ...props,
    };
    this.cards[c.id] = c;
    return c;
  }
  def(c) { return c.tokenDef || this.defs[c.defId]; }
  name(id) {
    if (typeof id === 'string' && id[0] === 'p') return this.players[+id.slice(1)].name;
    const c = this.cards[id];
    return c ? this.def(c).name : '(不明)';
  }
  hasType(c, t) { return this.def(c).types.includes(t); }
  isCreature(c) { return this.hasType(c, 'Creature'); }
  opp(p) { return 1 - p; }

  /** 継続的効果を適用した特性値 */
  chars(c) {
    const d = this.def(c);
    let power = d.power ?? 0;
    let toughness = d.toughness ?? 0;
    const kw = new Set(d.keywords);
    for (const t of c.temp) if (t.setPower !== undefined) { power = t.setPower; toughness = t.setToughness; }
    power += c.counters;
    toughness += c.counters;
    for (const t of c.temp) {
      power += t.power || 0;
      toughness += t.toughness || 0;
      (t.keywords || []).forEach((k) => kw.add(k));
    }
    let ward = null;
    if (c.zone === 'battlefield') {
      for (const sid of this.battlefield) {
        const s = this.cards[sid];
        for (const ab of this.def(s).abilities) {
          if (ab.type !== 'static' || !ab.modify || !this.staticAffects(s, ab.affects, c)) continue;
          if (ab.condition) {
            // 条件付き（例: パワー4以上のクリーチャーがいる間）。条件の判定中は再帰しないよう条件付き能力を無視する
            if (this._condDepth > 0) continue;
            this._condDepth++;
            const ok = this.checkCondition(ab.condition, s.controller, s.id);
            this._condDepth--;
            if (!ok) continue;
          }
          power += ab.modify.power || 0;
          toughness += ab.modify.toughness || 0;
          (ab.modify.keywords || []).forEach((k) => kw.add(k));
          if (ab.modify.ward) ward = ab.modify.ward;
        }
      }
    }
    return { power, toughness, keywords: kw, ward };
  }
  staticAffects(src, affects, c) {
    const cr = this.isCreature(c);
    switch (affects) {
      case 'self': return src === c;
      case 'attached': return src.attachedTo === c.id;
      case 'creatures_you_control': return cr && c.controller === src.controller;
      case 'other_creatures_you_control': return cr && c !== src && c.controller === src.controller;
      case 'creatures_opponents_control': return cr && c.controller !== src.controller;
      case 'all_creatures': return cr;
      case 'other_artifacts_you_control': return c !== src && c.controller === src.controller && this.hasType(c, 'Artifact');
      default: return false;
    }
  }
  kw(c, k) { return this.chars(c).keywords.has(k); }

  // ---------- 領域移動 ----------
  zoneList(c) {
    if (c.zone === 'battlefield') return this.battlefield;
    if (c.zone === 'phased') return this.phasedOut;
    if (c.zone === 'stack') return null;
    return this.players[c.owner][c.zone];
  }
  moveCard(id, zone, opts = {}) {
    const c = this.cards[id];
    if (!c) return null;
    const from = c.zone;
    const list = this.zoneList(c);
    if (list) {
      const i = list.indexOf(id);
      if (i >= 0) list.splice(i, 1);
    }
    delete this.cards[id];
    if (from === 'battlefield' && zone === 'graveyard' && this.isCreature(c)) {
      this.events.push({ type: 'dies', snapshot: { defId: c.defId, tokenDef: c.tokenDef, controller: c.controller, name: this.def(c).name } });
    }
    if (c.isToken && zone !== 'battlefield') return null; // トークンは消滅
    const n = this.newCard({
      defId: c.defId, tokenDef: c.tokenDef, owner: c.owner, isToken: c.isToken, zone,
      controller: zone === 'battlefield' ? (opts.controller ?? c.controller) : c.owner,
    });
    if (zone === 'battlefield') {
      this.battlefield.push(n.id);
      this.events.push({ type: 'etb', id: n.id });
    } else if (zone !== 'stack') {
      const l = this.players[n.owner][zone];
      if (opts.bottom) l.unshift(n.id); else l.push(n.id);
    }
    return n.id;
  }
  draw(p, n = 1) {
    const pl = this.players[p];
    for (let i = 0; i < n; i++) {
      if (!pl.library.length) { pl.drewFromEmpty = true; return; }
      const id = pl.library[pl.library.length - 1];
      this.moveCard(id, 'hand');
    }
  }
  createToken(spec, controller) {
    const def = normalizeDef({
      id: 'token', rarity: 'token', types: ['Creature'], ...spec,
      name: spec.name || 'トークン',
    });
    const c = this.newCard({ tokenDef: def, owner: controller, controller, zone: 'battlefield', isToken: true });
    if (spec.exileAtEndStep) c.exileAtEnd = true;
    this.battlefield.push(c.id);
    this.events.push({ type: 'etb', id: c.id });
    return c.id;
  }

  // ---------- マナ ----------
  /**
   * マナ源の一覧。forArtifact=true ならアーティファクト呪文専用のマナ（onlyFor: "Artifact"）も含める。
   * colors: 出せる色 / restricted: アーティファクト専用でしか出せない色 / sacrifice: 生け贄が必要（宝物など）
   */
  manaSources(p, excludeId, forArtifact = false) {
    const out = [];
    for (const id of this.battlefield) {
      const c = this.cards[id];
      if (c.controller !== p || c.tapped || id === excludeId) continue;
      if (this.isCreature(c) && c.sick && !this.kw(c, 'haste')) continue;
      const normal = new Set();
      const restricted = new Set();
      let sacrifice = false;
      for (const ab of this.def(c).abilities) {
        if (ab.type !== 'mana') continue;
        if (ab.onlyFor && !forArtifact) continue;
        for (const col of expandColors(ab.produce)) (ab.onlyFor ? restricted : normal).add(col);
        if (ab.sacrifice) sacrifice = true;
      }
      const colors = [...new Set([...normal, ...restricted])];
      if (colors.length) out.push({ id, colors, restricted: [...restricted].filter((x) => !normal.has(x)), sacrifice, priority: sacrifice ? 1 : 0 });
    }
    return out;
  }
  planCost(p, cost, excludeId, forArtifact = false) {
    const pl = this.players[p];
    const pool = { ...pl.pool };
    if (forArtifact) for (const c of MANA_TYPES) pool[c] += pl.poolArt[c];
    return planPayment(cost, pool, this.manaSources(p, excludeId, forArtifact));
  }
  payPlan(p, plan, forArtifact = false) {
    const pl = this.players[p];
    for (const c of MANA_TYPES) {
      let n = plan.fromPool[c];
      if (forArtifact) { const u = Math.min(n, pl.poolArt[c]); pl.poolArt[c] -= u; n -= u; }
      pl.pool[c] -= n;
    }
    const sources = this.manaSources(p, null, forArtifact);
    for (const t of plan.taps) {
      const src = sources.find((x) => x.id === t.id);
      this.cards[t.id].tapped = true;
      if (src && src.sacrifice) this.moveCard(t.id, 'graveyard');
    }
  }
  emptyPools() { for (const p of this.players) { p.pool = emptyPool(); p.poolArt = emptyPool(); } }

  // ---------- 対象 ----------
  slotsFromEffects(effects) {
    const slots = [];
    const map = [];
    for (const e of effects) {
      if (e.target === undefined) map.push(null);
      else if (typeof e.target === 'string' && /^\$\d+$/.test(e.target)) map.push(Number(e.target.slice(1)));
      else { slots.push(e.target); map.push(slots.length - 1); }
    }
    return { slots, map };
  }
  spellSlots(d) {
    if (d.isAura) return { slots: [d.enchant], map: [] };
    if (d.isPermanent) return { slots: [], map: [] };
    return this.slotsFromEffects(d.spellEffects);
  }
  matchTarget(spec, controller, id, sourceId = null) {
    if (id === null || id === undefined) return false;
    const kind = typeof spec === 'object' ? spec.kind : spec;
    const f = (typeof spec === 'object' && spec.filter) || {};
    if (f.other && id === sourceId) return false;
    if (typeof id === 'string' && id[0] === 'p') {
      const idx = Number(id.slice(1));
      if (!this.players[idx]) return false;
      return kind === 'any' || kind === 'player' || (kind === 'opponent' && idx !== controller);
    }
    const c = this.cards[id];
    if (!c) return false;
    const d = this.def(c);
    if (c.zone === 'stack') {
      if (kind === 'spell') return true;
      if (kind === 'creature_spell') return d.types.includes('Creature');
      if (kind === 'noncreature_spell') return !d.types.includes('Creature');
      return false;
    }
    if (c.zone === 'graveyard') {
      if (c.owner !== controller) return false;
      if (kind !== 'card_in_your_graveyard' && !(kind === 'creature_card_in_your_graveyard' && d.types.includes('Creature'))
        && !(kind === 'permanent_card_in_your_graveyard' && d.isPermanent)) return false;
      if (f.maxManaValue !== undefined && d.mv > f.maxManaValue) return false;
      if (f.color && !d.colors.includes(f.color)) return false;
      if (f.notColor && d.colors.includes(f.notColor)) return false;
      return true;
    }
    if (c.zone !== 'battlefield') return false;
    const ch = this.chars(c);
    if (ch.keywords.has('hexproof') && c.controller !== controller) return false;
    const t = d.types;
    const cr = t.includes('Creature');
    let ok;
    switch (kind) {
      case 'any': case 'creature': ok = cr; break;
      case 'creature_you_control': ok = cr && c.controller === controller; break;
      case 'creature_opponent_controls': ok = cr && c.controller !== controller; break;
      case 'permanent': ok = true; break;
      case 'nonland_permanent': ok = !t.includes('Land'); break;
      case 'noncreature_permanent': ok = !cr; break;
      case 'artifact': ok = t.includes('Artifact'); break;
      case 'artifact_you_control': ok = t.includes('Artifact') && c.controller === controller; break;
      case 'enchantment': ok = t.includes('Enchantment'); break;
      case 'land': ok = t.includes('Land'); break;
      case 'artifact_or_enchantment': ok = t.includes('Artifact') || t.includes('Enchantment'); break;
      case 'artifact_or_creature': ok = t.includes('Artifact') || cr; break;
      default: ok = false;
    }
    if (!ok) return false;
    if (f.maxPower !== undefined && ch.power > f.maxPower) return false;
    if (f.minPower !== undefined && ch.power < f.minPower) return false;
    if (f.maxManaValue !== undefined && d.mv > f.maxManaValue) return false;
    if (f.tapped !== undefined && c.tapped !== f.tapped) return false;
    if (f.color && !d.colors.includes(f.color)) return false;
    if (f.notColor && d.colors.includes(f.notColor)) return false;
    if (f.keyword && !ch.keywords.has(f.keyword)) return false;
    if (f.notKeyword && ch.keywords.has(f.notKeyword)) return false;
    if (f.attacking && !(this.combat && this.combat.attackers.some((a) => a.id === id))) return false;
    return true;
  }
  targetOptions(spec, controller, sourceId = null) {
    const all = ['p0', 'p1', ...this.battlefield];
    for (const s of this.stack) if (s.kind === 'spell') all.push(s.cardId);
    for (const p of this.players) all.push(...p.graveyard);
    return all.filter((id) => this.matchTarget(spec, controller, id, sourceId));
  }
  slotOptions(slots, controller, sourceId = null) {
    return slots.map((spec) => ({ spec, options: this.targetOptions(spec, controller, sourceId), optional: !!(spec && spec.optional) }));
  }
  /** 対象を選べないスロットがあるか（「最大1体」の任意の対象は0体でもよい） */
  missingTargets(so) { return so.some((s) => !s.options.length && !s.optional); }

  // ---------- 合法アクション ----------
  sorcerySpeed(p) {
    return this.active === p && (this.step === 'main1' || this.step === 'main2') && this.stack.length === 0;
  }
  canActivateTap(c) {
    return !c.tapped && !(this.isCreature(c) && c.sick && !this.kw(c, 'haste'));
  }
  legalActions(p) {
    if (this.winner !== null || this.decision || this.priority !== p) return [];
    const acts = [];
    const pl = this.players[p];
    const ss = this.sorcerySpeed(p);
    for (const id of pl.hand) {
      const c = this.cards[id];
      const d = this.def(c);
      if (d.isLand) {
        if (ss && pl.landsPlayed < 1) acts.push({ type: 'playLand', cardId: id });
        continue;
      }
      const instant = d.types.includes('Instant') || d.keywords.includes('flash');
      if (!instant && !ss) continue;
      const { slots } = this.spellSlots(d);
      const so = this.slotOptions(slots, p, id);
      if (this.missingTargets(so)) continue;
      if (!this.canCastLegendarySpell(p, d)) continue;
      if (!this.planCost(p, d.manaCost, null, d.types.includes('Artifact'))) continue;
      acts.push({ type: 'cast', cardId: id, slots: so });
    }
    for (const id of this.battlefield) {
      const c = this.cards[id];
      if (c.controller !== p) continue;
      this.def(c).abilities.forEach((ab, index) => {
        if (ab.type !== 'activated') return;
        if (ab.speed === 'sorcery' && !ss) return;
        const pc = ab.parsedCost;
        if (pc.tap && !this.canActivateTap(c)) return;
        if (pc.life && pl.life < pc.life) return;
        const { slots } = this.slotsFromEffects(ab.effects || []);
        const so = this.slotOptions(slots, p, id);
        if (ab.targetCost && so[0]) {
          // 追加コスト＝対象のマナ・コスト: 支払える対象だけを候補に残す
          so[0].options = so[0].options.filter((t) => this.planCost(p, this.activationCost(ab, t), pc.tap ? id : null));
        }
        if (this.missingTargets(so)) return;
        if (!ab.targetCost && !this.planCost(p, pc.mana, pc.tap ? id : null)) return;
        acts.push({ type: 'activate', permId: id, index, cost: ab.cost, slots: so });
      });
    }
    return acts;
  }

  /** 伝説のソーサリー/インスタントは、伝説のクリーチャーをコントロールしているときだけ唱えられる */
  canCastLegendarySpell(p, d) {
    if (d.isPermanent || !d.supertypes.includes('Legendary')) return true;
    return this.battlefield.some((id) => {
      const c = this.cards[id];
      return c.controller === p && this.isCreature(c) && this.def(c).supertypes.includes('Legendary');
    });
  }

  /** コントロールの移動。戦場に出たばかりと同じく召喚酔いになる */
  gainControl(id, p) {
    const c = this.cards[id];
    if (!c || c.zone !== 'battlefield' || c.controller === p) return;
    c.controller = p;
    c.sick = true;
    if (this.combat) this.combat.attackers = this.combat.attackers.filter((a) => a.id !== id);
    this.addLog(`${this.players[p].name} は ${this.name(id)} のコントロールを得た`);
  }

  /** gain_control の choose 指定: chooser が自分のパーマネントから条件に合うものを選ぶ候補 */
  controlChoiceOptions(choose, chooser) {
    const spec = { kind: choose.kind || 'permanent', filter: choose.filter || {} };
    let ids = this.battlefield.filter((id) => this.cards[id].controller === chooser && this.matchTarget(spec, chooser, id));
    if (choose.highestManaValue && ids.length) {
      const mv = (id) => this.def(this.cards[id]).mv;
      const max = Math.max(...ids.map(mv));
      ids = ids.filter((id) => mv(id) === max);
    }
    return ids;
  }

  shouldAutoPass(p) {
    const acts = this.legalActions(p);
    if (!acts.length) return true;
    if (this.stack.length) return this.stack[this.stack.length - 1].controller === p;
    const key = (this.active === p ? 'my_' : 'opp_') + this.step;
    return !this.players[p].stops.has(key);
  }

  // ---------- 公開API ----------
  /** プレイヤー p のアクションを処理。{ok, error} */
  act(p, action) {
    try {
      const r = this._act(p, action);
      if (r && r.error) return { ok: false, error: r.error };
      this.run();
      this.version++;
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  _act(p, a) {
    if (this.winner !== null) return { error: 'ゲームは終了しています' };
    if (a.type === 'concede') {
      this.players[p].lost = true;
      this.addLog(`${this.players[p].name} が投了しました`);
      this.checkWinner();
      return;
    }
    if (a.type === 'setStops') {
      this.players[p].stops = new Set(a.stops || []);
      return;
    }
    const d = this.decision;
    if (d) {
      if (d.player !== p) return { error: '相手の選択を待っています' };
      return this.answerDecision(p, d, a);
    }
    if (this.priority !== p) return { error: '優先権がありません' };
    switch (a.type) {
      case 'pass': this.doPass(p); return;
      case 'tapMana': return this.doTapMana(p, a);
      case 'playLand': return this.doPlayLand(p, a);
      case 'cast': return this.doCast(p, a);
      case 'activate': return this.doActivate(p, a);
      default: return { error: '不明なアクション: ' + a.type };
    }
  }

  doPass(p) {
    this.passes++;
    if (this.passes >= 2) {
      this.passes = 0;
      if (this.stack.length) {
        this.resolveTop();
        this.priority = this.active;
      } else {
        this.nextStep();
      }
    } else {
      this.priority = this.opp(p);
    }
  }

  doTapMana(p, a) {
    const c = this.cards[a.permId];
    if (!c || c.controller !== p || c.zone !== 'battlefield') return { error: '不正なパーマネント' };
    const src = this.manaSources(p, null, true).find((s) => s.id === a.permId);
    if (!src) return { error: 'このパーマネントからマナは出せません' };
    const color = a.color || src.colors[0];
    if (!src.colors.includes(color)) return { error: 'その色のマナは出せません' };
    c.tapped = true;
    // アーティファクト専用でしか出せない色は専用プールへ
    if (src.restricted.includes(color)) this.players[p].poolArt[color]++; else this.players[p].pool[color]++;
    if (src.sacrifice) this.moveCard(c.id, 'graveyard');
  }

  findAction(p, pred) { return this.legalActions(p).find(pred); }

  checkTargets(so, targets) {
    targets = targets || [];
    if (targets.length !== so.length) return '対象の数が正しくありません';
    for (let i = 0; i < so.length; i++) {
      if ((targets[i] === null || targets[i] === undefined) && so[i].optional) continue;
      if (!so[i].options.includes(targets[i])) return `対象が不正です: ${this.name(targets[i])}`;
    }
    return null;
  }

  doPlayLand(p, a) {
    if (!this.findAction(p, (x) => x.type === 'playLand' && x.cardId === a.cardId)) return { error: '今は土地をプレイできません' };
    const nm = this.name(a.cardId);
    this.moveCard(a.cardId, 'battlefield', { controller: p });
    this.players[p].landsPlayed++;
    this.addLog(`${this.players[p].name} は ${nm} をプレイした`);
    this.passes = 0;
  }

  doCast(p, a) {
    const act = this.findAction(p, (x) => x.type === 'cast' && x.cardId === a.cardId);
    if (!act) return { error: 'この呪文は今唱えられません' };
    const err = this.checkTargets(act.slots, a.targets);
    if (err) return { error: err };
    const c = this.cards[a.cardId];
    const d = this.def(c);
    const forArt = d.types.includes('Artifact');
    const plan = this.planCost(p, d.manaCost, null, forArt);
    if (!plan) return { error: 'マナが足りません' };
    this.payPlan(p, plan, forArt);
    const newId = this.moveCard(a.cardId, 'stack');
    const sp = this.spellSlots(d);
    this.stack.push({
      id: newId, kind: 'spell', cardId: newId, controller: p, name: d.name, sourceId: newId,
      effects: d.spellEffects, slots: sp.slots, map: sp.map, targets: a.targets || [],
    });
    this.addLog(`${this.players[p].name} は ${d.name} を唱えた${(a.targets || []).length ? `（対象: ${a.targets.map((t) => this.name(t)).join('、')}）` : ''}`);
    this.spellsThisTurn[p]++;
    this.events.push({ type: 'cast', controller: p, creature: d.types.includes('Creature'), nth: this.spellsThisTurn[p] });
    this.checkWard(this.stack[this.stack.length - 1]);
    this.passes = 0;
  }

  doActivate(p, a) {
    const act = this.findAction(p, (x) => x.type === 'activate' && x.permId === a.permId && x.index === a.index);
    if (!act) return { error: 'この能力は今起動できません' };
    const err = this.checkTargets(act.slots, a.targets);
    if (err) return { error: err };
    const c = this.cards[a.permId];
    const d = this.def(c);
    const ab = d.abilities[a.index];
    const pc = ab.parsedCost;
    const plan = this.planCost(p, this.activationCost(ab, (a.targets || [])[0]), pc.tap ? c.id : null);
    if (!plan) return { error: 'マナが足りません' };
    this.payPlan(p, plan);
    if (pc.tap) c.tapped = true;
    if (pc.life) this.players[p].life -= pc.life;
    const { slots, map } = this.slotsFromEffects(ab.effects || []);
    const item = {
      id: 'a' + this.nextId++, kind: 'ability', controller: p, name: d.name, sourceId: c.id,
      effects: ab.effects || [], slots, map, targets: a.targets || [], sourceSnapshot: { defId: c.defId, tokenDef: c.tokenDef },
    };
    if (pc.sacrifice) this.moveCard(c.id, 'graveyard');
    this.stack.push(item);
    this.addLog(`${this.players[p].name} は ${d.name} の能力を起動した`);
    this.checkWard(item);
    this.passes = 0;
  }

  /** 起動コストのマナ。targetCost の能力は対象のマナ・コストを上乗せする */
  activationCost(ab, target) {
    const base = ab.parsedCost.mana;
    if (!ab.targetCost || !target || !this.cards[target]) return base;
    const add = this.def(this.cards[target]).manaCost;
    const out = { ...base };
    for (const k of Object.keys(out)) out[k] = (base[k] || 0) + (add[k] || 0);
    return out;
  }

  /** 護法: 相手の呪文・能力が護法を持つパーマネントを対象にしたら、護法の誘発型能力をその上に置く */
  checkWard(item) {
    for (const t of item.targets || []) {
      const c = t && t[0] !== 'p' ? this.cards[t] : null;
      if (!c || c.zone !== 'battlefield' || c.controller === item.controller) continue;
      const ward = this.chars(c).ward;
      if (!ward) continue;
      this.stack.push({
        id: 'a' + this.nextId++, kind: 'ability', controller: c.controller, name: `${this.name(t)}（護法${ward}）`, sourceId: t,
        effects: [{ action: 'ward_counter' }], slots: [], map: [null], targets: [], wardFor: item.id, wardCost: ward, triggered: true,
        sourceSnapshot: { defId: c.defId, tokenDef: c.tokenDef },
      });
      this.addLog(`${this.name(t)} の護法${ward}が誘発した（${item.name} は${ward}を支払わないと打ち消される）`);
    }
  }
  /** スタック上の呪文・能力を打ち消す */
  counterStackItem(id, reason) {
    const i = this.stack.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [it] = this.stack.splice(i, 1);
    this.addLog(`${it.name} は打ち消された${reason ? `（${reason}）` : ''}`);
    if (it.kind === 'spell' && this.cards[it.cardId]) this.moveCard(it.cardId, 'graveyard');
  }

  // ---------- 選択（決定）処理 ----------
  answerDecision(p, d, a) {
    const pl = this.players[p];
    switch (d.kind) {
      case 'mulligan': {
        if (a.type !== 'mulligan') return { error: 'マリガンの選択をしてください' };
        if (!a.keep && pl.mulligans < 6) {
          pl.mulligans++;
          for (const id of [...pl.hand]) this.moveCard(id, 'library');
          this.shuffle(p);
          this.draw(p, 7);
          this.addLog(`${pl.name} はマリガンした（${pl.mulligans}回目）`);
          return;
        }
        this.addLog(`${pl.name} は手札をキープした`);
        if (pl.mulligans > 0) { this.decision = { kind: 'bottom', player: p, n: pl.mulligans }; return; }
        return this.nextMulligan();
      }
      case 'bottom': {
        const ids = a.cardIds || [];
        if (a.type !== 'bottom' || ids.length !== d.n || new Set(ids).size !== d.n || ids.some((id) => !pl.hand.includes(id))) return { error: `手札から${d.n}枚選んでください` };
        for (const id of ids) this.moveCard(id, 'library', { bottom: true });
        return this.nextMulligan();
      }
      case 'attackers': {
        if (a.type !== 'declareAttackers') return { error: '攻撃クリーチャーを指定してください' };
        const ids = [...new Set(a.attackers || [])];
        if (ids.some((id) => !d.options.includes(id))) return { error: '攻撃できないクリーチャーが含まれています' };
        const missing = (d.required || []).filter((id) => !ids.includes(id));
        if (missing.length) return { error: `${missing.map((id) => this.name(id)).join('、')} は可能なら攻撃しなければなりません` };
        this.decision = null;
        if (!ids.length) { this.addLog('攻撃なし'); this.enterStep('main2'); return; }
        this.combat = { defender: this.opp(p), attackers: ids.map((id) => ({ id, blockers: [], blocked: false })), firstStrikeDone: new Set() };
        for (const id of ids) {
          const c = this.cards[id];
          if (!this.kw(c, 'vigilance')) c.tapped = true;
          this.events.push({ type: 'attacks', id });
        }
        this.addLog(`${pl.name} は ${ids.map((i) => this.name(i)).join('、')} で攻撃した`);
        this.priority = this.active;
        this.passes = 0;
        return;
      }
      case 'blockers': {
        if (a.type !== 'declareBlockers') return { error: 'ブロック・クリーチャーを指定してください' };
        const blocks = a.blocks || [];
        const err = this.validateBlocks(p, blocks);
        if (err) return { error: err };
        this.decision = null;
        for (const b of blocks) {
          const at = this.combat.attackers.find((x) => x.id === b.attacker);
          at.blockers.push(b.blocker);
          at.blocked = true;
        }
        if (blocks.length) this.addLog(blocks.map((b) => `${this.name(b.blocker)} が ${this.name(b.attacker)} をブロック`).join('、'));
        else this.addLog('ブロックなし');
        this.priority = this.active;
        this.passes = 0;
        return;
      }
      case 'discard': {
        const ids = a.cardIds || [];
        if (a.type !== 'discard' || ids.length !== d.n || new Set(ids).size !== d.n || ids.some((id) => !pl.hand.includes(id))) return { error: `手札から${d.n}枚捨ててください` };
        for (const id of ids) this.moveCard(id, 'graveyard');
        this.addLog(`${pl.name} は ${d.n}枚捨てた`);
        this.decision = null;
        return;
      }
      case 'searchLibrary': {
        if (a.type !== 'searchLibrary') return { error: 'ライブラリーからカードを選んでください' };
        if (!a.id && d.optional) { this.decision = null; this.shuffle(p); this.addLog(`${pl.name} はライブラリーを探したが、見つからなかった`); return; }
        if (!d.options.includes(a.id)) return { error: '候補の中から1枚選んでください' };
        this.decision = null;
        this.addLog(`${pl.name} はライブラリーから ${this.name(a.id)} を探して公開した`);
        const lib = pl.library;
        lib.splice(lib.indexOf(a.id), 1);
        this.shuffle(p);
        if (d.to === 'hand') { lib.push(a.id); this.moveCard(a.id, 'hand'); } else lib.push(a.id); // 配列の末尾 = 一番上
        return;
      }
      case 'choosePermanent': {
        if (a.type !== 'choosePermanent' || !d.options.includes(a.id)) return { error: '候補の中から1つ選んでください' };
        this.decision = null;
        this.gainControl(a.id, d.to);
        return;
      }
      case 'scry': {
        // a.bottom: ライブラリーの一番下に置くカード / a.top: 上に残すカードの順（省略時は元の順）
        if (a.type !== 'scry') return { error: '占術の選択をしてください' };
        const bottom = [...new Set(a.bottom || [])];
        if (bottom.some((id) => !d.cards.includes(id))) return { error: '不正なカードです' };
        const lib = pl.library;
        const keep = (a.top && a.top.length ? a.top : d.cards).filter((id) => !bottom.includes(id));
        if (keep.length + bottom.length !== d.cards.length || keep.some((id) => !d.cards.includes(id))) return { error: '全てのカードを上か下に振り分けてください' };
        lib.splice(lib.length - d.cards.length, d.cards.length);
        lib.unshift(...bottom);
        lib.push(...keep.slice().reverse());
        this.addLog(`${pl.name} は占術${d.n}を行った（上に${keep.length}枚・下に${bottom.length}枚）`);
        this.decision = null;
        return;
      }
      case 'payWard': {
        if (a.type !== 'payWard') return { error: '護法のコストを支払うか選んでください' };
        this.decision = null;
        const cost = parseManaCost(d.cost);
        const plan = a.pay ? this.planCost(p, cost) : null;
        if (plan) { this.payPlan(p, plan); this.addLog(`${pl.name} は護法のコスト${d.cost}を支払った`); } else this.counterStackItem(d.itemId, '護法');
        return;
      }
      case 'targets': {
        if (a.type !== 'chooseTargets') return { error: '対象を選んでください' };
        const err = this.checkTargets(d.slots, a.targets);
        if (err) return { error: err };
        const t = d.trigger;
        this.decision = null;
        this.pushTriggerToStack(t, a.targets.map((x) => (x === undefined ? null : x)));
        return;
      }
      default: return { error: '不明な選択' };
    }
  }

  nextMulligan() {
    this.mulliganQueue.shift();
    if (this.mulliganQueue.length) { this.decision = { kind: 'mulligan', player: this.mulliganQueue[0] }; return; }
    this.decision = null;
    this.nextTurn();
  }

  validateBlocks(p, blocks) {
    const used = new Set();
    const eligible = this.eligibleBlockers(p);
    const count = {};
    for (const b of blocks) {
      if (!eligible.includes(b.blocker)) return `${this.name(b.blocker)} はブロックできません`;
      if (used.has(b.blocker)) return '1体のクリーチャーがブロックできるのは1体までです';
      used.add(b.blocker);
      const at = this.combat.attackers.find((x) => x.id === b.attacker);
      if (!at) return '不正な攻撃クリーチャー';
      const why = this.blockRestriction(b.blocker, b.attacker);
      if (why) return why;
      count[b.attacker] = (count[b.attacker] || 0) + 1;
    }
    for (const [id, n] of Object.entries(count)) if (n === 1 && this.kw(this.cards[id], 'menace')) return `${this.name(id)} は威迫を持つので2体以上でブロックする必要があります`;
    return null;
  }

  // blocker が attacker をブロックできない理由（できるなら null）。validateBlocks と view() の両方で使う
  blockRestriction(blockerId, attackerId) {
    const A = this.cards[attackerId];
    const B = this.cards[blockerId];
    if (this.kw(A, 'flying') && !this.kw(B, 'flying') && !this.kw(B, 'reach')) return `${this.name(attackerId)} は飛行を持っています（飛行か到達を持たないクリーチャーではブロックできません）`;
    if (this.kw(A, 'unblockable')) return `${this.name(attackerId)} はブロックされません`;
    return null;
  }

  eligibleAttackers(p) {
    return this.battlefield.filter((id) => {
      const c = this.cards[id];
      return c.controller === p && this.isCreature(c) && !c.tapped && !(c.sick && !this.kw(c, 'haste')) && !this.kw(c, 'defender');
    });
  }
  eligibleBlockers(p) {
    return this.battlefield.filter((id) => {
      const c = this.cards[id];
      return c.controller === p && this.isCreature(c) && !c.tapped && !this.kw(c, 'cant_block');
    });
  }

  // ---------- ターン進行 ----------
  nextTurn() {
    this.turn++;
    const extra = this.turn > 1 && this.extraTurns.length ? this.extraTurns.shift() : null;
    this.active = this.turn === 1 ? this.startPlayer : extra !== null ? extra : this.opp(this.active);
    this.spellsThisTurn = [0, 0];
    this.players[this.active].landsPlayed = 0;
    this.resolvedThisTurn = 0;
    this.addLog(`―― ターン${this.turn}（${this.players[this.active].name}${extra !== null ? '・追加ターン' : ''}）――`);
    this.enterStep('untap');
  }

  nextStep() {
    if (this.step === 'cleanup') { this.nextTurn(); return; }
    this.enterStep(STEPS[STEPS.indexOf(this.step) + 1]);
  }

  enterStep(step) {
    this.step = step;
    this.emptyPools();
    this.passes = 0;
    this.priority = this.active;
    const ap = this.active;
    switch (step) {
      case 'untap':
        for (const id of this.battlefield) {
          const c = this.cards[id];
          if (c.controller !== ap) continue;
          c.sick = false;
          if (c.skipUntap) { c.skipUntap = false; continue; } // 「次のアンタップ・ステップにアンタップしない」
          c.tapped = false;
        }
        this.priority = null;
        break;
      case 'upkeep':
        this.events.push({ type: 'step', step: 'upkeep', active: ap });
        break;
      case 'draw':
        if (!(this.turn === 1)) this.draw(ap, 1);
        break;
      case 'main2':
        this.combat = null;
        break;
      case 'declareAttackers': {
        const opts = this.eligibleAttackers(ap);
        if (!opts.length) { this.enterStep('main2'); return; }
        this.decision = { kind: 'attackers', player: ap, options: opts, required: opts.filter((id) => this.kw(this.cards[id], 'must_attack')) };
        break;
      }
      case 'declareBlockers': {
        const dp = this.opp(ap);
        if (this.eligibleBlockers(dp).length) this.decision = { kind: 'blockers', player: dp };
        break;
      }
      case 'firstStrikeDamage': {
        const any = this.combatants().some((id) => this.kw(this.cards[id], 'first_strike') || this.kw(this.cards[id], 'double_strike'));
        if (!any) { this.enterStep('combatDamage'); return; }
        this.combatDamage(true);
        break;
      }
      case 'combatDamage':
        this.combatDamage(false);
        break;
      case 'end': {
        // 「次の終了ステップの開始時に追放する」トークン
        const gone = this.battlefield.filter((id) => this.cards[id].exileAtEnd);
        if (gone.length) { this.addLog(`${gone.map((id) => this.name(id)).join('、')} は追放された`); gone.forEach((id) => this.moveCard(id, 'exile')); }
        this.events.push({ type: 'step', step: 'end', active: ap });
        break;
      }
      case 'cleanup': {
        const over = this.players[ap].hand.length - HAND_SIZE;
        if (over > 0) this.pendingDiscards.push({ player: ap, n: over });
        for (const id of this.battlefield) {
          const c = this.cards[id];
          c.damage = 0; c.dt = false; c.temp = [];
        }
        this.priority = null;
        break;
      }
      default: break;
    }
  }

  combatants() {
    if (!this.combat) return [];
    const ids = [];
    for (const a of this.combat.attackers) {
      if (this.cards[a.id]) ids.push(a.id);
      for (const b of a.blockers) if (this.cards[b]) ids.push(b);
    }
    return ids;
  }

  combatDamage(first) {
    if (!this.combat) return;
    const fsd = this.combat.firstStrikeDone;
    const deals = (id) => {
      const c = this.cards[id];
      if (!c || c.zone !== 'battlefield') return false;
      const fs = this.kw(c, 'first_strike');
      const ds = this.kw(c, 'double_strike');
      if (first) return fs || ds;
      return ds || !fsd.has(id);
    };
    const assigns = []; // {src, to, amt}
    for (const a of this.combat.attackers) {
      if (!deals(a.id)) continue;
      const A = this.cards[a.id];
      let power = this.chars(A).power;
      if (power <= 0) continue;
      const trample = this.kw(A, 'trample');
      const dt = this.kw(A, 'deathtouch');
      if (!a.blocked) { assigns.push({ src: a.id, to: 'p' + this.combat.defender, amt: power }); continue; }
      const bl = a.blockers.filter((b) => this.cards[b] && this.cards[b].zone === 'battlefield');
      if (!bl.length) { if (trample) assigns.push({ src: a.id, to: 'p' + this.combat.defender, amt: power }); continue; }
      for (let i = 0; i < bl.length && power > 0; i++) {
        const B = this.cards[bl[i]];
        const lethal = dt ? 1 : Math.max(0, this.chars(B).toughness - B.damage);
        let amt = Math.min(power, lethal);
        if (i === bl.length - 1 && !trample) amt = power;
        if (amt > 0) assigns.push({ src: a.id, to: B.id, amt });
        power -= amt;
      }
      if (power > 0) assigns.push({ src: a.id, to: trample ? 'p' + this.combat.defender : bl[bl.length - 1], amt: power });
    }
    for (const a of this.combat.attackers) {
      for (const b of a.blockers) {
        if (!deals(b) || !this.cards[a.id]) continue;
        const p = this.chars(this.cards[b]).power;
        if (p > 0) assigns.push({ src: b, to: a.id, amt: p });
      }
    }
    if (first) for (const id of this.combatants()) if (deals(id)) fsd.add(id);
    for (const x of assigns) this.dealDamage(x.src, x.to, x.amt, true);
    if (assigns.length) this.addLog(`戦闘ダメージ: ${assigns.map((x) => `${this.name(x.src)}→${this.name(x.to)} ${x.amt}`).join('、')}`);
  }

  dealDamage(srcId, to, amt, combat = false, srcSnapshot = null) {
    if (amt <= 0) return;
    const src = this.cards[srcId];
    const kws = src ? this.chars(src).keywords : srcSnapshot ? new Set(this.def(srcSnapshot).keywords) : new Set();
    const srcCtrl = src ? src.controller : null;
    if (to[0] === 'p') {
      const p = this.players[Number(to.slice(1))];
      p.life -= amt;
      if (combat && src) this.events.push({ type: 'combatDamagePlayer', sourceId: srcId });
    } else {
      const c = this.cards[to];
      if (!c || c.zone !== 'battlefield') return;
      c.damage += amt;
      if (kws.has('deathtouch')) c.dt = true;
    }
    if (kws.has('lifelink') && srcCtrl !== null) this.players[srcCtrl].life += amt;
  }

  // ---------- 解決 ----------
  resolveTop() {
    // 終わらない強制ループ（同一ターン内で解決が多すぎる）は引き分け（総合ルール 104.4b 相当）
    this.resolvedThisTurn = (this.resolvedThisTurn || 0) + 1;
    if (this.resolvedThisTurn > 300) {
      this.addLog('終わらないループが発生したため、ゲームは引き分けになった');
      this.players.forEach((pl) => { pl.lost = true; });
      this.stack = [];
      this.checkWinner();
      return;
    }
    const item = this.stack.pop();
    const legal = item.targets.map((t, i) => this.matchTarget(item.slots[i], item.controller, t, item.sourceId));
    const chosen = item.targets.filter((t) => t !== null && t !== undefined);
    const fizzle = chosen.length > 0 && item.targets.every((t, i) => t === null || t === undefined || !legal[i]);
    if (item.kind === 'spell') {
      const c = this.cards[item.cardId];
      if (!c) return;
      const d = this.def(c);
      if (fizzle) {
        this.addLog(`${d.name} は対象が不正になり打ち消された`);
        this.moveCard(c.id, 'graveyard');
        return;
      }
      if (d.isPermanent) {
        const nid = this.moveCard(c.id, 'battlefield', { controller: item.controller });
        if (d.isAura && nid) this.cards[nid].attachedTo = item.targets[0];
        this.addLog(`${d.name} が戦場に出た`);
      } else {
        this.addLog(`${d.name} が解決された`);
        this.applyEffects(item, legal);
        if (this.cards[c.id]) this.moveCard(c.id, 'graveyard');
      }
    } else {
      if (fizzle) { this.addLog(`${item.name} の能力は対象不正で打ち消された`); return; }
      this.addLog(`${item.name} の能力が解決された`);
      this.applyEffects(item, legal);
    }
  }

  selectSubject(subject, item, action) {
    const p = item.controller;
    const def = ['game_draw', 'search_library', 'extra_turn', 'lose_game'].includes(action) ? 'you' : action === 'gain_control' ? 'each_opponent' : ['draw', 'gain_life', 'lose_life', 'add_mana', 'token', 'discard', 'mill', 'scry'].includes(action) ? 'you' : 'self';
    const bfCreatures = () => this.battlefield.filter((id) => this.isCreature(this.cards[id]));
    switch (subject || def) {
      case 'you': return ['p' + p];
      case 'self': return this.cards[item.sourceId] ? [item.sourceId] : [];
      case 'each_opponent': return ['p' + this.opp(p)];
      case 'each_player': return ['p0', 'p1'];
      case 'all_creatures': return bfCreatures();
      case 'all_permanents': return [...this.battlefield];
      case 'all_nonland_permanents': return this.battlefield.filter((id) => !this.hasType(this.cards[id], 'Land'));
      case 'creatures_you_control': return bfCreatures().filter((id) => this.cards[id].controller === p);
      case 'other_creatures_you_control': return bfCreatures().filter((id) => this.cards[id].controller === p && id !== item.sourceId);
      case 'creatures_opponents_control': return bfCreatures().filter((id) => this.cards[id].controller !== p);
      case 'attached': { const s = this.cards[item.sourceId]; return s && s.attachedTo && this.cards[s.attachedTo] ? [s.attachedTo] : []; }
      default: return [];
    }
  }

  applyEffects(item, legal) {
    item.effects.forEach((e, i) => {
      if (e.action === 'ward_counter') { this.pendingDiscards.push({ kind: 'ward', itemId: item.wardFor, cost: item.wardCost }); return; }
      const si = item.map[i];
      const targets = si === null || si === undefined ? this.selectSubject(e.subject, item, e.action) : legal[si] ? [item.targets[si]] : [];
      if (e.condition && !this.checkCondition(e.condition, item.controller, item.sourceId)) return;
      this.doEffect(e, targets.filter((t) => t[0] === 'p' || this.cards[t]), item);
    });
  }

  /** 条件付き効果（共鳴など）の判定。解決時点の状態で判定する */
  checkCondition(cond, p, sourceId = null) {
    const pl = this.players[p];
    const matches = (q, id) => {
      const c = this.cards[id];
      if (c.controller !== p) return false;
      if (q.type && !this.hasType(c, q.type)) return false;
      if (q.subtype && !this.def(c).subtypes.includes(q.subtype)) return false;
      if (q.minPower !== undefined && !(this.isCreature(c) && this.chars(c).power >= q.minPower)) return false;
      return true;
    };
    if (cond.youControl) {
      const n = this.battlefield.filter((id) => matches(cond.youControl, id)).length;
      if (n < (cond.youControl.min ?? 1)) return false;
    }
    if (cond.youControlNone && this.battlefield.some((id) => matches(cond.youControlNone, id))) return false;
    if (cond.selfPowerAtLeast !== undefined) {
      const c = this.cards[sourceId];
      if (!c || this.chars(c).power < cond.selfPowerAtLeast) return false;
    }
    if (cond.yourLifeAtMost !== undefined && pl.life > cond.yourLifeAtMost) return false;
    if (cond.cardsInYourGraveyardAtLeast !== undefined && pl.graveyard.length < cond.cardsInYourGraveyardAtLeast) return false;
    return true;
  }

  /** 効果の数値。{"countYouControl": {...}} なら、条件に合うあなたのパーマネントの数 */
  effectAmount(e, p) {
    if (e.amount && typeof e.amount === 'object' && e.amount.countYouControl) {
      const q = e.amount.countYouControl;
      return this.battlefield.filter((id) => {
        const c = this.cards[id];
        return c.controller === p && (!q.type || this.hasType(c, q.type)) && (!q.subtype || this.def(c).subtypes.includes(q.subtype));
      }).length;
    }
    return e.amount ?? 1;
  }

  doEffect(e, targets, item) {
    const amt = this.effectAmount(e, item.controller);
    const P = (t) => this.players[Number(t.slice(1))];
    const isP = (t) => t[0] === 'p';
    for (const t of targets) {
      const c = isP(t) ? null : this.cards[t];
      switch (e.action) {
        case 'damage': this.dealDamage(item.sourceId, t, amt, false, item.sourceSnapshot); break;
        case 'draw': if (isP(t)) this.draw(Number(t.slice(1)), amt); break;
        case 'gain_life': if (isP(t)) P(t).life += amt; break;
        case 'lose_life': if (isP(t)) P(t).life -= amt; break;
        case 'destroy': if (c && c.zone === 'battlefield' && !this.kw(c, 'indestructible')) this.moveCard(t, 'graveyard'); break;
        case 'exile':
          if (c && e.sameName && c.zone === 'battlefield') {
            // それと、それと同じ名前を持つ他のすべてのクリーチャーを追放
            const nm = this.def(c).name;
            const all = this.battlefield.filter((id) => this.isCreature(this.cards[id]) && this.def(this.cards[id]).name === nm);
            this.addLog(`${nm} と同じ名前のクリーチャー ${all.length}体が追放された`);
            all.forEach((id) => this.moveCard(id, 'exile'));
          } else if (c) this.moveCard(t, 'exile');
          break;
        case 'bounce': if (c && c.zone === 'battlefield') this.moveCard(t, 'hand'); break;
        case 'tap': if (c) c.tapped = true; break;
        case 'untap': if (c) c.tapped = false; break;
        case 'pump': if (c) c.temp.push({ power: e.power || 0, toughness: e.toughness || 0, keywords: e.keywords || [] }); break;
        case 'counters': if (c) c.counters += amt; break;
        case 'token': if (isP(t)) for (let i = 0; i < amt; i++) this.createToken(e.token, Number(t.slice(1))); break;
        case 'counter': {
          const si = this.stack.findIndex((s) => s.kind === 'spell' && s.cardId === t);
          if (si >= 0) {
            this.stack.splice(si, 1);
            this.addLog(`${this.name(t)} は打ち消された`);
            this.moveCard(t, 'graveyard');
          }
          break;
        }
        case 'discard':
          if (isP(t)) {
            const pi = Number(t.slice(1));
            if (e.random) {
              for (let i = 0; i < amt && P(t).hand.length; i++) this.moveCard(P(t).hand[Math.floor(this.rand() * P(t).hand.length)], 'graveyard');
            } else {
              const n = Math.min(amt, P(t).hand.length);
              if (n > 0) this.pendingDiscards.push({ player: pi, n });
            }
          }
          break;
        case 'mill':
          if (isP(t)) for (let i = 0; i < amt && P(t).library.length; i++) this.moveCard(P(t).library[P(t).library.length - 1], 'graveyard');
          break;
        case 'add_mana': if (isP(t)) P(t).pool[(e.color || 'C').toUpperCase()] += amt; break;
        case 'return_from_graveyard':
          if (c && c.zone === 'graveyard') this.moveCard(t, e.to === 'battlefield' ? 'battlefield' : 'hand', { controller: item.controller });
          break;
        case 'attach': {
          const s = this.cards[item.sourceId];
          if (s && c && c.zone === 'battlefield') s.attachedTo = t;
          break;
        }
        case 'sacrifice': if (c && c.zone === 'battlefield') this.moveCard(t, 'graveyard'); break;
        case 'search_library':
          if (isP(t)) this.pendingDiscards.push({ kind: 'search', player: Number(t.slice(1)), to: e.to || 'top', cardType: e.cardType || null, name: item.name });
          break;
        case 'extra_turn':
          if (isP(t)) { this.extraTurns.push(Number(t.slice(1))); this.addLog(`${P(t).name} はこのターンに続いて追加の1ターンを得た`); }
          break;
        case 'skip_next_untap': if (c) c.skipUntap = true; break;
        case 'lose_game':
          if (isP(t) && !P(t).lost) { P(t).lost = true; this.addLog(e.message || `${P(t).name} は ${item.name} の効果によりゲームに敗北した`); this.checkWinner(); }
          break;
        case 'set_pt': if (c) c.temp.push({ setPower: e.power ?? 0, setToughness: e.toughness ?? 0 }); break;
        case 'game_draw':
          if (!this.gameDrawn) {
            this.gameDrawn = true;
            this.addLog(e.message || `${item.name} の効果により、ゲームは引き分けになった`);
            this.players.forEach((pl) => { pl.lost = true; });
            this.checkWinner();
          }
          break;
        case 'gain_control':
          if (e.choose) {
            // 対象を取らない: 各プレイヤー（既定は各対戦相手）が自分のパーマネントから選ぶ
            if (isP(t)) this.pendingDiscards.push({ kind: 'gainControl', player: Number(t.slice(1)), choose: e.choose, to: item.controller, name: item.name });
          } else if (c) this.gainControl(t, item.controller);
          break;
        case 'scry': if (isP(t) && P(t).library.length) this.pendingDiscards.push({ kind: 'scry', player: Number(t.slice(1)), n: amt }); break;
        default: break;
      }
    }
  }

  // ---------- 誘発型能力 ----------
  collectTriggers() {
    const evs = this.events;
    this.events = [];
    for (const ev of evs) {
      if (ev.type === 'dies') {
        const d = ev.snapshot.tokenDef || this.defs[ev.snapshot.defId];
        for (const ab of d.abilities) {
          if (ab.type === 'triggered' && ab.trigger === 'dies') {
            this.triggerQueue.push({ controller: ev.snapshot.controller, sourceId: null, name: d.name, effects: ab.effects || [], sourceSnapshot: ev.snapshot });
          }
        }
      }
      for (const sid of this.battlefield) {
        const s = this.cards[sid];
        for (const ab of this.def(s).abilities) {
          if (ab.type !== 'triggered') continue;
          if (this.triggerMatches(ab, s, ev)) {
            this.triggerQueue.push({ controller: s.controller, sourceId: sid, name: this.def(s).name, effects: ab.effects || [], sourceSnapshot: { defId: s.defId, tokenDef: s.tokenDef } });
          }
        }
      }
    }
  }

  triggerMatches(ab, s, ev) {
    const evc = ev.id ? this.cards[ev.id] : null;
    switch (ab.trigger) {
      case 'etb': return ev.type === 'etb' && ev.id === s.id;
      case 'creature_etb_you_control': return ev.type === 'etb' && ev.id !== s.id && evc && this.isCreature(evc) && evc.controller === s.controller;
      case 'landfall': return ev.type === 'etb' && evc && this.hasType(evc, 'Land') && evc.controller === s.controller;
      case 'attacks': return ev.type === 'attacks' && ev.id === s.id;
      case 'upkeep': return ev.type === 'step' && ev.step === 'upkeep' && ev.active === s.controller;
      case 'end_step': return ev.type === 'step' && ev.step === 'end' && ev.active === s.controller;
      case 'cast_spell': return ev.type === 'cast' && ev.controller === s.controller && (ab.filter !== 'noncreature' || !ev.creature) && (ab.filter !== 'first_each_turn' || ev.nth === 1);
      case 'deals_combat_damage_to_player': return ev.type === 'combatDamagePlayer' && ev.sourceId === s.id;
      case 'creature_dies':
        if (ev.type !== 'dies') return false;
        if (ab.filter === 'yours') return ev.snapshot.controller === s.controller;
        if (ab.filter === 'opponents') return ev.snapshot.controller !== s.controller;
        return true;
      case 'artifact_etb_you_control': return ev.type === 'etb' && evc && this.hasType(evc, 'Artifact') && evc.controller === s.controller;
      default: return false;
    }
  }

  flushTriggers() {
    // APNAP順
    this.triggerQueue.sort((a, b) => (a.controller === this.active ? 0 : 1) - (b.controller === this.active ? 0 : 1));
    while (this.triggerQueue.length) {
      const t = this.triggerQueue.shift();
      const { slots } = this.slotsFromEffects(t.effects);
      if (!slots.length) { this.pushTriggerToStack(t, []); continue; }
      const so = this.slotOptions(slots, t.controller, t.sourceId);
      if (this.missingTargets(so)) { this.addLog(`${t.name} の誘発型能力は対象がないため取り除かれた`); continue; }
      if (so.every((s) => !s.options.length)) { this.pushTriggerToStack(t, so.map(() => null)); continue; } // 任意の対象が0
      if (so.every((s) => s.options.length === 1 && !s.optional)) { this.pushTriggerToStack(t, so.map((s) => s.options[0])); continue; }
      this.decision = { kind: 'targets', player: t.controller, trigger: t, slots: so, name: t.name };
      return;
    }
  }

  pushTriggerToStack(t, targets) {
    const { slots, map } = this.slotsFromEffects(t.effects);
    this.stack.push({
      id: 'a' + this.nextId++, kind: 'ability', controller: t.controller, name: t.name, sourceId: t.sourceId,
      effects: t.effects, slots, map, targets, sourceSnapshot: t.sourceSnapshot, triggered: true,
    });
    this.addLog(`${t.name} の誘発型能力がスタックに置かれた`);
    this.checkWard(this.stack[this.stack.length - 1]);
    this.passes = 0;
    if (this.priority === null && this.step !== 'cleanup') this.priority = this.active;
  }

  // ---------- 状況起因処理 ----------
  /**
   * phase_out_while 能力: 条件を満たす間はフェイズ・アウト（戦場から取り除かれ、存在しないものとして扱う）。
   * 条件が満たされなくなると、タップ状態・カウンター・つけられたカードなど元の状態のまま戻る。
   */
  updatePhasing() {
    const phaseRule = (c) => this.def(c).abilities.find((a) => a.type === 'phase_out_while');
    const conditionMet = (rule) => {
      const sub = rule.condition && rule.condition.creatureSubtypeOnBattlefield;
      return !!sub && this.battlefield.some((id) => {
        const x = this.cards[id];
        return this.isCreature(x) && this.def(x).subtypes.includes(sub);
      });
    };
    let changed = false;
    // フェイズ・アウト（つけられているオーラ・装備品も一緒に）
    for (const id of [...this.battlefield]) {
      const c = this.cards[id];
      if (!c || c.zone !== 'battlefield') continue;
      const rule = phaseRule(c);
      if (!rule || !conditionMet(rule)) continue;
      const group = [id, ...this.battlefield.filter((x) => this.cards[x].attachedTo === id)];
      for (const gid of group) {
        this.battlefield.splice(this.battlefield.indexOf(gid), 1);
        this.cards[gid].zone = 'phased';
        this.cards[gid].phasedWith = id;
        this.phasedOut.push(gid);
      }
      if (this.combat) this.combat.attackers = this.combat.attackers.filter((a) => a.id !== id);
      this.addLog(`${this.name(id)} は戦場から取り除かれた（フェイズ・アウト）`);
      changed = true;
    }
    // フェイズ・イン
    for (const id of [...this.phasedOut]) {
      const c = this.cards[id];
      if (!c || c.phasedWith !== id) continue;
      const rule = phaseRule(c);
      if (rule && conditionMet(rule)) continue;
      for (const gid of this.phasedOut.filter((x) => this.cards[x].phasedWith === id)) {
        this.phasedOut.splice(this.phasedOut.indexOf(gid), 1);
        this.cards[gid].zone = 'battlefield';
        delete this.cards[gid].phasedWith;
        this.battlefield.push(gid);
      }
      this.addLog(`${this.name(id)} が戦場に戻った（フェイズ・イン）`);
      changed = true;
    }
    return changed;
  }

  checkSBA() {
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 50) {
      changed = this.updatePhasing();
      for (const p of this.players) {
        if (!p.lost && (p.life <= 0 || p.drewFromEmpty)) {
          p.lost = true;
          this.addLog(`${p.name} は${p.life <= 0 ? 'ライフが0以下になった' : '空のライブラリーから引こうとした'}`);
        }
      }
      if (this.checkWinner()) return;
      const legends = {};
      for (const id of [...this.battlefield]) {
        const c = this.cards[id];
        if (!c) continue;
        const d = this.def(c);
        if (this.isCreature(c)) {
          const ch = this.chars(c);
          if (ch.toughness <= 0) { this.addLog(`${d.name} はタフネスが0以下になり墓地に置かれた`); this.moveCard(id, 'graveyard'); changed = true; continue; }
          if ((c.damage >= ch.toughness || (c.dt && c.damage > 0)) && !ch.keywords.has('indestructible')) {
            this.addLog(`${d.name} は破壊された`);
            this.moveCard(id, 'graveyard'); changed = true; continue;
          }
        }
        if (d.isAura) {
          const host = c.attachedTo && this.cards[c.attachedTo];
          if (!host || host.zone !== 'battlefield' || !this.matchTargetIgnoringHexproof(d.enchant, host)) { this.moveCard(id, 'graveyard'); changed = true; continue; }
        }
        if (c.attachedTo && !d.isAura) {
          const host = this.cards[c.attachedTo];
          if (!host || host.zone !== 'battlefield' || !this.isCreature(host)) c.attachedTo = null;
        }
        if (d.supertypes.includes('Legendary')) {
          const k = c.controller + ':' + d.name;
          (legends[k] = legends[k] || []).push(id);
        }
      }
      for (const ids of Object.values(legends)) {
        if (ids.length > 1) {
          for (const id of ids.slice(0, -1)) { this.addLog(`レジェンド・ルールにより ${this.name(id)} が墓地に置かれた`); this.moveCard(id, 'graveyard'); }
          changed = true;
        }
      }
    }
  }
  matchTargetIgnoringHexproof(spec, c) {
    const kind = typeof spec === 'object' ? spec.kind : spec;
    if (kind === 'creature') return this.isCreature(c);
    if (kind === 'creature_you_control') return this.isCreature(c);
    return true;
  }
  checkWinner() {
    const lost = this.players.filter((p) => p.lost);
    if (!lost.length) return false;
    this.winner = lost.length === 2 ? 'draw' : this.players.find((p) => !p.lost).index;
    this.decision = null;
    this.priority = null;
    this.addLog(this.winner === 'draw' ? '引き分け' : `${this.players[this.winner].name} の勝利！`);
    return true;
  }

  // ---------- メインループ ----------
  run() {
    let guard = 0;
    while (guard++ < 5000) {
      if (this.winner !== null) return;
      this.checkSBA();
      if (this.winner !== null) return;
      this.collectTriggers();
      if (this.decision) return;
      if (this.pendingDiscards.length) {
        const pd = this.pendingDiscards.shift();
        if (pd.kind === 'search') {
          const lib = this.players[pd.player].library;
          const opts = lib.filter((id) => !pd.cardType || this.hasType(this.cards[id], pd.cardType));
          if (!opts.length) { this.shuffle(pd.player); this.addLog(`${this.players[pd.player].name} はライブラリーを探したが、見つからなかった`); continue; }
          // ライブラリーの並び順が漏れないよう、マナ総量・名前順に並べて見せる
          opts.sort((a, b) => this.def(this.cards[a]).mv - this.def(this.cards[b]).mv || this.name(a).localeCompare(this.name(b)));
          this.decision = { kind: 'searchLibrary', player: pd.player, options: opts, cards: opts, to: pd.to, name: pd.name, optional: !!pd.cardType };
          return;
        }
        if (pd.kind === 'gainControl') {
          const opts = this.controlChoiceOptions(pd.choose, pd.player);
          if (opts.length === 1) this.gainControl(opts[0], pd.to);
          else if (opts.length > 1) { this.decision = { kind: 'choosePermanent', player: pd.player, options: opts, to: pd.to, name: pd.name }; return; }
          continue;
        }
        if (pd.kind === 'ward') {
          const it = this.stack.find((x) => x.id === pd.itemId);
          if (!it) continue;
          if (!this.planCost(it.controller, parseManaCost(pd.cost))) { this.counterStackItem(it.id, `護法${pd.cost}を支払えない`); continue; }
          this.decision = { kind: 'payWard', player: it.controller, cost: pd.cost, itemId: it.id, name: it.name };
          return;
        }
        if (pd.kind === 'scry') {
          const lib = this.players[pd.player].library;
          const k = Math.min(pd.n, lib.length);
          if (k > 0) { this.decision = { kind: 'scry', player: pd.player, n: k, cards: lib.slice(-k).reverse() }; return; }
          continue;
        }
        const n = Math.min(pd.n, this.players[pd.player].hand.length);
        if (n > 0) { this.decision = { kind: 'discard', player: pd.player, n }; return; }
        continue;
      }
      if (this.triggerQueue.length) { this.flushTriggers(); if (this.decision) return; continue; }
      if (this.priority === null) { this.nextStep(); continue; }
      if (this.shouldAutoPass(this.priority)) { this.doPass(this.priority); continue; }
      return;
    }
  }

  // ---------- ビュー（各プレイヤーから見える情報） ----------
  cardView(id, viewer) {
    const c = this.cards[id];
    if (!c) return null;
    const d = this.def(c);
    const v = {
      id, defId: c.defId, token: c.isToken, name: d.name, cost: d.cost, mv: d.mv, colors: d.colors, typeLine: typeLine(d),
      types: d.types, subtypes: d.subtypes, text: d.text, rarity: d.rarity, owner: c.owner, controller: c.controller,
      image: c.isToken ? null : `/img/${encodeURIComponent(c.defId)}`, imageType: d.imageType, frameLayout: d.frameLayout,
    };
    if (d.types.includes('Creature')) {
      const ch = this.chars(c);
      v.power = ch.power; v.toughness = ch.toughness; v.basePower = d.power; v.baseToughness = d.toughness;
      v.keywords = [...ch.keywords];
      v.keywordsJa = v.keywords.map((k) => KEYWORD_JA[k] || k);
    }
    if (c.zone === 'battlefield') {
      Object.assign(v, { tapped: c.tapped, sick: c.sick && this.isCreature(c) && !this.kw(c, 'haste'), damage: c.damage, counters: c.counters, attachedTo: c.attachedTo });
      const src = this.manaSources(c.controller, null, true).find((s) => s.id === id);
      v.manaColors = src ? src.colors.filter((x) => !src.restricted.includes(x)) : null;
      v.manaColorsArtifact = src && src.restricted.length ? src.restricted : null;
      if (v.manaColors && !v.manaColors.length) v.manaColors = null;
      if (viewer !== c.controller) { v.manaColors = null; v.manaColorsArtifact = null; }
      if (c.exileAtEnd) v.exileAtEnd = true;
    }
    return v;
  }

  view(p) {
    const me = this.players[p];
    const actions = this.legalActions(p);
    const dec = this.decision;
    let decision = null;
    if (dec) {
      if (dec.player === p) {
        decision = { kind: dec.kind, n: dec.n, options: dec.options, name: dec.name, slots: dec.slots, required: dec.required, cost: dec.cost };
        if (dec.kind === 'searchLibrary') { decision.cards = dec.cards.map((id) => this.cardView(id, p)); decision.optional = dec.optional; }
        if (dec.kind === 'scry') decision.cards = dec.cards.map((id) => this.cardView(id, p));
        if (dec.kind === 'blockers') {
          decision.blockers = this.eligibleBlockers(p);
          decision.attackers = this.combat.attackers.map((a) => a.id);
          // ブロック・クリーチャーごとに、ブロックできる攻撃クリーチャーと、できない理由
          decision.legal = {};
          decision.illegal = {};
          for (const b of decision.blockers) {
            decision.legal[b] = [];
            decision.illegal[b] = {};
            for (const a of decision.attackers) {
              const why = this.blockRestriction(b, a);
              if (why) decision.illegal[b][a] = why; else decision.legal[b].push(a);
            }
          }
          // 威迫: 2体以上でブロックしないといけない攻撃クリーチャー
          decision.minBlockers = {};
          for (const a of decision.attackers) if (this.kw(this.cards[a], 'menace')) decision.minBlockers[a] = 2;
        }
      } else decision = { kind: 'waiting', for: dec.kind };
    }
    return {
      you: p,
      version: this.version,
      turn: this.turn,
      active: this.active,
      step: this.step,
      stepJa: STEP_JA[this.step] || 'マリガン',
      priority: this.priority,
      winner: this.winner,
      players: this.players.map((pl) => ({
        index: pl.index, name: pl.name, life: pl.life, libraryCount: pl.library.length, handCount: pl.hand.length,
        hand: pl.index === p ? pl.hand.map((id) => this.cardView(id, p)) : null,
        graveyard: pl.graveyard.map((id) => this.cardView(id, p)),
        exile: pl.exile.map((id) => this.cardView(id, p)),
        phased: this.phasedOut.filter((id) => this.cards[id].controller === pl.index).map((id) => this.cardView(id, p)),
        pool: pl.pool, landsPlayed: pl.landsPlayed, mulligans: pl.mulligans,
      })),
      battlefield: this.battlefield.map((id) => this.cardView(id, p)),
      stack: this.stack.map((s) => ({
        id: s.id, kind: s.kind, name: s.name, controller: s.controller, targets: s.targets.map((t) => ({ id: t, name: this.name(t) })),
        card: s.kind === 'spell' ? this.cardView(s.cardId, p) : null,
        text: s.kind === 'spell' ? null : (s.sourceSnapshot ? (this.def(s.sourceSnapshot) || {}).text : ''),
      })),
      combat: this.combat ? { defender: this.combat.defender, attackers: this.combat.attackers.map((a) => ({ id: a.id, blockers: a.blockers, blocked: a.blocked })) } : null,
      decision,
      actions,
      // 自分のメインで、まだ土地を置ける／唱えられる呪文があるのにパスしようとしたら確認するための目印
      warnEndTurn: this.priority === p && this.active === p && !dec && !this.stack.length && (this.step === 'main1' || this.step === 'main2')
        && actions.some((x) => x.type === 'playLand' || x.type === 'cast'),
      stops: [...me.stops],
      log: this.log.slice(-60),
    };
  }
}

module.exports = { Game, STEPS, STEP_JA, DEFAULT_STOPS };
