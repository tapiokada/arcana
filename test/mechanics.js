// 第2弾で追加したルール（占術・共鳴・新誘発条件・アーティファクト・トークン）の単体テスト
const assert = require('assert');
const { normalizeDef } = require('../engine/cards');
const { Game } = require('../engine/game');
const set = require('../sets/ruins/set.json');
const org = require('../sets/original/set.json');
const starter = require('../sets/starter/set.json');
const defs = {};
for (const c of [...starter.cards, ...set.cards, ...org.cards]) defs[c.id] = normalizeDef(c);
const byName = (n) => Object.values(defs).find((d) => d.name === n).id;
const results = [];
function test(name, fn) {
  try { fn(); results.push(`  ✓ ${name}`); } catch (e) { results.push(`  ✗ ${name}: ${e.message}`); process.exitCode = 1; }
}

// 盤面を直接組み立てるヘルパー: p0 のメイン1・優先権ありの状態を作る
function setup({ hand = [], bf0 = [], bf1 = [], library0 = [] } = {}) {
  const filler = Array(40).fill(byName('平地'));
  const g = new Game({ defs, players: [{ name: 'A', deck: filler }, { name: 'B', deck: filler }], seed: 1 });
  g.decision = null; g.mulliganQueue = []; g.turn = 3; g.active = 0; g.step = 'main1'; g.priority = 0; g.events = [];
  for (const p of g.players) { for (const id of [...p.hand]) g.moveCard(id, 'library'); }
  const put = (name, owner, zone) => {
    const c = g.newCard({ defId: byName(name), owner, zone });
    if (zone === 'battlefield') { g.battlefield.push(c.id); c.sick = false; } else g.players[owner][zone].push(c.id);
    return c.id;
  };
  const ids = { hand: hand.map((n) => put(n, 0, 'hand')), bf0: bf0.map((n) => put(n, 0, 'battlefield')), bf1: bf1.map((n) => put(n, 1, 'battlefield')) };
  ids.lib = library0.map((n) => put(n, 0, 'library'));
  g.events = [];
  return { g, ids };
}
// スタックが空になる（または選択待ちになる）まで両者パス
function resolve(g) {
  let guard = 0;
  while (g.stack.length && !g.decision && g.priority !== null && guard++ < 20) g.act(g.priority, { type: 'pass' });
}
const lands = (color, n) => Array(n).fill({ W: '平地', U: '島', B: '沼', R: '山', G: '森' }[color]);

test('占術: 選んだカードがライブラリーの一番下へ、残りは上のまま', () => {
  const { g, ids } = setup({ hand: ['遺跡の書記官'], bf0: lands('U', 2), library0: ['山', '森', '島'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.strictEqual(g.decision && g.decision.kind, 'scry');
  const [top1, top2] = g.decision.cards; // 上から2枚 = 島, 森
  assert.deepStrictEqual([g.name(top1), g.name(top2)], ['島', '森']);
  assert.ok(g.act(0, { type: 'scry', bottom: [top1] }).ok);
  const lib = g.players[0].library;
  assert.strictEqual(g.name(lib[lib.length - 1]), '森', '森 が一番上に残る');
  assert.strictEqual(g.name(lib[0]), '島', '島 が一番下へ');
});

test('共鳴: アーティファクトがないと追加効果なし、あると発動', () => {
  for (const withArtifact of [false, true]) {
    const { g, ids } = setup({ hand: ['溶岩の噴出'], bf0: [...lands('R', 2), ...(withArtifact ? ['石の歩哨'] : [])] });
    assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: ['p1'] }).ok);
    resolve(g);
    assert.strictEqual(g.players[1].life, withArtifact ? 17 : 18);
  }
});

test('creature_dies: 他のクリーチャーの死亡で誘発（屍術師）', () => {
  const { g, ids } = setup({ hand: ['砕岩の一撃'], bf0: [...lands('R', 2), '墓守りの屍術師'], bf1: ['樫の森の熊'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: [ids.bf1[0]] }).ok);
  resolve(g); // 呪文解決 → 熊死亡 → 誘発 → 誘発解決
  assert.strictEqual(g.players[1].life, 19);
  assert.strictEqual(g.players[0].life, 21);
});

