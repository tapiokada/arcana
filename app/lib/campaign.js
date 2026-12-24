'use strict';
// キャンペーン: テーマつきのAI対戦相手を順番に倒していく。初回クリアで報酬。
const { buildAIDeckInfo, CURATED } = require('./decks');
const { LEVELS } = require('../../engine/ai');
const { PACK_PRICE } = require('./profile');

const curated = (key) => CURATED.find((e) => e.key === key).list;

const STAGES = [
  { id: 'c1', name: '見習い剣士ルーク', flavor: '「ぼくだって、いつかは騎士団に入るんだ！」', colors: ['W', 'G'], level: 'easy',
    list: 'AD-001:4 AD-002:4 AD-033:3 AD-034:4 AD-003:3 AD-035:3 AD-008:1 AD-040:1 AD-041:2 AD-004:2 AD-005:3 AD-036:3 AD-037:2 AD-006:1',
    reward: { gold: 200 } },
  { id: 'c2', name: '森番のエルナ', flavor: '「森の声が聞こえる？ 静かに、耳をすませて」', colors: ['U', 'G'], level: 'easy',
    list: 'AD-009:4 AD-033:4 AD-034:4 AD-014:2 AD-035:4 AD-015:2 AD-040:1 AD-041:3 AD-036:3 AD-011:3 AD-010:2 AD-012:2 AD-039:2',
    reward: { pack: 'AD2' } },
  { id: 'c3', name: '墓守ザザ', flavor: '「眠りを妨げる者には、相応の報いを」', colors: ['W', 'B'], level: 'normal', list: curated('WB'),
    reward: { gold: 300 } },
  { id: 'c4', name: '炎の傭兵ガルド', flavor: '「金さえもらえば、どこでも焼き払ってやるさ」', colors: ['B', 'R'], level: 'normal', list: curated('BR'),
    reward: { pack: 'AD2' } },
  { id: 'c5', name: '遺跡学者ミレイ', flavor: '「この紋様……まだ生きているわ」', colors: ['U', 'R'], level: 'normal', list: curated('UR'),
    reward: { gold: 100, card: 'AD2-019' } },
  { id: 'c6', name: '空き地のガキ大将', flavor: '「オレの歌を聞けぇ！ 聞かないやつは、こうだ！」', colors: ['R', 'G'], level: 'hard',
    list: 'AD-033:3 ORG-015:3 AD2-031:3 AD-034:3 AD-028:3 AD-029:2 ORG-012:1 AD2-043:3 AD-035:1 AD-030:1 AD-040:1 ORG-013:3 ORG-016:3 ORG-014:2 AD-026:2 AD2-034:2',
    reward: { card: 'ORG-012' } },
  { id: 'c7', name: '22世紀のロボット', flavor: '「ひみつ道具の使い方、見せてあげるよ」', colors: ['W', 'U'], level: 'hard',
    list: 'ORG-005:1 ORG-006:3 AD2-001:3 AD2-004:2 AD-014:3 AD2-006:3 AD2-051:2 AD2-052:2 ORG-018:1 AD2-009:2 ORG-002:1 AD2-020:1 ORG-019:2 ORG-020:1 ORG-008:3 AD-005:3 AD2-005:2 AD-013:1',
    reward: { gold: 300, pack: 'AD2' } },
  { id: 'c8', name: '屍王ザルグラード', flavor: '「遺跡の封印は、もう解けた。おまえも眠れ」', colors: ['U', 'B'], level: 'hard',
    list: 'AD-017:3 AD2-011:2 AD2-021:3 ORG-009:2 AD-014:3 AD2-023:2 AD2-026:2 AD2-029:2 AD-023:2 AD-024:1 AD2-030:1 AD2-020:1 AD-021:3 AD2-022:3 AD2-024:2 ORG-010:1 AD-013:2 AD2-028:1',
    reward: { gold: 1000, card: 'AD2-030' } },
];

function getStage(id) { return typeof id === 'string' ? STAGES.find((s) => s.id === id) || null : null; }

/** 対戦記録に残す相手の表示名（例: 見習い剣士ルーク（キャンペーン1）） */
function stageLabel(id) {
  const i = STAGES.findIndex((s) => s.id === id);
  return i < 0 ? null : `${STAGES[i].name}（キャンペーン${i + 1}）`;
}

/**
 * 報酬パックのセットを決める。指定セットを全種類持っている（最初から配布されるセットなど）なら、
 * パックを販売しているセットのうち収集率が最も低いものに差し替える。全セット収集済みなら null（代わりにゴールド）。
 */
