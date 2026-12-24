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

const campaign = require('../app/lib/campaign');

test('ショップ: 不正な枚数・カードIDは拒否し、ゴールドも所持数も変わらない', () => {
  const p = fresh();
  const rare = Object.values(store.defs).find((d) => d.set === 'AD2' && d.rarity === 'rare');
  const basic = Object.values(store.defs).find((d) => d.isLand && d.supertypes.includes('Basic'));
  p.data.collection[rare.id] = 2;
  const snap = () => JSON.stringify([p.data.gold, p.data.collection]);
  const s0 = snap();
  for (const c of [-2, 0, 1.5, NaN, Infinity, '2', null, 100, 1e9, true]) {
    assert.strictEqual(p.buy(rare.id, c).ok, false, `buy count=${String(c)}`);
    assert.strictEqual(p.sell(rare.id, c).ok, false, `sell count=${String(c)}`);
  }
  assert.strictEqual(p.sell(rare.id, 3).ok, false, '所持数を超える売却');
  for (const id of ['NOPE', '__proto__', 'constructor', 'toString', 123, null, basic.id]) {
    assert.strictEqual(p.buy(id, 1).ok, false, `buy id=${id}`);
    assert.strictEqual(p.sell(id, 1).ok, false, `sell id=${id}`);
  }
  for (const code of ['NOPE', '__proto__', 1, null, undefined]) assert.strictEqual(p.buyPack(code).ok, false, `pack ${code}`);
  assert.strictEqual(snap(), s0);
  // 正しい指定は通る
  p.data.gold = 1000;
  assert.strictEqual(p.buy(rare.id, 2).ok, true);
  assert.strictEqual(p.data.collection[rare.id], 4);
  assert.strictEqual(p.data.gold, 1000 - 2 * 200);
  assert.strictEqual(p.sell(rare.id, 4).ok, true);
  assert.strictEqual(p.data.collection[rare.id], 0);
});

test('デッキ保存・プロフィール更新: 不正な値を受け付けない', () => {
  const p = fresh();
  const id = Object.keys(store.defs)[0];
  const r = p.saveDeck({ name: 'x'.repeat(500), cards: { [id]: 2.7, NOPE: 4, __proto__: 3, [Object.keys(store.defs)[1]]: '4', [Object.keys(store.defs)[2]]: -1 } });
  assert(r.ok);
  assert.strictEqual(r.deck.name.length, 40);
  assert.deepStrictEqual(Object.keys(r.deck.cards), []);
  assert.strictEqual(p.saveDeck(null).ok, false);
  assert.strictEqual(p.saveDeck([1]).ok, false);
  const name = p.data.name;
  p.update({ name: '   ' });
  assert.strictEqual(p.data.name, name);
  p.update({ name: 'あ'.repeat(100), settings: { serverUrl: 'javascript:alert(1)', stopAll: 'yes', __proto__: { x: 1 } } });
  assert.strictEqual(p.data.name.length, 24);
  assert.strictEqual(p.data.settings.serverUrl, 'ws://localhost:7700');
  assert.strictEqual(p.data.settings.stopAll, false);
  p.update({ settings: { serverUrl: 'wss://example.com:7700', stopAll: true } });
  assert.strictEqual(p.data.settings.serverUrl, 'wss://example.com:7700');
  assert.strictEqual(p.data.settings.stopAll, true);
  p.update(null);
});

test('デイリー: 同じクエストは2回受け取れない', () => {
  const p = fresh();
  const q = p.getDaily().quests[0];
  q.progress = q.goal;
  const g = p.data.gold;
  assert(p.claimQuest(q.id).ok);
  assert.strictEqual(p.claimQuest(q.id).ok, false);
  assert.strictEqual(p.claimQuest({}).ok, false);
  assert.strictEqual(p.data.gold, g + q.reward);
});