test('遺物の欠片: 生成され、{2}と生け贄でカードを引ける', () => {
  const { g, ids } = setup({ hand: ['遺物の守り手'], bf0: lands('W', 4) });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  const shard = g.battlefield.find((id) => g.name(id) === '遺物の欠片');
  assert.ok(shard, 'トークンが戦場にある');
  assert.ok(g.hasType(g.cards[shard], 'Artifact') && !g.isCreature(g.cards[shard]));
  const hand = g.players[0].hand.length;
  assert.ok(g.act(0, { type: 'activate', permId: shard, index: 0 }).ok);
  assert.ok(!g.battlefield.includes(shard), '生け贄に捧げられた');
  resolve(g);
  assert.strictEqual(g.players[0].hand.length, hand + 1);
});

test('artifact_etb_you_control: アーティファクトが出るとアウレリアが兵士を生成', () => {
  const { g, ids } = setup({ hand: ['石の歩哨'], bf0: [...lands('W', 2), '遺跡騎士団長アウレリア'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.ok(g.battlefield.some((id) => g.name(id) === '兵士'));
});

test('タップ状態で出る土地', () => {
  const { g, ids } = setup({ hand: ['崩れた神殿'] });
  assert.ok(g.act(0, { type: 'playLand', cardId: ids.hand[0] }).ok);
  resolve(g);
  const land = g.battlefield.find((id) => g.name(id) === '崩れた神殿');
  assert.ok(g.cards[land].tapped);
});

test('終わらない強制ループは引き分けになる', () => {
  // 旧ザルグラード（戦場に戻す対象に制限なし）を2枚使うと永久ループになる
  const loopDef = normalizeDef({ ...set.cards.find((c) => c.name === '屍王ザルグラード'), id: 'LOOP', text: '',
    abilities: [{ type: 'triggered', trigger: 'etb', effects: [{ action: 'return_from_graveyard', target: 'creature_card_in_your_graveyard', to: 'battlefield' }] }] });
  defs.LOOP = loopDef;
  const { g, ids } = setup({ hand: [], bf0: lands('B', 6) });
  const a = g.newCard({ defId: 'LOOP', owner: 0, zone: 'hand' }); g.players[0].hand.push(a.id);
  const b = g.newCard({ defId: 'LOOP', owner: 0, zone: 'graveyard' }); g.players[0].graveyard.push(b.id);
  assert.ok(g.act(0, { type: 'cast', cardId: a.id }).ok);
  resolve(g);
  assert.strictEqual(g.winner, 'draw');
  delete defs.LOOP;
  void ids;
});

const bbur = ['沼', '沼', '島', '山'];
test('伝説のソーサリー: 伝説のクリーチャーがいないと唱えられない', () => {
  const { g, ids } = setup({ hand: ['ジャイアニズム'], bf0: bbur, bf1: ['樫の森の熊'] });
  assert.ok(!g.legalActions(0).some((a) => a.cardId === ids.hand[0]), '唱えられないはず');
  const r = setup({ hand: ['ジャイアニズム'], bf0: [...bbur, '時の賢者オルド'], bf1: ['樫の森の熊'] });
  assert.ok(r.g.legalActions(0).some((a) => a.cardId === r.ids.hand[0]), '伝説のクリーチャーがいれば唱えられる');
});

test('ジャイアニズム: 相手のマナ総量が最大のアーティファクト/クリーチャーを奪う', () => {
  const { g, ids } = setup({ hand: ['ジャイアニズム'], bf0: [...bbur, '時の賢者オルド'], bf1: ['樫の森の熊', '遺跡のゴーレム', '森'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  const golem = ids.bf1[1];
  assert.strictEqual(g.cards[golem].controller, 0, 'マナ総量4のゴーレムを奪う');
  assert.strictEqual(g.cards[ids.bf1[0]].controller, 1, '熊は相手のまま');
  assert.ok(g.cards[golem].sick, '奪ったターンは召喚酔い');
});

test('ジャイアニズム: 最大が同点なら相手が選ぶ', () => {
  const { g, ids } = setup({ hand: ['ジャイアニズム'], bf0: [...bbur, '時の賢者オルド'], bf1: ['樫の森の熊', '暁の天馬'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.strictEqual(g.decision && g.decision.kind, 'choosePermanent');
  assert.strictEqual(g.decision.player, 1);
  assert.deepStrictEqual(g.decision.options.sort(), ids.bf1.slice().sort());
  assert.ok(g.act(1, { type: 'choosePermanent', id: ids.bf1[1] }).ok);
  assert.strictEqual(g.cards[ids.bf1[1]].controller, 0);
});

test('ジャイアニズム: 相手が何も持っていなければ何も起きない', () => {
  const { g, ids } = setup({ hand: ['ジャイアニズム'], bf0: [...bbur, '時の賢者オルド'], bf1: ['森'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.ok(!g.decision || g.decision.kind !== 'choosePermanent', '選択は発生しない');
  assert.ok(g.battlefield.every((id) => g.name(id) !== '森' || g.cards[id].controller === 1), '土地は奪わない');
});

test('ドラえも○: 飛行付与は飛行を持たないクリーチャーだけが対象', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 6), 'ドラえも○', '樫の森の熊', '暁の天馬'] });
  const dora = ids.bf0[6];
  const a = g.legalActions(0).find((x) => x.permId === dora && x.index === 0);
  assert.ok(a.slots[0].options.includes(ids.bf0[7]), '熊は対象にできる');
  assert.ok(!a.slots[0].options.includes(ids.bf0[8]), '飛行持ちの天馬は対象外');
  assert.ok(g.act(0, { type: 'activate', permId: dora, index: 0, targets: [ids.bf0[7]] }).ok);
  resolve(g);
  assert.ok(g.kw(g.cards[ids.bf0[7]], 'flying'));
});

test('ドラえも○: 1/1にする効果のあとに+3/+3すると4/4（基本P/Tの設定が先）', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 6), 'ドラえも○'], bf1: ['溶岩の巨人'] });
  const dora = ids.bf0[6];
  const giant = ids.bf1[0];
  assert.ok(g.act(0, { type: 'activate', permId: dora, index: 1, targets: [giant] }).ok); resolve(g);
  let ch = g.chars(g.cards[giant]);
  assert.deepStrictEqual([ch.power, ch.toughness], [1, 1]);
  assert.ok(g.act(0, { type: 'activate', permId: dora, index: 2, targets: [giant] }).ok); resolve(g);
  ch = g.chars(g.cards[giant]);
  assert.deepStrictEqual([ch.power, ch.toughness], [4, 4]);
});

test('ドラえも○: 同じ能力を何度も起動できる（{T}なし）', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 6), 'ドラえも○'] });
  const dora = ids.bf0[6];
  for (let i = 0; i < 2; i++) { assert.ok(g.act(0, { type: 'activate', permId: dora, index: 2, targets: [dora] }).ok); resolve(g); }
  const ch = g.chars(g.cards[dora]);
  assert.deepStrictEqual([ch.power, ch.toughness], [12, 12]);
});