function resolvePack(code, profile) {
  const sum = profile.collectionSummary().filter((c) => profile.isPackable(c.code));
  const want = sum.find((c) => c.code === code);
  if (want && want.pct < 100) return code;
  const rest = sum.filter((c) => c.pct < 100).sort((a, b) => a.pct - b.pct || (b.total - b.owned) - (a.total - a.owned));
  return rest.length ? rest[0].code : null;
}

/** 実際に渡す報酬（パックのセットを解決済み） */
function effectiveReward(stage, profile) {
  const r = { ...stage.reward };
  if (r.pack) {
    const code = resolvePack(r.pack, profile);
    if (code) r.pack = code;
    else { delete r.pack; r.gold = (r.gold || 0) + PACK_PRICE; }
  }
  return r;
}

function rewardText(r, store) {
  const out = [];
  if (r.gold) out.push(`${r.gold} G`);
  if (r.pack) { const s = store.sets.find((x) => x.code === r.pack); out.push(`パック「${s ? s.name : r.pack}」（${r.pack}）1つ`); }
  if (r.card) { const d = store.defs[r.card]; out.push(`カード「${d ? d.name : r.card}」`); }
  return out.join(' + ');
}

/** 画面表示用の一覧（ロック状態・クリア状態つき） */
function campaignList(profile, store) {
  const cleared = profile.campaignState().cleared;
  return {
    stages: STAGES.map((s, i) => ({
      id: s.id, no: i + 1, name: s.name, flavor: s.flavor, colors: s.colors, level: s.level, levelName: LEVELS[s.level].name,
      reward: rewardText(cleared.includes(s.id) ? s.reward : effectiveReward(s, profile), store), cleared: cleared.includes(s.id), unlocked: i === 0 || cleared.includes(STAGES[i - 1].id),
    })),
    levels: ['easy', 'normal', 'hard'].map((k) => ({ key: k, name: LEVELS[k].name })),
  };
}

function isUnlocked(profile, id) {
  const i = STAGES.findIndex((s) => s.id === id);
  if (i < 0) return false;
  return i === 0 || profile.campaignState().cleared.includes(STAGES[i - 1].id);
}

/** ステージのAIデッキ（カードが欠けていれば同じ色で自動生成） */
function stageDeck(stage, defList, seed) {
  return buildAIDeckInfo(defList, seed, { list: stage.list, colors: stage.colors, level: stage.level, name: stage.name });
}

/** 勝利時に呼ぶ。初回クリアなら報酬を付与して内容を返す */
function grantClear(profile, store, id) {
  const stage = getStage(id);
  if (!stage) return null;
  const st = profile.campaignState();
  const first = !st.cleared.includes(id);
  const i = STAGES.indexOf(stage);
  const next = STAGES[i + 1] || null;
  // 次のステージ（このステージをクリアしたので必ず挑戦できる）
  const res = { stage: id, name: stage.name, no: i + 1, firstClear: first, gold: 0, cards: [], before: {}, achievements: [], text: '',
    next: next ? next.name : null, nextId: next ? next.id : null, nextNo: next ? i + 2 : null, nextCleared: next ? st.cleared.includes(next.id) : false };
  if (!first) { profile.save(); return res; }
  // 開封結果の表示用（NEW・所持数の変化）に、報酬を渡す前の所持数を控える
  const col0 = { ...profile.data.collection };
  const r = effectiveReward(stage, profile);
  st.cleared.push(id);
  if (r.gold) { profile.data.gold += r.gold; res.gold = r.gold; }
  if (r.card && store.defs[r.card]) { profile.data.collection[r.card] = (profile.data.collection[r.card] || 0) + 1; res.cards.push(r.card); }
  if (r.pack) {
    // パックは購入処理を流用（代金分を先に足してから開封）
    profile.data.gold += PACK_PRICE;
    const p = profile.buyPack(r.pack);
    if (p.ok) { res.cards.push(...p.cards); res.pack = r.pack; res.achievements.push(...(p.achievements || [])); } else profile.data.gold -= PACK_PRICE;
  }
  // カード報酬で収集実績を満たした場合も解除する（パック開封時に解除済みなら重複しない）
  res.achievements.push(...profile.checkAchievements());
  res.achievementGold = res.achievements.reduce((a, b) => a + b.reward, 0);
  res.text = rewardText(r, store);
  for (const c of res.cards) res.before[c] = col0[c] || 0;
  profile.save();
  return res;
}

module.exports = { STAGES, getStage, stageLabel, resolvePack, effectiveReward, campaignList, isUnlocked, stageDeck, grantClear };