test('キャンペーン: 全種類所持のセットのパック報酬は収集率の低いセットに差し替え、実績も結果に届く', () => {
  const p = fresh();
  // 最初から配布されるセットは収集済み
  for (const c of p.collectionSummary().filter((x) => x.free)) assert.strictEqual(c.pct, 100, c.code);
  for (const st of campaign.STAGES.filter((x) => x.reward.pack)) {
    const r = campaign.effectiveReward(st, p);
    const c = p.collectionSummary().find((x) => x.code === r.pack);
    assert(c && c.pct < 100, `${st.id} のパックは未収集のセット`);
  }
  const list = campaign.campaignList(p, store);
  assert(list.stages.filter((x) => /パック/.test(x.reward)).every((x) => /AD2/.test(x.reward)), '一覧にも差し替え後のセットが出る');
  // AD2 を1枚を除いて全部所持 → c2 クリアのパックでコンプリート実績（1種類足りないなら50%）が解除される
  const ad2 = Object.values(store.defs).filter((d) => d.set === 'AD2' && d.rarity !== 'basic' && d.rarity !== 'token');
  ad2.forEach((d, i) => { if (i % 2 === 0) p.data.collection[d.id] = 1; });
  p.data.campaign.cleared = ['c1'];
  const res = campaign.grantClear(p, store, 'c2');
  assert(res.firstClear);
  assert.strictEqual(res.pack, 'AD2');
  assert.strictEqual(res.cards.length, 8);
  assert(res.achievements.some((a) => a.id === 'col50_AD2'), '収集50%の実績');
  // 全セット収集済みなら、パックの代わりにゴールド
  for (const d of Object.values(store.defs)) p.data.collection[d.id] = Math.max(1, p.data.collection[d.id] || 0);
  const c7 = campaign.STAGES.find((x) => x.id === 'c7');
  const r7 = campaign.effectiveReward(c7, p);
  assert(!r7.pack);
  assert.strictEqual(r7.gold, c7.reward.gold + PACK_PRICE);
});

test('セッション: キャンペーンの対戦記録に相手名とステージ番号、実績を結果へ', () => {
  const p = fresh();
  const ad2 = Object.values(store.defs).filter((d) => d.set === 'AD2' && d.rarity !== 'basic' && d.rarity !== 'token');
  ad2.forEach((d, i) => { if (i % 2 === 0) p.data.collection[d.id] = 1; });
  p.data.campaign.cleared = ['c1'];
  const msgs = [];
  const s = new Session({ store, profile: p, broadcast: (m) => msgs.push(m) });
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, stage: 'c2' });
  s.finishMatch('win', 'テスト', false);
  const end = msgs.find((m) => m.t === 'matchEnd');
  assert(end.campaign && end.campaign.firstClear);
  assert(end.achievements.some((a) => a.id === 'col50_AD2'), '結果の実績一覧にパック報酬の実績');
  assert(end.breakdown.some((b) => b.achievement && /AD2 収集50%/.test(b.label)));
  assert.strictEqual(p.data.history[0].opponent, '森番のエルナ（キャンペーン2）');
  assert.strictEqual(p.data.history[0].stage, 'c2');
  s.leave();
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, level: 'easy' });
  s.handle({ t: 'action', action: { type: 'concede' } });
  assert.strictEqual(p.data.history[0].opponent, 'AI（かんたん）');
  assert.strictEqual(p.data.history[0].level, 'easy');
  s.leave();
});


test('売却: デッキで使用中の枚数を下回る売却は force なしでは拒否し、デッキ名を返す', () => {
  const p = fresh();
  const deck = p.data.decks[0];
  const id = Object.keys(deck.cards).find((k) => !store.defs[k].isLand && deck.cards[k] >= 2);
  const used = deck.cards[id];
  p.data.collection[id] = used + 1;
  const g0 = p.data.gold;
  // 余りの1枚は確認なしで売れる
  const r1 = p.sell(id, 1);
  assert(r1.ok && !r1.warning);
  // 使用中の枚数を下回る売却は拒否（所持数・ゴールドは変わらない）
  const r2 = p.sell(id, 1);
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.needConfirm, true);
  assert(r2.error.includes(deck.name), r2.error);
  assert.deepStrictEqual(r2.decks.map((d) => d.name), [deck.name]);
  assert.strictEqual(p.data.collection[id], used);
  // force なら売れて、デッキが不正になったことを知らせる
  const r3 = p.sell(id, 1, { force: true });
  assert(r3.ok && r3.warning && r3.warning.includes(deck.name));
  assert.strictEqual(p.data.collection[id], used - 1);
  assert(p.data.gold > g0);
  assert(p.deckErrors(deck).length > 0);
  assert.deepStrictEqual(p.deckUsage(id).map((d) => d.n), [used]);
});

