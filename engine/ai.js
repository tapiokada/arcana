'use strict';
// ヒューリスティックAI。Game インスタンスを直接参照して次のアクションを返す。
// 難易度: easy（かんたん）/ normal（ふつう）/ hard（むずかしい）
//   easy  : 基本の判断のみ。土地・クリーチャーは素直に毎ターン出すが、戦闘でときどき（約30%）甘い選択をし、
//           除去の対象も深く考えない。戦闘中のトリックや相手ターン中の小技は使わない
//   normal: 戦闘の損得・先制攻撃・威迫・コンバット・トリック・除去の使いどころなどを考える
//   hard  : normal + 攻撃／ブロック／メインで唱える呪文の順番・対象／相手の攻撃中の除去を、
//           盤面の複製で相手の次の戦闘まで読んで決める。除去は脅威度で選ぶ

const { DEFAULT_STOPS } = require('./game');

const LEVELS = {
  easy: { key: 'easy', name: 'かんたん', blunder: 0.3, instants: false, tricks: false, lookahead: false, threat: false, simple: true },
  normal: { key: 'normal', name: 'ふつう', blunder: 0, instants: true, tricks: true, lookahead: false, threat: false },
  hard: { key: 'hard', name: 'むずかしい', blunder: 0, instants: true, tricks: true, lookahead: true, mainLook: true, instLook: true, threat: true },
  // 先読みの中で使う方針（再帰しない）。passive は呪文・能力を使わない（相手の手札は見えないので）
  sim: { key: 'sim', blunder: 0, instants: true, tricks: false, lookahead: false, threat: false },
  passive: { key: 'passive', blunder: 0, instants: false, tricks: false, lookahead: false, threat: false, passive: true },
};
// AIが優先権を受け取るステップ（相手の戦闘開始時にタップ呪文などを使う）
const AI_STOPS = [...new Set([...DEFAULT_STOPS, 'opp_beginCombat'])];

const SIM_SEEDS = [11, 29, 47, 83]; // 先読みで山札を切り直す（複数通りの平均）
const seedsFor = (L) => SIM_SEEDS.slice(0, L.seeds || 2);
const HARMFUL = new Set(['damage', 'destroy', 'exile', 'bounce', 'tap', 'lose_life', 'discard', 'mill', 'counter', 'sacrifice', 'set_pt']);
const HARMFUL_KW = new Set(['cant_block']);
const isHarmfulEffect = (e) => HARMFUL.has(e.action) || (e.action === 'pump' && ((e.power || 0) < 0 || (e.toughness || 0) < 0 || (e.keywords || []).some((k) => HARMFUL_KW.has(k))));

function rnd(game) { return game._aiRng ? game._aiRng() : Math.random(); }

// ---------- 評価 ----------
function value(game, id) {
  const c = game.cards[id];
  if (!c) return 0;
  const d = game.def(c);
  if (game.isCreature(c)) {
    const ch = game.chars(c);
    return ch.power * 2 + ch.toughness + ch.keywords.size + d.mv;
  }
  return d.mv + (d.isLand ? 0 : 1);
}

/** 脅威度: どれだけ早く倒すべきか（攻撃力・回避能力・能力を重視） */
function threat(game, id, p) {
  const c = game.cards[id];
  if (!c) return 0;
  if (!game.isCreature(c)) return value(game, id) * 0.8 + ((game.def(c).abilities || []).some((a) => a.type === 'static' || a.type === 'triggered') ? 3 : 0);
  const ch = game.chars(c);
  const d = game.def(c);
  let t = ch.power * 2.6 + ch.toughness * 0.8 + d.mv * 0.6;
  const myFlyers = game.battlefield.some((x) => { const y = game.cards[x]; return y.controller === p && game.isCreature(y) && (game.kw(y, 'flying') || game.kw(y, 'reach')); });
  if (ch.keywords.has('flying') && !myFlyers) t += ch.power * 1.2 + 2;
  for (const k of ['deathtouch', 'lifelink', 'double_strike', 'trample', 'menace', 'first_strike', 'hexproof']) if (ch.keywords.has(k)) t += k === 'lifelink' ? ch.power * 0.8 : 1.5;
  if (ch.keywords.has('defender')) t -= ch.power * 2;
  for (const ab of d.abilities || []) {
    if (ab.type === 'static' && ab.affects !== 'self') t += 4; // ロード能力など
    else if (ab.type === 'triggered' && ab.trigger !== 'etb') t += 2.5;
    else if (ab.type === 'activated') t += 1.5;
    else if (ab.type === 'mana') t += 1;
  }
  return t;
}

function lifeScore(l) {
  if (l <= 0) return -1000;
  return l - Math.max(0, 10 - l) * 0.6 - Math.max(0, 5 - l) * 1.4;
}

/** 盤面評価（プレイヤー p から見た点数） */
function evaluate(game, p) {
  if (game.winner !== null) return game.winner === p ? 10000 : game.winner === 'draw' ? 0 : -10000;
  const o = game.opp(p);
  let s = lifeScore(game.players[p].life) - lifeScore(game.players[o].life);
  for (const id of game.battlefield) {
    const c = game.cards[id];
    const d = game.def(c);
    if (d.isLand) continue;
    const v = game.isCreature(c) ? value(game, id) * 0.55 : value(game, id) * 0.3;
    s += c.controller === p ? v : -v;
  }
  s += (game.players[p].hand.length - game.players[o].hand.length) * 1.2;
  // 次の相手ターンの反撃の危険
  const myLife = game.players[p].life;
  const oppPower = creaturesOf(game, o).filter((id) => !game.kw(game.cards[id], 'defender')).map((id) => Math.max(0, game.chars(game.cards[id]).power)).sort((a, b) => b - a);
  const myBlockers = creaturesOf(game, p).filter((id) => !game.cards[id].tapped || game.active === p).length;
  const through = oppPower.slice(myBlockers).reduce((a, b) => a + b, 0);
  if (through >= myLife) s -= 25;
  return s;
}

function creaturesOf(game, who) {
  return game.battlefield.filter((id) => { const c = game.cards[id]; return c.controller === who && game.isCreature(c); });
}

function effectsOfSlot(effects, map, slot) {
  return effects.filter((e, i) => map[i] === slot);
}

// ---------- 盤面の複製（先読み用） ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function cloneGame(game, seed = 12345) {
  const st = {};
  for (const k of Object.keys(game)) if (k !== 'defs' && typeof game[k] !== 'function') st[k] = game[k];
  const g = Object.create(Object.getPrototypeOf(game));
  Object.assign(g, structuredClone(st));
  g.defs = game.defs;
  g.rand = mulberry32(seed);
  g._sim = true;
  // 見えない情報を使わないよう、ライブラリーは切り直す
  for (const pl of g.players) g.shuffle(pl.index);
  return g;
}

