'use strict';
// デッキ構築ルールとAI用デッキの構築（厳選デッキリスト + 自動生成）
const DECK_RULES = { minCards: 60, maxCopies: 4, startingLife: 20 };

function isBasic(def) { return def.supertypes.includes('Basic') && def.isLand; }

/** デッキ(cards: {defId:count}) を検証。collection が渡されれば所持数もチェック */
function validateDeck(deck, defs, collection, rules = DECK_RULES) {
  const errors = [];
  let total = 0;
  for (const [id, n] of Object.entries(deck.cards || {})) {
    const d = defs[id];
    if (!d) { errors.push(`未知のカード: ${id}`); continue; }
    total += n;
    if (!isBasic(d) && n > rules.maxCopies) errors.push(`${d.name} は${rules.maxCopies}枚までです`);
    if (collection && !isBasic(d) && (collection[id] || 0) < n) errors.push(`${d.name} の所持数が足りません（${collection[id] || 0}/${n}）`);
  }
  if (total < rules.minCards) errors.push(`デッキは${rules.minCards}枚以上必要です（現在${total}枚）`);
  return errors;
}

function expandDeck(deck) {
  const out = [];
  for (const [id, n] of Object.entries(deck.cards)) for (let i = 0; i < n; i++) out.push(id);
  return out;
}

const COLOR_NAMES = { W: '白', U: '青', B: '黒', R: '赤', G: '緑' };
const BASIC_SUB = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
// AIがうまく扱えない・自滅しやすいカード（自動生成では採用しない）
const AVOID = new Set(['ORG-021', 'ORG-004', 'ORG-001', 'ORG-017']);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------- カードの役割と強さの目安 ----------
const KW_VALUE = { flying: 1.6, deathtouch: 1.3, lifelink: 0.7, first_strike: 1, double_strike: 2, trample: 0.5, menace: 0.8, haste: 0.5, vigilance: 0.4, hexproof: 0.6, reach: 0.4, indestructible: 2, defender: -2.2 };

function effectsOf(d) {
  const out = [...(d.spellEffects || [])];
  for (const ab of d.abilities || []) if (ab.effects) out.push(...ab.effects);
  return out;
}

/** カードの役割: creature / removal / burn / trick / draw / counter / sweep / token / aura / equipment / ramp / utility / other */
function cardRole(d) {
  if (d.types.includes('Creature')) return 'creature';
  const effs = d.spellEffects || [];
  const tgt = (e) => e.target !== undefined && e.target !== null;
  if (d.isAura) return 'aura';
  if (d.subtypes.includes('Equipment')) return 'equipment';
  if (effs.some((e) => e.action === 'counter')) return 'counter';
  if (effs.some((e) => !tgt(e) && ((e.action === 'damage' && e.subject === 'all_creatures') || (e.action === 'destroy' && /^all_/.test(e.subject || '')) || (e.action === 'pump' && e.subject === 'all_creatures' && (e.power || 0) < 0)))) return 'sweep';
  if (effs.some((e) => tgt(e) && e.action === 'damage')) return 'burn';
  const hitsCreature = (e) => { const k = typeof e.target === 'object' ? e.target.kind : e.target; return /creature/.test(k) || ['any', 'permanent', 'nonland_permanent'].includes(k); };
  if (effs.some((e) => tgt(e) && hitsCreature(e) && (['destroy', 'exile'].includes(e.action) || (e.action === 'pump' && (e.toughness || 0) < 0)))) return 'removal';
  if (effs.some((e) => tgt(e) && ['destroy', 'exile'].includes(e.action))) return 'utility';
  if (effs.some((e) => e.action === 'pump' && tgt(e) && ((e.power || 0) > 0 || (e.toughness || 0) > 0))) return 'trick';
  if (effs.some((e) => e.action === 'token')) return 'token';
  if (effs.some((e) => e.action === 'draw')) return 'draw';
  if ((d.abilities || []).some((a) => a.type === 'mana')) return 'ramp';
  return 'other';
}