test('キャンペーン: 報酬カードに開封前の所持数と次のステージを返し、結果に「次のステージへ」', () => {
  const p = fresh();
  p.data.campaign.cleared = ['c1', 'c2', 'c3', 'c4'];
  const card = campaign.getStage('c5').reward.card;
  p.data.collection[card] = 0;
  const msgs = [];
  const s = new Session({ store, profile: p, broadcast: (m) => msgs.push(m) });
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, stage: 'c5' });
  s.finishMatch('win', 'テスト', false);
  const end = msgs.find((m) => m.t === 'matchEnd');
  assert.deepStrictEqual(end.campaign.cards, [card]);
  assert.strictEqual(end.campaign.before[card], 0);
  assert.strictEqual(end.campaign.nextId, 'c6');
  assert.deepStrictEqual(end.next, { t: 'startAI', deckId: p.data.decks[0].id, stage: 'c6' });
  s.handle(end.next);
  assert.strictEqual(s.campaignStage, 'c6');
  s.leave();
  // パック報酬も開封前の所持数つき
  const p2 = fresh();
  p2.data.campaign.cleared = ['c1'];
  const r = campaign.grantClear(p2, store, 'c2');
  assert.strictEqual(r.cards.length, 8);
  for (const id of r.cards) assert(typeof r.before[id] === 'number');
  // 再クリア（報酬なし）でも次のステージは返す／最終ステージは次なし
  assert.strictEqual(campaign.grantClear(p2, store, 'c2').nextId, 'c3');
  p2.data.campaign.cleared = campaign.STAGES.map((x) => x.id);
  assert.strictEqual(campaign.grantClear(p2, store, 'c8').nextId, null);
});

test('セッション: 対戦中の不正な startAI / online は拒否し、今の試合は続く', () => {
  const p = fresh();
  const msgs = [];
  const s = new Session({ store, profile: p, broadcast: (m) => msgs.push(m) });
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, level: 'easy' });
  const g = s.game;
  const bad = [
    { t: 'startAI', deckId: 'nope' }, { t: 'startAI' }, { t: 'startAI', deckId: p.data.decks[0].id, stage: 'zzz' },
    { t: 'startAI', deckId: p.data.decks[0].id, stage: 'c8' }, { t: 'startAI', deckId: p.data.decks[0].id, level: 'god' },
    { t: 'startAI', deckId: p.data.decks[0].id, stage: { x: 1 } }, { t: 'startAI', deckId: p.data.decks[0].id },
    { t: 'online', mode: 'queue', deckId: p.data.decks[0].id }, { t: 'online', mode: 'zzz', deckId: 5 },
  ];
  for (const m of bad) {
    msgs.length = 0;
    s.handle(m);
    assert.strictEqual(s.game, g, JSON.stringify(m));
    assert.strictEqual(g.winner, null, JSON.stringify(m));
    const err = msgs.find((x) => x.t === 'error');
    assert(err && /[ぁ-んァ-ン一-龥]/.test(err.msg), JSON.stringify(m));
  }
  assert(!msgs.some((x) => x.t === 'matchEnd'));
  assert.strictEqual(p.data.history.length, 0);
  // 決着後は同じ設定で始められる
  s.handle({ t: 'action', action: { type: 'concede' } });
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, level: 'easy' });
  assert.notStrictEqual(s.game, g);
  s.leave();
  // 待機中に不正なステージを指定しても状態は変わらない
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id, stage: 'c8' });
  assert.strictEqual(s.mode, 'idle');
});