/** 複製した盤面を、条件を満たすまで指定の方針で進める */
function runSim(g, levels, until, maxSteps = 400) {
  let steps = 0;
  while (g.winner === null && steps < maxSteps && !until(g)) {
    let acted = false;
    for (const q of [0, 1]) {
      const a = chooseAction(g, q, levels[q]);
      if (!a) continue;
      const r = g.act(q, a);
      if (!r.ok) { g.act(q, { type: 'pass' }); }
      acted = true;
      steps++;
      if (g.winner !== null || until(g)) break;
    }
    if (!acted) break;
  }
  return g;
}

// ---------- 対象選び ----------
/** 1スロット分の対象を選ぶ。適切な対象がなければ null */
function pickTarget(game, p, options, effs, L = LEVELS.normal) {
  const harmful = effs.some(isHarmfulEffect);
  const opp = 'p' + game.opp(p);
  const mine = (id) => (id[0] === 'p' ? id === 'p' + p : game.cards[id] && game.cards[id].controller === p);
  const score = (id) => (L.threat ? threat(game, id, p) : value(game, id));
  const best = (ids, f = score) => ids.slice().sort((a, b) => f(b) - f(a))[0] || null;
  const blunder = L.blunder && rnd(game) < L.blunder;
  if (effs.some((e) => e.action === 'counter')) {
    const theirs = options.filter((id) => game.cards[id] && game.cards[id].controller !== p);
    return best(theirs);
  }
  if (harmful) {
    const cands = options.filter((id) => !mine(id));
    if (!cands.length) return null;
    if (blunder || (L.simple && rnd(game) < 0.5)) {
      // かんたん: 狙いを深く考えない（自分のもの以外から適当に）。タップ呪文はタップ済みを避ける程度
      const pool = effs.some((e) => e.action === 'tap') ? cands.filter((id) => id[0] === 'p' || !game.cards[id].tapped) : cands;
      const pp = pool.length ? pool : cands;
      return pp[Math.floor(rnd(game) * pp.length)];
    }
    const dmg = effs.find((e) => e.action === 'damage');
    if (dmg) {
      const amt = game.effectAmount ? safeAmount(game, dmg, p) : dmg.amount ?? 1;
      if (cands.includes(opp) && game.players[game.opp(p)].life <= amt) return opp;
      const kill = cands.filter((id) => id[0] !== 'p' && game.isCreature(game.cards[id]) && game.chars(game.cards[id]).toughness - game.cards[id].damage <= amt && !game.kw(game.cards[id], 'indestructible'));
      if (kill.length) return best(kill);
      if (cands.includes(opp)) return opp;
      return null;
    }
    const perms = cands.filter((id) => id[0] !== 'p');
    if (perms.length) {
      const cantBlock = effs.some((e) => e.action === 'pump' && (e.keywords || []).includes('cant_block'));
      if (cantBlock) {
        // ブロックさせたくない相手: アンタップ状態で一番強いもの
        const ready = perms.filter((id) => !game.cards[id].tapped);
        return best(ready.length ? ready : perms, (id) => game.chars(game.cards[id]).power * 2 + game.chars(game.cards[id]).toughness);
      }
      const tapping = effs.some((e) => e.action === 'tap');
      const pool = tapping ? perms.filter((id) => !game.cards[id].tapped) : perms;
      if (!pool.length) return null;
      const minus = effs.find((e) => e.action === 'pump' && (e.toughness || 0) < 0);
      if (minus) {
        const kill = pool.filter((id) => game.isCreature(game.cards[id]) && game.chars(game.cards[id]).toughness - game.cards[id].damage <= -minus.toughness);
        if (kill.length) return best(kill);
      }
      return best(pool);
    }
    return cands.includes(opp) ? opp : null;
  }
  // 有益な効果
  const own = options.filter(mine);
  if (!own.length) {
    // 墓地からの回収など
    const gy = options.filter((id) => game.cards[id] && game.cards[id].zone === 'graveyard');
    return best(gy, (id) => value(game, id));
  }
  const self = own.find((id) => id === 'p' + p);
  if (self) return self;
  return best(own, (id) => value(game, id));
}
function safeAmount(game, e, p) {
  try { return game.effectAmount(e, p) ?? e.amount ?? 1; } catch { return e.amount ?? 1; }
}

function pickTargets(game, p, slotsWithOptions, effects, map, L) {
  const out = [];
  for (let i = 0; i < slotsWithOptions.length; i++) {
    const t = pickTarget(game, p, slotsWithOptions[i].options, effectsOfSlot(effects, map, i), L);
    if (!t) return null;
    out.push(t);
  }
  return out;
}

function sortForBottom(game, p, ids) {
  const lands = ids.filter((id) => game.def(game.cards[id]).isLand);
  const spells = ids.filter((id) => !game.def(game.cards[id]).isLand).sort((a, b) => game.def(game.cards[b]).mv - game.def(game.cards[a]).mv);
  const landsOnBf = game.battlefield.filter((id) => game.cards[id].controller === p && game.def(game.cards[id]).isLand).length;
  // 土地が十分なら土地から、足りないなら重い呪文から
  return landsOnBf + lands.length > 4 ? [...lands, ...spells] : [...spells, ...lands];
}

/** ライブラリー探索: 土地が足りなければ土地、足りていれば今のマナで使える一番強いカード */
function chooseSearch(game, p, ids) {
  const isLand = (id) => game.def(game.cards[id]).isLand;
  const pl = game.players[p];
  const lands = game.battlefield.filter((id) => game.cards[id].controller === p && isLand(id)).length;
  const landsInHand = pl.hand.filter(isLand).length;
  if (lands + landsInHand < 4) { const l = ids.find(isLand); if (l) return l; }
  const spells = ids.filter((id) => !isLand(id) && game.def(game.cards[id]).mv <= lands + 1);
  return spells.sort((a, b) => value(game, b) - value(game, a))[0] || ids.find((id) => !isLand(id)) || ids[0];
}

/** 占術: 土地が足りていれば土地を、足りなければ重すぎる呪文を下へ */
function chooseScryBottom(game, p, ids) {
  const isLand = (id) => game.def(game.cards[id]).isLand;
  const pl = game.players[p];
  const lands = game.battlefield.filter((id) => game.cards[id].controller === p && isLand(id)).length + pl.hand.filter(isLand).length;
  return ids.filter((id) => (isLand(id) ? lands >= 5 : game.def(game.cards[id]).mv > lands + 2));
}

// ---------- 戦闘の損得 ----------
function canBlock(game, blockerId, attackerId) {
  const A = game.cards[attackerId];
  const B = game.cards[blockerId];
  if (!A || !B) return false;
  if (game.kw(A, 'unblockable') || game.kw(B, 'cant_block')) return false;
  return !game.kw(A, 'flying') || game.kw(B, 'flying') || game.kw(B, 'reach');
}