/** 構築用の評価値（だいたい 0〜8） */
function cardScore(d) {
  const role = cardRole(d);
  if (role === 'creature') {
    let v = (d.power || 0) * 1.1 + (d.toughness || 0) * 0.8;
    for (const k of d.keywords || []) v += KW_VALUE[k] ?? 0.3;
    const abil = (d.abilities || []).filter((a) => a.type !== 'mana' && a.type !== 'phase_out_while').length;
    v += abil * 1.2;
    if ((d.abilities || []).some((a) => a.type === 'mana')) v += 0.8;
    return v - (d.mv * 1.7 + 0.3) + 4;
  }
  const effs = effectsOf(d);
  const amt = (a) => (effs.find((e) => e.action === a) || {}).amount ?? 1;
  const base = {
    removal: 5.2, burn: 2.5 + amt('damage') * 0.8, trick: 2.6, draw: 1.6 + amt('draw') * 0.6, counter: 2.4, sweep: 2,
    token: 2.6, aura: 2.2, equipment: 2.6, ramp: 1.2, utility: 0.6, other: 1.6,
  }[role];
  const filter = (effs.find((e) => e.target && typeof e.target === 'object') || {}).target;
  const conditional = filter && filter.filter && Object.keys(filter.filter).length ? -0.8 : 0;
  return base + conditional - Math.max(0, d.mv - 3) * 0.5;
}

/**
 * マナ・カーブを意識してカードを選ぶ。
 * pool: 候補 def の配列, avail(d): 使える最大枚数, opts: { creatures, spells, rnd, maxCopies }
 */
function curvePick(pool, avail, { creatures = 24, spells = 12, rnd = Math.random, maxCopies = 3, noise = 1 } = {}) {
  const score = new Map(pool.map((d) => [d.id, cardScore(d) + (rnd() - 0.5) * noise]));
  const cards = {};
  const add = (d, k) => { cards[d.id] = (cards[d.id] || 0) + k; };
  // クリーチャー: マナ総量ごとの目標枚数（合計 creatures 枚になるよう比例配分）
  const CURVE = { 1: 1.5, 2: 5, 3: 4, 4: 3, 5: 1.7, 6: 0.8 };
  const totalW = Object.values(CURVE).reduce((a, b) => a + b, 0);
  const crs = pool.filter((d) => d.types.includes('Creature')).sort((a, b) => score.get(b.id) - score.get(a.id));
  let need = creatures;
  const bucket = (mv) => Math.max(1, Math.min(6, mv));
  // 重い方から埋め、足りない分は1つ軽い枠へ回す（軽いカードばかりにならないように）
  let carry = 0;
  for (const [mv, w] of Object.entries(CURVE).reverse()) {
    let want = Math.round((w / totalW) * creatures) + carry;
    for (const d of crs.filter((x) => bucket(x.mv) === +mv)) {
      if (want <= 0 || need <= 0) break;
      const k = Math.min(avail(d) - (cards[d.id] || 0), maxCopies, want, need);
      if (k <= 0) continue;
      add(d, k); want -= k; need -= k;
    }
    carry = Math.max(0, want);
  }
  // 足りない分は評価順に
  for (const d of crs) {
    if (need <= 0) break;
    const have = cards[d.id] || 0;
    const k = Math.min(avail(d) - have, Math.min(4, maxCopies + 1) - have, need);
    if (k > 0) { add(d, k); need -= k; }
  }
  // 呪文: 除去を優先しつつ役割を散らす
  const ROLE_CAP = { removal: 7, burn: 6, trick: 3, draw: 3, counter: 2, sweep: 1, token: 3, aura: 2, equipment: 2, ramp: 2, utility: 1, other: 2 };
  const roleN = {};
  const sps = pool.filter((d) => !d.types.includes('Creature')).sort((a, b) => score.get(b.id) - score.get(a.id));
  let left = spells + need; // クリーチャーが足りなければ呪文で埋める
  for (const pass of [0, 1]) {
    for (const d of sps) {
      if (left <= 0) break;
      const role = cardRole(d);
      if (pass === 0 && (roleN[role] || 0) >= ROLE_CAP[role]) continue;
      const k = Math.min(avail(d) - (cards[d.id] || 0), (pass === 0 ? Math.min(3, maxCopies) : maxCopies) - (cards[d.id] || 0), left);
      if (k <= 0) continue;
      add(d, k); left -= k; roleN[role] = (roleN[role] || 0) + k;
    }
  }
  return cards;
}

/** 色の濃さに応じて土地を配分（2色土地があれば2枚まで採用） */
function addLands(defList, cards, colors, total = 24, duals = true) {
  const pips = Object.fromEntries(colors.map((c) => [c, 0]));
  const byId = Object.fromEntries(defList.map((d) => [d.id, d]));
  for (const [id, n] of Object.entries(cards)) {
    const d = byId[id];
    if (!d || d.isLand) continue;
    for (const c of colors) pips[c] += ((d.cost || '').match(new RegExp(`\\{${c}\\}`, 'g')) || []).length * n;
  }
  let n = total;
  if (duals && colors.length === 2) {
    const dual = defList.find((d) => d.isLand && !isBasic(d) && (d.abilities || []).some((a) => a.type === 'mana' && colors.every((c) => (a.produce || []).includes(c)) && !(a.produce || []).includes('any')));
    if (dual) { cards[dual.id] = (cards[dual.id] || 0) + 2; n -= 2; }
  }
  const sum = colors.reduce((s, c) => s + pips[c], 0) || 1;
  let rest = n;
  colors.forEach((c, i) => {
    const l = defList.find((d) => isBasic(d) && d.subtypes.includes(BASIC_SUB[c]));
    if (!l) return;
    const k = i === colors.length - 1 ? rest : Math.max(Math.min(n - 7, Math.round((n * pips[c]) / sum)), 7);
    cards[l.id] = (cards[l.id] || 0) + k;
    rest -= k;
  });
  return cards;
}