test('ドラえも○: {10}で地球を破壊するとゲームは引き分け', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 10), 'ドラえも○'] });
  assert.ok(g.act(0, { type: 'activate', permId: ids.bf0[10], index: 3 }).ok);
  resolve(g);
  assert.strictEqual(g.winner, 'draw');
});

test('プロモ配布: 後からセットに加わったカードも1回だけ配布（既存データの移行含む）', () => {
  const { Profile } = require('../app/lib/profile');
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grant-'));
  const store = { sets: [{ code: 'ORG', grant: 1 }], defs: { 'ORG-001': defs['ORG-001'], 'ORG-002': defs['ORG-002'] } };
  defs['ORG-001'].set = 'ORG'; defs['ORG-002'].set = 'ORG';
  // 旧形式: セット単位で配布済み、ORG-001 を1枚所持
  fs.writeFileSync(path.join(dir, 'p.json'), JSON.stringify({ name: 'x', gold: 0, collection: { 'ORG-001': 1 }, decks: [], settings: {}, stats: { wins: 0, losses: 0 }, starterGranted: ['ORG'] }));
  let p = new Profile(path.join(dir, 'p.json'), store);
  assert.deepStrictEqual([p.data.collection['ORG-001'], p.data.collection['ORG-002']], [1, 1], 'ORG-001 は再配布せず、ORG-002 だけ配布');
  p = new Profile(path.join(dir, 'p.json'), store);
  assert.deepStrictEqual([p.data.collection['ORG-001'], p.data.collection['ORG-002']], [1, 1], '2回目の起動では増えない');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('4次元ポケット: 選んだカードが切り直し後のライブラリーの一番上に置かれる', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 3), '4次元ポケット'], library0: ['紅蓮竜ヴォルカリオン', '島', '島'] });
  const pocket = ids.bf0[3];
  assert.ok(g.act(0, { type: 'activate', permId: pocket, index: 0 }).ok);
  assert.ok(g.cards[pocket].tapped, '{T} でタップされる');
  resolve(g);
  assert.strictEqual(g.decision && g.decision.kind, 'searchLibrary');
  const lib = g.players[0].library;
  assert.strictEqual(g.decision.options.length, lib.length, 'ライブラリー全体から選べる');
  const dragon = g.decision.options.find((id) => g.name(id) === '紅蓮竜ヴォルカリオン');
  assert.ok(g.act(0, { type: 'searchLibrary', id: dragon }).ok);
  assert.strictEqual(lib[lib.length - 1], dragon, '一番上にある');
  assert.ok(g.log.some((l) => l.includes('紅蓮竜ヴォルカリオン') && l.includes('公開')), '公開がログに出る');
  assert.ok(!g.act(0, { type: 'activate', permId: pocket, index: 0 }).ok, 'タップ済みなので同じターンに再使用できない');
});

