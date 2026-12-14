'use strict';
// カード定義の正規化・検証（インポート仕様 docs/カードインポート仕様.md に対応）

const { parseManaCost, manaValue, costColors, parseActivationCost, COLORS } = require('./mana');

const FORMAT = 'arcana-set/1';
const CARD_TYPES = ['Land', 'Creature', 'Instant', 'Sorcery', 'Enchantment', 'Artifact'];
const SUPERTYPES = ['Basic', 'Legendary'];
const RARITIES = ['common', 'uncommon', 'rare', 'mythic', 'basic', 'token'];
const KEYWORDS = [
  'flying', 'reach', 'first_strike', 'double_strike', 'trample', 'deathtouch', 'lifelink',
  'vigilance', 'haste', 'defender', 'menace', 'hexproof', 'indestructible', 'flash',
  'must_attack', 'cant_block', 'unblockable',
];
const KEYWORD_JA = {
  flying: '飛行', reach: '到達', first_strike: '先制攻撃', double_strike: '二段攻撃', trample: 'トランプル',
  deathtouch: '接死', lifelink: '絆魂', vigilance: '警戒', haste: '速攻', defender: '防衛', menace: '威迫',
  hexproof: '呪禁', indestructible: '破壊不能', flash: '瞬速',
  must_attack: '可能なら攻撃する', cant_block: 'このターンブロックできない', unblockable: 'このターンブロックされない',
};
const ACTIONS = [
  'damage', 'draw', 'gain_life', 'lose_life', 'destroy', 'exile', 'bounce', 'tap', 'untap', 'pump',
  'counters', 'token', 'counter', 'discard', 'mill', 'add_mana', 'return_from_graveyard', 'attach', 'sacrifice', 'scry', 'gain_control', 'set_pt', 'game_draw', 'search_library', 'extra_turn', 'skip_next_untap', 'lose_game',
];
const TARGET_KINDS = [
  'any', 'player', 'opponent', 'creature', 'creature_you_control', 'creature_opponent_controls',
  'permanent', 'nonland_permanent', 'noncreature_permanent', 'artifact', 'enchantment', 'land',
  'artifact_or_enchantment', 'artifact_or_creature', 'spell', 'creature_spell', 'noncreature_spell',
  'creature_card_in_your_graveyard', 'card_in_your_graveyard', 'permanent_card_in_your_graveyard', 'artifact_you_control',
];
const SUBJECTS = [
  'you', 'self', 'each_opponent', 'each_player', 'all_creatures', 'creatures_you_control',
  'other_creatures_you_control', 'creatures_opponents_control', 'attached', 'all_permanents', 'all_nonland_permanents',
];
const TRIGGERS = [
  'etb', 'dies', 'attacks', 'upkeep', 'end_step', 'creature_etb_you_control', 'landfall',
  'cast_spell', 'deals_combat_damage_to_player', 'creature_dies', 'artifact_etb_you_control',
];
const CONDITIONS = ['youControl', 'youControlNone', 'selfPowerAtLeast', 'yourLifeAtMost', 'cardsInYourGraveyardAtLeast'];
const STATIC_AFFECTS = [
  'self', 'attached', 'creatures_you_control', 'other_creatures_you_control', 'creatures_opponents_control', 'all_creatures',
  'other_artifacts_you_control',
];
const BASIC_LAND_MANA = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
const TYPE_JA = { Land: '土地', Creature: 'クリーチャー', Instant: 'インスタント', Sorcery: 'ソーサリー', Enchantment: 'エンチャント', Artifact: 'アーティファクト', Basic: '基本', Legendary: '伝説の' };

const arr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const normKw = (k) => String(k).trim().toLowerCase().replace(/[\s-]+/g, '_');

