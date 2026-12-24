// 経済（パック購入→売却の損得）・報酬ルール・デイリー・クエスト・移行・集計の単体テスト
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CardStore } = require('../app/lib/cardstore');
const { Profile, PACK_PRICE } = require('../app/lib/profile');
const { Session } = require('../app/lib/session');
const { MatchTracker, newLogLines } = require('../app/lib/tracker');
const { Game } = require('../engine/game');
const { chooseAction } = require('../engine/ai');
const { buildAIDeck } = require('../app/lib/decks');
const M = require('../app/lib/meta');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arcana-meta-'));
const store = new CardStore(path.join(ROOT, 'sets'), path.join(tmp, 'sets'));
let n = 0;
const fresh = () => new Profile(path.join(tmp, `p${n++}.json`), store);
const results = [];
function test(name, fn) {
  try { fn(); results.push(`  ✓ ${name}`); } catch (e) { results.push(`  ✗ ${name}: ${e.stack}`); process.exitCode = 1; }
}
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
const packable = store.sets.filter((s) => Object.values(store.defs).filter((d) => d.set === s.code && d.rarity !== 'basic' && d.rarity !== 'token').length >= 8);

test('パックを買ってすべて売ると損になる（全カード4枚所持＝最も高く売れる状態で検証）', () => {
  const p = fresh();
  for (const d of Object.values(store.defs)) p.data.collection[d.id] = Math.max(4, p.data.collection[d.id] || 0);
  const rnd = Math.random;
  Math.random = seeded(12345);
  try {
    for (const s of packable) {
      p.data.gold = 1e9;
      const g0 = p.data.gold;
      const N = 400;
      for (let i = 0; i < N; i++) {
        const r = p.buyPack(s.code);
        assert(r.ok, r.error);
        for (const id of r.cards) assert(p.sell(id).ok);
      }
      const perPack = (p.data.gold - g0) / N;
      results.push(`    ${s.code}: 1パックあたり ${perPack.toFixed(1)} G（売却額 ${(perPack + PACK_PRICE).toFixed(1)} G）`);
      assert(perPack < 0, `${s.code} でパック転売が黒字: ${perPack}`);
      assert(perPack + PACK_PRICE < 110, `${s.code} の売却期待値が高すぎる: ${perPack + PACK_PRICE}`);
    }
  } finally { Math.random = rnd; }
});

test('4枚目までは安く、5枚目以降は高く売れる', () => {
  const p = fresh();
  const rare = Object.values(store.defs).find((d) => d.rarity === 'rare' && d.set === 'AD2');
  p.data.collection[rare.id] = 5;
  assert.strictEqual(p.sellPrice(rare), 48);
  assert.strictEqual(p.sell(rare.id).earned, 48);
  assert.strictEqual(p.sellPrice(rare), 20);
});

test('パック購入は開封前の所持数を返す', () => {
  const p = fresh();
  const r = p.buyPack('AD2');
  assert(r.ok);
  for (const id of r.cards) assert(id in r.before);
  assert(r.collection && r.collection.code === 'AD2');
});

test('すぐに投了した試合は報酬0・敗北として記録', () => {
  const p = fresh();
  const g0 = p.data.gold;
  const r = p.recordMatch({ kind: 'ai', result: 'loss', conceded: true, counters: { myTurns: 1 } });
  assert.strictEqual(r.reward, 0);
  assert.strictEqual(r.valid, false);
  assert(r.invalidReason);
  assert.strictEqual(p.data.gold, g0);
  assert.strictEqual(p.data.stats.ai.l, 1);
  assert.strictEqual(p.data.history[0].reward, 0);
});

test('3ターン以上か、ダメージを与えていれば投了でも参加報酬', () => {
  const p = fresh();
  assert.strictEqual(p.recordMatch({ kind: 'ai', result: 'loss', conceded: true, counters: { myTurns: 3 } }).reward, 10);
  assert.strictEqual(p.recordMatch({ kind: 'ai', result: 'loss', conceded: true, counters: { myTurns: 1, damage: 2 } }).reward, 10);
});