test('4次元ポケット: カード1枚を探す効果では「見つからない」は選べない', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 3), '4次元ポケット'] });
  assert.ok(g.act(0, { type: 'activate', permId: ids.bf0[3], index: 0 }).ok);
  resolve(g);
  assert.ok(!g.act(0, { type: 'searchLibrary', id: null }).ok);
});

test('ジャイアント・リサイタル: 土地も含めすべてのパーマネントを破壊（破壊不能は残る）', () => {
  const br = ['沼', '山', '山', '山', '山', '山', '山', '山', '山'];
  const { g, ids } = setup({ hand: ['ジャイアント・リサイタル'], bf0: [...br, '冥府の王ヴァルゴス', '4次元ポケット'], bf1: ['樫の森の熊', '森', '魔力の宝珠'] });
  // 破壊不能を付けた熊は残る
  g.cards[ids.bf1[0]].temp.push({ keywords: ['indestructible'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.deepStrictEqual(g.battlefield.map((id) => g.name(id)), ['樫の森の熊']);
  assert.ok(g.players[0].graveyard.some((id) => g.name(id) === 'ジャイアント・リサイタル'));
});

test('ドラえも○: ネズミが戦場にいる間はフェイズ・アウトし、いなくなると元の状態で戻る', () => {
  const { g, ids } = setup({ hand: ['雷撃の矢'], bf0: [...lands('U', 3), '山', 'ドラえも○'], bf1: [] });
  const dora = ids.bf0[4];
  g.cards[dora].counters = 2; g.cards[dora].tapped = true;
  // 相手のネズミが出る
  const rat = g.newCard({ defId: Object.values(defs).find((d) => d.name === '腐肉喰らいの鼠').id, owner: 1, zone: 'battlefield' });
  g.battlefield.push(rat.id); g.run();
  assert.ok(!g.battlefield.includes(dora), '戦場から取り除かれる');
  assert.strictEqual(g.cards[dora].zone, 'phased');
  assert.ok(!g.legalActions(0).some((a) => a.permId === dora), '能力も起動できない');
  assert.ok(!g.targetOptions('creature', 0).includes(dora), '対象にもならない');
  assert.strictEqual(g.view(0).players[0].phased[0].name, 'ドラえも○', 'ビューに退避中として出る');
  // ネズミを倒すと戻る
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: [rat.id] }).ok);
  resolve(g);
  assert.ok(g.battlefield.includes(dora), '戦場に戻る');
  assert.strictEqual(g.cards[dora].counters, 2, 'カウンターはそのまま');
  assert.ok(g.cards[dora].tapped, 'タップ状態もそのまま');
});