function kills(game, srcId, dstId, bonus = 0) {
  const s = game.cards[srcId];
  const d = game.cards[dstId];
  const sp = game.chars(s).power + bonus;
  if (sp <= 0) return false;
  if (game.kw(d, 'indestructible')) return false;
  return game.kw(s, 'deathtouch') || sp >= game.chars(d).toughness - d.damage;
}
const fsk = (g, id) => g.kw(g.cards[id], 'first_strike') || g.kw(g.cards[id], 'double_strike');
function killsFirst(game, src, dst) { return kills(game, src, dst) && fsk(game, src) && !fsk(game, dst); }
/** victim は killer との1対1の戦闘で死ぬか（先制攻撃で先に倒せる場合は死なない） */
function diesTo(game, victim, killer) { return kills(game, killer, victim) && !killsFirst(game, victim, killer); }

function potentialBlockers(game, p) {
  const opp = game.opp(p);
  return game.battlefield.filter((id) => {
    const c = game.cards[id];
    return c.controller === opp && game.isCreature(c) && !c.tapped && !game.kw(c, 'cant_block');
  });
}

/** 通常の攻撃判断 */
function chooseAttackers(game, p, options, L) {
  const opp = game.opp(p);
  const blockers = potentialBlockers(game, p);
  const oppLife = game.players[opp].life;
  const myLife = game.players[p].life;
  const pow = (id) => Math.max(0, game.chars(game.cards[id]).power);
  const totalPower = options.reduce((s, id) => s + pow(id), 0);
  const alpha = totalPower >= oppLife + blockers.length * 2 + (L.key === 'easy' ? 0 : 0);
  if (L.blunder && rnd(game) < L.blunder) return options.filter(() => rnd(game) < 0.5);
  const basic = L.key === 'easy';
  let chosen = options.filter((id) => {
    if (pow(id) <= 0) return false;
    if (alpha) return true;
    const able = blockers.filter((b) => canBlock(game, b, id));
    if (basic) return !able.some((b) => kills(game, b, id) && !kills(game, id, b));
    if (game.kw(game.cards[id], 'menace')) {
      if (able.length < 2) return true;
      const two = able.slice().sort((a, b) => pow(b) - pow(a)).slice(0, 2);
      const killed = two.reduce((s, b) => s + pow(b), 0) >= game.chars(game.cards[id]).toughness - game.cards[id].damage || two.some((b) => game.kw(game.cards[b], 'deathtouch'));
      return !killed || two.some((b) => diesTo(game, b, id));
    }
    // 一方的に負けるブロックがあれば攻撃しない。相打ちは、こちらの方が価値が低ければ許容
    const bad = able.filter((b) => diesTo(game, id, b) && !diesTo(game, b, id));
    if (bad.length) return false;
    const trades = able.filter((b) => diesTo(game, id, b) && diesTo(game, b, id));
    return trades.every((b) => value(game, id) <= value(game, b) + 1) || myLife > oppLife + 6;
  });
  if (!basic && chosen.length) {
    // 反撃で負けないよう、守りを残す
    const oppAtk = creaturesOf(game, opp).filter((id) => !game.kw(game.cards[id], 'defender')).map(pow).sort((a, b) => b - a);
    const stay = () => creaturesOf(game, p).filter((id) => !chosen.includes(id) || game.kw(game.cards[id], 'vigilance')).length;
    const lethalNow = blockers.length === 0 && chosen.reduce((s, id) => s + pow(id), 0) >= oppLife;
    while (chosen.length && !lethalNow && oppAtk.slice(stay()).reduce((a, b) => a + b, 0) >= myLife) {
      // 一番弱い攻撃者を守りに戻す
      const keep = chosen.filter((id) => !game.kw(game.cards[id], 'vigilance')).sort((a, b) => pow(a) - pow(b))[0];
      if (!keep) break;
      chosen = chosen.filter((id) => id !== keep);
    }
  }
  return chosen;
}

/** 通常のブロック判断 */
function chooseBlocks(game, p, L = LEVELS.normal) {
  const blocks = [];
  const avail = new Set(game.eligibleBlockers(p));
  const pow = (id) => Math.max(0, game.chars(game.cards[id]).power);
  const atks = game.combat.attackers.map((a) => a.id).filter((id) => game.cards[id]).sort((a, b) => pow(b) - pow(a));
  let incoming = atks.reduce((s, id) => s + pow(id), 0);
  const life = game.players[p].life;
  const basic = L.key === 'easy';
  if (L.blunder && rnd(game) < L.blunder) return [];
  const dies = basic ? (v, k) => kills(game, k, v) : (v, k) => diesTo(game, v, k);
  for (const a of atks) {
    const cands = [...avail].filter((b) => canBlock(game, b, a));
    if (game.kw(game.cards[a], 'menace')) {
      if (basic || cands.length < 2) continue;
      // 威迫: 2体で倒せて、失うものが小さい／致死が迫っているなら2体でブロック
      const sorted = cands.slice().sort((x, y) => value(game, x) - value(game, y));
      let best = null;
      for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
        const pair = [sorted[i], sorted[j]];
        const dmg = pair.reduce((s, b) => s + pow(b), 0);
        const killIt = pair.some((b) => game.kw(game.cards[b], 'deathtouch')) || dmg >= game.chars(game.cards[a]).toughness - game.cards[a].damage;
        // 攻撃側は致死ダメージを順に割り振るので、価値の高い方から死ぬと仮定
        let left = pow(a); let lost = 0;
        for (const b of pair.slice().sort((x, y) => value(game, y) - value(game, x))) {
          const need = game.kw(game.cards[a], 'deathtouch') ? 1 : game.chars(game.cards[b]).toughness - game.cards[b].damage;
          if (left >= need) { lost += value(game, b); left -= need; }
        }
        const gain = (killIt ? value(game, a) : 0) - lost;
        if ((killIt && gain >= 0) || (incoming >= life && lost < 99)) {
          if (!best || gain > best.gain) best = { pair, gain };
        }
      }
      if (best) {
        for (const b of best.pair) { blocks.push({ blocker: b, attacker: a }); avail.delete(b); }
        incoming -= pow(a);
      }
      continue;
    }
    // 倒せて生き残る → 生き残る → 相打ち → 致死なら chump
    let pick = cands.find((b) => dies(a, b) && !dies(b, a))
      || cands.find((b) => !dies(b, a))
      || cands.find((b) => dies(a, b) && value(game, b) <= value(game, a));
    if (!pick && incoming >= life && cands.length) pick = cands.sort((x, y) => value(game, x) - value(game, y))[0];
    if (pick) {
      blocks.push({ blocker: pick, attacker: a });
      avail.delete(pick);
      incoming -= game.kw(game.cards[a], 'trample') ? Math.min(pow(a), game.chars(game.cards[pick]).toughness) : pow(a);
    }
  }
  return blocks;
}