test('勝利: 初勝利ボーナス・連勝ボーナス・実績・引き分けの記録', () => {
  const p = fresh();
  const g0 = p.data.gold;
  const r1 = p.recordMatch({ kind: 'ai', result: 'win', counters: { myTurns: 6 } });
  assert(r1.breakdown.some((b) => b.label.includes('初勝利ボーナス') && b.gold === 100));
  assert(r1.achievements.some((a) => a.id === 'first_win'));
  assert.strictEqual(p.data.gold - g0, r1.reward);
  const r2 = p.recordMatch({ kind: 'ai', result: 'win', counters: { myTurns: 6 } });
  assert(!r2.breakdown.some((b) => b.label.includes('初勝利')));
  assert(r2.breakdown.some((b) => b.label === '2連勝ボーナス' && b.gold === 10));
  const r3 = p.recordMatch({ kind: 'ai', result: 'win', counters: { myTurns: 6 } });
  assert(r3.achievements.some((a) => a.id === 'streak3'));
  p.recordMatch({ kind: 'online', result: 'draw', counters: { myTurns: 6 } });
  assert.deepStrictEqual(p.data.stats.online, { w: 0, l: 0, d: 1 });
  assert.strictEqual(p.data.stats.streak, 3);
  p.recordMatch({ kind: 'ai', result: 'loss', counters: { myTurns: 6 } });
  assert.strictEqual(p.data.stats.streak, 0);
  assert.strictEqual(p.data.stats.bestStreak, 3);
  assert.strictEqual(p.data.history.length, 5);
});

test('デイリー・クエスト: 日替わり3つ・進捗・受け取り', () => {
  const p = fresh();
  p.now = () => new Date(2026, 0, 5, 10);
  const d = p.getDaily();
  assert.strictEqual(d.date, '2026-01-05');
  assert.strictEqual(d.quests.length, 3);
  assert.strictEqual(new Set(d.quests.map((q) => q.id)).size, 3);
  // すべてのクエストを確実に進める試合
  const big = { spells: 30, creatureSpells: 30, lands: 30, damage: 30, creatureDamage: 30, myTurns: 10, colors: ['W', 'U', 'B', 'R', 'G'] };
  for (let i = 0; i < 3; i++) p.recordMatch({ kind: 'ai', result: 'win', counters: big });
  for (const q of p.getDaily().quests) assert.strictEqual(q.progress, q.goal, q.id);
  const q = d.quests[0];
  const g = p.data.gold;
  const r = p.claimQuest(q.id);
  assert(r.ok);
  assert.strictEqual(p.data.gold, g + q.reward);
  assert(!p.claimQuest(q.id).ok);
  p.now = () => new Date(2026, 0, 6, 10);
  const d2 = p.getDaily();
  assert.strictEqual(d2.date, '2026-01-06');
  assert(d2.quests.every((x) => x.progress === 0 && !x.claimed));
  assert.strictEqual(d2.firstWinDone, false);
});

test('デイリー・クエスト: 未達成は受け取れない／報酬なしの試合は進まない', () => {
  const p = fresh();
  const q = p.getDaily().quests[0];
  assert(!p.claimQuest(q.id).ok);
  p.recordMatch({ kind: 'ai', result: 'loss', conceded: true, counters: { myTurns: 0 } });
  assert(p.getDaily().quests.every((x) => x.progress === 0));
});

test('クエスト候補はすべて日付から決まり、色つき勝利は1日1つ', () => {
  for (let i = 1; i <= 60; i++) {
    const date = `2026-03-${String((i % 28) + 1).padStart(2, '0')}`;
    const a = M.questsFor(date);
    assert.deepStrictEqual(a, M.questsFor(date));
    assert.strictEqual(a.filter((q) => q.id.startsWith('win_color_')).length, 1);
  }
});

test('旧プロフィールの移行（戦績・スターターの神話レアを1回だけ配布）', () => {
  const f = path.join(tmp, 'old.json');
  const p0 = fresh();
  const mythics = Object.values(store.defs).filter((d) => d.set === 'AD1' && d.rarity === 'mythic');
  assert(mythics.length > 0);
  for (const d of mythics) assert.strictEqual(p0.data.collection[d.id], 1, '新規プロフィールに神話レアが配布される');
  const old = JSON.parse(JSON.stringify(p0.data));
  old.stats = { wins: 2, losses: 3 };
  delete old.history; delete old.achievements; delete old.starterMythics; delete old.daily;
  for (const d of mythics) delete old.collection[d.id];
  fs.writeFileSync(f, JSON.stringify(old));
  const p1 = new Profile(f, store);
  assert.deepStrictEqual(p1.data.stats.online, { w: 2, l: 3, d: 0 });
  assert.deepStrictEqual(p1.data.stats.ai, { w: 0, l: 0, d: 0 });
  assert(Array.isArray(p1.data.history));
  for (const d of mythics) assert.strictEqual(p1.data.collection[d.id], 1);
  const p2 = new Profile(f, store);
  for (const d of mythics) assert.strictEqual(p2.data.collection[d.id], 1, '2回目は配布しない');
  assert.strictEqual(p2.data.decks.length, old.decks.length, 'スターターデッキは増えない');
});