test('ドラえも○: 自分のネズミでも取り除かれ、ネズミがいる間に出してもすぐ取り除かれる', () => {
  const { g, ids } = setup({ hand: ['ドラえも○'], bf0: [...lands('U', 6), '腐肉喰らいの鼠'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.ok(g.phasedOut.some((id) => g.name(id) === 'ドラえも○'));
  assert.ok(!g.battlefield.some((id) => g.name(id) === 'ドラえも○'));
});

test('フェイズ・アウト中は全体除去でも破壊されない', () => {
  const br = ['沼', '山', '山', '山', '山', '山', '山', '山', '山'];
  const { g, ids } = setup({ hand: ['ジャイアント・リサイタル'], bf0: [...br, '冥府の王ヴァルゴス', 'ドラえも○'], bf1: ['腐肉喰らいの鼠'] });
  const dora = ids.bf0[10];
  g.run();
  assert.strictEqual(g.cards[dora].zone, 'phased');
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok);
  resolve(g);
  assert.ok(g.battlefield.includes(dora), 'ネズミが破壊されたので戻ってきて生き残る');
});

// ===== ミニエキスパンション「ドラえも○ ― 22世紀の遺産」 =====
const tokensNamed = (g, n, p = 0) => g.battlefield.filter((id) => g.name(id) === n && g.cards[id].controller === p);
const toMain = (g) => { g.decision = null; g.step = 'main1'; g.active = 0; g.priority = 0; };

test('スネ○: 宝物を生成し、宝物は生け贄にして好きな色のマナになる（他のマナ源を優先して使う）', () => {
  const { g, ids } = setup({ hand: ['骨川スネ○', '雷撃の矢'], bf0: ['沼', '沼'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok); resolve(g);
  assert.strictEqual(tokensNamed(g, '宝物').length, 1);
  // 赤マナ源は宝物だけ → 雷撃の矢 {R} を唱えると宝物が生け贄になる
  assert.ok(g.legalActions(0).some((a) => a.cardId === ids.hand[1]), '宝物で赤マナを出せる');
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[1], targets: ['p1'] }).ok); resolve(g);
  assert.strictEqual(tokensNamed(g, '宝物').length, 0, '宝物は生け贄になった');
});

test('スネ○: パワー4以上のクリーチャーがいる間だけ呪禁', () => {
  const { g, ids } = setup({ bf0: ['骨川スネ○'] });
  const sune = ids.bf0[0];
  assert.ok(!g.kw(g.cards[sune], 'hexproof'));
  const big = g.newCard({ defId: Object.values(defs).find((d) => d.name === '剛田○').id, owner: 0, zone: 'battlefield' }); g.battlefield.push(big.id);
  assert.ok(g.kw(g.cards[sune], 'hexproof'), '剛田○(4/4)がいると呪禁');
  assert.ok(!g.targetOptions('creature', 1).includes(sune), '相手の対象にならない');
});

test('独裁スイッチ: 対象と同じ名前のクリーチャーをすべて追放', () => {
  const { g, ids } = setup({ hand: ['独裁スイッチ'], bf0: ['沼', '沼', '沼', '沼', '樫の森の熊'], bf1: ['樫の森の熊', '樫の森の熊', '暁の天馬'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: [ids.bf1[0]] }).ok); resolve(g);
  assert.ok(!g.battlefield.some((id) => g.name(id) === '樫の森の熊'), '自分の熊も含めて3体とも追放');
  assert.ok(g.battlefield.some((id) => g.name(id) === '暁の天馬'));
});

test('悪魔のパスポート: 各ターン最初の呪文でだけ誘発', () => {
  const { g, ids } = setup({ hand: ['空気砲', '空気砲'], bf0: ['山', '山', '悪魔のパスポート'] });
  const hand0 = g.players[0].hand.length;
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: ['p1'] }).ok); resolve(g);
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[1], targets: ['p1'] }).ok); resolve(g);
  assert.strictEqual(g.players[0].life, 19, '1点失うのは1回だけ');
  assert.strictEqual(g.players[0].hand.length, hand0 - 2 + 1, '1枚だけ引く');
});

test('剛田○: 可能なら攻撃しなければならず、攻撃時に相手のクリーチャー最大1体をブロック不可に', () => {
  const { g, ids } = setup({ bf0: ['剛田○'], bf1: ['樫の森の熊', '大樹の番人'] });
  g.step = 'beginCombat'; g.priority = 0;
  g.act(0, { type: 'pass' }); g.act(1, { type: 'pass' });
  assert.strictEqual(g.decision.kind, 'attackers');
  assert.ok(!g.act(0, { type: 'declareAttackers', attackers: [] }).ok, '攻撃しない選択はできない');
  assert.ok(g.act(0, { type: 'declareAttackers', attackers: [ids.bf0[0]] }).ok);
  assert.strictEqual(g.decision && g.decision.kind, 'targets', '対象を選ぶ（任意）');
  assert.ok(g.act(0, { type: 'chooseTargets', targets: [ids.bf1[1]] }).ok);
  resolve(g);
  assert.ok(!g.eligibleBlockers(1).includes(ids.bf1[1]), '大樹の番人はブロックできない');
  assert.ok(g.eligibleBlockers(1).includes(ids.bf1[0]));
});