test('セッション: 不正なメッセージ・操作は日本語のエラーで、例外を出さない', () => {
  const p = fresh();
  const msgs = [];
  const s = new Session({ store, profile: p, broadcast: (m) => msgs.push(m) });
  s.handle({ t: 'startAI', deckId: p.data.decks[0].id });
  const g = s.game;
  const before = [...g.players[0].stops];
  const jp = /[ぁ-んァ-ン一-龥]/;
  for (const m of [null, 5, [], 'x', {}, { t: 5 }, { t: 'action' }, { t: 'action', action: 5 }, { t: 'action', action: { type: 'setStops', stops: 5 } },
    { t: 'action', action: { type: 'setStops', stops: ['zzz'] } }, { t: 'action', action: { type: 'setStops', stops: [1] } }, { t: 'action', action: { type: 'setStops' } },
    { t: 'action', action: { type: 'cast', card: { a: 1 } } }]) {
    msgs.length = 0;
    s.handle(m);
    const err = msgs.find((x) => x.t === 'error');
    assert(err && jp.test(err.msg) && !/is not|undefined|Cannot/.test(err.msg), `${JSON.stringify(m)} → ${err && err.msg}`);
  }
  assert.deepStrictEqual([...g.players[0].stops], before);
  assert.strictEqual(g.winner, null);
  s.handle({ t: 'action', action: { type: 'setStops', stops: ['my_main1', 'opp_end'] } });
  assert.deepStrictEqual([...g.players[0].stops].sort(), ['my_main1', 'opp_end']);
  s.leave();
});

test('ホスト確認: LAN モードでも自分のIPアドレスと localhost 以外の Host は拒否（DNSリバインディング対策）', () => {
  const hc = require('../app/lib/hostcheck');
  const addrs = new Set(['192.168.1.20', 'fe80::1', '127.0.0.1', '::1']);
  const req = (host, origin) => ({ headers: { host, ...(origin !== undefined ? { origin } : {}) } });
  const lan = { lan: true, addrs };
  for (const h of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.20:3000', '192.168.1.20', '[fe80::1]:3000', undefined]) assert(hc.hostOk(req(h), lan), h);
  for (const h of ['evil.example:3000', 'evil.example', '192.168.1.21:3000', '192.168.1.20.nip.io:3000', 'a@192.168.1.20', '192.168.1.20:3000/x', '[fe80::2]:3000', '']) {
    if (h === '') continue;
    assert(!hc.hostOk(req(h), lan), h);
  }
  // 通常モードではLANのIPも拒否
  assert(!hc.hostOk(req('192.168.1.20:3000'), { lan: false, addrs }));
  assert(hc.hostOk(req('localhost:3000'), { lan: false, addrs }));
  // Origin は Host と同じでなければならない
  assert(hc.originOk(req('192.168.1.20:3000', 'http://192.168.1.20:3000'), lan));
  assert(!hc.originOk(req('192.168.1.20:3000', 'http://evil.example:3000'), lan));
  assert(!hc.originOk(req('192.168.1.20:3000', 'http://192.168.1.20:3001'), lan));
  assert(!hc.originOk(req('192.168.1.20:3000', 'https://192.168.1.20:3000'), lan));
  assert(!hc.originOk(req('192.168.1.20:3000', 'null'), lan));
  assert(!hc.originOk(req('192.168.1.20:3000', 'http://192.168.1.20:3000'), { lan: false }));
  assert(hc.originOk(req('localhost:3000', 'http://127.0.0.1:3000'), lan));
  assert(hc.originOk(req('localhost:3000'), lan));
  // 実際のインターフェースのアドレスは呼び出し時に取得
  assert(hc.ownAddresses().has('127.0.0.1'));
});

test('売却の確認: 最後の1枚・余りでないレア・100G以上は確認が必要、余りのコモンは不要', () => {
  const p = fresh();
  const defs = Object.values(store.defs);
  const common = defs.find((d) => d.rarity === 'common' && d.set === 'AD2');
  const mythic = defs.find((d) => d.rarity === 'mythic');
  const rare = defs.find((d) => d.rarity === 'rare' && d.set === 'AD2');
  p.data.collection[common.id] = 6;
  assert.deepStrictEqual(p.sellRisk(common), []);
  assert(p.sell(common.id, 1, { requireConfirm: true }).ok, '余りのコモンは確認なしで売れる');
  p.data.collection[common.id] = 1;
  assert.deepStrictEqual(p.sellRisk(common), ['last']);
  p.data.collection[rare.id] = 3;
  assert(p.sellRisk(rare).includes('rare'));
  p.data.collection[mythic.id] = 6;
  assert(p.sellRisk(mythic).includes('price'), '神話レアの余りは120Gなので確認');
  p.data.collection[mythic.id] = 1;
  const g0 = p.data.gold;
  const r = p.sell(mythic.id, 1, { requireConfirm: true });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.needConfirm, true);
  assert.strictEqual(r.price, p.sellPrice(mythic));
  assert.deepStrictEqual(r.reasons.sort(), ['last', 'rare']);
  assert.strictEqual(p.data.gold, g0);
  assert.strictEqual(p.data.collection[mythic.id], 1);
  const ok = p.sell(mythic.id, 1, { requireConfirm: true, confirmed: true });
  assert(ok.ok);
  assert.strictEqual(p.data.collection[mythic.id], 0);
});

