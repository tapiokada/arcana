// ブロック指定の決定（decision）に入る「ブロックできる攻撃クリーチャー」の一覧のテスト
const assert = require('assert');
const { normalizeDef } = require('../engine/cards');
const { Game } = require('../engine/game');
const defs = {};
for (const f of ['starter', 'ruins', 'original']) for (const c of require(`../sets/${f}/set.json`).cards) defs[c.id] = normalizeDef(c);
const byName = (n) => Object.values(defs).find((d) => d.name === n).id;
const results = [];
function test(name, fn) {
  try { fn(); results.push(`  ✓ ${name}`); } catch (e) { results.push(`  ✗ ${name}: ${e.message}`); process.exitCode = 1; }
}

// p0 が攻撃し、p1 がブロックを選ぶ場面を作る
function blockScene(attackers, blockers) {
  const filler = Array(40).fill(byName('平地'));
  const g = new Game({ defs, players: [{ name: 'A', deck: filler }, { name: 'B', deck: filler }], seed: 1 });
  g.decision = null; g.mulliganQueue = []; g.turn = 3; g.active = 0; g.step = 'beginCombat'; g.priority = 0; g.events = [];
  const put = (name, owner) => { const c = g.newCard({ defId: byName(name), owner, zone: 'battlefield' }); g.battlefield.push(c.id); c.sick = false; return c.id; };
  const a = attackers.map((n) => put(n, 0));
  const b = blockers.map((n) => put(n, 1));
  g.act(0, { type: 'pass' }); g.act(1, { type: 'pass' });
  assert.strictEqual(g.decision.kind, 'attackers');
  assert.ok(g.act(0, { type: 'declareAttackers', attackers: a }).ok);
  let guard = 0;
  while (!(g.decision && g.decision.kind === 'blockers') && g.priority !== null && guard++ < 10) g.act(g.priority, { type: 'pass' });
  assert.strictEqual(g.decision && g.decision.kind, 'blockers');
  return { g, a, b };
}

test('飛行: 地上のクリーチャーは飛行をブロックできない（理由つき）、到達・飛行は可', () => {
  const { g, a, b } = blockScene(['暁の天馬', '樫の森の熊'], ['樫の森の熊', '大樹の番人', '霧の斥候']);
  const d = g.view(1).decision;
  const [flyer, bear] = a;
  const [gBear, reach, fly] = b;
  assert.deepStrictEqual(d.legal[gBear], [bear], '熊は地上の攻撃クリーチャーだけ');
  assert.ok(/飛行/.test(d.illegal[gBear][flyer]), '理由に「飛行」');
  assert.deepStrictEqual(d.legal[reach].sort(), [flyer, bear].sort());
  assert.deepStrictEqual(d.legal[fly].sort(), [flyer, bear].sort());
  // view の legal と validateBlocks が一致する
  for (const bl of d.blockers) for (const at of d.attackers) {
    assert.strictEqual(!g.validateBlocks(1, [{ blocker: bl, attacker: at }]), d.legal[bl].includes(at), `${g.name(bl)}→${g.name(at)}`);
  }
  // 相手側には何も見えない
  assert.strictEqual(g.view(0).decision.kind, 'waiting');
  assert.strictEqual(g.view(0).decision.legal, undefined);
});

test('威迫: minBlockers=2、1体だけのブロックは拒否・2体なら通る', () => {
  const { g, a, b } = blockScene(['火口の番犬'], ['樫の森の熊', '樫の森の熊']);
  const d = g.view(1).decision;
  assert.strictEqual(d.minBlockers[a[0]], 2);
  assert.ok(d.legal[b[0]].includes(a[0]));
  assert.ok(g.validateBlocks(1, [{ blocker: b[0], attacker: a[0] }]), '1体は不可');
  assert.strictEqual(g.validateBlocks(1, b.map((x) => ({ blocker: x, attacker: a[0] }))), null);
});

test('ブロックできないクリーチャーは blockers に含まれない', () => {
  const { g } = blockScene(['樫の森の熊'], ['樫の森の熊']);
  const d = g.view(1).decision;
  assert.strictEqual(d.blockers.length, 1);
  assert.deepStrictEqual(Object.keys(d.legal), d.blockers);
});

console.log(results.join('\n'));