// ---------- 先読み（むずかしい） ----------
const afterCombat = (turn) => (g) => g.turn !== turn || ['main2', 'end', 'cleanup'].includes(g.step);
const afterNextCombat = (turn) => (g) => g.turn > turn + 1 || (g.turn === turn + 1 && ['main2', 'end', 'cleanup'].includes(g.step));

function lookaheadAttack(game, p, d, L) {
  const required = d.required || [];
  const base = [...new Set([...required, ...chooseAttackers(game, p, d.options, LEVELS.normal)])];
  const cands = [base, [...required], [...new Set([...required, ...d.options.filter((id) => game.chars(game.cards[id]).power > 0)])]];
  for (const x of d.options) {
    if (base.includes(x) && !required.includes(x)) cands.push(base.filter((y) => y !== x));
    else if (!base.includes(x)) cands.push([...base, x]);
  }
  const seen = new Set();
  let bestSet = base, bestScore = -Infinity;
  const turn = game.turn;
  const t0 = Date.now();
  for (const set of cands.slice(0, 14)) {
    if (bestScore > -Infinity && Date.now() - t0 > 600) break; // 時間がかかりすぎるときは打ち切り
    const key = set.slice().sort().join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    let total = 0;
    for (const seed of seedsFor(L)) {
      const g = cloneGame(game, seed);
      const r = g.act(p, { type: 'declareAttackers', attackers: set });
      if (!r.ok) { total = -Infinity; break; }
      const lv = []; lv[p] = LEVELS.sim; lv[game.opp(p)] = LEVELS.passive;
      runSim(g, lv, afterNextCombat(turn));
      total += evaluate(g, p);
    }
    const sc = total + (key === base.slice().sort().join(',') ? 0.5 : 0); // 同点なら通常の判断
    if (sc > bestScore) { bestScore = sc; bestSet = set; }
  }
  return bestSet;
}

function lookaheadBlock(game, p, L) {
  const base = chooseBlocks(game, p, LEVELS.normal);
  const cands = [base, []];
  const avail = game.eligibleBlockers(p);
  const atks = game.combat.attackers.map((a) => a.id).filter((id) => game.cards[id]);
  // 各ブロックを外した案、各攻撃者に別のブロッカーを当てた案
  for (const b of base) cands.push(base.filter((x) => x !== b));
  for (const a of atks) {
    if (game.kw(game.cards[a], 'menace')) continue;
    for (const b of avail) {
      if (!canBlock(game, b, a)) continue;
      const rest = base.filter((x) => x.blocker !== b && x.attacker !== a);
      cands.push([...rest, { blocker: b, attacker: a }]);
    }
  }
  // 大きな攻撃者への2体ブロック
  const big = atks.slice().sort((x, y) => game.chars(game.cards[y]).power - game.chars(game.cards[x]).power)[0];
  if (big) {
    const ab = avail.filter((b) => canBlock(game, b, big)).sort((x, y) => game.chars(game.cards[y]).power - game.chars(game.cards[x]).power).slice(0, 2);
    if (ab.length === 2) {
      const rest = base.filter((x) => !ab.includes(x.blocker) && x.attacker !== big);
      cands.push([...rest, ...ab.map((b) => ({ blocker: b, attacker: big }))]);
    }
  }
  const seen = new Set();
  let best = base, bestScore = -Infinity;
  const turn = game.turn;
  const t0 = Date.now();
  for (const set of cands.slice(0, 18)) {
    if (bestScore > -Infinity && Date.now() - t0 > 600) break; // 時間がかかりすぎるときは打ち切り
    const key = set.map((x) => x.blocker + '>' + x.attacker).sort().join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    if (game.validateBlocks(p, set)) continue;
    let total = 0;
    for (const seed of seedsFor(L)) {
      const g = cloneGame(game, seed);
      const r = g.act(p, { type: 'declareBlockers', blocks: set });
      if (!r.ok) { total = -Infinity; break; }
      const lv = []; lv[p] = LEVELS.sim; lv[game.opp(p)] = LEVELS.passive;
      runSim(g, lv, afterNextCombat(turn));
      total += evaluate(g, p);
    }
    const sc = total + (set === base ? 0.5 : 0);
    if (sc > bestScore) { bestScore = sc; best = set; }
  }
  return best;
}

/** 戦闘中のトリック（強化・弱体・ダメージ・起動型能力）: 複製で結果を比べて得なら使う */
function combatTrick(game, p, casts, acts, L) {
  if (!game.combat || game.stack.length) return null;
  const combatIds = new Set();
  for (const a of game.combat.attackers) { combatIds.add(a.id); for (const b of a.blockers) combatIds.add(b); }
  if (!combatIds.size) return null;
  const options = [];
  for (const x of casts) {
    if (x.def.isPermanent) continue;
    const effs = x.def.spellEffects;
    if (!effs.some((e) => (e.action === 'pump' || e.action === 'damage' || e.action === 'set_pt') && e.target)) continue;
    const slot = x.a.slots[0];
    if (!slot || x.a.slots.length > 1) continue;
    for (const t of slot.options.filter((id) => combatIds.has(id))) options.push({ act: { type: 'cast', cardId: x.a.cardId, targets: [t] }, cost: 3.5 });
  }
  for (const a of acts.filter((x) => x.type === 'activate')) {
    const c = game.cards[a.permId];
    const ab = game.def(c).abilities[a.index];
    const effs = ab.effects || [];
    if (!effs.length || !effs.every((e) => ['pump', 'damage', 'set_pt'].includes(e.action) && e.target)) continue;
    if (effs.every((e) => e.action === 'pump' && !e.power && !e.toughness)) continue; // 回避能力の付与はブロック後には意味がない
    if (ab.parsedCost.sacrifice) continue;
    const slot = a.slots[0];
    if (!slot || a.slots.length > 1) continue;
    for (const t of slot.options.filter((id) => combatIds.has(id))) options.push({ act: { type: 'activate', permId: a.permId, index: a.index, targets: [t] }, cost: ab.parsedCost.tap && game.isCreature(c) ? 1 : 0.4 });
  }
  if (!options.length) return null;
  const turn = game.turn;
  const lv = []; lv[p] = LEVELS.sim; lv[game.opp(p)] = LEVELS.passive;
  const run = (g) => runSim(g, lv, afterCombat(turn), 200);
  const baseG = run(cloneGame(game, 5));
  const baseScore = evaluate(baseG, p);
  let best = null, bestGain = 0.5;
  for (const o of options.slice(0, 16)) {
    const g = cloneGame(game, 5);
    const r = g.act(p, o.act);
    if (!r.ok) continue;
    run(g);
    const gain = evaluate(g, p) - baseScore - o.cost;
    if (gain > bestGain) { bestGain = gain; best = o.act; }
  }
  return best;
}