test('剛田○: 「最大1体」なので対象を選ばなくてもよい', () => {
  const { g, ids } = setup({ bf0: ['剛田○'], bf1: ['樫の森の熊'] });
  g.step = 'beginCombat'; g.priority = 0;
  g.act(0, { type: 'pass' }); g.act(1, { type: 'pass' });
  assert.ok(g.act(0, { type: 'declareAttackers', attackers: [ids.bf0[0]] }).ok);
  assert.ok(g.act(0, { type: 'chooseTargets', targets: [null] }).ok, '0体を選べる');
  resolve(g);
  assert.ok(g.eligibleBlockers(1).includes(ids.bf1[0]));
});

test('ネズミだ！: 速攻のネズミ2体は終了ステップに追放され、その間ドラえも○は退避する', () => {
  const { g, ids } = setup({ hand: ['ネズミだ！'], bf0: ['山', '山', 'ドラえも○'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok); resolve(g);
  assert.strictEqual(tokensNamed(g, 'ネズミ').length, 2);
  assert.ok(g.kw(g.cards[tokensNamed(g, 'ネズミ')[0]], 'haste'));
  assert.strictEqual(g.cards[ids.bf0[2]].zone, 'phased', 'ネズミがいる間ドラえも○は退避');
  g.enterStep('end'); g.run();
  assert.strictEqual(tokensNamed(g, 'ネズミ').length, 0, '終了ステップに追放');
  assert.ok(g.battlefield.includes(ids.bf0[2]), 'ドラえも○が戻る');
});

test('ピー○: 上陸でカウンター、パワー4以上でトランプル', () => {
  const { g, ids } = setup({ hand: ['森', '森', '森'], bf0: ['ピー○'] });
  const pi = ids.bf0[0];
  for (let i = 0; i < 3; i++) { g.players[0].landsPlayed = 0; toMain(g); assert.ok(g.act(0, { type: 'playLand', cardId: ids.hand[i] }).ok); resolve(g); }
  assert.strictEqual(g.chars(g.cards[pi]).power, 4);
  assert.ok(g.kw(g.cards[pi], 'trample'));
});

test('ビッグライト: +3/+3とトランプル', () => {
  const { g, ids } = setup({ hand: ['ビッグライト'], bf0: ['森', '樫の森の熊'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: [ids.bf0[1]] }).ok); resolve(g);
  const ch = g.chars(g.cards[ids.bf0[1]]);
  assert.deepStrictEqual([ch.power, ch.toughness, ch.keywords.has('trample')], [5, 5, true]);
});

test('バイバ○ン: アップキープごとに食物が倍になり、20個以上で敗北', () => {
  const { g, ids } = setup({ hand: ['バイバ○ン'], bf0: ['森', '森', '森'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok); resolve(g);
  assert.strictEqual(tokensNamed(g, '食物').length, 1);
  const counts = [];
  for (let i = 0; i < 5 && g.winner === null; i++) {
    g.active = 0; g.enterStep('upkeep'); g.run(); resolve(g);
    counts.push(tokensNamed(g, '食物').length);
  }
  assert.deepStrictEqual(counts.slice(0, 4), [2, 4, 8, 16]);
  assert.strictEqual(g.winner, 1, '32個になった時点で敗北');
});

test('食物: {2}, {T}, 生け贄で3点回復', () => {
  const { g, ids } = setup({ hand: ['バイバ○ン'], bf0: ['森', '森', '森', '森', '森'] });
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0] }).ok); resolve(g);
  const food = tokensNamed(g, '食物')[0];
  assert.ok(g.act(0, { type: 'activate', permId: food, index: 0 }).ok); resolve(g);
  assert.strictEqual(g.players[0].life, 23);
});

test('どこでもド○: このターンブロックされない', () => {
  const { g, ids } = setup({ bf0: ['山', '山', '山', 'どこでもド○', '樫の森の熊'], bf1: ['大樹の番人'] });
  assert.ok(g.act(0, { type: 'activate', permId: ids.bf0[3], index: 0, targets: [ids.bf0[4]] }).ok); resolve(g);
  g.combat = { defender: 1, attackers: [{ id: ids.bf0[4], blockers: [], blocked: false }], firstStrikeDone: new Set() };
  assert.ok(g.validateBlocks(1, [{ blocker: ids.bf1[0], attacker: ids.bf0[4] }]), 'ブロックできない');
});

