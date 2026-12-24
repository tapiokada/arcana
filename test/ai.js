// AIの難易度・AIデッキ・キャンペーンのテスト
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { normalizeDef } = require('../engine/cards');
const { Game } = require('../engine/game');
const { chooseAction, AI_STOPS, LEVELS, cloneGame } = require('../engine/ai');
const { buildAIDeckInfo, validateDeck } = require('../app/lib/decks');
const { STAGES, stageDeck } = require('../app/lib/campaign');
const defs = {};
for (const dir of fs.readdirSync(path.join(__dirname, '../sets'))) {
  const set = JSON.parse(fs.readFileSync(path.join(__dirname, '../sets', dir, 'set.json'), 'utf8'));
  for (const c of set.cards) defs[c.id] = normalizeDef(c, set.set.code);
}
const DL = Object.values(defs);
const spells = (list) => list.filter((id) => !defs[id].isLand && !defs[id].types.includes('Creature')).length;
const creatures = (list) => list.filter((id) => defs[id].types.includes('Creature')).length;
let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); } catch (e) { fails++; console.log('  ✗ ' + name + '\n' + e.message); }
}

test('AIデッキ: 各難易度で60枚・クリーチャーと呪文を両方含む', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (let s = 0; s < 20; s++) {
      const d = buildAIDeckInfo(DL, s * 31 + 1, { level });
      assert.strictEqual(d.list.length, 60, `${level} ${d.name}: ${d.list.length}枚`);
      assert.ok(spells(d.list) >= 8, `${level} ${d.name}: 呪文 ${spells(d.list)}枚`);
      assert.ok(creatures(d.list) >= 18, `${level} ${d.name}: クリーチャー ${creatures(d.list)}枚`);
      assert.deepStrictEqual(validateDeck({ cards: d.cards }, defs, null), [], d.name);
      if (level === 'easy') assert.ok(d.list.every((id) => defs[id].set === 'AD1'), 'かんたんはスターターのカードだけ');
    }
  }
  const gen = buildAIDeckInfo(DL, 5, { generate: true });
  assert.ok(spells(gen.list) >= 8, '自動生成デッキにも呪文');
});

test('キャンペーン: 全ステージのデッキが正しく組める', () => {
  for (const st of STAGES) {
    const d = stageDeck(st, DL, 1);
    assert.strictEqual(d.list.length, 60, `${st.name}: ${d.list.length}枚`);
    assert.ok(spells(d.list) >= 8, `${st.name}: 呪文が少ない`);
    assert.deepStrictEqual(validateDeck({ cards: d.cards }, defs, null), [], st.name);
    assert.ok(LEVELS[st.level], st.name);
  }
});

function play(levels, seed) {
  const decks = levels.map((lv, i) => buildAIDeckInfo(DL, seed * 7 + i, { level: lv }).list);
  const g = new Game({ defs, players: levels.map((lv, i) => ({ name: lv + i, deck: decks[i], stops: AI_STOPS })), seed });
  let steps = 0;
  while (g.winner === null && steps < 20000) {
    let acted = false;
    for (const p of [0, 1]) {
      const a = chooseAction(g, p, levels[p]);
      if (!a) continue;
      const r = g.act(p, a);
      if (!r.ok) throw new Error(`${levels[p]} の不正な行動 ${JSON.stringify(a)}: ${r.error}`);
      acted = true; steps++;
    }
    if (!acted) throw new Error('進行が止まりました: ' + g.step);
    if (g.turn > 80) g.act(0, { type: 'concede' });
  }
  JSON.stringify(g.view(0));
  return g;
}

test('各難易度のAIが最後まで不正な行動なしで対戦できる', () => {
  for (const [lv, n] of [[['easy', 'easy'], 6], [['normal', 'easy'], 6], [['hard', 'normal'], 4], [['normal', 'hard'], 2]]) {
    for (let i = 0; i < n; i++) play(lv, 100 + i);
  }
});

test('先読み用の盤面複製は元の盤面を変えない', () => {
  const g = play(['normal', 'normal'], 3);
  const before = JSON.stringify(g.view(0));
  const c = cloneGame(g, 1);
  c.act(0, { type: 'concede' });
  assert.strictEqual(JSON.stringify(g.view(0)), before);
});

test('view.warnEndTurn: 土地を置けるのにメインでパスしそうなとき true', () => {
  const g = new Game({ defs, players: [{ name: 'A', deck: buildAIDeckInfo(DL, 1).list }, { name: 'B', deck: buildAIDeckInfo(DL, 2).list }], seed: 9 });
  let guard = 0;
  while (!(g.priority === g.active && g.step === 'main1' && !g.decision) && guard++ < 50) {
    const p = g.decision ? g.decision.player : g.priority;
    g.act(p, chooseAction(g, p, 'normal'));
  }
  const v = g.view(g.active);
  assert.strictEqual(typeof v.warnEndTurn, 'boolean');
  assert.strictEqual(v.warnEndTurn, v.actions.some((a) => a.type === 'playLand' || a.type === 'cast'));
  assert.strictEqual(g.view(1 - g.active).warnEndTurn, false);
});

if (fails) { console.log(`${fails} 件失敗`); process.exit(1); }
