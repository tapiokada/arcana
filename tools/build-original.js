// ミニエキスパンション「ドラえも○ ― 22世紀の遺産」(ORG) の set.json を生成する
// 既存の ORG-001〜004（ジャイアニズム、ドラえも○、4次元ポケット、ジャイアント・リサイタル）は現在の定義・画像をそのまま引き継ぐ。
// 原作の固有名詞は伏せ字（○）にしている。画像は作成済みのものだけ指定し、未作成のカードは仮の絵柄で表示される。
// 実行: node tools/build-original.js
const fs = require('fs');
const path = require('path');
const { render } = require('./art-org');

const dir = path.join(__dirname, '..', 'sets', 'original');
const prev = JSON.parse(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'));
const keep = Object.fromEntries(prev.cards.filter((c) => ['ORG-001', 'ORG-002', 'ORG-003', 'ORG-004'].includes(c.id)).map((c) => [c.id, c]));

const TREASURE = { name: '宝物', types: ['Artifact'], subtypes: ['Treasure'], colors: [], abilities: [{ type: 'mana', produce: ['any'], sacrifice: true }] };
const FOOD = { name: '食物', types: ['Artifact'], subtypes: ['Food'], colors: [], abilities: [{ type: 'activated', cost: '{2},{T},sacrifice', effects: [{ action: 'gain_life', amount: 3 }] }] };
const RAT = { name: 'ネズミ', power: 1, toughness: 1, colors: ['R'], subtypes: ['Rat'], keywords: ['haste'], exileAtEndStep: true };
const etbTapped = (condition) => ({ type: 'triggered', trigger: 'etb', effects: [{ action: 'tap', subject: 'self', ...(condition ? { condition } : {}) }] });

// 画像があるカード（images/ORG-xxx.jpg、カード全面の画像）は、そのファイルを使う
// images/ORG-xxx.frame.jpg（文字の入っていない枠つき画像）は、アプリが文字を重ねて表示する
// images/ORG-xxx.art.jpg（絵だけの画像）は、アプリが描く枠の絵の欄に入れる
const userImage = (id) => ['jpg', 'frame.jpg', 'art.jpg'].some((ext) => fs.existsSync(path.join(dir, 'images', `${id}.${ext}`)));
// 標準（ORG-006 と同じ）と空欄の位置が違う枠つき画像は、ここで位置（画像に対する %）を指定する
const FRAME_LAYOUT = {
  'ORG-002': { name: [5.9, 4.4, 5.4, 5.4], type: [13, 49.4, 13, 4.4], text: [7.4, 55.8, 7.6, 10.7], pt: [4.3, 5, 19.7, 5.5] },
  'ORG-005': { name: [4.6, 3.6, 4.6, 5.2], type: [4.6, 61.5, 12, 4.6], text: [6, 67.9, 6.2, 10.3], pt: [3.2, 4.1, 17.6, 5.8] },
  'ORG-007': { name: [4.9, 4.6, 4.5, 4.8], type: [4.9, 45.1, 4.5, 4.8], text: [5.9, 51.3, 5.8, 8.4] },
  'ORG-009': { name: [5.6, 4.1, 4.6, 4.7], type: [5.8, 62.2, 5.2, 4], text: [6.6, 67.2, 6.2, 11.6], pt: [4.2, 6.4, 15.6, 4.6] },
  'ORG-012': { name: [4.8, 4.1, 4.8, 5], type: [4.8, 61.9, 4.6, 4.7], text: [5.4, 67.9, 5.4, 10.6], pt: [3.3, 4.2, 19.6, 5.9] },
  'ORG-015': { name: [4.2, 4.1, 4.4, 5], type: [4.2, 60.1, 3.9, 4.8], text: [5, 66.2, 5, 10.9], pt: [2.2, 4.5, 19.2, 5.9] },
  'ORG-018': { name: [4.8, 5.1, 4.8, 6.2], type: [4.6, 61.9, 4.4, 5.9], text: [6.4, 69.2, 6.3, 7.8], pt: [2.7, 2.3, 20.2, 5.3] },
};
const img = (id) => (fs.existsSync(path.join(dir, 'images', `${id}.frame.jpg`)) ? { image: `images/${id}.frame.jpg`, imageType: 'frame', ...(FRAME_LAYOUT[id] ? { frameLayout: FRAME_LAYOUT[id] } : {}) }
  : fs.existsSync(path.join(dir, 'images', `${id}.jpg`)) ? { image: `images/${id}.jpg`, imageType: 'full' }
  : fs.existsSync(path.join(dir, 'images', `${id}.art.jpg`)) ? { image: `images/${id}.art.jpg`, imageType: 'art' } : {});

// 画像がまだないカードの仮イラスト: [背景, 主題]（原作のキャラクターは描かず、能力を表すモチーフで描き分ける）
const ART = {
  'ORG-005': ['meadow', 'bullseye'], 'ORG-006': ['glade', 'healingSpring'], 'ORG-007': ['dusk', 'oldPhoto'],
  'ORG-008': ['night', 'clockCloth'],
  'ORG-009': ['castle', 'coinChest'], 'ORG-010': ['storm', 'bigRedButton'], 'ORG-011': ['crypt', 'devilPassport'],
  'ORG-012': ['town', 'micWaves'], 'ORG-013': ['town', 'airBlast'], 'ORG-014': ['room', 'ratPair'],
  'ORG-015': ['forest', 'babyDino'], 'ORG-016': ['town', 'growBeam'], 'ORG-017': ['room', 'sweetPile'],
  'ORG-018': ['future', 'gearWard'],
  'ORG-019': ['sky', 'rotorCap'], 'ORG-020': ['meadow', 'doorPortal'], 'ORG-021': ['future', 'timeVortex'],
  'ORG-022': ['town', 'vacantLot'], 'ORG-023': ['room', 'studyRoom'], 'ORG-024': ['future', 'skyCity'],
};
const LAND_COLOR = { 'ORG-022': 'W', 'ORG-023': 'U' };

const cards = [
  // ===== 白：友情・家族・勇気 =====
  { id: 'ORG-005', name: '野比のび○', cost: '{1}{W}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Citizen'], power: 0, toughness: 1, rarity: 'rare',
    keywords: ['defender'],
    abilities: [{ type: 'activated', cost: '{T}', effects: [{ action: 'damage', amount: 3, target: { kind: 'creature', filter: { attacking: true } } }] }],
    text: 'これでは攻撃できない。\n{T}：攻撃クリーチャー1体を対象とする。これはそれに3点のダメージを与える。',
    flavor: '『いつか、ぼくもみんなみたいに、ちゃんと役に立てるはずなんだ！』' },
  { id: 'ORG-006', name: '源静○', cost: '{1}{W}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Citizen'], power: 1, toughness: 3, rarity: 'uncommon',
    abilities: [
      { type: 'activated', cost: '{T}', effects: [{ action: 'gain_life', amount: 3 }] },
      { type: 'activated', cost: '{2},{T}', effects: [{ action: 'damage', amount: 1, subject: 'all_creatures' }] }],
    text: '{T}：あなたは3点のライフを得る。\n{2}, {T}：これはすべてのクリーチャーに1点のダメージを与える。',
    flavor: '『みんなが仲良くできる世界が、きっとあるわ。』' },
  { id: 'ORG-007', name: 'おばあちゃんの思い出', cost: '{1}{W}', types: ['Sorcery'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [
      { action: 'return_from_graveyard', target: { kind: 'permanent_card_in_your_graveyard', filter: { maxManaValue: 2 } }, to: 'battlefield' },
      { action: 'gain_life', amount: 3 }] }],
    text: 'あなたの墓地にあるマナ総量が2以下のパーマネント・カード1枚を対象とし、それを戦場に戻す。あなたは3点のライフを得る。',
    flavor: '「おばあちゃんは、いつでも味方だった。」' },

  // ===== 青：未来技術・知識・時間 =====
  { ...keep['ORG-002'], ...img('ORG-002') },
  { ...keep['ORG-003'], ...img('ORG-003') },
  { id: 'ORG-008', name: 'タイムふろし○', cost: '{1}{U}', types: ['Instant'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [{ action: 'bounce', target: 'nonland_permanent' }, { action: 'draw', amount: 1 }] }],
    text: '土地でないパーマネント1つを対象とし、それをオーナーの手札に戻す。カード1枚を引く。',
    flavor: '「古くなったものも、時間を戻せば新品同然。」' },

  // ===== 黒：欲望・悪意・支配 =====
  { id: 'ORG-009', name: '骨川スネ○', cost: '{1}{B}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Noble'], power: 1, toughness: 2, rarity: 'rare',
    abilities: [
      { type: 'triggered', trigger: 'etb', effects: [{ action: 'token', token: TREASURE }] },
      { type: 'static', affects: 'self', modify: { keywords: ['hexproof'] }, condition: { youControl: { type: 'Creature', minPower: 4 } } }],
    text: 'これが戦場に出たとき、宝物・トークン1つを生成する。（それは「{T}, これを生け贄に捧げる：好きな色1色のマナ1点を加える。」を持つアーティファクトである。）\nあなたがパワー4以上のクリーチャーをコントロールしているかぎり、これは呪禁を持つ。',
    flavor: '『この前、またすごいものを手に入れたんだ！』' },
  { id: 'ORG-010', name: '独裁スイッチ', cost: '{2}{B}{B}', types: ['Sorcery'], rarity: 'rare',
    abilities: [{ type: 'spell', effects: [{ action: 'exile', sameName: true, target: 'creature' }] }],
    text: 'クリーチャー1体を対象とする。それと、それと同じ名前を持つ他のすべてのクリーチャーを追放する。',
    flavor: '「気に入らない奴がいない世界は、本当に幸せなのか。」' },
  { id: 'ORG-011', name: '悪魔のパスポート', cost: '{2}{B}{B}', types: ['Artifact'], supertypes: ['Legendary'], rarity: 'rare',
    abilities: [{ type: 'triggered', trigger: 'cast_spell', filter: 'first_each_turn', effects: [{ action: 'lose_life', amount: 1, subject: 'you' }, { action: 'draw', amount: 1 }] }],
    text: 'あなたが各ターンの最初の呪文を唱えるたび、あなたは1点のライフを失い、カード1枚を引く。',
    flavor: '「許されることと、正しいことは違う。」' },

  // ===== 赤：暴力・衝動・破壊 =====
  { id: 'ORG-012', name: '剛田○', cost: '{2}{R}{R}', types: ['Creature'], supertypes: ['Legendary'], subtypes: ['Human', 'Bard'], power: 4, toughness: 4, rarity: 'mythic',
    keywords: ['menace', 'must_attack'],
    abilities: [{ type: 'triggered', trigger: 'attacks', effects: [{ action: 'pump', keywords: ['cant_block'], target: { kind: 'creature_opponent_controls', optional: true } }] }],
    text: '威迫\nこれは可能なら各戦闘で攻撃する。\nこれが攻撃するたび、防御プレイヤーがコントロールしている他のクリーチャー最大1体を対象とする。このターン、それではブロックできない。',
    flavor: '『オレの歌を聞け！』' },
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
    text: '上陸 ― 土地1つがあなたのコントロール下で戦場に出るたび、これの上に＋1/＋1カウンター1個を置く。\nこれのパワーが4以上であるかぎり、これはトランプルを持つ。',
    flavor: '『ずっと、いっしょにいよう！』' },
  { id: 'ORG-016', name: 'ビッグライト', cost: '{G}', types: ['Instant'], rarity: 'common',
    abilities: [{ type: 'spell', effects: [{ action: 'pump', power: 3, toughness: 3, keywords: ['trample'], target: 'creature' }] }],
    text: 'クリーチャー1体を対象とする。ターン終了時まで、それは＋3/＋3の修整を受けるとともにトランプルを得る。',
    flavor: '「大きいことは、いいことだ。たぶん。」' },
  { id: 'ORG-017', name: 'バイバ○ン', cost: '{2}{G}', types: ['Enchantment'], rarity: 'rare',
    abilities: [
      { type: 'triggered', trigger: 'etb', effects: [{ action: 'token', token: FOOD }] },
      { type: 'triggered', trigger: 'upkeep', effects: [
        { action: 'token', token: FOOD, amount: { countYouControl: { subtype: 'Food' } } },
        { action: 'lose_game', subject: 'you', condition: { youControl: { subtype: 'Food', min: 20 } }, message: '食物が20個以上になった。バイバ○ンの効果でゲームに敗北した' }] }],
    text: 'これが戦場に出たとき、食物・トークン1つを生成する。（それは「{2}, {T}, これを生け贄に捧げる：あなたは3点のライフを得る。」を持つアーティファクトである。）\nあなたのアップキープの開始時に、あなたがコントロールしている食物1つにつき、食物・トークン1つを生成する。その後、あなたが20個以上の食物をコントロールしている場合、あなたはこのゲームに敗北する。',
    flavor: '「食べきれなかったことが、すべての始まりだった。」' },

  // ===== 多色 =====
  { ...keep['ORG-001'], ...img('ORG-001') },
  { ...keep['ORG-004'], ...img('ORG-004') },
  { id: 'ORG-018', name: 'ドラ○', cost: '{2}{W}{U}', types: ['Artifact', 'Creature'], supertypes: ['Legendary'], subtypes: ['Robot', 'Cat'], power: 3, toughness: 4, rarity: 'mythic',
    keywords: ['vigilance'],
    abilities: [
      { type: 'static', affects: 'other_artifacts_you_control', modify: { ward: '{2}' } },
      { type: 'activated', cost: '{T}', targetCost: true, effects: [{ action: 'untap', target: { kind: 'artifact_you_control', filter: { other: true } } }] }],
    text: '警戒\nあなたがコントロールしている他のアーティファクトは護法{2}を持つ。（それが対戦相手のコントロールする呪文や能力の対象になるたび、その呪文や能力のコントローラーが{2}を支払わないかぎり、それを打ち消す。）\n{T}, 対象のマナ・コストを支払う：あなたがコントロールしている他のアーティファクト1つを対象とし、それをアンタップする。',
    flavor: '『お兄ちゃんだけじゃ、やっぱり心配なの。』' },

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

// 仮イラストを SVG で書き出す（npm run build-sets で JPEG に焼き込まれる）
const usedMotif = new Map();
for (const c of cards) {
  if (c.image) continue;
  const a = ART[c.id];
  if (!a) throw new Error(`絵柄の指定がありません: ${c.id} ${c.name}`);
  if (usedMotif.has(a[1])) throw new Error(`主題 "${a[1]}" が重複しています`);
  usedMotif.set(a[1], c.id);
  const color = ((c.cost || '').match(/[WUBRG]/) || [])[0] || LAND_COLOR[c.id] || 'C';
  c.image = `images/${c.id}.gen.svg`;
  c.imageType = 'art';
  fs.writeFileSync(path.join(dir, c.image), render({ scene: a[0], motif: a[1], color }));
}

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