// ---------- 厳選デッキリスト（色の組み合わせごと） ----------
// 土地以外36枚（クリーチャー約24・呪文約12）+ 土地24枚（色の濃さから自動配分）。
const CURATED = [
  { key: 'WU', name: '白青・天空の盾', colors: ['W', 'U'],
    list: 'AD2-002:2 AD-002:4 AD-009:3 AD2-011:3 AD-014:3 AD2-013:3 AD2-003:3 AD2-019:2 AD2-010:1 AD-005:3 AD2-005:2 AD-011:2 AD-013:2 ORG-008:2 AD2-008:1' },
  { key: 'WB', name: '白黒・夜宴の騎士団', colors: ['W', 'B'],
    list: 'AD2-002:3 AD2-001:3 AD-018:3 AD2-021:3 AD2-023:3 AD2-006:3 AD-023:3 AD2-029:1 AD-003:1 AD-024:1 AD-021:3 AD-005:2 AD2-022:3 AD2-024:2 AD-019:2' },
  { key: 'WR', name: '白赤・突撃部隊', colors: ['W', 'R'],
    list: 'AD-025:2 AD2-031:3 AD-002:3 AD2-001:2 AD-028:3 AD2-006:3 AD-029:3 AD2-033:2 AD-008:1 AD2-039:1 AD-030:1 AD-026:3 ORG-013:2 AD2-034:2 AD-005:2 AD2-005:1 AD2-032:2' },
  { key: 'WG', name: '白緑・森の守り手', colors: ['W', 'G'],
    list: 'AD2-002:2 AD-033:3 AD-034:3 ORG-006:2 AD2-048:2 AD2-006:2 AD-003:3 AD2-043:3 AD-008:1 AD-040:1 AD2-009:1 AD2-047:1 AD-036:2 AD-005:3 AD2-005:2 AD2-045:2 AD-037:1 AD2-008:2' },
  { key: 'UB', name: '青黒・深淵の策謀', colors: ['U', 'B'],
    list: 'AD-009:3 AD2-011:3 AD-017:3 AD2-021:3 AD-014:3 AD2-023:3 AD2-026:2 AD-016:1 AD2-029:1 AD2-025:2 AD-021:3 AD2-022:3 AD-011:2 AD-013:2 AD-010:2' },
  { key: 'UR', name: '青赤・遺跡の呪文術', colors: ['U', 'R'],
    list: 'AD-025:3 AD2-035:3 AD-009:3 AD2-011:2 AD2-016:3 AD-014:3 AD2-033:3 AD2-037:3 AD2-039:1 AD-026:3 ORG-013:2 AD2-032:3 AD2-034:2 AD-012:2' },
  { key: 'UG', name: '青緑・潮と巨獣', colors: ['U', 'G'],
    list: 'AD-033:3 AD-009:3 AD2-044:3 AD-034:3 AD-014:3 AD2-048:2 AD-035:3 AD2-043:2 AD-015:1 AD2-047:1 AD-036:3 AD-011:3 AD-013:2 ORG-016:2 AD-039:2' },
  { key: 'BR', name: '黒赤・焦土の軍勢', colors: ['B', 'R'],
    list: 'AD-017:3 AD-018:3 AD-025:2 AD2-031:3 AD-028:3 AD2-023:3 AD2-033:3 AD-023:2 AD2-039:1 AD-024:1 AD-026:3 AD-021:2 AD2-034:2 AD2-022:3 ORG-013:2' },
  { key: 'BG', name: '黒緑・腐敗と再生', colors: ['B', 'G'],
    list: 'AD-017:3 AD-033:3 AD2-021:3 AD-034:2 AD2-026:2 AD2-048:1 AD2-029:2 AD2-043:3 AD-035:1 AD-040:1 AD2-025:1 AD-023:1 AD-024:1 AD-021:3 AD2-022:3 AD-036:2 AD2-024:2 AD-039:2' },
  { key: 'RG', name: '赤緑・猛獣の行進', colors: ['R', 'G'],
    list: 'AD-033:3 AD-025:2 AD2-031:3 AD-034:3 AD-028:3 AD-029:2 AD2-043:3 AD-035:2 AD-030:1 AD-040:1 AD2-039:1 AD-026:3 AD2-034:2 AD-036:3 ORG-013:2 AD-039:2' },
];