/**
 * メイン・フェイズの先読み（むずかしい）: 唱えられる呪文それぞれ（と何もしない案）を複製した盤面で試し、
 * 相手の次の戦闘が終わるまで進めて評価する。呪文の順番・除去の対象・取っておくかどうかを比べる。
 */
function lookaheadMain(game, p, casts, ok, pick, L) {
  const base = pick ? { type: 'cast', cardId: pick.a.cardId, targets: pick.targets } : { type: 'pass' };
  const keyOf = (a) => a.type === 'pass' ? 'pass' : game.cards[a.cardId].defId + ':' + (a.targets || []).map((t) => (t[0] === 'p' ? t : game.cards[t].defId + (game.cards[t].controller === p ? 'm' : 'o') + game.cards[t].damage)).join(',');
  const cands = [base];
  if (base.type !== 'pass') cands.push({ type: 'pass' });
  for (const x of casts) {
    if ((x.def.spellEffects || []).some((e) => e.action === 'counter' || e.action === 'game_draw')) continue;
    // 全体除去・バイバ○ンなど worthCasting で慎重に判断しているものは、その判断を尊重する
    if (!ok.includes(x) && ((x.def.spellEffects || []).some(wipeSubject) || (x.def.abilities || []).some((a) => a.type === 'triggered' && (a.effects || []).some((e) => e.action === 'lose_game')))) continue;
    cands.push({ type: 'cast', cardId: x.a.cardId, targets: x.targets });
    // 除去は別の対象（脅威度の高い順に2つ）も試す
    if (x.a.slots.length === 1 && (x.def.spellEffects || []).some(isHarmfulEffect)) {
      const opts = x.a.slots[0].options.filter((id) => id[0] !== 'p' && game.cards[id] && game.cards[id].controller !== p && game.isCreature(game.cards[id]) && id !== x.targets[0]);
      opts.sort((a, b) => threat(game, b, p) - threat(game, a, p));
      for (const t of opts.slice(0, 2)) cands.push({ type: 'cast', cardId: x.a.cardId, targets: [t] });
    }
  }
  const seen = new Set();
  const uniq = cands.filter((a) => { const k = keyOf(a); if (seen.has(k)) return false; seen.add(k); return true; });
  if (uniq.length <= 1) return null;
  return simChoose(game, p, uniq, L, afterNextCombat(game.turn), 12);
}

/** 候補の行動を複製した盤面で試し、until まで進めて一番評価の高いものを返す（先頭が通常の判断） */
function simChoose(game, p, cands, L, until, limit = 12) {
  const t0 = Date.now();
  const lv = []; lv[p] = LEVELS.sim; lv[game.opp(p)] = LEVELS.passive;
  let best = cands[0], bestScore = -Infinity;
  for (let i = 0; i < cands.length && i < limit; i++) {
    if (i > 1 && Date.now() - t0 > 400) break; // 時間がかかりすぎるときは打ち切り
    const a = cands[i];
    let total = 0;
    const seeds = seedsFor(L);
    for (const seed of seeds) {
      const g = cloneGame(game, seed);
      const r = g.act(p, a);
      if (!r.ok) { total = -Infinity; break; }
      runSim(g, lv, until, 500);
      total += evaluate(g, p);
    }
    const sc = total / seeds.length + (i === 0 ? 0.6 : 0); // 同点なら通常の判断
    if (sc > bestScore) { bestScore = sc; best = a; }
  }
  return best;
}

// ---------- 呪文の使いどころ ----------
function landsOf(game, p) { return game.battlefield.filter((id) => game.cards[id].controller === p && game.def(game.cards[id]).isLand).length; }

function sweepDelta(game, p, e) {
  // 全体除去で失う価値（自分 - 相手）。負なら得
  const dies = (who) => creaturesOf(game, who).filter((id) => {
    const c = game.cards[id];
    if (game.kw(c, 'indestructible') && e.action !== 'pump') return false;
    const left = game.chars(c).toughness - c.damage;
    if (e.action === 'damage') return left <= (e.amount ?? 1);
    if (e.action === 'pump') return left <= -(e.toughness || 0);
    return true;
  }).reduce((s, id) => s + value(game, id), 0);
  return dies(p) - dies(game.opp(p));
}

function wipeSubject(e) {
  if (e.target) return false;
  if (e.action === 'damage' && e.subject === 'all_creatures') return true;
  if (e.action === 'pump' && e.subject === 'all_creatures' && (e.toughness || 0) < 0) return true;
  if (e.action === 'destroy' && /^all_/.test(e.subject || '')) return true;
  return false;
}

