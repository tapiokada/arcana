'use strict';
// 遊び続ける動機づけ: デイリー・クエスト、実績、対戦の記録（profile.js から使う）

const COLOR_JA = { W: '白', U: '青', B: '黒', R: '赤', G: '緑' };

/** 1日分のクエスト候補。progress(m) は1試合の結果 m から進捗量を返す */
const QUEST_POOL = [
  { id: 'win_ai2', desc: 'AI戦で2勝する', goal: 2, reward: 80, progress: (m) => (m.kind === 'ai' && m.result === 'win' ? 1 : 0) },
  { id: 'win_any', desc: '対戦で1勝する', goal: 1, reward: 50, progress: (m) => (m.result === 'win' ? 1 : 0) },
  { id: 'play3', desc: '3回対戦する（勝敗は問わない）', goal: 3, reward: 50, progress: () => 1 },
  { id: 'spells10', desc: '呪文を10回唱える', goal: 10, reward: 60, progress: (m) => m.counters.spells },
  { id: 'creatures8', desc: 'クリーチャー呪文を8回唱える', goal: 8, reward: 60, progress: (m) => m.counters.creatureSpells },
  { id: 'cdmg15', desc: 'クリーチャーで合計15点のダメージを与える', goal: 15, reward: 60, progress: (m) => m.counters.creatureDamage },
  { id: 'lands20', desc: '土地を合計20枚置く', goal: 20, reward: 50, progress: (m) => m.counters.lands },
  ...Object.keys(COLOR_JA).map((c) => ({
    id: 'win_color_' + c, desc: `${COLOR_JA[c]}のカードを唱えて1勝する`, goal: 1, reward: 80, color: c,
    progress: (m) => (m.result === 'win' && m.counters.colors.includes(c) ? 1 : 0),
  })),
];
const QUEST_BY_ID = Object.fromEntries(QUEST_POOL.map((q) => [q.id, q]));
const FIRST_WIN_BONUS = 100;
const STREAK_BONUS = { per: 10, max: 50 };
const HISTORY_MAX = 50;
const MIN_TURNS_FOR_REWARD = 3;

function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function hash(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** 日付から決まる3つのクエスト（色つき勝利クエストは1日1つまで） */
function questsFor(date) {
  let s = hash('arcana:' + date);
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const plain = QUEST_POOL.filter((q) => !q.color);
  const colored = QUEST_POOL.filter((q) => q.color);
  const out = [colored[Math.floor(rnd() * colored.length)]];
  const rest = plain.slice();
  while (out.length < 3) out.push(rest.splice(Math.floor(rnd() * rest.length), 1)[0]);
  return out.map((q) => ({ id: q.id, desc: q.desc, goal: q.goal, reward: q.reward, progress: 0, claimed: false }));
}

/** 実績。check(ctx) が true になったら解除。ctx = { stats, match?, collection: [{code, pct}] } */
function achievementDefs(sets) {
  const list = [
    { id: 'first_win', name: '初勝利', desc: '対戦で初めて勝つ', reward: 100, check: (c) => c.totalWins >= 1 },
    { id: 'streak3', name: '3連勝', desc: '3連勝する', reward: 150, check: (c) => c.stats.bestStreak >= 3 },
    { id: 'wins10', name: '10勝', desc: '通算10勝する', reward: 200, check: (c) => c.totalWins >= 10 },
    { id: 'wins50', name: '50勝', desc: '通算50勝する', reward: 500, check: (c) => c.totalWins >= 50 },
    { id: 'burst10', name: '猛攻', desc: '1ターンに相手へ10点以上のダメージを与える', reward: 150, check: (c) => !!(c.match && c.match.counters.maxTurnDamage >= 10) },
  ];
  // 最初から配布されるセット（スターター・grant）は収集実績の対象外
  for (const s of sets.filter((x) => !x.free)) {
    list.push({ id: `col50_${s.code}`, name: `${s.code} 収集50%`, desc: `「${s.name}」の種類の50%を集める`, reward: 100, check: (c) => (c.collection.find((x) => x.code === s.code) || {}).pct >= 50 });
    list.push({ id: `col100_${s.code}`, name: `${s.code} コンプリート`, desc: `「${s.name}」を全種類集める`, reward: 300, check: (c) => (c.collection.find((x) => x.code === s.code) || {}).pct >= 100 });
  }
  return list;
}

function emptyStats() {
  return { ai: { w: 0, l: 0, d: 0 }, online: { w: 0, l: 0, d: 0 }, streak: 0, bestStreak: 0 };
}

/** 対戦の集計カウンター（試合ごとに MatchTracker が作る） */
function emptyCounters() {
  return { spells: 0, creatureSpells: 0, lands: 0, damage: 0, creatureDamage: 0, maxTurnDamage: 0, colors: [], myTurns: 0 };
}

module.exports = {
  QUEST_POOL, QUEST_BY_ID, FIRST_WIN_BONUS, STREAK_BONUS, HISTORY_MAX, MIN_TURNS_FOR_REWARD, COLOR_JA,
  localDate, questsFor, achievementDefs, emptyStats, emptyCounters,
};