function parseList(s) {
  const cards = {};
  for (const tok of s.trim().split(/\s+/)) {
    const [id, n] = tok.split(':');
    cards[id] = (cards[id] || 0) + (+n || 1);
  }
  return cards;
}

/** 厳選リストを土地込みの60枚に。カードが欠けていれば null */
function buildFromList(defList, entry, landCount) {
  const ids = new Set(defList.map((d) => d.id));
  const cards = parseList(entry.list);
  if (Object.keys(cards).some((id) => !ids.has(id))) return null;
  const n = Object.values(cards).reduce((a, b) => a + b, 0);
  addLands(defList, cards, entry.colors, landCount ?? (60 - n), entry.duals !== false);
  return cards;
}

/** カードプールから2色デッキを自動生成 */
function generateDeck(defList, colors, rnd, { maxCopies = 3, creatures = 24, spells = 12, rarityCap } = {}) {
  const pool = defList.filter((d) => !d.isLand && d.rarity !== 'token' && !AVOID.has(d.id) && d.colors.every((c) => colors.includes(c))
    && (!d.supertypes.includes('Legendary') || d.isPermanent));
  const cap = { common: 4, uncommon: 3, rare: 2, mythic: 1, ...(rarityCap || {}) };
  const cards = curvePick(pool, (d) => cap[d.rarity] ?? 4, { creatures, spells, rnd, maxCopies });
  addLands(defList, cards, colors, 60 - Object.values(cards).reduce((a, b) => a + b, 0));
  return cards;
}

/**
 * AI用デッキを作る。
 * opts.level: 'easy' はスターター（AD1）のカードだけで組む。それ以外は厳選リスト or 全カードから自動生成。
 * opts.colors / opts.list で色・リストを指定できる（キャンペーン用）。
 * 戻り値: カードIDの配列（buildAIDeckInfo は名前つき）
 */
function buildAIDeckInfo(defList, seed = Date.now(), opts = {}) {
  const rnd = rng(seed);
  const level = opts.level || 'normal';
  const allColors = ['W', 'U', 'B', 'R', 'G'];
  if (opts.list) {
    const cards = buildFromList(defList, { list: opts.list, colors: opts.colors });
    if (cards) return { name: opts.name || 'AIデッキ', colors: opts.colors, cards, list: expandDeck({ cards }) };
  }
  let colors = opts.colors;
  if (!colors) {
    const c1 = allColors[Math.floor(rnd() * 5)];
    let c2 = allColors[Math.floor(rnd() * 4)];
    if (c2 === c1) c2 = 'G';
    colors = [c1, c2].sort((a, b) => allColors.indexOf(a) - allColors.indexOf(b));
  }
  const named = (cards, name) => ({ name, colors, cards, list: expandDeck({ cards }) });
  const cname = colors.map((c) => COLOR_NAMES[c]).join('');
  if (level === 'easy') {
    const starter = defList.filter((d) => d.set === 'AD1' || (d.isLand && isBasic(d)));
    const pool = starter.some((d) => !d.isLand) ? starter : defList;
    return named(generateDeck(pool, colors, rnd, { maxCopies: 4, creatures: 25, spells: 11, rarityCap: { uncommon: 2, rare: 1, mythic: 0 } }), `${cname}の入門デッキ`);
  }
  const curated = CURATED.filter((e) => e.colors.every((c) => colors.includes(c)) && e.colors.length === colors.length);
  // インポートしたセットがあれば、ときどき全カードから自動生成（新しいカードもAIが使う）
  const imported = defList.some((d) => d.set && !['AD1', 'AD2', 'ORG'].includes(d.set) && !d.isLand);
  if (curated.length && !(imported && rnd() < 0.4) && !opts.generate) {
    const e = curated[Math.floor(rnd() * curated.length)];
    const cards = buildFromList(defList, e);
    if (cards) return named(cards, e.name);
  }
  return named(generateDeck(defList, colors, rnd), `${cname}のデッキ`);
}

function buildAIDeck(defList, seed = Date.now(), opts = {}) {
  return buildAIDeckInfo(defList, seed, opts).list;
}

module.exports = { DECK_RULES, validateDeck, expandDeck, buildAIDeck, buildAIDeckInfo, isBasic, cardRole, cardScore, curvePick, addLands, CURATED, AVOID };