/** その呪文を今唱える価値があるか（メイン・フェイズ用） */
function worthCasting(game, p, x, L) {
  const d = x.def;
  const effs = d.spellEffects || [];
  const opp = game.opp(p);
  const me = game.players[p];
  const basic = L.key === 'easy';
  if (effs.some((e) => e.action === 'counter')) return false;
  if (effs.some((e) => e.action === 'game_draw')) return false;
  // コントロール奪取（choose）は相手に奪えるものがあるときだけ
  if (effs.some((e) => e.action === 'gain_control' && e.choose && !game.controlChoiceOptions(e.choose, opp).length)) return false;
  // 全体除去: 失う価値を比べる
  for (const e of effs.filter(wipeSubject)) {
    if (e.action === 'destroy') {
      const bv = (who) => game.battlefield.filter((id) => game.cards[id].controller === who && (e.subject === 'all_permanents' || !game.def(game.cards[id]).isLand)).reduce((s, id) => s + value(game, id) + (game.def(game.cards[id]).isLand ? 2 : 0), 0);
      if (bv(opp) <= bv(p) + 6) return false;
    } else if (!basic && sweepDelta(game, p, e) > -4) return false;
  }
  // バイバ○ン: 食物を処理するマナがないうちは出さない（2枚目も出さない）
  if ((d.abilities || []).some((a) => a.type === 'triggered' && (a.effects || []).some((e) => e.action === 'lose_game'))) {
    if (landsOf(game, p) < 5 || foodCount(game, p) > 0 || hasFoodLoss(game, p)) return false;
  }
  if (basic) {
    // かんたん: 強化のインスタントは戦闘中のトリックには使わず、攻撃前のメイン1に「攻撃できる自分のクリーチャー」へ素直に使う
    if (effs.some((e) => e.action === 'pump' && (e.power || 0) > 0) && !d.isPermanent) {
      if (!(game.active === p && game.step === 'main1') || x.a.slots.length !== 1) return false;
      const atk = game.eligibleAttackers(p).filter((id) => x.a.slots[0].options.includes(id));
      if (!atk.length) return false;
      x.targets = [atk.sort((a, b) => game.chars(game.cards[b]).power - game.chars(game.cards[a]).power)[0]];
      return true;
    }
    return true;
  }
  // 自分のライフを失う呪文は、ライフに余裕があるときだけ
  const selfLoss = effs.filter((e) => e.action === 'lose_life' && e.subject === 'you').reduce((s, e) => s + (e.amount ?? 1), 0);
  if (selfLoss && me.life <= selfLoss + 5) return false;
  if (d.id === 'ORG-011' && me.life <= 10) return false; // 悪魔のパスポート
  // 強化（ターン終了時まで）は戦闘中に取っておく
  const isPump = !d.isPermanent && effs.length && effs.every((e) => (e.action === 'pump' && !((e.power || 0) < 0 || (e.toughness || 0) < 0) && !(e.keywords || []).some((k) => HARMFUL_KW.has(k))) || e.action === 'set_pt');
  if (isPump) return false;
  // タップ呪文は、攻撃したい自分のメイン1か、相手の戦闘開始時に
  if (effs.some((e) => e.action === 'tap' && e.target)) {
    if (!(game.active === p && game.step === 'main1' && game.eligibleAttackers(p).length)) return false;
  }
  if (effs.some((e) => e.action === 'tap' && e.subject === 'creatures_opponents_control')) {
    if (!(game.active === p && game.step === 'main1' && game.eligibleAttackers(p).length)) return false;
  }
  // 全体強化（攻撃用）は攻撃前のメイン1だけ
  if (effs.some((e) => e.action === 'pump' && e.subject === 'creatures_you_control' && !d.isPermanent)) {
    if (!(game.active === p && game.step === 'main1' && game.eligibleAttackers(p).length + creaturesOf(game, p).filter((id) => game.cards[id].sick).length >= 2)) return false;
  }
  // 対象をとる除去・火力は、良い対象があるときだけ
  const dmg = effs.find((e) => e.action === 'damage' && e.target);
  if (dmg && x.targets && x.targets.length) {
    const t = x.targets[0];
    const amt = safeAmount(game, dmg, p);
    if (t === 'p' + opp) {
      // 本体への火力は、とどめか、とどめに近いときだけ
      const onBoard = creaturesOf(game, p).filter((id) => !game.cards[id].sick || game.kw(game.cards[id], 'haste')).reduce((s, id) => s + Math.max(0, game.chars(game.cards[id]).power), 0);
      const oppLife = game.players[opp].life;
      if (!(oppLife <= amt || oppLife <= amt + Math.floor(onBoard / 2) || (oppLife <= amt * 2 && me.hand.length >= 5))) return false;
    } else if (game.cards[t] && game.isCreature(game.cards[t])) {
      if (value(game, t) < 6 && creaturesOf(game, opp).length > 1 && me.hand.length < 6) return false;
    }
  }
  const kill = effs.find((e) => ['destroy', 'exile'].includes(e.action) && e.target);
  if (kill && x.targets && x.targets.length && game.cards[x.targets[0]] && game.isCreature(game.cards[x.targets[0]])) {
    if (value(game, x.targets[0]) < 7 && me.hand.length < 6 && creaturesOf(game, opp).length > 1) return false;
  }
  return true;
}

function foodCount(game, p) {
  return game.battlefield.filter((id) => { const c = game.cards[id]; return c.controller === p && game.def(c).subtypes.includes('Food'); }).length;
}
function hasFoodLoss(game, p) {
  return game.battlefield.some((id) => {
    const c = game.cards[id];
    return c.controller === p && (game.def(c).abilities || []).some((a) => a.type === 'triggered' && (a.effects || []).some((e) => e.action === 'lose_game'));
  });
}

// ---------- メイン ----------
function chooseAction(game, p, level = 'normal') {
  const L = typeof level === 'object' ? level : (LEVELS[level] || LEVELS.normal);
  try {
    return decide(game, p, L);
  } catch (e) {
    // 先読みなどで想定外のエラーが出ても対戦は止めない（簡単な判断に切り替える）
    if (!game._sim) console.error('AI error:', e && e.message);
    try { return decide(game, p, { ...LEVELS.normal, tricks: false, lookahead: false }); } catch { return game.decision ? null : { type: 'pass' }; }
  }
}