test('タイムマシン: 追加ターンを得て、そのアンタップ・ステップではアンタップしない', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 5), 'タイムマシン'] });
  const tm = ids.bf0[5];
  const turn = g.turn;
  g.shouldAutoPass = () => false; // 他にやることがなくても先へ進めず、1手ずつ確認する
  assert.ok(g.act(0, { type: 'activate', permId: tm, index: 0 }).ok);
  g.act(0, { type: 'pass' }); g.act(1, { type: 'pass' });
  assert.deepStrictEqual(g.extraTurns, [0]);
  g.step = 'cleanup'; g.priority = null; g.decision = null; g.nextStep();
  assert.strictEqual(g.turn, turn + 1); assert.strictEqual(g.active, 0, '同じプレイヤーの追加ターン');
  assert.ok(g.cards[tm].tapped, 'タイムマシンはアンタップしない');
  assert.ok(!g.cards[ids.bf0[0]].tapped, '土地はアンタップする');
  g.step = 'cleanup'; g.priority = null; g.decision = null; g.nextStep();
  assert.strictEqual(g.active, 1, '追加ターンの次は相手のターン');
});

test('ドラ○: {T}と対象のマナ・コストでアーティファクトをアンタップ（払えない対象は選べない）', () => {
  const { g, ids } = setup({ bf0: [...lands('U', 6), 'ドラ○', 'タイムマシン', 'どこでもド○'] });
  const [dorami, tm, door] = ids.bf0.slice(6);
  g.cards[tm].tapped = true; g.cards[door].tapped = true;
  const a = g.legalActions(0).find((x) => x.permId === dorami);
  assert.ok(a.slots[0].options.includes(door) && a.slots[0].options.includes(tm), '6マナならどちらも対象にできる');
  assert.ok(!a.slots[0].options.includes(dorami), '自分自身は対象外');
  assert.ok(g.act(0, { type: 'activate', permId: dorami, index: 1, targets: [door] }).ok); resolve(g);
  assert.ok(!g.cards[door].tapped, 'どこでもド○がアンタップ');
  assert.strictEqual(ids.bf0.slice(0, 6).filter((id) => g.cards[id].tapped).length, 3, '{3} を支払った');
});

test('ドラ○: 他のアーティファクトは護法{2}（相手は払わないと打ち消される）', () => {
  const { g, ids } = setup({ bf0: ['ドラ○', 'どこでもド○'], bf1: [] });
  const door = ids.bf0[1];
  // 相手の 自然の還元 がどこでもド○を対象にする
  g.active = 1; g.priority = 1;
  const nat = g.newCard({ defId: Object.values(defs).find((d) => d.name === '自然の還元').id, owner: 1, zone: 'hand' }); g.players[1].hand.push(nat.id);
  for (const n of ['森', '森', '森', '森']) { const l = g.newCard({ defId: Object.values(defs).find((d) => d.name === n).id, owner: 1, zone: 'battlefield' }); l.sick = false; g.battlefield.push(l.id); }
  assert.ok(g.act(1, { type: 'cast', cardId: nat.id, targets: [door] }).ok);
  assert.ok(g.log.some((l) => l.includes('護法{2}が誘発')), '護法が誘発する');
  resolve(g);
  assert.strictEqual(g.decision && g.decision.kind, 'payWard');
  assert.ok(g.act(1, { type: 'payWard', pay: false }).ok); resolve(g);
  assert.ok(g.battlefield.includes(door), '払わなかったので打ち消され、どこでもド○は残る');
});

test('護法: 支払えば呪文は打ち消されない', () => {
  const { g, ids } = setup({ bf0: ['ドラ○', 'どこでもド○'] });
  const door = ids.bf0[1];
  g.active = 1; g.priority = 1;
  const nat = g.newCard({ defId: Object.values(defs).find((d) => d.name === '自然の還元').id, owner: 1, zone: 'hand' }); g.players[1].hand.push(nat.id);
  for (let i = 0; i < 4; i++) { const l = g.newCard({ defId: Object.values(defs).find((d) => d.name === '森').id, owner: 1, zone: 'battlefield' }); l.sick = false; g.battlefield.push(l.id); }
  assert.ok(g.act(1, { type: 'cast', cardId: nat.id, targets: [door] }).ok); resolve(g);
  assert.ok(g.act(1, { type: 'payWard', pay: true }).ok); resolve(g);
  assert.ok(!g.battlefield.includes(door), '支払ったので自然の還元が解決して破壊');
});