test('売却の取り消し: 売った額ちょうどで戻り、1回限り・最後の売却だけ・10秒以内', () => {
  const p = fresh();
  const defs = Object.values(store.defs);
  const mythic = defs.find((d) => d.rarity === 'mythic');
  const common = defs.find((d) => d.rarity === 'common' && d.set === 'AD2');
  p.data.collection[mythic.id] = 6;
  p.data.collection[common.id] = 6;
  p.data.gold = 1000;
  let t = 1e12;
  p.now = () => new Date(t);
  const r = p.sell(mythic.id);
  assert(r.ok && r.undoToken);
  assert.strictEqual(p.data.gold, 1000 + r.earned);
  const u = p.undoSell(r.undoToken);
  assert(u.ok, u.error);
  assert.strictEqual(p.data.gold, 1000, '取り消すと所持金は売る前と同じ（得をしない）');
  assert.strictEqual(p.data.collection[mythic.id], 6);
  assert.strictEqual(p.undoSell(r.undoToken).ok, false, '同じ売却は2回取り消せない');
  // 売る → 取り消し → 売る… を繰り返しても所持金は増えない
  for (let i = 0; i < 20; i++) { const x = p.sell(mythic.id); assert(p.undoSell(x.undoToken).ok); }
  assert.strictEqual(p.data.gold, 1000);
  // 取り消せるのは直前の売却だけ
  const a = p.sell(mythic.id);
  const b = p.sell(common.id);
  assert.strictEqual(p.undoSell(a.undoToken).ok, false, '前の売却の札は無効');
  assert(p.undoSell(b.undoToken).ok);
  // 時間切れ
  const c = p.sell(common.id);
  t += 10001;
  assert.strictEqual(p.undoSell(c.undoToken).ok, false);
  // 不正な札
  const d = p.sell(common.id);
  for (const bad of [undefined, null, 1, '', 'x'.repeat(24), { token: d.undoToken }]) assert.strictEqual(p.undoSell(bad).ok, false);
  // ゴールドが足りないときは取り消さない（マイナスにしない）
  const e = p.sell(mythic.id);
  p.data.gold = e.earned - 1;
  const have = p.data.collection[mythic.id];
  assert.strictEqual(p.undoSell(e.undoToken).ok, false);
  assert.strictEqual(p.data.gold, e.earned - 1);
  assert.strictEqual(p.data.collection[mythic.id], have);
});

console.log(results.join('\n'));

