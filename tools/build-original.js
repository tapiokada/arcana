// ミニエキスパンション「ドラえも○ ― 22世紀の遺産」(ORG) の set.json を生成する
// 既存の ORG-001〜004（ジャイアニズム、ドラえも○、4次元ポケット、ジャイアント・リサイタル）は現在の定義・画像をそのまま引き継ぐ。
// 原作の固有名詞は伏せ字（○）にしている。画像は作成済みのものだけ指定し、未作成のカードは仮の絵柄で表示される。
// 実行: node tools/build-original.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'sets', 'original');
const prev = JSON.parse(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'));
const keep = Object.fromEntries(prev.cards.filter((c) => ['ORG-001', 'ORG-002', 'ORG-003', 'ORG-004'].includes(c.id)).map((c) => [c.id, c]));

const TREASURE = { name: '宝物', types: ['Artifact'], subtypes: ['Treasure'], colors: [], abilities: [{ type: 'mana', produce: ['any'], sacrifice: true }] };
const FOOD = { name: '食物', types: ['Artifact'], subtypes: ['Food'], colors: [], abilities: [{ type: 'activated', cost: '{2},{T},sacrifice', effects: [{ action: 'gain_life', amount: 3 }] }] };
const RAT = { name: 'ネズミ', power: 1, toughness: 1, colors: ['R'], subtypes: ['Rat'], keywords: ['haste'], exileAtEndStep: true };
const etbTapped = (condition) => ({ type: 'triggered', trigger: 'etb', effects: [{ action: 'tap', subject: 'self', ...(condition ? { condition } : {}) }] });

// 画像があるカードは、そのファイルを使う（まだないものは image なし＝仮の絵柄）
const img = (id) => (fs.existsSync(path.join(dir, 'images', `${id}.jpg`)) ? { image: `images/${id}.jpg`, imageType: 'full' } : {});

const cards = [
  // ===== 白：友情・家族・勇気 =====
  { id: 'ORG-005', name: '野比のび○', cost: '{1}{W}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Citizen'], power: 0, toughness: 1, rarity: 'rare',
    keywords: ['defender'],
    abilities: [{ type: 'activated', cost: '{T}', effects: [{ action: 'damage', amount: 3, target: { kind: 'creature', filter: { attacking: true } } }] }],
    text: 'これでは攻撃できない。\n{T}：攻撃クリーチャー1体を対象とする。これはそれに3点のダメージを与える。' },
  { id: 'ORG-006', name: '源静○', cost: '{1}{W}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Citizen'], power: 1, toughness: 3, rarity: 'uncommon',
    abilities: [{ type: 'activated', cost: '{T}', effects: [{ action: 'gain_life', amount: 3 }] }],
    text: '{T}：あなたは3点のライフを得る。' },
  { id: 'ORG-007', name: 'おばあちゃんの思い出', cost: '{1}{W}', types: ['Sorcery'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [
      { action: 'return_from_graveyard', target: { kind: 'permanent_card_in_your_graveyard', filter: { maxManaValue: 2 } }, to: 'battlefield' },
      { action: 'gain_life', amount: 3 }] }],
    text: 'あなたの墓地にあるマナ総量が2以下のパーマネント・カード1枚を対象とし、それを戦場に戻す。あなたは3点のライフを得る。',
    flavor: '「おばあちゃんは、いつでも味方だった。」' },

  // ===== 青：未来技術・知識・時間 =====
  keep['ORG-002'],
  keep['ORG-003'],
  { id: 'ORG-008', name: 'タイムふろし○', cost: '{1}{U}', types: ['Instant'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [{ action: 'bounce', target: 'nonland_permanent' }, { action: 'draw', amount: 1 }] }],
    text: '土地でないパーマネント1つを対象とし、それをオーナーの手札に戻す。カード1枚を引く。',
    flavor: '「古くなったものも、時間を戻せば新品同然。」' },

  // ===== 黒：欲望・悪意・支配 =====
  { id: 'ORG-009', name: '骨川スネ○', cost: '{1}{B}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Noble'], power: 1, toughness: 2, rarity: 'rare',
    abilities: [
      { type: 'triggered', trigger: 'etb', effects: [{ action: 'token', token: TREASURE }] },
      { type: 'static', affects: 'self', modify: { keywords: ['hexproof'] }, condition: { youControl: { type: 'Creature', minPower: 4 } } }],
    text: 'これが戦場に出たとき、宝物・トークン1つを生成する。（それは「{T}, これを生け贄に捧げる：好きな色1色のマナ1点を加える。」を持つアーティファクトである。）\nあなたがパワー4以上のクリーチャーをコントロールしているかぎり、これは呪禁を持つ。' },
  { id: 'ORG-010', name: '独裁スイッチ', cost: '{2}{B}{B}', types: ['Sorcery'], rarity: 'rare',
    abilities: [{ type: 'spell', effects: [{ action: 'exile', sameName: true, target: 'creature' }] }],
    text: 'クリーチャー1体を対象とする。それと、それと同じ名前を持つ他のすべてのクリーチャーを追放する。',
    flavor: '「気に入らない奴がいない世界は、本当に幸せなのか。」' },
  { id: 'ORG-011', name: '悪魔のパスポート', cost: '{2}{B}{B}', types: ['Artifact'], supertypes: ['Legendary'], rarity: 'rare',
    abilities: [{ type: 'triggered', trigger: 'cast_spell', filter: 'first_each_turn', effects: [{ action: 'lose_life', amount: 2, subject: 'you' }, { action: 'draw', amount: 1 }] }],
    text: 'あなたが各ターンの最初の呪文を唱えるたび、あなたは2点のライフを失い、カード1枚を引く。',
    flavor: '「許されることと、正しいことは違う。」' },

  // ===== 赤：暴力・衝動・破壊 =====
  { id: 'ORG-012', name: '剛田○', cost: '{2}{R}{R}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Bard'], power: 4, toughness: 4, rarity: 'mythic',
    keywords: ['menace', 'must_attack'],
    abilities: [{ type: 'triggered', trigger: 'attacks', effects: [{ action: 'pump', keywords: ['cant_block'], target: { kind: 'creature_opponent_controls', optional: true } }] }],
    text: '威迫\nこれは可能なら各戦闘で攻撃する。\nこれが攻撃するたび、防御プレイヤーがコントロールしている他のクリーチャー最大1体を対象とする。このターン、それではブロックできない。' },
  { id: 'ORG-013', name: '空気砲', cost: '{R}', types: ['Instant'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [{ action: 'damage', amount: 3, target: 'any' }] }],
    text: 'クリーチャー1体かプレイヤー1人を対象とする。空気砲はそれに3点のダメージを与える。',
    flavor: '「ドカン！」' },
  { id: 'ORG-014', name: 'ネズミだ！', cost: '{1}{R}', types: ['Instant'], rarity: 'uncommon',
    abilities: [{ type: 'spell', effects: [{ action: 'token', amount: 2, token: RAT }] }],
    text: '速攻を持つ赤の1/1のネズミ・クリーチャー・トークン2体を生成する。次の終了ステップの開始時に、それらを追放する。',
    flavor: '「万能のロボットにも、致命的な弱点があった。」' },

  // ===== 緑：自然・成長・増殖 =====
  { id: 'ORG-015', name: 'ピー○', cost: '{1}{G}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Dinosaur'], power: 1, toughness: 1, rarity: 'rare',
    abilities: [
      { type: 'triggered', trigger: 'landfall', effects: [{ action: 'counters', amount: 1, subject: 'self' }] },
      { type: 'static', affects: 'self', modify: { keywords: ['trample'] }, condition: { selfPowerAtLeast: 4 } }],
    text: '上陸 ― 土地1つがあなたのコントロール下で戦場に出るたび、これの上に＋1/＋1カウンター1個を置く。\nこれのパワーが4以上であるかぎり、これはトランプルを持つ。' },
  { id: 'ORG-016', name: 'ビッグライト', cost: '{G}', types: ['Instant'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [{ action: 'pump', power: 3, toughness: 3, keywords: ['trample'], target: 'creature' }] }],
    text: 'クリーチャー1体を対象とする。ターン終了時まで、それは＋3/＋3の修整を受けるとともにトランプルを得る。' },
  { id: 'ORG-017', name: 'バイバ○ン', cost: '{2}{G}', types: ['Enchantment'], rarity: 'rare',
    abilities: [
      { type: 'triggered', trigger: 'etb', effects: [{ action: 'token', token: FOOD }] },
      { type: 'triggered', trigger: 'upkeep', effects: [
        { action: 'token', token: FOOD, amount: { countYouControl: { subtype: 'Food' } } },
        { action: 'lose_game', subject: 'you', condition: { youControl: { subtype: 'Food', min: 20 } }, message: '食物が20個を超えた。バイバ○ンの効果でゲームに敗北した' }] }],
    text: 'これが戦場に出たとき、食物・トークン1つを生成する。（それは「{2}, {T}, これを生け贄に捧げる：あなたは3点のライフを得る。」を持つアーティファクトである。）\nあなたのアップキープの開始時に、あなたがコントロールしている食物1つにつき、食物・トークン1つを生成する。その後、あなたが20個以上の食物をコントロールしている場合、あなたはこのゲームに敗北する。',
    flavor: '「食べきれなかったことが、すべての始まりだった。」' },

  // ===== 多色 =====
  keep['ORG-001'],
  keep['ORG-004'],
  { id: 'ORG-018', name: 'ドラ○', cost: '{2}{W}{U}', types: ['Artifact', 'Creature'], supertypes: ['Legendary'], power: 3, toughness: 4, rarity: 'mythic',
    keywords: ['vigilance'],
    abilities: [
      { type: 'static', affects: 'other_artifacts_you_control', modify: { ward: '{2}' } },
      { type: 'activated', cost: '{T}', targetCost: true, effects: [{ action: 'untap', target: { kind: 'artifact_you_control', filter: { other: true } } }] }],
    text: '警戒\nあなたがコントロールしている他のアーティファクトは護法{2}を持つ。（それが対戦相手のコントロールする呪文や能力の対象になるたび、その呪文や能力のコントローラーが{2}を支払わないかぎり、それを打ち消す。）\n{T}, 対象のマナ・コストを支払う：あなたがコントロールしている他のアーティファクト1つを対象とし、それをアンタップする。' },

  // ===== 無色 =====
  { id: 'ORG-019', name: 'タケコプ○ー', cost: '{1}', types: ['Artifact'], subtypes: ['Equipment'], rarity: 'common',
    abilities: [
      { type: 'static', affects: 'attached', modify: { keywords: ['flying'] } },
      { type: 'activated', cost: '{1}', speed: 'sorcery', effects: [{ action: 'attach', target: 'creature_you_control' }] }],
    text: '装備しているクリーチャーは飛行を持つ。\n装備{1}（{1}：あなたがコントロールしているクリーチャー1体を対象とし、それにつける。装備はソーサリーとしてのみ行う。）' },
  { id: 'ORG-020', name: 'どこでもド○', cost: '{3}', types: ['Artifact'], rarity: 'uncommon',
    abilities: [{ type: 'activated', cost: '{2},{T}', effects: [{ action: 'pump', keywords: ['unblockable'], target: 'creature_you_control' }] }],
    text: '{2}, {T}：あなたがコントロールしているクリーチャー1体を対象とする。このターン、それはブロックされない。' },
  { id: 'ORG-021', name: 'タイムマシン', cost: '{6}', types: ['Artifact'], supertypes: ['Legendary'], rarity: 'mythic',
    abilities: [{ type: 'activated', cost: '{5},{T}', effects: [{ action: 'extra_turn' }, { action: 'skip_next_untap', subject: 'self' }] }],
    text: '{5}, {T}：このターンに続いて追加の1ターンを行う。これはあなたの次のアンタップ・ステップにアンタップしない。' },

  // ===== 特殊土地 =====
  { id: 'ORG-022', name: 'いつもの空き地', types: ['Land'], rarity: 'common',
    abilities: [etbTapped(), { type: 'mana', produce: ['W', 'R'] }],
    text: 'これはタップ状態で戦場に出る。\n{T}：{W}か{R}を加える。' },
  { id: 'ORG-023', name: 'のび○の部屋', types: ['Land'], rarity: 'common',
    abilities: [etbTapped({ youControlNone: { type: 'Artifact' } }), { type: 'mana', produce: ['W', 'U'] }],
    text: 'あなたがアーティファクトをコントロールしていないかぎり、これはタップ状態で戦場に出る。\n{T}：{W}か{U}を加える。' },
  { id: 'ORG-024', name: '22世紀の未来都市', types: ['Land'], rarity: 'uncommon',
    abilities: [{ type: 'mana', produce: ['C'] }, { type: 'mana', produce: ['any'], onlyFor: 'Artifact' }],
    text: '{T}：{C}を加える。\n{T}：好きな色1色のマナ1点を加える。このマナはアーティファクト呪文を唱えるためにしか支払えない。' },
].map((c) => ({ ...c, ...(c.image ? {} : img(c.id)) }));

const set = {
  format: 'arcana-set/1',
  set: {
    code: 'ORG', name: 'ドラえも○ ― 22世紀の遺産', version: '2.0.0', author: 'プレイヤー作成',
    description: '原作を象徴するキャラクター・ひみつ道具・名場面を厳選した24枚のミニエキスパンション（固有名詞は伏せ字）。',
    grant: 1,
  },
  cards,
};
fs.writeFileSync(path.join(dir, 'set.json'), JSON.stringify(set, null, 2));
console.log(`wrote ${cards.length} cards`);