test('22世紀の未来都市: 色マナはアーティファクト呪文にしか使えない', () => {
  const { g, ids } = setup({ hand: ['雷撃の矢', '魔力の宝珠'], bf0: ['22世紀の未来都市', '22世紀の未来都市'] });
  assert.ok(!g.legalActions(0).some((a) => a.cardId === ids.hand[0]), '雷撃の矢（赤）は唱えられない');
  assert.ok(g.legalActions(0).some((a) => a.cardId === ids.hand[1]), '魔力の宝珠（アーティファクト）は唱えられる');
  // 手動で赤を出すと専用プールに入る
  assert.ok(g.act(0, { type: 'tapMana', permId: ids.bf0[0], color: 'R' }).ok);
  assert.strictEqual(g.players[0].poolArt.R, 1);
  assert.ok(!g.legalActions(0).some((a) => a.cardId === ids.hand[0]), '専用プールの赤では雷撃の矢を唱えられない');
});

test('のび○の部屋: アーティファクトがなければタップ状態、あればアンタップ状態で出る', () => {
  for (const withArt of [false, true]) {
    const { g, ids } = setup({ hand: ['のび○の部屋'], bf0: withArt ? ['タケコプ○ー'] : [] });
    assert.ok(g.act(0, { type: 'playLand', cardId: ids.hand[0] }).ok); resolve(g);
    const room = g.battlefield.find((id) => g.name(id) === 'のび○の部屋');
    assert.strictEqual(g.cards[room].tapped, !withArt);
  }
});

test('おばあちゃんの思い出: 墓地のマナ総量2以下のパーマネントを戦場に戻す', () => {
  const { g, ids } = setup({ hand: ['おばあちゃんの思い出'], bf0: ['平地', '平地'] });
  const bear = g.newCard({ defId: Object.values(defs).find((d) => d.name === '樫の森の熊').id, owner: 0, zone: 'graveyard' }); g.players[0].graveyard.push(bear.id);
  const giant = g.newCard({ defId: Object.values(defs).find((d) => d.name === '溶岩の巨人').id, owner: 0, zone: 'graveyard' }); g.players[0].graveyard.push(giant.id);
  const a = g.legalActions(0).find((x) => x.cardId === ids.hand[0]);
  assert.deepStrictEqual(a.slots[0].options, [bear.id], 'マナ総量5の巨人は対象外');
  assert.ok(g.act(0, { type: 'cast', cardId: ids.hand[0], targets: [bear.id] }).ok); resolve(g);
  assert.ok(g.battlefield.some((id) => g.name(id) === '樫の森の熊'));
  assert.strictEqual(g.players[0].life, 23);
});

test('野比のび○: 攻撃できず、{T}で攻撃クリーチャーに3点', () => {
  const { g, ids } = setup({ bf0: ['野比のび○'], bf1: ['戦場の狂戦士'] });
  assert.ok(!g.eligibleAttackers(0).includes(ids.bf0[0]), '攻撃できない');
  g.active = 1; g.step = 'declareAttackers';
  g.combat = { defender: 0, attackers: [{ id: ids.bf1[0], blockers: [], blocked: false }], firstStrikeDone: new Set() };
  g.priority = 0;
  const a = g.legalActions(0).find((x) => x.permId === ids.bf0[0]);
  assert.deepStrictEqual(a.slots[0].options, [ids.bf1[0]], '攻撃クリーチャーだけが対象');
  assert.ok(g.act(0, { type: 'activate', permId: ids.bf0[0], index: 0, targets: [ids.bf1[0]] }).ok); resolve(g);
  assert.ok(!g.battlefield.includes(ids.bf1[0]), '3/2の狂戦士は倒れる');
});

test('源静○: {2}, {T}ですべてのクリーチャーに1点', () => {
  const { g, ids } = setup({ bf0: ['平地', '平地', '源静○', '霧の斥候'], bf1: ['腐肉喰らいの鼠', '樫の森の熊'] });
  const shizu = ids.bf0[2];
  assert.ok(g.act(0, { type: 'activate', permId: shizu, index: 1 }).ok); resolve(g);
  assert.ok(!g.battlefield.includes(ids.bf1[0]), '1/1のネズミは倒れる');
  assert.strictEqual(g.cards[ids.bf1[1]].damage, 1, '熊は1点');
  assert.strictEqual(g.cards[shizu].damage, 1, '自分（1/3）にも1点');
});

console.log(results.join('\n'));