function decide(game, p, L) {
  if (game.winner !== null) return null;
  const d = game.decision;
  if (d) {
    if (d.player !== p) return null;
    const pl = game.players[p];
    switch (d.kind) {
      case 'mulligan': {
        const lands = pl.hand.filter((id) => game.def(game.cards[id]).isLand).length;
        return { type: 'mulligan', keep: pl.hand.length - pl.mulligans <= 5 || (lands >= 2 && lands <= 5) };
      }
      case 'bottom': return { type: 'bottom', cardIds: sortForBottom(game, p, pl.hand).slice(0, d.n) };
      case 'discard': return { type: 'discard', cardIds: sortForBottom(game, p, pl.hand).slice(0, d.n) };
      case 'scry': return { type: 'scry', bottom: chooseScryBottom(game, p, d.cards) };
      case 'searchLibrary': return { type: 'searchLibrary', id: chooseSearch(game, p, d.options) };
      case 'choosePermanent': return { type: 'choosePermanent', id: d.options.slice().sort((a, b) => value(game, a) - value(game, b))[0] };
      case 'attackers': {
        const set = L.lookahead && d.options.length ? lookaheadAttack(game, p, d, L) : chooseAttackers(game, p, d.options, L);
        return { type: 'declareAttackers', attackers: [...new Set([...(d.required || []), ...set])] };
      }
      case 'payWard': return { type: 'payWard', pay: true };
      case 'blockers': {
        const blocks = L.lookahead && game.eligibleBlockers(p).length ? lookaheadBlock(game, p, L) : chooseBlocks(game, p, L);
        return { type: 'declareBlockers', blocks };
      }
      case 'targets': {
        const { map } = game.slotsFromEffects(d.trigger.effects);
        const t = pickTargets(game, p, d.slots, d.trigger.effects, map, L) || d.slots.map((s) => {
          // 任意の対象で良いものがなければ、害の少ないもの
          const harmful = d.trigger.effects.some(isHarmfulEffect);
          const opts = s.options.filter((id) => (harmful ? !(id === 'p' + p || (game.cards[id] && game.cards[id].controller === p)) : true));
          return (opts.length ? opts : s.options)[0];
        });
        return { type: 'chooseTargets', targets: t };
      }
      default: return null;
    }
  }
  if (game.priority !== p) return null;
  const acts = game.legalActions(p);
  if (!acts.length) return { type: 'pass' };
  if (L.passive) return { type: 'pass' };
  const land = acts.find((a) => a.type === 'playLand');
  if (land) return chooseLand(game, p, acts.filter((a) => a.type === 'playLand'));

  const top = game.stack[game.stack.length - 1];
  const casts = acts.filter((a) => a.type === 'cast').map((a) => {
    const def = game.def(game.cards[a.cardId]);
    const sp = game.spellSlots(def);
    const effects = def.isAura ? (def.abilities.find((x) => x.type === 'static') || {}).modify ? [{ action: 'pump', power: 1 }] : [] : def.spellEffects;
    const map = def.isAura ? [0] : sp.map;
    const targets = a.slots.length ? pickTargets(game, p, a.slots, effects, map, L) : [];
    return { a, def, targets };
  }).filter((x) => x.targets);
  const myTurn = game.active === p;
  const opp = game.opp(p);

  if (top) {
    if (top.controller !== p && L.instants) {
      const counter = casts.find((x) => x.def.spellEffects.some((e) => e.action === 'counter') && x.targets.includes(top.cardId));
      if (counter && worthCountering(game, p, top)) return { type: 'cast', cardId: counter.a.cardId, targets: counter.targets };
    }
    return { type: 'pass' };
  }

  // 戦闘中のトリック（ブロック後）
  if (L.tricks && game.combat && game.step === 'declareBlockers') {
    const t = combatTrick(game, p, casts, acts, L);
    if (t) return t;
  }
  // 相手の攻撃中: インスタントの除去で一番危ない攻撃者を倒す
  if (L.instants && !myTurn && game.combat && game.step === 'declareAttackers') {
    const atk = new Set(game.combat.attackers.map((a) => a.id));
    const rem = casts.find((x) => !x.def.isPermanent && x.targets.length === 1 && atk.has(x.targets[0])
      && x.def.spellEffects.some((e) => (['destroy', 'exile'].includes(e.action) && e.target) || (e.action === 'damage' && e.target && game.chars(game.cards[x.targets[0]]).toughness - game.cards[x.targets[0]].damage <= safeAmount(game, e, p))));
    if (L.instLook && !game._sim) {
      // むずかしい: 攻撃者への除去を使うか・誰に使うかを先読みで決める
      const cands = rem && value(game, rem.targets[0]) >= 6 ? [{ type: 'cast', cardId: rem.a.cardId, targets: rem.targets }, { type: 'pass' }] : [{ type: 'pass' }];
      for (const x of casts) {
        if (x.def.isPermanent || x.a.slots.length !== 1 || !x.def.spellEffects.some((e) => ['destroy', 'exile', 'damage', 'bounce'].includes(e.action) && e.target)) continue;
        for (const t of x.a.slots[0].options.filter((id) => atk.has(id))) cands.push({ type: 'cast', cardId: x.a.cardId, targets: [t] });
      }
      if (cands.length > 1) {
        const r = simChoose(game, p, cands, L, afterNextCombat(game.turn), 10);
        if (r.type !== 'pass') return r;
      }
    } else if (rem && value(game, rem.targets[0]) >= 6) return { type: 'cast', cardId: rem.a.cardId, targets: rem.targets };
  }
  // 相手の戦闘開始時: タップ呪文で一番強い攻撃候補を止める
  if (L.instants && !myTurn && game.step === 'beginCombat') {
    const tap = casts.find((x) => x.def.spellEffects.some((e) => e.action === 'tap' && e.target) && x.targets.length && game.cards[x.targets[0]] && !game.cards[x.targets[0]].tapped && game.chars(game.cards[x.targets[0]]).power >= 3);
    if (tap) return { type: 'cast', cardId: tap.a.cardId, targets: tap.targets };
  }

  const main = myTurn && (game.step === 'main1' || game.step === 'main2');
  if (foodCount(game, p) >= 3 || (main && game.step === 'main2')) {
    const fa = foodAction(game, p, acts);
    if (fa) return fa;
  }
  if (main) {
    // 攻撃前: 装備と回避能力
    if (game.step === 'main1' && L.key !== 'easy') {
      const pre = preCombatActivation(game, p, acts, L);
      if (pre) return pre;
    }
    {
      // かんたんも手札を抱えたまま何もしないことはしない（初心者らしく、出せるものは出す）
      const ok = casts.filter((x) => worthCasting(game, p, x, L));
      ok.sort((x, y) => (y.def.types.includes('Creature') - x.def.types.includes('Creature')) || y.def.mv - x.def.mv);
      // 除去は攻撃の前に（メイン1）
      if (game.step === 'main1') ok.sort((x, y) => isRemoval(y.def) - isRemoval(x.def));
      const pick = L.blunder && ok.length > 1 && rnd(game) < L.blunder ? ok[Math.floor(rnd(game) * ok.length)] : ok[0];
      const la = L.mainLook && !game._sim && casts.length ? lookaheadMain(game, p, casts, ok, pick, L) : null;
      if (la && la.type !== 'pass') return la;
      if (pick && !la) return { type: 'cast', cardId: pick.a.cardId, targets: pick.targets };
    }
    if (game.step === 'main1' && L.key === 'easy') {
      const eq = acts.find((a) => a.type === 'activate' && (game.def(game.cards[a.permId]).abilities[a.index].effects || []).some((e) => e.action === 'attach') && !game.cards[a.permId].attachedTo);
      if (eq) { const t = pickTargets(game, p, eq.slots, game.def(game.cards[eq.permId]).abilities[eq.index].effects, game.slotsFromEffects(game.def(game.cards[eq.permId]).abilities[eq.index].effects).map, L); if (t) return { type: 'activate', permId: eq.permId, index: eq.index, targets: t }; }
    }
  }
  // 相手の攻撃中（ブロック後）: 攻撃クリーチャーを対象にとる能力（のび○など）は combatTrick が扱う
  // 相手の終了ステップ / 自分の第2メインで起動型能力
  if ((!myTurn && game.step === 'end') || (myTurn && game.step === 'main2')) {
    if (!myTurn && L.instants) {
      const inst = casts.find((x) => worthAtEndStep(game, p, x, L));
      if (inst) return { type: 'cast', cardId: inst.a.cardId, targets: inst.targets };
    }
    const fa = foodAction(game, p, acts);
    if (fa) return fa;
    for (const a of acts.filter((x) => x.type === 'activate')) {
      const c = game.cards[a.permId];
      const ab = game.def(c).abilities[a.index];
      const effs = ab.effects || [];
      if (ab.parsedCost.sacrifice && !c.isToken) continue;
      if (effs.some((e) => e.action === 'game_draw')) continue; // AIは引き分けにする能力を使わない
      if (game.def(c).subtypes.includes('Food')) continue; // 食物は foodAction で
      const sweep = effs.find((e) => e.action === 'damage' && !e.target && e.subject === 'all_creatures');
      if (sweep && sweepDelta(game, p, sweep) >= 0) continue;
      if (effs.some((e) => e.action === 'attach')) continue; // 装備はメイン1で
      if (L.key !== 'easy' && myTurn && ab.parsedCost.tap && game.isCreature(c)) continue; // 自分のターンにタップするとブロックに回れない
      if (effs.length && effs.every((e) => e.action === 'pump' || e.action === 'set_pt')) continue; // ターン終了時までの効果は戦闘外では無駄
      if (effs.some((e) => e.target && typeof e.target === 'object' && e.target.filter && e.target.filter.attacking)) continue;
      if (effs.some((e) => e.action === 'extra_turn')) continue;
      const { map } = game.slotsFromEffects(effs);
      const targets = a.slots.length ? pickTargets(game, p, a.slots, effs, map, L) : [];
      // アンタップする能力は、タップ状態の対象にだけ使う
      if (targets && effs.some((e) => e.action === 'untap') && targets.some((t) => game.cards[t] && !game.cards[t].tapped)) continue;
      // 1点ダメージの能力は、倒せるクリーチャーか、相手本体に（相手の終了時）
      if (targets && effs.some((e) => e.action === 'damage') && targets[0] === 'p' + opp && myTurn) continue;
      if (targets) return { type: 'activate', permId: a.permId, index: a.index, targets };
    }
  }
  return { type: 'pass' };
}