// ---- HTTP API: 入力検証と同一オリジン確認 ----
(async () => {
  const { spawn } = require('child_process');
  const port = 13890 + Math.floor(Math.random() * 50);
  const proc = spawn('node', [path.join(ROOT, 'app/main.js'), '--port', String(port), '--no-open', '--data', path.join(tmp, 'srv')]);
  const base = `http://127.0.0.1:${port}`;
  const out = [];
  const t = async (name, fn) => { try { await fn(); out.push(`  ✓ ${name}`); } catch (e) { out.push(`  ✗ ${name}: ${e.stack}`); process.exitCode = 1; } };
  const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/profile'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const prof = async () => (await (await fetch(base + '/api/profile')).json()).profile;
    const cards = (await (await fetch(base + '/api/cards')).json()).cards;
    const rare = cards.find((c) => c.set === 'AD2' && c.rarity === 'rare');
    const owned = cards.find((c) => c.owned > 0 && !c.basic);
    await t('API: 負の枚数・小数・文字列での購入／売却は 400 で、所持金・所持数は変わらない', async () => {
      const p0 = await prof();
      for (const count of [-2, -3, 0, 1.5, '1', 'abc', null, 1000]) {
        assert.strictEqual((await post('/api/shop/buy', { id: rare.id, count })).status, 400, `buy ${count}`);
        const sr = await post('/api/shop/sell', { id: owned.id, count });
        assert(sr.status === 400 || (await sr.json()).ok === false, `sell ${count}`);
      }
      const r = await (await post('/api/shop/sell', { id: owned.id, count: owned.owned + 1 })).json();
      assert.strictEqual(r.ok, false);
      for (const id of [123, '', null]) assert.strictEqual((await post('/api/shop/buy', { id })).status, 400);
      assert.strictEqual((await (await post('/api/shop/buy', { id: 'NOPE' })).json()).ok, false);
      assert.strictEqual((await post('/api/shop/pack', { set: { a: 1 } })).status, 400);
      assert.strictEqual((await post('/api/shop/buy', 'not json')).status, 400);
      assert.strictEqual((await post('/api/shop/buy', '[1,2]')).status, 400);
      const p1 = await prof();
      assert.strictEqual(p1.gold, p0.gold);
      assert.deepStrictEqual(p1.collection, p0.collection);
      // 正しい購入は通る
      const ok = await (await post('/api/shop/buy', { id: rare.id, count: 1 })).json();
      assert(ok.ok);
      assert.strictEqual(ok.gold, p0.gold - rare.price);
    });
    await t('API: 他のオリジンからの書き換えは 403、Origin なし・同一オリジンは許可', async () => {
      const g0 = (await prof()).gold;
      for (const origin of ['http://evil.example', `http://localhost:${port + 1}`, 'null', 'https://127.0.0.1.evil.example']) {
        assert.strictEqual((await post('/api/shop/pack', { set: 'AD2' }, { origin })).status, 403, origin);
        assert.strictEqual((await post('/api/profile', { name: 'pwn' }, { origin })).status, 403, origin);
        assert.strictEqual((await fetch(base + '/api/decks/x', { method: 'DELETE', headers: { origin } })).status, 403);
      }
      assert.strictEqual((await prof()).gold, g0);
      assert.notStrictEqual((await prof()).name, 'pwn');
      assert.strictEqual((await post('/api/profile', { name: 'テスト' }, { origin: `http://localhost:${port}` })).status, 200);
      assert.strictEqual((await post('/api/profile', { name: 'テスト2' }, { origin: base })).status, 200);
      assert.strictEqual((await post('/api/profile', { name: 'テスト3' })).status, 200);
      // DNSリバインディング（Host が別名）は GET でも拒否
      const http = require('http');
      const st = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/api/profile', headers: { host: `evil.example:${port}` } }, (r) => { r.resume(); resolve(r.statusCode); }));
      assert.strictEqual(st, 403);
    });
    await t('WebSocket: 他のオリジンからの接続は拒否', async () => {
      const WebSocket = require('ws');
      const tryWs = (origin) => new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ui`, origin ? { origin } : {});
        ws.on('open', () => { ws.close(); resolve('open'); });
        ws.on('error', () => resolve('error'));
        ws.on('unexpected-response', () => resolve('rejected'));
      });
      assert.notStrictEqual(await tryWs('http://evil.example'), 'open');
      assert.strictEqual(await tryWs(`http://localhost:${port}`), 'open');
      assert.strictEqual(await tryWs(null), 'open');
    });
    await t('API: デッキで使用中のカードの売却は確認（force）が必要', async () => {
      const p = await prof();
      const deck = p.decks[0];
      const id = Object.keys(deck.cards).find((k) => cards.find((c) => c.id === k && !c.basic) && p.collection[k] === deck.cards[k]);
      assert(id, '使用中のカード');
      const r = await (await post('/api/shop/sell', { id })).json();
      assert.strictEqual(r.ok, false);
      assert(r.needConfirm && r.error.includes(deck.name));
      assert.strictEqual((await prof()).collection[id], p.collection[id]);
      assert.strictEqual((await post('/api/shop/sell', { id, force: 'yes' })).status, 400);
      const r2 = await (await post('/api/shop/sell', { id, force: true, confirmed: true })).json();
      assert(r2.ok && r2.warning);
      assert.strictEqual((await prof()).collection[id], p.collection[id] - 1);
    });
    await t('API: --lan でも他の Host（DNSリバインディング）は 403、自分のIPアドレスは許可', async () => {
      const os = require('os');
      const http = require('http');
      const lport = port + 100;
      const lan = spawn('node', [path.join(ROOT, 'app/main.js'), '--port', String(lport), '--no-open', '--lan', '--data', path.join(tmp, 'srv-lan')]);
      const req = (host, method = 'GET', origin) => new Promise((resolve) => {
        const r = http.request({ host: '127.0.0.1', port: lport, path: '/api/profile', method, headers: { host, 'content-type': 'application/json', ...(origin ? { origin } : {}) } }, (res) => { res.resume(); resolve(res.statusCode); });
        r.on('error', () => resolve(0));
        r.end(method === 'POST' ? '{}' : undefined);
      });
      try {
        for (let i = 0; i < 50; i++) { if (await req(`127.0.0.1:${lport}`) === 200) break; await new Promise((r) => setTimeout(r, 100)); }
        const ip = (Object.values(os.networkInterfaces()).flat().find((x) => x && x.family === 'IPv4' && !x.internal) || { address: '127.0.0.1' }).address;
        assert.strictEqual(await req(`evil.example:${lport}`), 403);
        assert.strictEqual(await req(`evil.example:${lport}`, 'POST', `http://evil.example:${lport}`), 403);
        assert.strictEqual(await req(`10.255.255.254:${lport}`), 403);
        assert.strictEqual(await req(`${ip}:${lport}`), 200);
        assert.strictEqual(await req(`${ip}:${lport}`, 'POST', `http://${ip}:${lport}`), 200);
        assert.strictEqual(await req(`${ip}:${lport}`, 'POST', `http://evil.example:${lport}`), 403);
        assert.strictEqual(await req(`localhost:${lport}`, 'POST', `http://localhost:${lport}`), 200);
      } finally { lan.kill(); }
    });
    await t('API: 高額カードの売却は confirmed が必要で、取り消すと元に戻る', async () => {
      const mythic = cards.find((c) => c.rarity === 'mythic');
      const b = await (await post('/api/shop/buy', { id: mythic.id, count: 1 })).json();
      assert(b.ok, b.error);
      const g0 = (await prof()).gold;
      const n0 = (await prof()).collection[mythic.id];
      const r1 = await (await post('/api/shop/sell', { id: mythic.id })).json();
      assert.strictEqual(r1.ok, false);
      assert.strictEqual(r1.needConfirm, true);
      assert.strictEqual((await post('/api/shop/sell', { id: mythic.id, confirmed: 'yes' })).status, 400);
      assert.strictEqual((await prof()).gold, g0);
      const r2 = await (await post('/api/shop/sell', { id: mythic.id, confirmed: true, force: true })).json();
      assert(r2.ok, r2.error);
      assert.strictEqual(r2.earned, r1.price);
      assert.strictEqual((await post('/api/shop/undoSell', { token: 5 })).status, 400);
      const u = await (await post('/api/shop/undoSell', { token: r2.undoToken })).json();
      assert(u.ok, u.error);
      const p2 = await prof();
      assert.strictEqual(p2.gold, g0);
      assert.strictEqual(p2.collection[mythic.id], n0);
      assert.strictEqual((await (await post('/api/shop/undoSell', { token: r2.undoToken })).json()).ok, false);
      assert.strictEqual((await post('/api/shop/undoSell', { token: r2.undoToken }, { origin: 'http://evil.example' })).status, 403);
    });
    await t('API: インポートの形式不正は 400', async () => {
      assert.strictEqual((await post('/api/import', { setJson: 5 })).status, 400);
      assert.strictEqual((await post('/api/import', { setJson: {}, files: { a: 1 } })).status, 400);
    });
  } finally {
    proc.kill();
    console.log(out.join('\n'));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