function normalizeAbility(ab) {
  const a = { ...ab };
  if (a.effects) a.effects = arr(a.effects).map((e) => ({ ...e }));
  if (a.type === 'activated') a.parsedCost = parseActivationCost(a.cost);
  if (a.type === 'mana') a.produce = arr(a.produce || 'C');
  if (a.type === 'static' && a.modify && a.modify.keywords) a.modify = { ...a.modify, keywords: arr(a.modify.keywords).map(normKw) };
  for (const e of a.effects || []) if (e.keywords) e.keywords = arr(e.keywords).map(normKw);
  return a;
}

/** 生のカードJSONをエンジン用に正規化する */
// 枠つき画像（imageType "frame"）の空欄の位置。画像に対する割合（%）。省略時は標準レイアウト
// name/type: [左, 上, 右, 高さ]、text: [左, 上, 右, 下]、pt: [右, 下, 幅, 高さ]
function normFrameLayout(fl) {
  if (!fl || typeof fl !== 'object') return null;
  const out = {};
  for (const k of ['name', 'type', 'text', 'pt']) {
    const v = fl[k];
    if (Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === 'number' && x >= 0 && x <= 100)) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeDef(raw, setCode = '') {
  const d = {
    id: String(raw.id),
    set: setCode,
    name: String(raw.name || raw.id),
    cost: raw.cost || '',
    types: arr(raw.types),
    supertypes: arr(raw.supertypes),
    subtypes: arr(raw.subtypes),
    power: raw.power ?? null,
    toughness: raw.toughness ?? null,
    keywords: arr(raw.keywords).map(normKw),
    abilities: arr(raw.abilities).map(normalizeAbility),
    text: raw.text || '',
    flavor: raw.flavor || '',
    artist: raw.artist || '',
    rarity: raw.rarity || 'common',
    image: raw.image || null,
    imageType: raw.imageType || 'art',
    frameLayout: normFrameLayout(raw.frameLayout),
    enchant: raw.enchant || null,
    price: raw.price ?? null,
  };
  d.manaCost = parseManaCost(d.cost);
  d.mv = manaValue(d.manaCost);
  d.colors = raw.colors ? arr(raw.colors).map((c) => String(c).toUpperCase()) : costColors(d.manaCost);
  d.isLand = d.types.includes('Land');
  d.isPermanent = !d.types.includes('Instant') && !d.types.includes('Sorcery');
  d.isAura = d.types.includes('Enchantment') && d.subtypes.includes('Aura');
  if (d.isAura && !d.enchant) d.enchant = 'creature';
  // 呪文効果（インスタント/ソーサリー）
  d.spellEffects = [];
  for (const ab of d.abilities) if (ab.type === 'spell') d.spellEffects.push(...ab.effects);
  if (raw.effects) d.spellEffects.push(...arr(raw.effects).map((e) => ({ ...e })));
  // 基本土地タイプ → マナ能力の自動付与
  if (d.isLand && !d.abilities.some((a) => a.type === 'mana')) {
    const prod = d.subtypes.filter((s) => BASIC_LAND_MANA[s]).map((s) => BASIC_LAND_MANA[s]);
    if (prod.length) d.abilities.push(normalizeAbility({ type: 'mana', produce: prod }));
  }
  if (!d.text) d.text = autoText(d);
  return d;
}

// サブタイプの日本語表記（ルール上は英語のまま扱い、表示だけ日本語にする。未登録のものは英語のまま）
const SUBTYPE_JA = {
  Human: '人間', Soldier: '兵士', Pegasus: 'ペガサス', Knight: '騎士', Aura: 'オーラ', Bird: '鳥', Scout: 'スカウト',
  Elemental: 'エレメンタル', Serpent: '海蛇', Wizard: 'ウィザード', Rat: 'ネズミ', Skeleton: 'スケルトン', Vampire: '吸血鬼',
  Demon: 'デーモン', Goblin: 'ゴブリン', Berserker: '狂戦士', Giant: '巨人', Dragon: 'ドラゴン', Elf: 'エルフ', Druid: 'ドルイド',
  Bear: '熊', Treefolk: 'ツリーフォーク', Beast: 'ビースト', Construct: '構築物', Equipment: '装備品',
  Plains: '平地', Island: '島', Swamp: '沼', Mountain: '山', Forest: '森', Cleric: 'クレリック', Griffin: 'グリフィン',
  Artificer: '工匠', Relic: '遺物', Angel: '天使', Spirit: 'スピリット', Zombie: 'ゾンビ', Bat: 'コウモリ', Warlock: '邪術師',
  King: '王', Dog: '犬', Shaman: 'シャーマン', Plant: '植物', Golem: 'ゴーレム', Boar: '猪', Spider: '蜘蛛',
  Citizen: '市民', Noble: '貴族', Treasure: '宝物', Bard: 'バード', Dinosaur: '恐竜', Food: '食物', Robot: 'ロボット', Cat: '猫',
};

function typeLine(d) {
  const sup = d.supertypes.map((s) => TYPE_JA[s] || s).join('');
  const ty = d.types.map((t) => TYPE_JA[t] || t).join('・');
  return `${sup}${ty}${d.subtypes.length ? ' — ' + d.subtypes.map((s) => SUBTYPE_JA[s] || s).join('・') : ''}`;
}

function describeTarget(t) {
  const k = typeof t === 'object' ? t.kind : t;
  const map = {
    any: 'クリーチャー1体かプレイヤー1人を対象とする', player: 'プレイヤー1人を対象とする', opponent: '対戦相手1人を対象とする',
    creature: 'クリーチャー1体を対象とする', creature_you_control: 'あなたがコントロールするクリーチャー1体を対象とする',
    creature_opponent_controls: '対戦相手がコントロールするクリーチャー1体を対象とする', permanent: 'パーマネント1つを対象とする',
    nonland_permanent: '土地でないパーマネント1つを対象とする', artifact: 'アーティファクト1つを対象とする',
    enchantment: 'エンチャント1つを対象とする', land: '土地1つを対象とする', spell: '呪文1つを対象とする',
    creature_spell: 'クリーチャー呪文1つを対象とする', noncreature_spell: 'クリーチャーでない呪文1つを対象とする',
    noncreature_permanent: 'クリーチャーでないパーマネント1つを対象とする', artifact_or_creature: 'アーティファクト1つかクリーチャー1体を対象とする', artifact_or_enchantment: 'アーティファクト1つかエンチャント1つを対象とする',
    card_in_your_graveyard: 'あなたの墓地のカード1枚を対象とする',
    creature_card_in_your_graveyard: 'あなたの墓地のクリーチャー・カード1枚を対象とする',
  };
  return map[k] || `${k}を対象とする`;
}

function describeCondition(c) {
  if (!c) return '';
  const parts = [];
  if (c.youControl) {
    const t = TYPE_JA[c.youControl.type] || c.youControl.type;
    const n = c.youControl.min ?? 1;
    parts.push(`あなたが${t}を${n > 1 ? n + 'つ以上' : ''}コントロールしている`);
  }
  if (c.yourLifeAtMost !== undefined) parts.push(`あなたのライフが${c.yourLifeAtMost}点以下である`);
  if (c.cardsInYourGraveyardAtLeast !== undefined) parts.push(`あなたの墓地にカードが${c.cardsInYourGraveyardAtLeast}枚以上ある`);
  const isResonance = c.youControl && c.youControl.type === 'Artifact' && parts.length === 1;
  return (isResonance ? '共鳴 ― ' : '') + parts.join('かつ') + 'なら、';
}

function describeEffect(e) {
  return describeCondition(e.condition) + describeEffectBody(e);
}

function describeEffectBody(e) {
  const n = e.amount ?? 1;
  const selfDefault = !e.target && !e.subject && !['draw', 'gain_life', 'lose_life', 'add_mana', 'token', 'discard', 'mill', 'scry', 'counter', 'return_from_graveyard', 'attach'].includes(e.action);
  const who = e.target ? '対象' : selfDefault ? 'これ' : { you: 'あなた', each_opponent: '各対戦相手', each_player: '各プレイヤー', self: 'これ', all_creatures: '全てのクリーチャー', creatures_you_control: 'あなたがコントロールする各クリーチャー', other_creatures_you_control: 'あなたがコントロールする他の各クリーチャー', creatures_opponents_control: '対戦相手がコントロールする各クリーチャー', attached: 'つけられているクリーチャー', all_permanents: 'すべてのパーマネント', all_nonland_permanents: '土地でないすべてのパーマネント' }[e.subject] || '';
  switch (e.action) {
    case 'damage': return `${who}に${n}点のダメージを与える`;
    case 'draw': return `カードを${n}枚引く`;
    case 'gain_life': return `${who || 'あなた'}は${n}点のライフを得る`;
    case 'lose_life': return `${who}は${n}点のライフを失う`;
    case 'destroy': return `${who}を破壊する`;
    case 'exile': return `${who}を追放する`;
    case 'bounce': return `${who}をオーナーの手札に戻す`;
    case 'tap': return `${who}をタップする`;
    case 'untap': return `${who}をアンタップする`;
    case 'pump': return `ターン終了時まで${who}は+${e.power || 0}/+${e.toughness || 0}${e.keywords ? 'と' + e.keywords.map((k) => KEYWORD_JA[k] || k).join('・') : ''}を得る`.replace(/\+-/g, '-');
    case 'counters': return `${who}に+1/+1カウンターを${n}個置く`;
    case 'token': return isCreatureToken(e.token) ? `${(e.token.keywords || []).length ? arr(e.token.keywords).map((k) => KEYWORD_JA[normKw(k)] || k).join('と') + 'を持つ' : ''}${e.token.power}/${e.token.toughness}の${e.token.name || 'トークン'}・クリーチャー・トークンを${n}体生成する` : `${e.token?.name || 'トークン'}・トークンを${n}つ生成する`;
    case 'counter': return '対象の呪文を打ち消す';
    case 'discard': return `${who}はカードを${n}枚捨てる`;
    case 'mill': return `${who}はライブラリーの上から${n}枚を墓地に置く`;
    case 'add_mana': return `{${e.color || 'C'}}を加える`;
    case 'return_from_graveyard': return `対象のカードを${e.to === 'battlefield' ? '戦場' : '手札'}に戻す`;
    case 'attach': return '対象のクリーチャーにつける';
    case 'sacrifice': return 'これを生け贄に捧げる';
    case 'scry': return `占術${n}を行う`;
    case 'set_pt': return `${who}はターン終了時まで${e.power ?? 0}/${e.toughness ?? 0}になる`;
    case 'game_draw': return 'ゲームは引き分けになる';
    case 'extra_turn': return 'このターンに続いて追加の1ターンを行う';
    case 'skip_next_untap': return 'これはあなたの次のアンタップ・ステップにアンタップしない';
    case 'lose_game': return 'あなたはこのゲームに敗北する';
    case 'search_library': {
      const what = e.cardType ? `${TYPE_JA[e.cardType] || e.cardType}・カード` : 'カード';
      return e.to === 'hand' ? `あなたのライブラリーから${what}1枚を探し、それを公開してあなたの手札に加える。その後、ライブラリーを切り直す`
        : `あなたのライブラリーから${what}1枚を探し、それを公開する。その後、ライブラリーを切り直し、そのカードを一番上に置く`;
    }
    case 'gain_control': {
      if (!e.choose) return `${who}のコントロールを得る`;
      const kindJa = { artifact_or_creature: 'アーティファクトかクリーチャー', creature: 'クリーチャー', artifact: 'アーティファクト', permanent: 'パーマネント', nonland_permanent: '土地でないパーマネント' }[e.choose.kind] || e.choose.kind;
      return `${who || '各対戦相手'}はそれぞれ、自分がコントロールしている${kindJa}${e.choose.highestManaValue ? 'のうちマナ総量が最も大きいもの' : ''}を1つ選ぶ。あなたはそれらのコントロールを得る`;
    }
    default: return e.action;
  }
}

function fmtCost(cost) {
  return String(cost || '').split(',').map((x) => x.trim()).map((x) => (/^sacrifice$/i.test(x) ? 'これを生け贄に捧げる' : /^life:(\d+)$/i.test(x) ? `${x.split(':')[1]}点のライフを支払う` : x)).join('、');
}

function isCreatureToken(t) {
  return !t || !t.types || arr(t.types).includes('Creature');
}

function autoText(d) {
  const lines = [];
  if (d.keywords.length) lines.push(d.keywords.map((k) => KEYWORD_JA[k] || k).join('、'));
  if (d.isAura) lines.push(`エンチャント（${d.enchant === 'creature' ? 'クリーチャー' : d.enchant}）`);
  const trig = { etb: 'これが戦場に出たとき', dies: 'これが死亡したとき', attacks: 'これが攻撃したとき', upkeep: 'あなたのアップキープの開始時', end_step: 'あなたの終了ステップの開始時', creature_etb_you_control: '他のクリーチャーがあなたのコントロール下で戦場に出るたび', landfall: '土地があなたのコントロール下で戦場に出るたび', cast_spell: 'あなたが呪文を唱えるたび', deals_combat_damage_to_player: 'これがプレイヤーに戦闘ダメージを与えるたび', creature_dies: '他のクリーチャーが死亡するたび', artifact_etb_you_control: 'アーティファクトがあなたのコントロール下で戦場に出るたび' };
  const eff = (es) => es.map((e) => (e.target && !String(e.target).startsWith('$') ? describeTarget(e.target) + '。' : '') + describeEffect(e)).join('。');
  if (d.spellEffects.length) lines.push(eff(d.spellEffects) + '。');
  for (const a of d.abilities) {
    if (a.type === 'triggered') {
      let tr = trig[a.trigger] || a.trigger;
      if (a.trigger === 'cast_spell' && a.filter === 'noncreature') tr = 'あなたがクリーチャーでない呪文を唱えるたび';
      if (a.trigger === 'creature_dies' && a.filter === 'yours') tr = 'あなたがコントロールする他のクリーチャーが死亡するたび';
      if (a.trigger === 'creature_dies' && a.filter === 'opponents') tr = '対戦相手がコントロールするクリーチャーが死亡するたび';
      lines.push(`${tr}、${eff(a.effects || [])}。`);
    }
    if (a.type === 'activated') lines.push(`${fmtCost(a.cost)}${a.targetCost ? '、対象のマナ・コストを支払う' : ''}：${eff(a.effects || [])}。${a.speed === 'sorcery' ? '（ソーサリー・タイミング）' : ''}`);
    if (a.type === 'static' && a.modify) {
      const af = { self: 'これ', attached: 'つけられているクリーチャー', creatures_you_control: 'あなたがコントロールするクリーチャー', other_creatures_you_control: 'あなたがコントロールする他のクリーチャー', creatures_opponents_control: '対戦相手がコントロールするクリーチャー', all_creatures: '全てのクリーチャー' }[a.affects] || a.affects;
      const m = a.modify;
      lines.push(`${af}は${m.power !== undefined || m.toughness !== undefined ? `${m.power >= 0 ? '+' : ''}${m.power || 0}/${m.toughness >= 0 ? '+' : ''}${m.toughness || 0}の修整を受ける` : ''}${m.keywords ? (m.power !== undefined ? 'とともに' : '') + m.keywords.map((k) => KEYWORD_JA[k] || k).join('・') + 'を持つ' : ''}。`);
    }
    if (a.type === 'phase_out_while' && a.condition) lines.push(`クリーチャー・タイプ「${a.condition.creatureSubtypeOnBattlefield}」を持つクリーチャーが戦場にいる間、これは戦場から取り除かれる（フェイズ・アウト）。`);
    if (a.type === 'mana' && !d.subtypes.some((s) => BASIC_LAND_MANA[s])) lines.push(`{T}${a.sacrifice ? '、これを生け贄に捧げる' : ''}：${a.produce.includes('any') ? '好きな色1色のマナ1点' : a.produce.map((c) => `{${c}}`).join('か')}を加える。${a.onlyFor === 'Artifact' ? 'このマナはアーティファクト呪文を唱えるためにしか使えない。' : ''}`);
  }
  return lines.join('\n');
}

/** セットJSONの検証。{errors:[], warnings:[]} を返す */
function validateSet(json, fileExists = () => true) {
  const errors = [];
  const warnings = [];
  if (!json || typeof json !== 'object') return { errors: ['JSONオブジェクトではありません'], warnings };
  if (json.format !== FORMAT) errors.push(`format は "${FORMAT}" である必要があります`);
  const s = json.set || {};
  if (!s.code || !/^[A-Za-z0-9_-]{2,16}$/.test(s.code)) errors.push('set.code は英数字2〜16文字で必須です');
  if (!s.name) errors.push('set.name は必須です');
  if (!Array.isArray(json.cards) || !json.cards.length) errors.push('cards 配列が空です');
  const ids = new Set();
  (json.cards || []).forEach((c, i) => {
    const at = `cards[${i}]${c && c.id ? `(${c.id})` : ''}`;
    if (!c.id) errors.push(`${at}: id は必須です`);
    else if (ids.has(c.id)) errors.push(`${at}: id が重複しています`);
    ids.add(c.id);
    if (!c.name) errors.push(`${at}: name は必須です`);
    const types = arr(c.types);
    if (!types.length) errors.push(`${at}: types は必須です`);
    types.forEach((t) => !CARD_TYPES.includes(t) && errors.push(`${at}: 未対応のカード・タイプ "${t}"`));
    arr(c.supertypes).forEach((t) => !SUPERTYPES.includes(t) && errors.push(`${at}: 未対応の特殊タイプ "${t}"`));
    try { parseManaCost(c.cost); } catch (e) { errors.push(`${at}: ${e.message}`); }
    if (types.includes('Creature') && (typeof c.power !== 'number' || typeof c.toughness !== 'number')) errors.push(`${at}: クリーチャーには数値の power / toughness が必要です`);
    if (c.rarity && !RARITIES.includes(c.rarity)) errors.push(`${at}: rarity は ${RARITIES.join('/')} のいずれかです`);
    arr(c.keywords).forEach((k) => !KEYWORDS.includes(normKw(k)) && errors.push(`${at}: 未対応のキーワード "${k}"`));
    if (c.image && !String(c.image).startsWith('data:') && !fileExists(c.image)) errors.push(`${at}: 画像ファイルが見つかりません "${c.image}"`);
    if (!c.image) warnings.push(`${at}: image がありません（自動生成の絵柄で表示します）`);
    const checkEffects = (effs, where) => arr(effs).forEach((e, j) => {
      const w = `${at} ${where}.effects[${j}]`;
      if (!ACTIONS.includes(e.action)) errors.push(`${w}: 未対応の action "${e.action}"`);
      if (e.target !== undefined) {
        const k = typeof e.target === 'object' ? e.target.kind : e.target;
        if (!/^\$\d+$/.test(k) && !TARGET_KINDS.includes(k)) errors.push(`${w}: 未対応の target "${k}"`);
      }
      if (e.subject !== undefined && !SUBJECTS.includes(e.subject)) errors.push(`${w}: 未対応の subject "${e.subject}"`);
      if (e.choose !== undefined) {
        if (e.action !== 'gain_control') errors.push(`${w}: choose は gain_control でのみ使えます`);
        else if (typeof e.choose !== 'object' || !TARGET_KINDS.includes(e.choose.kind)) errors.push(`${w}: choose.kind が不正です`);
        if (e.target !== undefined) errors.push(`${w}: choose と target は同時に指定できません`);
      }
      if (e.action === 'search_library') {
        if (e.to !== undefined && !['top', 'hand'].includes(e.to)) errors.push(`${w}: search_library の to は top か hand です`);
        if (e.cardType !== undefined && !CARD_TYPES.includes(e.cardType)) errors.push(`${w}: cardType が不正です`);
      }
      if (e.action === 'gain_control' && e.choose === undefined && e.target === undefined) errors.push(`${w}: gain_control には target か choose が必要です`);
      if (e.action === 'token') {
        if (!e.token) errors.push(`${w}: token には token の定義が必要です`);
        else {
          arr(e.token.types).forEach((t) => !CARD_TYPES.includes(t) && errors.push(`${w}: token.types が不正 "${t}"`));
          if (isCreatureToken(e.token) && (typeof e.token.power !== 'number' || typeof e.token.toughness !== 'number')) errors.push(`${w}: クリーチャー・トークンには token.power/toughness が必要です`);
        }
      }
      if (e.condition !== undefined) {
        if (typeof e.condition !== 'object') errors.push(`${w}: condition はオブジェクトです`);
        else Object.keys(e.condition).forEach((k) => !CONDITIONS.includes(k) && errors.push(`${w}: 未対応の condition "${k}"`));
        for (const key of ['youControl', 'youControlNone']) {
          const q = e.condition && e.condition[key];
          if (!q) continue;
          if (!q.type && !q.subtype) errors.push(`${w}: condition.${key} には type か subtype が必要です`);
          if (q.type && !CARD_TYPES.includes(q.type)) errors.push(`${w}: condition.${key}.type が不正`);
        }
      }
    });
    checkEffects(c.effects, '');
    arr(c.abilities).forEach((a, j) => {
      const w = `abilities[${j}]`;
      if (a.type === 'phase_out_while' && !(a.condition && typeof a.condition.creatureSubtypeOnBattlefield === 'string')) errors.push(`${at} ${w}: phase_out_while には condition.creatureSubtypeOnBattlefield が必要です`);
      if (!['spell', 'triggered', 'activated', 'static', 'mana', 'phase_out_while'].includes(a.type)) errors.push(`${at} ${w}: 未対応の type "${a.type}"`);
      if (a.type === 'triggered' && !TRIGGERS.includes(a.trigger)) errors.push(`${at} ${w}: 未対応の trigger "${a.trigger}"`);
      if (a.type === 'triggered' && a.filter !== undefined && !['noncreature', 'yours', 'opponents', 'first_each_turn'].includes(a.filter)) errors.push(`${at} ${w}: 未対応の filter "${a.filter}"`);
      if (a.type === 'activated') { try { parseActivationCost(a.cost); } catch (e) { errors.push(`${at} ${w}: ${e.message}`); } }
      if (a.type === 'static' && !STATIC_AFFECTS.includes(a.affects)) errors.push(`${at} ${w}: 未対応の affects "${a.affects}"`);
      if (a.type === 'mana') arr(a.produce || 'C').forEach((p) => p !== 'any' && ![...COLORS, 'C'].includes(String(p).toUpperCase()) && errors.push(`${at} ${w}: produce が不正 "${p}"`));
      checkEffects(a.effects, w);
    });
  });
  return { errors, warnings };
}

module.exports = {
  FORMAT, CARD_TYPES, KEYWORDS, KEYWORD_JA, ACTIONS, TARGET_KINDS, SUBJECTS, TRIGGERS, STATIC_AFFECTS, RARITIES, CONDITIONS,
  normalizeDef, validateSet, typeLine, describeTarget,
};