function isRemoval(def) {
  return (def.spellEffects || []).some((e) => e.target && (['destroy', 'exile'].includes(e.action) || (e.action === 'pump' && (e.toughness || 0) < 0) || e.action === 'damage'));
}

/** 土地の選び方: 手札の呪文に必要な色が出る土地、タップインはなるべく早めに */
function chooseLand(game, p, lands) {
  if (lands.length === 1) return lands[0];
  const pl = game.players[p];
  const need = new Set();
  for (const id of pl.hand) for (const m of (game.def(game.cards[id]).cost || '').matchAll(/\{([WUBRG])\}/g)) need.add(m[1]);
  const have = new Set();
  for (const id of game.battlefield) {
    const c = game.cards[id];
    if (c.controller !== p || !game.def(c).isLand) continue;
    for (const ab of game.def(c).abilities || []) if (ab.type === 'mana') for (const x of ab.produce || []) have.add(x);
    for (const s of game.def(c).subtypes || []) have.add({ Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[s]);
  }
  const score = (a) => {
    const d = game.def(game.cards[a.cardId]);
    const prod = new Set((d.abilities || []).filter((x) => x.type === 'mana').flatMap((x) => x.produce || []));
    for (const s of d.subtypes || []) prod.add({ Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[s]);
    let s = 0;
    for (const c of prod) if (need.has(c) && !have.has(c)) s += 3; else if (need.has(c)) s += 1;
    const tapped = (d.abilities || []).some((x) => x.type === 'static' && x.etbTapped) || /タップ状態で戦場に出る|これをタップする/.test(d.text || '');
    if (tapped) s += landsOf(game, p) < 2 ? 1 : -1;
    return s;
  };
  return lands.slice().sort((a, b) => score(b) - score(a))[0];
}

function worthCountering(game, p, top) {
  if (top.kind !== 'spell') return false;
  const c = game.cards[top.cardId];
  if (!c) return false;
  const d = game.def(c);
  if (d.mv >= 3) return true;
  // 自分のものを狙う除去・火力
  const targetsMine = (top.targets || []).some((t) => t === 'p' + p || (game.cards[t] && game.cards[t].controller === p));
  if (targetsMine && (d.spellEffects || []).some((e) => HARMFUL.has(e.action) || isHarmfulEffect(e))) return true;
  return false;
}

function worthAtEndStep(game, p, x, L) {
  const effs = x.def.spellEffects || [];
  if (x.def.isPermanent) return false;
  if (effs.some((e) => e.action === 'counter' || e.action === 'pump' || e.action === 'set_pt' || e.action === 'tap')) return false;
  if (effs.some((e) => e.action === 'draw') && !effs.some((e) => e.target)) return true;
  if (effs.some((e) => e.action === 'gain_life') && !effs.some((e) => e.target)) return true;
  return worthCasting(game, p, x, L);
}

/** 攻撃前の装備・回避能力（どこでもド○、ドラえも○の飛行付与など） */
function preCombatActivation(game, p, acts, L) {
  const ready = (id) => { const c = game.cards[id]; return c && c.controller === p && game.isCreature(c) && !c.tapped && !game.kw(c, 'defender') && !(c.sick && !game.kw(c, 'haste')); };
  for (const a of acts.filter((x) => x.type === 'activate')) {
    const src = game.cards[a.permId];
    const ab = game.def(src).abilities[a.index];
    const effs = ab.effects || [];
    if (effs.some((e) => e.action === 'attach')) {
      if (src.attachedTo && ready(src.attachedTo)) continue;
      const opts = ((a.slots[0] || {}).options || []).filter((id) => game.cards[id] && game.cards[id].controller === p && id !== src.attachedTo);
      if (!opts.length) continue;
      const pref = opts.filter(ready);
      const pool = pref.length ? pref : opts;
      const best = pool.sort((x, y) => value(game, y) - value(game, x))[0];
      if (src.attachedTo && !pref.length) continue;
      return { type: 'activate', permId: a.permId, index: a.index, targets: [best] };
    }
    if (!(effs.length === 1 && effs[0].action === 'pump' && (effs[0].keywords || []).some((k) => k === 'unblockable' || k === 'flying') && !effs[0].power)) continue;
    const opts = ((a.slots[0] || {}).options || []).filter((id) => ready(id) && !effs[0].keywords.every((k) => game.kw(game.cards[id], k)) && id !== a.permId);
    if (!opts.length) continue;
    // 相手にブロックされそうなクリーチャーだけ
    const blockers = potentialBlockers(game, p);
    const useful = opts.filter((id) => blockers.some((b) => canBlock(game, b, id)) && game.chars(game.cards[id]).power >= 2);
    if (!useful.length) continue;
    const best = useful.sort((x, y) => game.chars(game.cards[y]).power - game.chars(game.cards[x]).power)[0];
    if (game.kw(game.cards[best], 'unblockable')) continue;
    return { type: 'activate', permId: a.permId, index: a.index, targets: [best] };
  }
  return null;
}

/** バイバ○ン対策: 食物が増えすぎる前に生け贄に捧げる（倍々に増えて20個以上で敗北） */
function foodAction(game, p, acts) {
  if (!hasFoodLoss(game, p)) return null;
  const n = foodCount(game, p);
  // 次の自分のアップキープで倍になる。相手の終了時は 1個以下、自分の第2メインでは 2個以下にしたい
  const limit = 1;
  if (n <= limit) return null;
  const a = acts.find((x) => x.type === 'activate' && game.def(game.cards[x.permId]).subtypes.includes('Food'));
  if (!a) return null;
  return { type: 'activate', permId: a.permId, index: a.index, targets: [] };
}

module.exports = { chooseAction, LEVELS, AI_STOPS, evaluate, cloneGame, threat, value };