test('コレクション率と実績の一覧', () => {
  const p = fresh();
  const cs = p.collectionSummary();
  assert(cs.length >= 3);
  for (const c of cs) assert(c.owned <= c.total && c.pct >= 0 && c.pct <= 100);
  const ad1 = cs.find((c) => c.code === 'AD1');
  assert.strictEqual(ad1.pct, 100, 'スターターは全種類そろう');
  assert(!p.achievementList().some((a) => a.id === 'col100_AD1'), '配布セットは収集実績なし');
  assert(p.achievementList().some((a) => a.id === 'col100_AD2'));
});

test('集計フック: AI同士の対戦でカウンターが正しく増え、勝敗は変わらない', () => {
  const defs = store.defs;
  const list = Object.values(defs).filter((x) => x.set);
  for (let seed = 1; seed <= 6; seed++) {
    const mk = () => new Game({ defs, players: [{ name: 'A', deck: buildAIDeck(list, seed) }, { name: 'B', deck: buildAIDeck(list, seed + 99) }], seed });
    const play = (g, tr) => {
      for (let i = 0; i < 20000 && g.winner === null; i++) {
        let moved = false;
        for (const p of [0, 1]) { const a = chooseAction(g, p); if (a) { g.act(p, a); if (tr) tr.observe(g.view(0)); moved = true; break; } }
        if (!moved) break;
      }
      return g;
    };
    const tr = new MatchTracker(0);
    const g1 = mk(); tr.attach(g1);
    play(g1, tr);
    const g2 = play(mk());
    assert.strictEqual(g1.winner, g2.winner, 'フックで勝敗が変わってはいけない');
    assert.strictEqual(g1.turn, g2.turn);
    const c = tr.counters();
    assert(c.lands > 0 && c.spells > 0 && c.myTurns > 0, JSON.stringify(c));
    assert(c.creatureDamage <= c.damage && c.maxTurnDamage <= c.damage);
    if (g1.winner === 0) assert(c.damage >= 1);
    // view 差分による集計（ゲスト用）もおおむね同じ値になる
    const tv = new MatchTracker(0);
    const g3 = mk();
    let prev = null;
    for (let i = 0; i < 20000 && g3.winner === null; i++) {
      let moved = false;
      for (const p of [0, 1]) { const a = chooseAction(g3, p); if (a) { g3.act(p, a); tv.observe(g3.view(0)); moved = true; break; } }
      if (!moved) break;
      prev = g3;
    }
    assert(prev);
    assert.strictEqual(tv.counters().lands, c.lands, 'ゲスト集計の土地数');
    assert.strictEqual(tv.counters().spells, c.spells, 'ゲスト集計の呪文数');
    assert(Math.abs(tv.counters().creatureDamage - c.creatureDamage) <= 2, 'ゲスト集計のクリーチャー・ダメージ');
  }
});

test('セッション: 開始直後の投了は報酬0、結果に「もう一度」の情報と理由が入る', () => {
  const p = fresh();
  const msgs = [];
  const s = new Session({ store, profile: p, broadcast: (m) => msgs.push(m) });
  const g0 = p.data.gold;
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id });
  s.handle({ t: 'action', action: { type: 'concede' } });
  const end = msgs.find((m) => m.t === 'matchEnd');
  assert(end, 'matchEnd が送られる');
  assert.strictEqual(end.result, 'loss');
  assert.strictEqual(end.reward, 0);
  assert(end.invalidReason);
  assert.deepStrictEqual(end.again, { t: 'startAI', deckId: p.data.decks[0].id, level: 'normal' });
  assert(/投了/.test(end.reason));
  assert.strictEqual(p.data.gold, g0);
  assert.strictEqual(s.status().ended, true);
  // 再接続した画面にも結果が届く
  const resent = [];
  s.onUiConnect((m) => resent.push(m));
  assert(resent.some((m) => m.t === 'matchEnd'));
  // もう一度
  s.handle(end.again);
  assert.strictEqual(s.mode, 'match');
  assert.strictEqual(s.status().ended, false);
  s.leave();
  assert.strictEqual(s.mode, 'idle');
  assert.strictEqual(p.data.history.length, 2);
});

test('ログ差分（末尾60行の窓）から新しい行だけを取り出す', () => {
  assert.deepStrictEqual(newLogLines(['a', 'b'], ['a', 'b', 'c']), ['c']);
  assert.deepStrictEqual(newLogLines(['a', 'b', 'c'], ['b', 'c', 'd', 'e']), ['d', 'e']);
  assert.deepStrictEqual(newLogLines([], ['x']), ['x']);
  assert.deepStrictEqual(newLogLines(['a'], ['a']), []);
});

console.log(results.join('\n'));
fs.rmSync(tmp, { recursive: true, force: true });
