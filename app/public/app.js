'use strict';
/* Arcana Duel クライアントUI */

const $ = (s, el = document) => el.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  screen: 'top', profile: null, rules: null, cards: [], cardMap: {}, sets: [], status: { mode: 'idle' },
  view: null, matchEnd: null, deckEdit: null, deckFilter: { colors: new Set(), type: '', q: '', owned: false },
  shopTab: 'pack', lastPack: null, ui: {},
};
const COLOR_JA = { W: '白', U: '青', B: '黒', R: '赤', G: '緑', C: '無色' };
const TYPE_JA = { Creature: 'クリーチャー', Instant: 'インスタント', Sorcery: 'ソーサリー', Enchantment: 'エンチャント', Artifact: 'アーティファクト', Land: '土地' };
const STEP_SHORT = [['upkeep', 'アップキープ'], ['draw', 'ドロー'], ['main1', '第1メイン'], ['beginCombat', '戦闘開始'], ['declareAttackers', '攻撃'], ['declareBlockers', 'ブロック'], ['combatDamage', '戦闘ダメージ'], ['endCombat', '戦闘終了'], ['main2', '第2メイン'], ['end', '終了']];
// 盤面のカードに小さく出すキーワード（長いものは短くする）
const KW_SHORT = { '可能なら攻撃する': '要攻撃', 'このターンブロックできない': 'ブロック不可', 'このターンブロックされない': 'ブロックされない' };
// 盤面のカードが小さいときのキーワードの1文字表記（長押しの拡大表示で全文が読める）
const KW_ABBR = { 飛行: '飛', 到達: '到', 先制攻撃: '先', 二段攻撃: '二', トランプル: 'ト', 接死: '接', 絆魂: '絆', 警戒: '警', 速攻: '速', 防衛: '防', 威迫: '威', 呪禁: '呪', 破壊不能: '不', 瞬速: '瞬', 要攻撃: '要', ブロック不可: '⊘', ブロックされない: '抜' };
const circled = (i) => (i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`);
// スマホ・タブレット向けの配置にするか（幅が狭い、または横向きで高さが低い）
const MOBILE_MQ = matchMedia('(max-width: 1000px), (max-height: 500px)');
const isMobile = () => MOBILE_MQ.matches;
// 横向きのスマホ（高さが低い）: 操作欄を右側に縦に並べる
const LANDSCAPE_MQ = matchMedia('(max-height: 500px)');
const NO_HOVER = matchMedia('(hover: none)');
const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');
const SPEC_JA = {
  any: 'クリーチャーかプレイヤー', player: 'プレイヤー', opponent: '対戦相手', creature: 'クリーチャー',
  creature_you_control: 'あなたのクリーチャー', creature_opponent_controls: '相手のクリーチャー', permanent: 'パーマネント',
  nonland_permanent: '土地でないパーマネント', noncreature_permanent: 'クリーチャーでないパーマネント', artifact: 'アーティファクト', enchantment: 'エンチャント', land: '土地',
  artifact_or_enchantment: 'アーティファクトかエンチャント', spell: '呪文', creature_spell: 'クリーチャー呪文', noncreature_spell: 'クリーチャーでない呪文',
  creature_card_in_your_graveyard: 'あなたの墓地のクリーチャー・カード', card_in_your_graveyard: 'あなたの墓地のカード',
};
const specJa = (s) => SPEC_JA[typeof s === 'object' ? s.kind : s] || String(s);

// ---------- 通信 ----------
async function api(path, method = 'GET', body) {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
let ws;
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ui`);
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => setTimeout(connect, 1500);
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
function onMsg(m) {
  if (m.t === 'status') {
    const prev = S.status.mode;
    S.status = m.status;
    // 対戦中にロゴから投了して戻るとき: 試合が片付いたら（idle）指定の画面へ
    if (S.leaveTo) {
      if (m.status.mode !== 'match') { const to = S.leaveTo; S.leaveTo = null; S.matchEnd = null; S.view = null; $('#modal').classList.add('hidden'); go(to); toast('投了しました', 'info'); loadProfile().then(() => { renderWho(); if (S.screen === to) go(to); }); }
      return;
    }
    if (m.status.mode === 'match' && S.screen !== 'game') go('game');
    if (prev === 'match' && m.status.mode !== 'match' && S.screen === 'game' && !S.matchEnd) go('battle');
    if (S.screen === 'battle') renderBattle();
  } else if (m.t === 'view') {
    const old = S.view;
    S.view = m.view;
    if (old && S.screen === 'game') SFX.fromViews(old, m.view);
    const fx = old && S.screen === 'game' ? fxFromViews(old, m.view) : null;
    if (!old || !sameDecision(old, m.view)) S.ui = {};
    else S.ui.pending = null;
    if (S.screen === 'game') renderGame();
    if (fx) playFx(fx);
  } else if (m.t === 'error') { SFX.play('error'); toast(m.msg); }
  else if (m.t === 'matchEnd' && S.leaveTo) { /* 投了して画面を離れるところなので結果画面は出さない（戦績には記録済み） */ }
  else if (m.t === 'matchEnd') {
    // 結果画面を（別のブラウザで）閉じたことがある結果は、開き直しても出さない（盤面の「結果に戻る」で見られる）
    // 同じ結果を再接続で受け取ったときは、閉じた状態・通知済みを引き継ぎ、音も鳴らさない
    const again = S.matchEnd && S.matchEnd.endId === m.endId ? S.matchEnd : null;
    if (m.closedAcked || (again && again.dismissed)) m.dismissed = true;
    if (again && again.toasted) m.toasted = true;
    S.matchEnd = m;
    if (!again && !m.closedAcked) SFX.play(m.draw ? 'turn' : m.won ? 'win' : 'lose');
    loadProfile().then(renderWho);
    if (S.screen === 'game') renderGame();
  }
}
function sameDecision(a, b) {
  const ka = a.decision && a.decision.kind;
  const kb = b.decision && b.decision.kind;
  return ka && ka === kb && ['attackers', 'blockers', 'bottom', 'discard', 'mulligan', 'scry', 'searchLibrary'].includes(ka);
}
// 同じ文のトーストが表示中なら増やさず、そのトーストの表示時間を延ばす
function toast(msg, cls = '') {
  const box = $('#toast');
  const text = String(msg);
  let d = [...box.children].find((x) => x.textContent === text);
  if (d) {
    clearTimeout(d._timer);
    d.style.animation = 'none'; void d.offsetWidth; d.style.animation = '';
  } else {
    d = h('div', { class: cls }, text);
    box.append(d);
  }
  d._timer = setTimeout(() => d.remove(), 4000);
  placeToast();
}
// 対戦中は、盤面の上（相手のクリーチャー）に重ならないよう、トーストを操作欄のすぐ上に出す
// （スマホ縦・タブレット: 下の操作欄の上 / PC: 手札の下寄り。横向きのスマホは style.css で左下に出す）
function placeToast() {
  const box = $('#toast');
  box.style.top = ''; box.style.bottom = '';
  // 結果画面・マリガンなどのモーダルを出しているときは、これまでどおり上に出す（下のボタンに重ねない）
  if (S.screen !== 'game' || LANDSCAPE_MQ.matches || !$('#modal').classList.contains('hidden') || (S.matchEnd && !S.matchEnd.dismissed)) return;
  const anchor = document.querySelector(isMobile() ? '#scr-game .actbar' : '#scr-game .handzone');
  if (!anchor) return;
  const r = anchor.getBoundingClientRect();
  if (!r.height) return;
  box.style.top = 'auto';
  // スマホ・タブレット: 操作欄のすぐ上 / PC: 手札の下寄り（自分の情報バーに重ねない）
  box.style.bottom = Math.max(8, Math.round(innerHeight - (isMobile() ? r.top : r.bottom) + (isMobile() ? 8 : 16))) + 'px';
}

async function loadProfile() {
  const r = await api('/api/profile');
  S.profile = r.profile; S.rules = r.rules; S.prices = r.prices; S.packPrice = r.packPrice;
  return r;
}
async function loadCards() {
  const [c, s] = await Promise.all([api('/api/cards'), api('/api/sets')]);
  S.cards = c.cards; S.cardMap = Object.fromEntries(c.cards.map((x) => [x.id, x])); S.sets = s.sets; S.loadErrors = s.loadErrors;
}
function renderSfxToggle() {
  const b = $('#sfx-toggle');
  if (!b) return;
  b.textContent = SFX.on ? '🔊' : '🔇';
  b.setAttribute('aria-label', SFX.on ? '効果音をオフにする' : '効果音をオンにする');
  b.onclick = () => { SFX.on = !SFX.on; renderSfxToggle(); if (SFX.on) SFX.play('click'); };
}
function renderWho() {
  const p = S.profile;
  if (!p) { $('#who').innerHTML = ''; return; }
  const t = metaTotals(p);
  $('#who').innerHTML = `<span class="who-name">${esc(p.name)}</span><b class="who-gold">${p.gold.toLocaleString()} G</b><span class="muted who-rec"><span class="who-name">戦績 </span>${t.w}勝${t.l}敗${t.d ? t.d + '分' : ''}</span>${t.streak >= 2 ? `<span class="who-streak">🔥${t.streak}連勝</span>` : ''}`;
}

// ---------- 画面遷移 ----------
// 終わった試合（結果を閉じて盤面を見ている状態も含む）
const matchFinished = () => !!(S.matchEnd || S.status.ended || (S.view && S.view.winner !== null));
// 終わった試合を片付けて、ほかの画面へ移る
function leaveFinishedMatch(to = 'top') {
  closeSheet();
  $('#modal').classList.add('hidden');
  S.matchEnd = null; S.view = null;
  send({ t: 'leaveMatch' });
  S.status = { ...S.status, mode: 'idle', ended: false };
  go(to);
}
function go(screen) {
  // 別の画面へ移るときは、前の画面のスクロール位置を引き継がない
  if (S.screen !== screen) {
    S.deckPicked = null;
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  S.screen = screen;
  document.body.dataset.screen = screen;
  closeSheet();
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === 'scr-' + screen));
  ({ top: renderTop, battle: renderBattle, deck: renderDeck, shop: renderShop, settings: renderSettings, game: renderGame })[screen]();
  placeToast();
}
document.addEventListener('click', (e) => {
  // 手札のカードを選んでいる途中に、ほかの場所をクリックしたら選択を取り消す
  if (S.screen === 'game' && S.ui && S.ui.handSel && !e.target.closest('.hand-card, .sel-actions, #zoom, #menu')) { S.ui.handSel = null; renderGame(); }
  const g = e.target.closest('[data-go]');
  // デッキ作成から離れるとき、保存していない変更があれば確認する
  if (g && S.screen === 'deck' && g.dataset.go !== 'deck' && !confirmDiscardDeck()) return;
  if (g && S.status.mode === 'match' && matchFinished()) { leaveFinishedMatch(g.dataset.go); return; }
  if (g && S.status.mode !== 'match') go(g.dataset.go);
  // 対戦中（勝敗がついていない）にロゴなどを押したら、投了して戻るか確認する（黙って何もしないと分かりにくい）
  else if (g && S.status.mode === 'match' && S.view && S.view.winner === null) {
    const to = g.dataset.go;
    if (confirm(`対戦中です。投了して${to === 'top' ? 'トップ' : 'ほかの画面'}に戻りますか？`)) { closeSheet(); S.leaveTo = to; send({ t: 'leaveMatch' }); }
  }
  if (!e.target.closest('#menu')) $('#menu').classList.add('hidden');
});

// ---------- カード描画 ----------
function manaHtml(cost) {
  return String(cost || '').replace(/\{([^}]+)\}/g, (_, s) => `<span class="mana ${/^\d+$/.test(s) ? 'N' : s}">${/^[WUBRG]$/.test(s) ? '' : s}</span>`);
}
function frameClass(c) {
  if ((c.types || []).includes('Land')) return 'f-L';
  const cols = c.colors || [];
  if (cols.length > 1) return 'f-M';
  return 'f-' + (cols[0] || 'C');
}
function cardEl(c, { w, small, cls = '', onclick, oncontextmenu, preview = true } = {}) {
  const pt = c.power !== undefined && c.power !== null ? `${c.power}/${c.toughness}` : null;
  let ptCls = '';
  if (pt && c.basePower !== undefined) ptCls = c.power > c.basePower || c.toughness > c.baseToughness ? 'buff' : c.power < c.basePower || c.toughness < c.baseToughness ? 'hurt' : '';
  const full = c.imageType === 'full' && c.image;
  // frame: 文字の入っていない枠つき画像。名前・コスト・タイプ・文章・P/T を枠の空欄に重ねて表示する
  const framed = c.imageType === 'frame' && c.image;
  // 画像のないトークン: 名前・タイプ・P/T の枠に、クリーチャー・タイプの絵文字を大きく出す
  const tokenNoImg = !c.image && (c.token || c.rarity === 'token');
  const el = h('div', { class: `card ${frameClass(c)} ${small ? 'small' : ''} ${full ? 'full' : ''} ${framed ? 'framed' : ''} ${pt ? 'has-pt' : ''} ${c.image ? '' : 'noimg'} ${tokenNoImg ? 'tokencard' : ''} ${cls}`, style: w ? `--w:${w}px` : null, onclick, oncontextmenu });
  const inner = h('div', { class: 'inner' });
  if (full) inner.append(h('img', { class: 'c-full', src: c.image, onerror: (e) => e.target.remove() }));
  if (framed) inner.append(h('img', { class: 'c-frame', src: c.image, onerror: (e) => e.target.remove() }));
  inner.append(
    h('div', { class: 'c-head' }, h('span', { class: 'c-name' }, h('span', {}, c.name)), h('span', { class: 'c-cost', html: manaHtml(c.cost) })),
    h('div', { class: 'c-art' }, c.image ? h('img', { src: c.image, loading: 'lazy', onerror: (e) => e.target.remove() })
      : tokenNoImg ? [h('span', { class: 'c-tok-ico', 'aria-hidden': 'true' }, tokenIcon(c)), h('span', { class: 'c-tok-lb' }, 'トークン')] : h('span', { class: 'c-ph' }, c.name)),
    h('div', { class: 'c-type' }, h('span', {}, c.typeLine || '')),
    h('div', { class: 'c-text', html: manaHtml(esc(c.text)) + (c.flavor && !small ? `<div class="c-flavor" style="font-style:italic;opacity:.7;margin-top:.3em">${esc(c.flavor)}</div>` : '') }),
  );
  el.append(inner);
  if (pt) el.append(h('div', { class: 'c-pt ' + ptCls }, pt));
  if (framed && c.frameLayout) applyFrameLayout(el, c.frameLayout);
  if (c.rarity) el.append(h('div', { class: 'rar ' + c.rarity }));
  if (preview) {
    el.addEventListener('mouseenter', () => showPreview(c));
    addLongPress(el, c);
  }
  return el;
}
// トークンの絵（サブタイプ・名前から選ぶ）
const TOKEN_ICONS = [
  [/Beast|獣/, '🐾'], [/Soldier|兵士|Warrior|戦士|Knight|騎士/, '⚔️'], [/Treasure|宝物/, '💰'], [/Food|食物/, '🍖'],
  [/Construct|Thopter|Golem|Servo|機械|構築物|飛行機械/, '⚙️'], [/Relic|遺物|Clue|手がかり/, '🔮'], [/Rat|ネズミ/, '🐀'],
  [/Plant|Saproling|苗木|植物|Treefolk/, '🌱'], [/Goblin|ゴブリン/, '👺'], [/Spirit|スピリット|霊/, '👻'], [/Zombie|ゾンビ/, '🧟'],
  [/Elf|エルフ/, '🧝'], [/Bird|鳥/, '🐦'], [/Wolf|狼/, '🐺'], [/Cat|猫/, '🐈'], [/Insect|昆虫/, '🐞'], [/Dragon|ドラゴン/, '🐉'],
  [/Elemental|エレメンタル/, '🔥'], [/Human|人間/, '🧑'], [/Snake|蛇/, '🐍'], [/Fish|魚/, '🐟'],
];
function tokenIcon(c) {
  const key = [...(c.subtypes || []), c.name || '', c.typeLine || ''].join(' ');
  const hit = TOKEN_ICONS.find(([re]) => re.test(key));
  return hit ? hit[1] : (c.types || []).includes('Artifact') ? '⚙️' : '✦';
}
// 画像ごとに空欄の位置が違う枠つき画像は、set.json の frameLayout（%）で位置を上書きする
function applyFrameLayout(el, fl) {
  const set = (sel, keys, v) => { const e = el.querySelector(sel); if (e && v) keys.forEach((k, i) => { e.style[k] = v[i] + '%'; }); };
  set('.c-head', ['left', 'top', 'right', 'height'], fl.name);
  set('.c-type', ['left', 'top', 'right', 'height'], fl.type);
  set('.c-text', ['left', 'top', 'right', 'bottom'], fl.text);
  set('.c-pt', ['right', 'bottom', 'width', 'height'], fl.pt);
}
function showPreview(c) {
  const p = $('.preview');
  if (!p) return;
  p.innerHTML = '';
  p.append(cardEl(c, { preview: false }));
}

// ---------- 長押しで拡大表示（スマホ・タブレット） ----------
let lastPointerType = 'mouse';
let suppressClickUntil = 0;
document.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; }, true);
// 長押しで拡大したときは、指を離したときのクリック（カードを使う等）を無効にする
document.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); suppressClickUntil = 0; }
}, true);
document.addEventListener('contextmenu', (e) => { if (lastPointerType !== 'mouse' && e.target.closest('.card')) e.preventDefault(); }, true);
// ---------- 操作ボタンの押し間違い防止 ----------
// 操作欄（.act-guard）のボタンの意味が変わった直後（新しい選択・ステップ）は ACT_LOCK_MS のあいだ押しても無視する。
// 例: 「戦闘へ」を2回すばやく押すと、2回目が同じ場所に出た「攻撃しない」に当たって攻撃できなくなる。
// また、ボタンが変わる前に押し始めた指・マウスのクリックも無視する
const ACT_LOCK_MS = 400;
const actGuard = { key: null, changedAt: 0, lockUntil: 0, downAt: 0, timer: null };
document.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.act-guard')) actGuard.downAt = performance.now(); }, true);
document.addEventListener('click', (e) => {
  const g = e.target.closest && e.target.closest('.act-guard');
  if (!g || !e.target.closest('button')) return;
  const now = performance.now();
  const early = now < actGuard.lockUntil;
  // e.detail > 0: マウス・タッチのクリック（キーボードでの決定は押し始めの時刻がない）
  const stale = e.detail > 0 && actGuard.downAt && actGuard.downAt < actGuard.changedAt;
  if (early || stale) { e.stopPropagation(); e.preventDefault(); }
}, true);
// 操作欄の意味（key）が変わったら短い時間だけ受け付けない。lock だけ指定すると、いまから ACT_LOCK_MS 受け付けない
function actGuardUpdate(key) {
  const now = performance.now();
  if (key !== undefined && key !== actGuard.key) {
    const first = actGuard.key === null;
    actGuard.key = key;
    if (!first) { actGuard.changedAt = now; actGuard.lockUntil = Math.max(actGuard.lockUntil, now + ACT_LOCK_MS); }
  } else if (key === undefined) actGuard.lockUntil = Math.max(actGuard.lockUntil, now + ACT_LOCK_MS);
  actGuardPaint();
}
// 受け付けないあいだは、操作欄のボタンを少し薄くして知らせる
function actGuardPaint() {
  const left = actGuard.lockUntil - performance.now();
  for (const el of document.querySelectorAll('.act-guard')) el.classList.toggle('act-cool', left > 0);
  clearTimeout(actGuard.timer);
  if (left > 0) actGuard.timer = setTimeout(actGuardPaint, left + 5);
}
function addLongPress(el, c) {
  let timer = null;
  let sx = 0, sy = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    sx = e.clientX; sy = e.clientY;
    cancel();
    timer = setTimeout(() => { timer = null; suppressClickUntil = Date.now() + 1500; openZoom(c); }, 450);
  });
  el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
}
function openZoom(c) {
  const z = $('#zoom');
  z.innerHTML = '';
  const w = Math.round(Math.min(innerWidth * 0.86, (innerHeight * 0.8) / 1.4, 420));
  const kws = (c.keywordsJa || []).filter(Boolean);
  z.append(...[cardEl(c, { w, preview: false }),
    kws.length ? h('div', { class: 'zoom-kw' }, kws.map((k) => h('span', {}, k))) : null,
    h('div', { class: 'zoom-hint' }, 'タップで閉じる')].filter(Boolean));
  z.classList.remove('hidden');
  z.dataset.opened = String(Date.now());
}
function closeZoom() { $('#zoom').classList.add('hidden'); }

// ---------- 下から出るシート（スマホのメニュー・デッキリスト） ----------
let sheetOnClose = null;
function openSheet(title, body, onClose, kind = '') {
  closeSheet();
  const sh = $('#sheet');
  sh.innerHTML = '';
  sh.dataset.kind = kind;
  const panel = h('div', { class: 'sheet-panel', role: 'dialog', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('b', {}, title), h('button', { onclick: closeSheet }, '閉じる')),
    h('div', { class: 'sheet-body' }, body));
  sh.append(panel);
  sh.classList.remove('hidden');
  sh.onclick = (e) => { if (e.target === sh) closeSheet(); };
  sheetOnClose = onClose || null;
  return panel.querySelector('.sheet-body');
}
function closeSheet() {
  const sh = $('#sheet');
  if (!sh || sh.classList.contains('hidden')) return;
  sh.classList.add('hidden');
  sh.dataset.kind = '';
  const f = sheetOnClose;
  sheetOnClose = null;
  if (f) f();
  sh.innerHTML = '';
}
const sheetOpen = (kind) => !$('#sheet').classList.contains('hidden') && $('#sheet').dataset.kind === kind;

// ---------- 相手の行動・ライフ変化の演出 ----------
const recentShown = new Map();
// 古いビューと新しいビューを比べて、相手が唱えた呪文・出したパーマネントと、ライフの増減を取り出す
function fxFromViews(a, b) {
  const me = b.you;
  const shows = [];
  const oldStack = new Set(a.stack.map((s) => s.id));
  const oldStackCards = new Set(a.stack.filter((s) => s.card).map((s) => s.card.id));
  for (const s of b.stack) {
    if (oldStack.has(s.id) || s.controller === me || !s.card) continue;
    shows.push({ card: s.card, label: '相手が唱えた' });
  }
  const oldBf = new Set(a.battlefield.map((c) => c.id));
  for (const c of b.battlefield) {
    if (oldBf.has(c.id) || c.controller === me || c.token) continue;
    if (oldStackCards.has(c.id) || shows.some((x) => x.card.id === c.id)) continue;
    // 土地は毎ターン出るので大きく見せない（ログと盤面で分かる）
    if ((c.types || []).includes('Land')) continue;
    shows.push({ card: c, label: '相手が戦場に出した' });
  }
  const life = b.players.map((p, i) => p.life - a.players[i].life);
  // 唱えた呪文が解決して戦場に出たとき、同じカードを2回見せない（直近8秒に見せた名前は省く）
  const now = Date.now();
  for (const [k, t] of recentShown) if (now - t > 8000) recentShown.delete(k);
  const fresh = shows.filter((x) => {
    if (x.label === '相手が戦場に出した' && recentShown.has(x.card.name)) return false;
    recentShown.set(x.card.name, now);
    return true;
  });
  return { shows: fresh.slice(-3), life };
}
// PC のライフ増減の表示（盤面を描き直しても続きから表示する）
const LDELTA_MS = 1600;
const lifeDelta = [null, null];
function lifeDeltaEl(i) {
  const x = lifeDelta[i];
  const age = x ? Date.now() - x.at : Infinity;
  if (age >= LDELTA_MS) return null;
  return h('span', { class: `ldelta ${x.cls}`, 'aria-hidden': 'true', style: `animation-delay:-${age}ms` }, x.text);
}
const showQueue = [];
let showBusy = false;
function playFx(fx) {
  // 試合が終わった後やモーダル（結果・マリガンなど）を表示中は、ライフの増減を飛ばさない（ボタンに重なるため）
  const quiet = S.matchEnd || (S.view && S.view.winner !== null) || !$('#modal').classList.contains('hidden');
  fx.life.forEach((d, i) => {
    if (!d || quiet) return;
    const bar = document.querySelector(`.pbar[data-p="${i}"]`);
    if (!bar) return;
    const lifeEl = bar.querySelector('.life') || bar;
    if (!isMobile()) {
      // PC: 情報バーの中、ライフの数字のすぐ右に並べて出す（名前に重ならないよう、名前を少し右へずらす）
      lifeDelta[i] = { text: (d < 0 ? '−' : '+') + Math.abs(d), cls: d < 0 ? 'minus' : 'plus', at: Date.now() };
      const old = bar.querySelector('.ldelta');
      const el = lifeDeltaEl(i);
      if (old) old.replaceWith(el); else if (el) lifeEl.after(el);
      setTimeout(() => { if (lifeDelta[i] && Date.now() - lifeDelta[i].at >= LDELTA_MS) { lifeDelta[i] = null; const x = document.querySelector(`.pbar[data-p="${i}"] .ldelta`); if (x) x.remove(); } }, LDELTA_MS + 20);
      if (d < 0 && !REDUCED_MOTION.matches) bar.classList.add('shake');
      return;
    }
    const r = lifeEl.getBoundingClientRect();
    // ライフの数字のすぐ右、情報バーの高さの中に出す（上に飛ばすと画面上のバーに隠れるため）
    const f = h('div', { class: `lifefx inbar ${d < 0 ? 'minus' : 'plus'}`, style: `left:${Math.round(r.right + 4)}px;top:${Math.round(r.top + r.height / 2)}px` }, (d < 0 ? '−' : '+') + Math.abs(d));
    document.body.append(f);
    setTimeout(() => f.remove(), 1400);
    if (d < 0 && !REDUCED_MOTION.matches) bar.classList.add('shake');
  });
  if (!quiet) for (const s of fx.shows) showQueue.push(s);
  nextShow();
}
function nextShow() {
  if (showBusy || !showQueue.length) return;
  const s = showQueue.shift();
  const box = $('#showcase');
  if (!box) return;
  showBusy = true;
  // 横向きのスマホでは操作欄や盤面を隠さないよう、盤面の右上（相手の土地のあたり）に小さく出す。
  // 縦向きのスマホでは画面幅の3割ほどにして、短めに出す
  const phone = isMobile() && innerWidth < 600;
  const w = LANDSCAPE_MQ.matches ? 60 : phone ? Math.round(Math.min(100, innerWidth * 0.26)) : isMobile() ? 150 : 220;
  const ms = phone || LANDSCAPE_MQ.matches ? 900 : 1200;
  box.innerHTML = '';
  box.append(h('div', { class: 'sc-label' }, s.label), cardEl(s.card, { w, preview: false }));
  box.classList.remove('hidden', 'sc-in');
  box.style.animationDuration = `${ms}ms`;
  void box.offsetWidth;
  box.classList.add('sc-in');
  setTimeout(() => { box.classList.add('hidden'); box.classList.remove('sc-in'); showBusy = false; nextShow(); }, ms);
}

// ---------- トップ画面 ----------
function renderTop() {
  const el = $('#scr-top');
  el.innerHTML = '';
  const items = [
    ['①', '対戦', '通信対戦（ランダムマッチ／ルーム）・AI対戦', 'battle'],
    ['②', 'デッキ作成', '所持カードからデッキを組む', 'deck'],
    ['③', 'カード入手・売却', 'パック購入・シングル購入・売却', 'shop'],
    ['⚙', '設定・カードインポート', 'プレイヤー名、サーバー、オリジナルカードの取り込み', 'settings'],
  ];
  el.append(
    h('div', { class: 'hero' }, h('h1', { html: 'ARCANA <span>DUEL</span>' }), h('p', {}, 'オリジナルカードで遊ぶ、MTG風トレーディングカードゲーム')),
    metaGuide(S.profile),
    h('div', { class: 'menu-grid' }, items.map(([n, t, d, g]) => h('div', { class: 'menu-item', 'data-go': g }, h('div', { class: 'num' }, n), h('div', { class: 't' }, t), h('div', { class: 'd' }, d)))),
    metaTopPanels(S.profile),
  );
  metaRefreshCampaign();
  // 日付が変わっていればデイリーを更新して描き直す
  if (S.profile.daily && S.profile.daily.date !== metaToday() && S.dailyChecked !== metaToday() && (S.dailyChecked = metaToday())) loadProfile().then(() => { renderWho(); if (S.screen === 'top') renderTop(); });
}

// ---------- 対戦メニュー ----------
function deckSelect(id) {
  const sel = h('select', { id });
  for (const d of S.profile.decks) sel.append(h('option', { value: d.id }, `${d.name}（${d.count}枚）${d.errors.length ? ' ※不正' : ''}`));
  // 前回のデッキが使えない（カードを売って不正になった等）なら、使える最初のデッキを選んでおく
  // （この画面で自分で選び直したデッキは、不正でもそのまま選んで理由を出す）
  const last = localStorage.getItem('lastDeck');
  const lastDeck = S.profile.decks.find((d) => d.id === last);
  const firstOk = S.profile.decks.find((d) => !d.errors.length);
  if (lastDeck && (S.deckPicked === last || !lastDeck.errors.length || !firstOk)) sel.value = last;
  else if (firstOk) sel.value = firstOk.id;
  sel.onchange = () => { localStorage.setItem('lastDeck', sel.value); S.deckPicked = sel.value; if (S.screen === 'battle') renderBattle(); };
  return sel;
}
// 中継サーバーにつながるか（対戦メニューを開くたびに軽く確かめる。15秒以内の結果は使い回す）
function relayBadge() {
  const r = S.relay;
  if (!r || r.url !== S.profile.settings.serverUrl) return h('span', { class: 'relay-badge checking' }, '確認中…');
  return r.ok ? h('span', { class: 'relay-badge ok' }, '接続OK') : h('span', { class: 'relay-badge off', title: r.error }, '未接続');
}
function checkRelay() {
  const url = S.profile.settings.serverUrl;
  if (S.relay && S.relay.url === url && Date.now() - S.relay.at < 15000) return;
  if (S.relayChecking === url) return;
  S.relayChecking = url;
  api('/api/relay/check').then((r) => { S.relay = { ...r, url: r.url || url, at: Date.now() }; }).catch(() => { S.relay = { ok: false, url, at: Date.now(), error: '確認できませんでした' }; })
    .finally(() => { S.relayChecking = null; if (S.screen === 'battle') renderBattle(); });
}
function renderBattle() {
  const el = $('#scr-battle');
  el.innerHTML = '';
  checkRelay();
  const relay = S.relay && S.relay.url === S.profile.settings.serverUrl ? S.relay : null;
  const st = S.status;
  const sel = deckSelect('battle-deck');
  const deckId = () => sel.value;
  // 選んだデッキが不正なら、対戦を始めるボタンを押せなくして理由を出す
  const curDeck = S.profile.decks.find((d) => d.id === sel.value);
  const deckBad = !curDeck ? 'デッキがありません。デッキ作成で作ってください' : curDeck.errors.length ? `このデッキは使えません: ${curDeck.errors.join(' / ')}` : '';
  const busy = st.mode !== 'idle' || !!deckBad;
  const code = h('input', { placeholder: 'ルームコード', size: 10, style: 'text-transform:uppercase' });
  const aiPanel = h('div', { class: 'panel ai-panel' });
  el.append(
    h('h2', {}, '① 対戦'),
    h('div', { class: 'row', style: deckBad ? 'margin-bottom:6px' : 'margin-bottom:16px' }, '使用デッキ: ', sel, h('button', { 'data-go': 'deck' }, 'デッキ編集')),
    deckBad ? h('p', { class: 'deck-bad', role: 'alert' }, '⚠ ', deckBad, '（ほかのデッキを選ぶか、デッキ作成で直してください）') : null,
    h('div', { class: 'battle-grid' },
      aiPanel,
      h('div', { class: 'panel' }, h('h3', {}, '通信対戦'),
        h('p', { class: 'muted relay-line' }, `サーバー: ${S.profile.settings.serverUrl} `, relayBadge()),
        relay && relay.ok === false ? h('p', { class: 'relay-err' }, relay.error, ' ', h('button', { class: 'small', 'data-go': 'settings' }, '設定を開く')) : null,
        h('div', { class: 'row' }, h('button', { class: relay && relay.ok === false ? 'relay-off' : 'primary', disabled: busy, onclick: () => send({ t: 'online', mode: 'queue', deckId: deckId() }) }, 'ランダムマッチ')),
        h('h3', {}, '友人と対戦（ルーム）'),
        h('div', { class: 'row' }, h('button', { disabled: busy, onclick: () => send({ t: 'online', mode: 'create', deckId: deckId() }) }, 'ルームを作成')),
        h('div', { class: 'row', style: 'margin-top:8px' }, code, h('button', { disabled: busy, onclick: () => send({ t: 'online', mode: 'join', code: code.value.trim(), deckId: deckId() }) }, 'ルームに参加')))),
  );
  // ---- AI対戦: 難易度を選んでフリー対戦 / キャンペーン ----
  function drawAI() {
    aiPanel.innerHTML = '';
    const levels = (S.campaign && S.campaign.levels) || [{ key: 'easy', name: 'かんたん' }, { key: 'normal', name: 'ふつう' }, { key: 'hard', name: 'むずかしい' }];
    const LV_NOTE = { easy: 'スターターのカードだけを使う、やさしいAI。ルールを覚えたい人に。', normal: '戦闘の損得やコンバット・トリックを考えるAI。', hard: '攻撃とブロックを1手先まで読み、危険なカードから除去するAI。' };
    const cur = localStorage.getItem('aiLevel') || 'normal';
    aiPanel.append(h('h3', {}, 'AI対戦（フリー）'),
      h('div', { class: 'ai-levels', role: 'radiogroup', 'aria-label': '難易度' }, levels.map((l) => h('button', {
        class: `ai-level lv-${l.key} ${cur === l.key ? 'on' : ''}`, role: 'radio', 'aria-checked': cur === l.key ? 'true' : 'false',
        onclick: () => { localStorage.setItem('aiLevel', l.key); drawAI(); },
      }, l.name))),
      h('p', { class: 'muted ai-note' }, LV_NOTE[cur] || ''),
      h('button', { class: 'primary', disabled: busy, title: deckBad || null, onclick: () => send({ t: 'startAI', deckId: deckId(), level: cur }) }, '対戦開始'));
    if (deckBad && st.mode === 'idle') aiPanel.append(h('p', { class: 'muted ai-note deck-bad-note' }, '※ 上の「使用デッキ」で使えるデッキを選ぶと対戦を始められます'));
    const camp = S.campaign;
    aiPanel.append(h('h3', { class: 'ai-camp-title' }, 'キャンペーン'),
      h('p', { class: 'muted' }, '個性的な相手と順番に対戦します。初めて勝つと報酬がもらえます。'));
    if (!camp) { aiPanel.append(h('p', { class: 'muted' }, '読み込み中…')); return; }
    const done = camp.stages.filter((x) => x.cleared).length;
    aiPanel.append(h('div', { class: 'ai-camp-progress' }, `進行度 ${done} / ${camp.stages.length}`, h('span', { class: 'bar' }, h('i', { style: `width:${(done / camp.stages.length) * 100}%` }))));
    aiPanel.append(h('ol', { class: 'ai-stages' }, camp.stages.map((x) => h('li', { class: `ai-stage ${x.cleared ? 'cleared' : x.unlocked ? 'open' : 'locked'}` },
      h('div', { class: 'ai-stage-head' },
        h('span', { class: 'no' }, x.cleared ? '✓' : x.unlocked ? x.no : '🔒'),
        h('span', { class: 'nm' }, x.unlocked ? x.name : '？？？'),
        h('span', { class: 'cols' }, x.colors.map((c) => h('span', { class: `mana ${c}`, title: COLOR_JA[c] }))),
        h('span', { class: `lv lv-${x.level}` }, x.levelName)),
      x.unlocked ? h('div', { class: 'ai-stage-flavor' }, x.flavor) : h('div', { class: 'ai-stage-flavor muted' }, '前のステージに勝つと挑戦できます'),
      h('div', { class: 'ai-stage-foot' },
        h('span', { class: 'rw' }, x.cleared ? `報酬（受け取り済み）: ${x.reward}` : `初回クリア報酬: ${x.reward}`),
        x.unlocked ? h('button', { class: x.cleared ? '' : 'primary', disabled: busy, onclick: () => send({ t: 'startAI', deckId: deckId(), stage: x.id }) }, x.cleared ? '再挑戦' : '挑戦する') : null)))));
  }
  drawAI();
  api('/api/campaign').then((c) => { if (c && c.stages) { S.campaign = c; if (S.screen === 'battle') drawAI(); } }).catch(() => {});
  if (st.mode === 'searching') {
    el.append(h('div', { class: 'status-box' }, st.code ? h('div', {}, 'ルームコード: ', h('span', { class: 'code' }, st.code)) : null,
      h('div', {}, st.text || '接続中…'), h('button', { style: 'margin-top:10px', onclick: () => send({ t: 'cancel' }) }, 'キャンセル')));
  }
}

// ---------- デッキ作成 ----------
// 保存済みのデッキから編集用のコピーを作る（saved: 保存済みの状態。未保存の変更があるかの判定に使う）
function deckEditFrom(d) {
  const e = d ? { id: d.id, name: d.name, cards: { ...d.cards } } : { id: null, name: '新しいデッキ', cards: {} };
  e.saved = deckSig(e);
  return e;
}
const deckSig = (d) => JSON.stringify([d.name, Object.entries(d.cards).filter(([, n]) => n > 0).sort()]);
// 編集中のデッキに保存していない変更があるか（何も入れていない新しいデッキは変更なしとみなす）
function deckDirty() {
  const de = S.deckEdit;
  if (!de) return false;
  if (!de.id && !Object.keys(de.cards).length) return false;
  return deckSig(de) !== de.saved;
}
// 未保存の変更を捨ててよいか確認する（変更がなければそのまま true）
function confirmDiscardDeck() {
  if (!deckDirty()) return true;
  if (!confirm(`デッキ「${S.deckEdit.name}」に保存していない変更があります。\n変更を破棄してよろしいですか？`)) return false;
  // 破棄: 次に開いたときは保存済みの状態から始める
  const d = S.deckEdit.id && S.profile.decks.find((x) => x.id === S.deckEdit.id);
  S.deckEdit = d ? deckEditFrom(d) : null;
  return true;
}
window.addEventListener('beforeunload', (e) => { if (S.screen === 'deck' && deckDirty()) { e.preventDefault(); e.returnValue = ''; } });
// 土地が出せる色（基本土地はサブタイプ、ほかは「{T}：…を加える」の文から読む。使い道が限られるマナは数えない）
const BASIC_COLOR = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
function landColors(c) {
  const out = new Set();
  for (const st of c.subtypes || []) if (BASIC_COLOR[st]) out.add(BASIC_COLOR[st]);
  for (const line of String(c.text || '').split('\n')) {
    if (!line.includes('加える') || /しか(支払え|使え)/.test(line)) continue;
    if (/好きな色/.test(line)) 'WUBRG'.split('').forEach((x) => out.add(x));
    for (const m of line.match(/\{[WUBRG]\}/g) || []) out.add(m[1]);
  }
  return out;
}
function renderDeck() {
  closeSheet();
  const el = $('#scr-deck');
  el.innerHTML = '';
  if (!S.deckEdit) S.deckEdit = deckEditFrom(S.profile.decks[0]);
  const de = S.deckEdit;
  const f = S.deckFilter;
  const left = h('div');
  const right = h('div', { class: 'panel deck-panel' });
  const layout = h('div', { class: 'deck-layout' }, left, right);
  // スマホ: デッキリストは画面下のバーから開くシートに表示する
  const barCount = h('b', {});
  const bar = h('div', { class: 'deck-bar' }, barCount,
    h('button', { onclick: () => openSheet('デッキリスト', right, () => layout.append(right), 'deck') }, 'リストを開く'),
    h('button', { class: 'primary', onclick: () => saveDeck() }, '保存'));
  el.append(layout, bar);

  // フィルタ
  const q = h('input', { placeholder: 'カード名・テキスト検索', value: f.q, oninput: (e) => { f.q = e.target.value; drawGrid(); } });
  const typeSel = h('select', { onchange: (e) => { f.type = e.target.value; drawGrid(); } }, h('option', { value: '' }, '全タイプ'), Object.entries(TYPE_JA).map(([k, v]) => h('option', { value: k, selected: f.type === k }, v)));
  const colorBtns = ['W', 'U', 'B', 'R', 'G', 'C'].map((c) => h('button', { class: `cbtn c-${c} ${f.colors.has(c) ? 'on' : ''}`, title: `${COLOR_JA[c]}のカードで絞り込む`, 'aria-pressed': String(f.colors.has(c)), onclick: (e) => { f.colors.has(c) ? f.colors.delete(c) : f.colors.add(c); e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(f.colors.has(c))); drawGrid(); } }, COLOR_JA[c]));
  const owned = h('label', {}, h('input', { type: 'checkbox', checked: f.owned, onchange: (e) => { f.owned = e.target.checked; drawGrid(); } }), ' 所持カードのみ');
  const grid = h('div', { class: 'grid deck-grid' });
  left.append(h('div', { class: 'filters' }, h('h2', { style: 'margin:0 10px 0 0' }, '② デッキ作成'), q, typeSel, colorBtns, owned, h('span', { class: 'muted hint', style: 'font-size:12px' }, NO_HOVER.matches ? 'タップ: 追加 / −: 減らす / 長押し: 拡大' : 'クリック: 追加 / 右クリック: 削除')), grid);

  const inDeck = (id) => de.cards[id] || 0;
  const add = (c, n) => {
    const cur = inDeck(c.id);
    const next = cur + n;
    if (next < 0) return;
    if (n > 0 && !c.basic) {
      if (next > S.rules.maxCopies) return toast(`同名カードは${S.rules.maxCopies}枚までです`);
      if (next > c.owned) return toast(`所持数が足りません（${c.owned}枚所持）`);
    }
    if (next === 0) delete de.cards[c.id]; else de.cards[c.id] = next;
    drawGrid(); drawList();
  };

  function drawGrid() {
    grid.innerHTML = '';
    const ql = f.q.toLowerCase();
    const list = S.cards.filter((c) => {
      if (f.owned && !c.owned && !c.basic) return false;
      if (f.type && !c.types.includes(f.type)) return false;
      if (f.colors.size) {
        const cols = c.colors.length ? c.colors : ['C'];
        if (!cols.some((x) => f.colors.has(x))) return false;
      }
      if (ql && !(c.name.toLowerCase().includes(ql) || c.text.toLowerCase().includes(ql) || c.subtypes.join(' ').toLowerCase().includes(ql))) return false;
      return true;
    }).sort((a, b) => (a.basic - b.basic) || (a.colors.join('') || 'Z').localeCompare(b.colors.join('') || 'Z') || a.mv - b.mv || a.name.localeCompare(b.name));
    for (const c of list) {
      const n = inDeck(c.id);
      const cell = h('div', { class: `cell ${!c.owned && !c.basic ? 'unowned' : ''}` },
        cardEl(c, { w: 150, onclick: () => add(c, 1), oncontextmenu: (e) => { e.preventDefault(); if (lastPointerType === 'mouse') add(c, -1); } }),
        n ? h('div', { class: 'count-badge' }, '×' + n) : null,
        h('div', { class: 'under' },
          h('button', { class: 'qty', disabled: !n, 'aria-label': `${c.name}を1枚減らす`, onclick: () => add(c, -1) }, '−'),
          h('span', {}, c.basic ? '基本土地' : `所持 ${c.owned}`),
          h('button', { class: 'qty', 'aria-label': `${c.name}を1枚追加`, onclick: () => add(c, 1) }, '+')));
      grid.append(cell);
    }
    if (!list.length) grid.append(h('p', { class: 'muted' }, '該当するカードがありません'));
  }

  function drawList() {
    right.innerHTML = '';
    const sel = h('select', { 'aria-label': '編集するデッキ', onchange: (e) => {
      if (!confirmDiscardDeck()) { e.target.value = de.id || ''; return; }
      const d = S.profile.decks.find((x) => x.id === e.target.value);
      S.deckEdit = deckEditFrom(d);
      renderDeck();
    } }, S.profile.decks.map((d) => h('option', { value: d.id, selected: d.id === de.id }, d.name)), h('option', { value: '', selected: !de.id }, '＋ 新しいデッキ'));
    const name = h('input', { value: de.name, style: 'width:100%', 'aria-label': 'デッキ名', onchange: () => drawList(), oninput: (e) => { de.name = e.target.value; } });
    const total = Object.values(de.cards).reduce((a, b) => a + b, 0);
    const entries = Object.entries(de.cards).map(([id, n]) => ({ c: S.cardMap[id], n })).filter((x) => x.c);
    const groups = {};
    for (const e of entries) {
      const t = e.c.types.includes('Creature') ? 'Creature' : e.c.types.includes('Land') ? 'Land' : 'Spell';
      (groups[t] = groups[t] || []).push(e);
    }
    const curve = new Array(8).fill(0);
    entries.forEach((e) => { if (!e.c.types.includes('Land')) curve[Math.min(7, e.c.mv)] += e.n; });
    const mx = Math.max(1, ...curve);
    const errs = [];
    barCount.textContent = `デッキ ${total}/${S.rules.minCards}${deckDirty() ? '・未保存' : ''}`;
    barCount.className = total >= S.rules.minCards ? 'ok' : 'ng';
    if (total < S.rules.minCards) errs.push(`${S.rules.minCards}枚以上必要です（あと${S.rules.minCards - total}枚）`);
    // 色ごとのマナ・シンボルの数と、その色を出せる土地の枚数。土地のない色は警告する
    const pips = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    const srcs = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const { c, n } of entries) {
      if (c.types.includes('Land')) { for (const x of landColors(c)) srcs[x] += n; continue; }
      for (const m of String(c.cost || '').match(/[WUBRG]/g) || []) pips[m] += n;
    }
    const used = Object.keys(pips).filter((x) => pips[x] > 0);
    const lacking = used.filter((x) => !srcs[x]);
    const manaInfo = used.length ? h('div', { class: 'mana-info' },
      h('table', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'マナ・シンボル'), h('th', {}, 'その色の土地')),
        used.map((x) => h('tr', { class: srcs[x] ? '' : 'ng' }, h('td', { html: `<span class="mana ${x}"></span> ${COLOR_JA[x]}` }), h('td', {}, pips[x]), h('td', {}, srcs[x] ? srcs[x] + '枚' : 'なし')))),
      lacking.length ? h('div', { class: 'color-warn' }, `⚠ 色の警告: ${lacking.map((x) => COLOR_JA[x]).join('・')}のマナを出せる土地がありません（その色のカードを唱えられません）`) : null) : null;
    // スマホの下部バーにも色の警告を短く出す
    if (lacking.length) { barCount.textContent += ` ⚠${lacking.map((x) => COLOR_JA[x]).join('')}の土地なし`; barCount.className = 'ng'; }
    right.append(
      h('div', { class: 'row' }, sel),
      h('div', { style: 'margin:10px 0' }, name),
      h('div', { class: 'row' }, h('b', { style: 'font-size:18px' }, `${total} 枚`), h('span', { class: 'muted' }, `（最低${S.rules.minCards}枚・同名${S.rules.maxCopies}枚まで）`)),
      h('div', { class: 'curve' }, curve.map((n, i) => h('div', { style: `height:${(n / mx) * 100}%`, title: `${n}枚` }, h('span', {}, i === 7 ? '7+' : i)))),
      h('div', { style: 'height:12px' }),
      errs.length ? h('div', { class: 'errors' }, errs.join(' / ')) : h('div', { class: 'oklabel' }, '✓ デッキ枚数OK'),
      manaInfo || '',
      deckDirty() ? h('div', { class: 'dirty-note' }, '● 保存していない変更があります') : '',
      h('div', { class: 'deck-list' }, [['Creature', 'クリーチャー'], ['Spell', '呪文'], ['Land', '土地']].map(([k, label]) => groups[k] ? [
        h('h3', {}, `${label}（${groups[k].reduce((a, b) => a + b.n, 0)}）`),
        groups[k].sort((a, b) => a.c.mv - b.c.mv).map(({ c, n }) => {
          const line = h('div', { class: 'line' }, h('b', {}, n), h('span', { class: 'nm' }, c.name), h('span', { html: manaHtml(c.cost) }),
            h('button', { onclick: () => add(c, -1) }, '−'), h('button', { onclick: () => add(c, 1) }, '+'));
          line.addEventListener('mouseenter', () => {});
          return line;
        }),
      ] : null)),
      h('div', { class: 'row', style: 'margin-top:16px' },
        h('button', { class: 'primary', onclick: saveDeck }, '保存'),
        de.id ? h('button', { class: 'danger', onclick: delDeck }, '削除') : null,
        h('button', { onclick: autoLands }, '土地を自動調整')),
    );
  }
  async function saveDeck() {
    let r;
    try { r = await api('/api/decks', 'POST', { id: de.id, name: de.name, cards: de.cards }); } catch (e) { r = null; }
    if (!r || !r.ok || !r.deck) { SFX.play('error'); toast('保存できませんでした: ' + ((r && r.error) || '通信エラー')); return; }
    de.id = r.deck.id;
    de.name = r.deck.name;
    de.saved = deckSig(de);
    await loadProfile().catch(() => {});
    const errors = r.errors || [];
    toast(errors.length ? '保存しました（注意: ' + errors.join(' / ') + '）' : '保存しました', errors.length ? '' : 'info');
    drawList();
  }
  async function delDeck() {
    if (!confirm(`デッキ「${de.name}」を削除しますか？`)) return;
    let r;
    try { r = await api('/api/decks/' + encodeURIComponent(de.id), 'DELETE'); } catch (e) { r = null; }
    if (!r || !r.ok) { SFX.play('error'); toast('削除できませんでした: ' + ((r && r.error) || '通信エラー')); return; }
    await loadProfile().catch(() => {});
    S.deckEdit = null;
    renderDeck();
  }
  function autoLands() {
    // 色の比率に応じて基本土地を配分（合計 minCards 枚になるよう）
    const basics = S.cards.filter((c) => c.basic);
    for (const b of basics) delete de.cards[b.id];
    const spells = Object.entries(de.cards).reduce((a, [, n]) => a + n, 0);
    const pips = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const [id, n] of Object.entries(de.cards)) for (const m of (S.cardMap[id].cost.match(/[WUBRG]/g) || [])) pips[m] += n;
    const totalPips = Object.values(pips).reduce((a, b) => a + b, 0) || 1;
    const lands = Math.max(0, S.rules.minCards - spells);
    const sub = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
    let given = 0;
    const cols = Object.keys(pips).filter((c) => pips[c] > 0).sort((a, b) => pips[b] - pips[a]);
    cols.forEach((c, i) => {
      const land = basics.find((b) => b.subtypes.includes(sub[c]));
      if (!land) return;
      const n = i === cols.length - 1 ? lands - given : Math.round((lands * pips[c]) / totalPips);
      if (n > 0) { de.cards[land.id] = n; given += n; }
    });
    drawGrid(); drawList();
  }
  drawGrid();
  drawList();
}

// ---------- ショップ ----------
function renderShop() {
  const el = $('#scr-shop');
  el.innerHTML = '';
  const tab = (k, l) => h('button', { class: S.shopTab === k ? 'on' : '', onclick: () => { S.shopTab = k; renderShop(); } }, l);
  el.append(h('h2', {}, '③ カード入手・売却'), h('div', { class: 'tabs' }, tab('pack', 'ブースターパック'), tab('buy', 'シングル購入'), tab('sell', '売却')));
  const refresh = async () => { await Promise.all([loadProfile(), loadCards()]); renderWho(); renderShop(); };
  if (S.shopTab === 'pack') {
    for (const s of metaPackOrder(S.sets.filter((x) => x.packable !== false))) {
      el.append(h('div', { class: 'panel pack m-shop-pack', style: 'margin-bottom:12px' },
        metaPackArt(s),
        h('div', { class: 'm-shop-info' }, h('b', {}, s.name), h('div', { class: 'muted' }, metaSetCountText(s), ' / 1パック8枚（コモン5・アンコモン2・レア以上1）'), s.description ? h('div', { class: 'muted m-shop-desc' }, s.description) : null, metaSetProgress(s.code)),
        h('button', { class: 'primary m-shop-buy', disabled: S.profile.gold < S.packPrice, onclick: () => metaBuyPack(s) }, `購入（${S.packPrice} G）`)));
    }
    if (S.lastPack && S.lastPack.cards) {
      const fresh = S.lastPack.cards.filter((id, i) => !S.lastPack.before[id] && S.lastPack.cards.indexOf(id) === i).length;
      el.append(h('h3', { class: 'm-last-h' }, '前回の開封結果', fresh ? h('span', { class: 'm-sub' }, `新しいカード ${fresh}種類`) : null,
        h('button', { class: 'small m-last-open', onclick: () => metaPackModal(S.lastPack, { set: S.lastPack.set, revealed: true }) }, '大きく見る')),
        h('div', { class: 'grid reveal' }, S.lastPack.cards.map((id, i) => metaPackCard(id, i, S.lastPack))));
    }
  } else {
    const buy = S.shopTab === 'buy';
    const keep = S.profile.shopRules.sellKeep;
    // 売却は初期状態では余り（5枚目以降）だけを出す。「すべて」で4枚目までのカードも出す
    let list = S.cards.filter((c) => !c.basic && (buy || c.owned > 0)).sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
    if (!buy) {
      el.append(metaSellNote());
      const spareN = list.filter((c) => c.owned > keep).length;
      const ft = (k, l) => h('button', { class: !!S.sellAll === k ? 'on' : '', 'aria-pressed': !!S.sellAll === k ? 'true' : 'false', onclick: () => { S.sellAll = k; renderShop(); } }, l);
      el.append(h('div', { class: 'tabs m-sellfilter' }, ft(false, `余りのみ（${keep + 1}枚目以降）${spareN}`), ft(true, `すべての所持カード ${list.length}`)));
      if (!S.sellAll) list = list.filter((c) => c.owned > keep);
      // 余りの多いカードを先に、その中では売値の高い順
      list.sort((a, b) => (b.owned > keep) - (a.owned > keep) || (b.owned - keep) - (a.owned - keep) || b.sellPrice - a.sellPrice || a.name.localeCompare(b.name));
    }
    if (!list.length) el.append(h('p', { class: 'muted' }, buy ? '購入できるカードがありません' : S.sellAll ? '売却できるカードがありません' : `余っているカード（${keep + 1}枚目以降）はありません。4枚目までのカードを売るときは「すべての所持カード」を選んでください`));
    el.append(h('div', { class: 'grid' }, list.map((c) => {
      const used = buy ? 0 : Math.max(0, ...metaDeckUsage(c.id).map((d) => d.n));
      const risky = !buy && (c.sellRisk || []).length > 0;
      return h('div', { class: 'cell' }, cardEl(c, { w: 150 }),
      h('div', { class: 'under' }, `所持 ${c.owned}`, !buy && c.owned > keep ? h('span', { class: 'm-extra' }, ` 余り${c.owned - keep}`) : null),
      used ? h('div', { class: 'under m-inuse' + (c.owned <= used ? ' warn' : ''), title: metaDeckUsage(c.id).map((d) => `${d.name}: ${d.n}枚`).join('\n') }, `デッキで使用中 ${used}枚`) : null,
      h('div', { class: 'row', style: 'justify-content:center;margin-top:4px' },
        h('button', { class: risky ? 'm-sell-risky' : '', title: risky ? '売る前に確認します' : null, onclick: async (e) => {
          const b = e.currentTarget;
          if (b.disabled) return;
          b.disabled = true;
          try {
            const r = buy ? await api('/api/shop/buy', 'POST', { id: c.id }) : await metaSell(c);
            if (!r) return;
            if (!r.ok) return toast(r.error);
            if (r.warning) toast(r.warning);
            if (buy) metaToastAchievements(r.achievements); else { SFX.play('coin'); metaSoldToast(c, r, refresh); }
            await refresh();
          } finally { b.disabled = false; }
        } }, buy ? `購入 ${c.price} G` : `売却 +${c.sellPrice} G${risky ? ' …' : ''}`)));
    })));
  }
}

// ---------- 設定・インポート ----------
function renderSettings() {
  const el = $('#scr-settings');
  el.innerHTML = '';
  const p = S.profile;
  const name = h('input', { value: p.name });
  const url = h('input', { value: p.settings.serverUrl, size: 36 });
  const stopAll = h('input', { type: 'checkbox', checked: !!p.settings.stopAll });
  const result = h('div');
  const folder = h('input', { type: 'file', webkitdirectory: true, multiple: true });
  const files = h('input', { type: 'file', multiple: true, accept: '.json,image/*' });
  const doImport = async (fileList) => {
    result.innerHTML = '';
    const arr = [...fileList];
    const setFile = arr.find((f) => f.name === 'set.json') || arr.find((f) => f.name.endsWith('.json'));
    if (!setFile) return result.append(h('div', { class: 'errors' }, 'set.json が見つかりません'));
    const base = (setFile.webkitRelativePath || setFile.name).split('/').slice(0, -1).join('/');
    const readText = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsText(f); });
    const readUrl = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    const fileMap = {};
    for (const f of arr) {
      if (f === setFile || !/\.(png|jpe?g|webp|gif|svg)$/i.test(f.name)) continue;
      let rel = f.webkitRelativePath || f.name;
      if (base && rel.startsWith(base + '/')) rel = rel.slice(base.length + 1);
      fileMap[rel] = await readUrl(f);
      if (!f.webkitRelativePath) fileMap['images/' + f.name] = fileMap[rel];
    }
    let setJson;
    try { setJson = JSON.parse(await readText(setFile)); } catch (e) { return result.append(h('div', { class: 'errors' }, 'JSONの構文エラー: ' + e.message)); }
    const r = await api('/api/import', 'POST', { setJson, files: fileMap });
    if (r.ok) {
      result.append(h('div', { class: 'oklabel' }, `✓ 「${r.set.name}」(${r.set.code}) を ${r.cardCount}枚 インポートしました`));
      await Promise.all([loadCards(), loadProfile()]);
      renderWho();
      setTimeout(renderSettings, 1500);
    } else result.append(h('div', { class: 'errors' }, h('b', {}, 'インポートに失敗しました'), h('ul', {}, (r.errors || []).slice(0, 30).map((e) => h('li', {}, e)))));
    if (r.warnings && r.warnings.length) result.append(h('details', {}, h('summary', { class: 'muted' }, `警告 ${r.warnings.length}件`), h('ul', { class: 'muted' }, r.warnings.map((w) => h('li', {}, w)))));
  };
  folder.onchange = () => doImport(folder.files);
  files.onchange = () => doImport(files.files);
  el.append(
    h('h2', {}, '設定・カードインポート'),
    h('div', { class: 'battle-grid' },
      h('div', { class: 'panel' }, h('h3', {}, 'プレイヤー設定'),
        h('div', { class: 'row' }, 'プレイヤー名 ', name),
        h('div', { class: 'row', style: 'margin-top:8px' }, '中継サーバーURL ', url),
        h('div', { class: 'muted', style: 'font-size:12px;margin:4px 0' }, '例: ws://192.168.1.10:7700 / wss://relay.example.com'),
        h('label', { class: 'row', style: 'margin-top:8px' }, stopAll, '全てのステップで優先権を止める（上級者向け）'),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: SFX.on, onchange: (e) => { SFX.on = e.target.checked; renderSfxToggle(); SFX.play('click'); } }), '効果音'),
          h('span', { class: 'muted' }, '音量'),
          h('input', { type: 'range', min: 0, max: 100, value: Math.round(SFX.vol * 100), oninput: (e) => { SFX.vol = e.target.value / 100; }, onchange: () => SFX.play('cast') })),
        h('div', { class: 'muted', style: 'font-size:12px' }, '効果音の設定はこの端末のブラウザに保存され、すぐに反映されます'),
        h('button', { class: 'primary', style: 'margin-top:12px', onclick: async () => {
          await api('/api/profile', 'POST', { name: name.value, settings: { serverUrl: url.value.trim(), stopAll: stopAll.checked } });
          await loadProfile(); renderWho(); toast('保存しました', 'info');
        } }, '保存')),
      h('div', { class: 'panel' }, h('h3', {}, 'オリジナルカードのインポート'),
        h('p', { class: 'muted', style: 'font-size:13px' }, 'set.json と画像を含むフォルダを選択してください。形式は ', h('a', { href: '/docs/カードインポート仕様.md', target: '_blank', style: 'color:var(--accent)' }, 'カードインポート仕様'), ' を参照。'),
        h('div', { class: 'row' }, 'フォルダ選択: ', folder),
        h('div', { class: 'row', style: 'margin-top:6px' }, 'ファイル選択: ', files),
        result)),
    h('h3', {}, '読み込み済みセット'),
    h('div', { class: 'panel' }, S.sets.map((s) => h('div', { class: 'row', style: 'padding:6px 0;border-bottom:1px solid var(--line)' },
      h('b', { style: 'min-width:60px' }, s.code), h('span', { style: 'flex:1' }, `${s.name}  v${s.version || '-'}  ${s.author ? '/ ' + s.author : ''}  （${s.cardCount}枚）`),
      s.builtin ? h('span', { class: 'muted' }, '同梱') : h('button', { class: 'danger', onclick: async () => {
        if (!confirm(`セット ${s.code} を削除しますか？（所持数データは残ります）`)) return;
        await api('/api/sets/' + encodeURIComponent(s.code), 'DELETE');
        await loadCards(); renderSettings();
      } }, '削除'))),
    (S.loadErrors || []).length ? h('div', { class: 'errors' }, '読み込みエラー: ', S.loadErrors.map((e) => h('div', {}, `${e.dir}: ${e.errors.join(' / ')}`))) : null),
  );
}

// ---------- ゲーム画面 ----------

// ---------- 対象の候補 ----------
// 自分のものを対象にしたい効果か（強化・回復など）。分からなければ相手のものを先に出す
function beneficialSource(c) {
  const t = String((c && c.text) || '');
  if (!t) return false;
  if (/ダメージ|破壊|追放|-\d+\/-\d+|タップする|手札に戻す|オーナーの手札|捨て|生け贄|打ち消す|ブロックできない/.test(t)) return false;
  return /\+\d+\/\+\d+|カウンターを|を得る|アンタップ|ライフを\d+点得る|破壊されない|呪禁/.test(t);
}
// 対象の候補（ID）を、ボタンに出す文と並び順に変える
function targetChips(v, ids, srcCard) {
  const me = v.you;
  const list = ids.map((id) => {
    if (id[0] === 'p') {
      const i = +id.slice(1);
      const pl = v.players[i];
      const mine = i === me;
      return { id, mine, kind: 0, label: mine ? `あなた（ライフ${pl.life}）` : `相手プレイヤー（ライフ${pl.life}）`, title: pl.name };
    }
    let c = v.battlefield.find((x) => x.id === id);
    let where = '';
    let owner = c ? c.controller : null;
    if (!c) {
      const st = v.stack.find((s) => s.card && s.card.id === id);
      if (st) { c = st.card; owner = st.controller; where = 'スタック'; }
    }
    if (!c) {
      const pi = v.players.findIndex((p) => p.graveyard.some((x) => x.id === id));
      if (pi >= 0) { c = v.players[pi].graveyard.find((x) => x.id === id); owner = pi; where = '墓地'; }
    }
    if (!c) return { id, mine: false, kind: 3, label: id, title: id };
    const mine = owner === me;
    const pt = c.power !== undefined && c.power !== null ? ` ${c.power}/${c.toughness}` : '';
    const dmg = c.damage && !where ? `（ダメージ${c.damage}）` : '';
    const tp = !where && c.tapped ? '（タップ）' : '';
    // 戦闘中の状態と、ついているオーラ・装備品
    const atk = !where && v.combat && v.combat.attackers.find((a) => a.id === c.id);
    const blk = !where && v.combat && v.combat.attackers.some((a) => a.blockers.includes(c.id));
    const combat = atk ? (atk.blockers.length ? '［攻撃中・ブロックされた］' : '［攻撃中］') : blk ? '［ブロック中］' : '';
    const att = where ? [] : v.battlefield.filter((x) => x.attachedTo === c.id);
    const isEq = (x) => (x.subtypes || []).includes('Equipment') || /装備品/.test(x.typeLine || '');
    const attTxt = att.length ? `（${[att.some(isEq) ? '+装備' : null, att.some((x) => !isEq(x)) ? '+オーラ' : null].filter(Boolean).join('')}）` : '';
    const label = `${mine ? 'あなた' : '相手'}${where ? 'の' + where : ''}：${c.name}${pt}${dmg}${tp}${combat}${attTxt}`;
    return { id, mine, kind: where ? 2 : 1, label, title: c.text || c.name, card: c };
  });
  // 名前も状態も同じものが残る場合は番号をつけて区別する（押す前に盤面のカードが光るので位置で見分けられる）
  const seen = {};
  for (const t of list) { seen[t.label] = (seen[t.label] || 0) + 1; }
  const idx = {};
  for (const t of list) if (seen[t.label] > 1) { idx[t.label] = (idx[t.label] || 0) + 1; t.label += ` #${idx[t.label]}`; }
  const ownFirst = beneficialSource(srcCard);
  // 並び: 相手のもの → 自分のもの（強化などは逆）。それぞれパーマネント → プレイヤー → スタック・墓地
  const rank = (t) => (t.mine === ownFirst ? 0 : 10) + [1, 0, 2, 3][t.kind];
  return list.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map((x) => x.t);
}
// 候補のボタンに触れている間、盤面の対応するカード（プレイヤーの情報バー）を目立たせる
function hlTarget(id, on) {
  for (const el of document.querySelectorAll('#scr-game [data-tid]')) {
    if (el.matches('button')) continue;
    if (el.dataset.tid.split(' ').includes(id)) el.classList.toggle('tgt-hl', on);
  }
}
// 送った直後も、返事の画面が届くまでの連打で同じ操作を2回送らないように少しのあいだ操作欄を止める
const act = (action) => { send({ t: 'action', action }); if (action.type !== 'setStops') actGuardUpdate(); };
const STEP_NAME = Object.fromEntries(STEP_SHORT);
const STEP_ORDER = STEP_SHORT.map(([k]) => k);
// 「次へ」ボタンに、押したあとどこへ進むかを書く
function passLabel(v) {
  const me = v.you;
  const myTurn = v.active === me;
  if (myTurn && v.step === 'main1') {
    const canAttack = v.battlefield.some((c) => c.controller === me && (c.types || []).includes('Creature') && !c.tapped && !c.sick);
    return canAttack ? '戦闘へ（攻撃を選ぶ）' : '次へ（第2メイン）';
  }
  if (myTurn && (v.step === 'main2' || v.step === 'end')) return 'ターン終了';
  if (!myTurn && v.step === 'end') return '次へ（あなたのターン）';
  const i = STEP_ORDER.indexOf(v.step === 'firstStrikeDamage' ? 'combatDamage' : v.step);
  const next = i >= 0 && i < STEP_ORDER.length - 1 ? STEP_NAME[STEP_ORDER[i + 1]] : null;
  return next ? `次へ（${next}）` : '次へ';
}
const actionLabel = (a) => (a.type === 'playLand' ? '土地を置く' : a.type === 'cast' ? (a.slots && a.slots.length ? '唱える（対象を選ぶ）' : '唱える') : a.type === 'activate' ? `能力を起動: ${a.cost}` : '使う');
MOBILE_MQ.addEventListener('change', () => { if (S.screen === 'game') renderGame(); });
LANDSCAPE_MQ.addEventListener('change', () => { if (S.screen === 'game') renderGame(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#zoom').classList.contains('hidden')) { closeZoom(); return; }
  if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return; }
  if (S.screen !== 'game' || !S.ui) return;
  if (S.ui.handSel || (S.ui.pending && S.ui.pending.kind === 'action')) { S.ui = {}; renderGame(); }
});

function gameMenuBody(v) {
  const log = h('div', { class: 'log' }, v.log.slice().reverse().map((l) => h('div', {}, l)));
  return [h('div', { class: 'tools' }, ...gameTools(v, true)), h('h3', {}, 'ログ'), log];
}
function gameTools(v, inSheet) {
  const stopAll = h('label', {}, h('input', { type: 'checkbox', checked: v.stops.length > 10, onchange: (e) => {
    const all = []; for (const [k] of STEP_SHORT) all.push('my_' + k, 'opp_' + k);
    act({ type: 'setStops', stops: e.target.checked ? all : ['my_main1', 'my_main2', 'my_declareBlockers', 'opp_declareAttackers', 'opp_declareBlockers', 'opp_end'] });
  } }), ' 全ステップで停止');
  const sfx = inSheet ? h('label', {}, h('input', { type: 'checkbox', checked: SFX.on, onchange: (e) => { SFX.on = e.target.checked; renderSfxToggle(); } }), ' 効果音') : null;
  const end = v.winner === null
    ? h('button', { class: 'danger', onclick: () => { if (confirm('投了しますか？')) { closeSheet(); act({ type: 'concede' }); } } }, '投了')
    : h('button', { class: 'primary', onclick: () => leaveFinishedMatch('top') }, 'トップへ戻る');
  return [stopAll, sfx, end];
}

function renderGame() {
  const el = $('#scr-game');
  const v = S.view;
  el.innerHTML = '';
  if (!v) { el.append(h('div', { style: 'padding:40px' }, '対戦準備中…')); return; }
  const mobile = isMobile();
  const me = v.you;
  const op = 1 - me;
  const ui = S.ui;
  const dec = v.decision && v.decision.kind !== 'waiting' ? v.decision : null;
  const myHand = v.players[me].hand || [];

  // 現在の「対象選択」状態
  const targeting = ui.pending ? ui.pending
    : dec && dec.kind === 'targets' ? { kind: 'trigger', slots: dec.slots, chosen: ui.chosen || [] }
    : dec && dec.kind === 'choosePermanent' ? { kind: 'choosePerm', slots: [{ spec: 'permanent', label: 'コントロールを渡すパーマネント', options: dec.options }], chosen: [] }
    : null;
  const curSlot = targeting ? targeting.slots[targeting.chosen.length] : null;
  const isTarget = (id) => curSlot && curSlot.options.includes(id);
  const pickTarget = (id) => {
    targeting.chosen.push(id);
    if (targeting.chosen.length >= targeting.slots.length) {
      if (targeting.kind === 'choosePerm') act({ type: 'choosePermanent', id: targeting.chosen[0] });
      else if (targeting.kind === 'trigger') act({ type: 'chooseTargets', targets: targeting.chosen });
      else act({ ...targeting.action, targets: targeting.chosen });
      S.ui = {};
    } else if (targeting.kind === 'trigger') ui.chosen = targeting.chosen;
    renderGame();
  };

  const actionsFor = (id) => v.actions.filter((a) => a.cardId === id || a.permId === id);
  const startAction = (a) => {
    $('#menu').classList.add('hidden');
    const base = a.type === 'cast' ? { type: 'cast', cardId: a.cardId } : a.type === 'activate' ? { type: 'activate', permId: a.permId, index: a.index } : a;
    if (a.slots && a.slots.length) { S.ui = { pending: { kind: 'action', action: base, slots: a.slots, chosen: [] } }; renderGame(); } else { S.ui.handSel = null; act(base); }
  };
  const showMenu = (ev, items) => {
    const m = $('#menu');
    m.innerHTML = '';
    for (const [label, fn] of items) m.append(h('button', { onclick: (e) => { e.stopPropagation(); m.classList.add('hidden'); fn(); } }, label));
    m.style.left = Math.max(4, Math.min(ev.clientX, innerWidth - 200)) + 'px';
    m.style.top = Math.max(4, Math.min(ev.clientY, innerHeight - 44 * items.length - 10)) + 'px';
    m.classList.remove('hidden');
    ev.stopPropagation();
  };

  const attackers = v.combat ? v.combat.attackers : [];
  const attackerIds = new Set(attackers.map((a) => a.id));
  const atkNum = {};
  attackers.forEach((a, i) => { atkNum[a.id] = circled(i); });
  const blockMap = {};
  attackers.forEach((a) => a.blockers.forEach((b) => { blockMap[b] = a.id; }));
  const nameOf = (id) => (v.battlefield.find((c) => c.id === id) || {}).name || '';
  // ブロックの適正（エンジンが decision.legal / illegal / minBlockers で教えてくれる）
  const bdec = dec && dec.kind === 'blockers' ? dec : null;
  const legalFor = (b) => (bdec && bdec.legal ? bdec.legal[b] || [] : bdec ? bdec.attackers : []);
  const illegalWhy = (b, a) => (bdec && bdec.legal && !(bdec.legal[b] || []).includes(a) ? (bdec.illegal && bdec.illegal[b] && bdec.illegal[b][a]) || 'このクリーチャーではブロックできません' : null);
  const blockReason = (b) => { const m = bdec && bdec.illegal && bdec.illegal[b]; const r = m ? [...new Set(Object.values(m))] : []; return r.length === 1 ? r[0] : ''; };
  const minNeed = (a) => (bdec && bdec.minBlockers && bdec.minBlockers[a]) || 1;
  const atkName = (id) => (atkNum[id] || '') + nameOf(id);

  // 手札で選んでいるカード（1回目のクリックで選び、2回目かボタンで使う）
  const selActs = ui.handSel && !targeting && !dec ? actionsFor(ui.handSel) : [];
  if (ui.handSel && !selActs.length) ui.handSel = null;
  const selCard = ui.handSel ? myHand.find((c) => c.id === ui.handSel) : null;
  const handUsable = !targeting && !dec && v.priority === me && myHand.some((c) => actionsFor(c.id).length);

  // パーマネント描画
  const permEl = (c) => {
    const mine = c.controller === me;
    const acts = mine ? actionsFor(c.id) : [];
    const canMana = mine && (c.manaColors || c.manaColorsArtifact) && !c.tapped && v.priority === me && !v.decision;
    let cls = 'slot';
    if (c.tapped) cls += ' tapped';
    if (attackerIds.has(c.id)) cls += ' attacking';
    if (blockMap[c.id]) cls += ' blocking';
    let label = null;
    let onclick = null;
    if (targeting) {
      if (isTarget(c.id)) { cls += ' targetable'; onclick = () => pickTarget(c.id); }
      if (targeting.kind === 'action' && targeting.action.permId === c.id) cls += ' casting';
    } else if (dec && dec.kind === 'attackers') {
      if (dec.options.includes(c.id)) {
        ui.attackers = ui.attackers || new Set(dec.required || []);
        if (ui.attackers.has(c.id)) cls += ' selected'; else cls += ' can-act';
        onclick = () => { ui.attackers.has(c.id) ? ui.attackers.delete(c.id) : ui.attackers.add(c.id); renderGame(); };
      }
    } else if (dec && dec.kind === 'blockers') {
      ui.blocks = ui.blocks || [];
      const myBlock = ui.blocks.find((b) => b.blocker === c.id);
      if (dec.blockers.includes(c.id)) {
        const canAny = legalFor(c.id).length > 0;
        if (ui.selBlocker === c.id) cls += ' selected'; else if (!myBlock && canAny) cls += ' can-act';
        if (myBlock) { cls += ' blocking'; label = '→ ' + atkName(myBlock.attacker); }
        onclick = () => {
          if (myBlock) ui.blocks = ui.blocks.filter((b) => b !== myBlock);
          else if (!canAny && ui.selBlocker !== c.id) { toast(`《${c.name}》がブロックできる攻撃クリーチャーはいません` + (blockReason(c.id) ? `（${blockReason(c.id)}）` : '')); return; }
          else ui.selBlocker = ui.selBlocker === c.id ? null : c.id;
          renderGame();
        };
      } else if (dec.attackers.includes(c.id) && ui.selBlocker) {
        const why = illegalWhy(ui.selBlocker, c.id);
        if (why) {
          cls += ' block-illegal';
          label = '✕ ブロック不可';
          onclick = () => toast(why);
        } else {
          cls += ' targetable';
          onclick = () => { ui.blocks.push({ blocker: ui.selBlocker, attacker: c.id }); ui.selBlocker = null; renderGame(); };
        }
      }
      if (!label && minNeed(c.id) > 1 && attackerIds.has(c.id)) {
        const n = ui.blocks.filter((b) => b.attacker === c.id).length;
        if (n === 1) { label = `威迫: あと${minNeed(c.id) - 1}体必要`; cls += ' menace-warn'; }
      }
    } else if (acts.length || canMana) {
      cls += ' can-act';
      onclick = (ev) => {
        const items = [];
        if (canMana) for (const col of c.manaColors || []) items.push([`マナを出す {${col}}`, () => act({ type: 'tapMana', permId: c.id, color: col })]);
        if (canMana) for (const col of c.manaColorsArtifact || []) items.push([`マナを出す {${col}}（アーティファクト呪文専用）`, () => act({ type: 'tapMana', permId: c.id, color: col })]);
        for (const a of acts) items.push([`能力を起動: ${a.cost}`, () => startAction(a)]);
        if (items.length === 1) items[0][1](); else showMenu(ev, items);
      };
    }
    if (!label && blockMap[c.id]) label = '→ ' + atkName(blockMap[c.id]);
    if (!label && c.attachedTo) label = '⇢ ' + nameOf(c.attachedTo);
    const card = cardEl(c, { small: true, cls: onclick ? 'clickable' : '' });
    // キーワード: 普段は「飛行」のように書き、カードが小さくて入らないときは「飛」のような1文字に切り替える（fitKeywords）
    const kws = (c.keywordsJa || []).map((k) => KW_SHORT[k] || k);
    if (kws.length) {
      card.append(h('div', { class: 'kws', title: kws.join('・'), 'aria-label': kws.join('・') },
        kws.slice(0, 4).map((k) => h('span', { 'data-kw': k }, h('i', { class: 'kl' }, k), h('i', { class: 'ks' }, KW_ABBR[k] || k.slice(0, 1)))),
        kws.length > 4 ? h('span', {}, `+${kws.length - 4}`) : null));
    }
    return h('div', { class: cls, onclick, 'data-tid': c.id },
      card,
      atkNum[c.id] ? h('div', { class: 'anum', title: `攻撃クリーチャー${atkNum[c.id]}` }, atkNum[c.id]) : null,
      c.damage ? h('div', { class: 'dmg' }, `-${c.damage}`) : null,
      c.counters ? h('div', { class: 'ctr' }, `${c.counters > 0 ? '+' : ''}${c.counters}/${c.counters > 0 ? '+' : ''}${c.counters}`) : null,
      c.sick ? h('div', { class: 'sick', title: '召喚酔い（このターンは攻撃・タップ能力を使えない）' }, '💤') : null,
      c.exileAtEnd ? h('div', { class: 'ctr', style: 'background:#b0503a', title: '次の終了ステップに追放される' }, '⌛') : null,
      label ? h('div', { class: 'att' }, label) : null);
  };
  // 同じ名前で同じ状態（タップ・選べるかどうか等）の土地は1つに重ねて「×枚数」を出し、場所を節約する。
  // 押したときは重ねたうちの1枚（どれも同じ）を使う
  const groupLands = (lands) => {
    const groups = [];
    for (const c of lands) {
      const plain = !c.damage && !c.counters && !c.attachedTo && !c.exileAtEnd && !(c.types || []).includes('Creature')
        && !attackerIds.has(c.id) && !blockMap[c.id] && !v.battlefield.some((x) => x.attachedTo === c.id);
      const key = plain ? [c.name, c.tapped ? 1 : 0, isTarget(c.id) ? 1 : 0, actionsFor(c.id).length].join('|') : 'solo:' + c.id;
      const g = groups.find((x) => x.key === key);
      if (g) g.cards.push(c); else groups.push({ key, cards: [c] });
    }
    return groups;
  };
  const landEl = (g) => {
    const el = permEl(g.cards[0]);
    if (g.cards.length > 1) {
      el.classList.add('grp');
      el.dataset.tid = g.cards.map((c) => c.id).join(' ');
      el.append(h('div', { class: 'gcount', title: `${g.cards[0].name} ${g.cards.length}枚` }, '×' + g.cards.length));
    }
    return el;
  };
  const bfHalf = (p) => {
    const mine = v.battlefield.filter((c) => c.controller === p);
    const lands = groupLands(mine.filter((c) => c.types.includes('Land')));
    const perms = mine.filter((c) => !c.types.includes('Land'));
    // --n: 欄の枚数（カードの大きさと欄の横幅の配分に使う。style.css 参照）。
    // 傾けた（タップした）カードと重ねた束は横幅を少し多く取るので、そのぶん多めに数える
    const width = (c) => (c.tapped ? 1.18 : 1);
    const zone = (kind, list, fn, wf) => h('div', { class: `zone ${kind} ${list.length ? '' : 'empty'}`, style: `--n:${Math.max(1, list.reduce((t, x) => t + wf(x), 0)).toFixed(2)}` }, list.map(fn));
    return h('div', { class: `bf-half ${p === op ? 'opp' : 'me'}` }, zone('perms', perms, permEl, width),
      zone('lands', lands, landEl, (g) => width(g.cards[0]) + (g.cards.length > 1 ? 0.08 : 0)));
  };
  const zoneModal = (title, cards) => {
    const m = $('#modal');
    m.innerHTML = '';
    m.append(h('div', { class: 'box mbox' }, h('h2', {}, title), h('div', { class: 'mbody' }, h('div', { class: 'grid mgrid' }, cards.length ? cards.map((c) => {
      const opt = isTarget(c.id);
      return cardEl(c, { cls: opt ? 'targetable' : '', onclick: opt ? () => { m.classList.add('hidden'); pickTarget(c.id); } : null });
    }) : h('p', { class: 'muted' }, 'カードがありません'))), h('div', { class: 'mfoot row' }, h('button', { onclick: () => m.classList.add('hidden') }, '閉じる'))));
    m.classList.remove('hidden');
    m.onclick = (e) => { if (e.target === m) m.classList.add('hidden'); };
  };
  // 優先権の表示は、選択（ブロック指定など）待ちがなく、本当にそのプレイヤーが行動できるときだけ
  const hasPrio = (p) => v.priority === p && !v.decision && v.winner === null;
  const pbar = (p) => {
    const pl = v.players[p];
    const pid = 'p' + p;
    const t = isTarget(pid);
    const pool = Object.entries(pl.pool).filter(([, n]) => n > 0).map(([c, n]) => `<span class="mana ${c}">${n}</span>`).join('');
    return h('div', { class: `pbar ${v.active === p ? 'active-turn' : ''} ${hasPrio(p) ? 'has-prio' : ''} ${t ? 'targetable' : ''}`, 'data-p': p, 'data-tid': pid, onclick: t ? () => pickTarget(pid) : null },
      h('span', { class: 'life', title: 'ライフ' }, '♥ ' + pl.life),
      mobile ? null : lifeDeltaEl(p),
      h('span', { class: 'nm' }, pl.name + (p === me && !mobile ? '（あなた）' : '')),
      hasPrio(p) ? h('span', { class: 'prio', title: '優先権（いま行動できるプレイヤー）' }, mobile ? '●' : '●優先権') : null,
      h('span', { class: 'muted cnt' }, mobile ? `手札${pl.handCount}` : `手札 ${pl.handCount}`),
      h('span', { class: 'muted cnt', title: 'ライブラリー（山札）の残り枚数' }, mobile ? `山札${pl.libraryCount}` : `ライブラリー ${pl.libraryCount}`),
      h('button', { class: 'z', onclick: (e) => { e.stopPropagation(); zoneModal(`${pl.name} の墓地`, pl.graveyard); } }, `墓地 ${pl.graveyard.length}`),
      pl.exile.length ? h('button', { class: 'z', onclick: (e) => { e.stopPropagation(); zoneModal(`${pl.name} の追放領域`, pl.exile); } }, `追放 ${pl.exile.length}`) : null,
      (pl.phased || []).length ? h('button', { class: 'z', style: 'color:#ffcf6a', title: '戦場から一時的に取り除かれています（条件が終わると戻ります）', onclick: (e) => { e.stopPropagation(); zoneModal(`${pl.name} のフェイズ・アウト中のカード`, pl.phased); } }, `🐭 退避中 ${pl.phased.map((c) => c.name).join('・')}`) : null,
      pool ? h('span', { class: 'pool', html: (mobile ? '' : 'マナ: ') + pool }) : null,
      p === op ? h('div', { class: 'opp-hand' }, Array.from({ length: Math.min(pl.handCount, 12) }, () => h('div', { class: 'card-back' }))) : null);
  };

  // プロンプト & ボタン
  const prompt = h('div', { class: 'prompt' });
  const buttons = h('div', { class: 'row btns' });
  const myTurn = v.active === me;
  if (v.winner !== null) {
    prompt.append(v.winner === 'draw' ? '引き分け' : v.winner === me ? '勝利しました！' : '敗北しました');
    if (S.matchEnd) buttons.append(h('button', { class: 'primary', onclick: () => { S.matchEnd.dismissed = false; renderGame(); } }, '結果に戻る'));
    buttons.append(h('button', { class: S.matchEnd ? '' : 'primary', onclick: () => leaveFinishedMatch('top') }, 'トップへ'));
  } else if (targeting) {
    const i = targeting.chosen.length;
    let src = dec && dec.name ? dec.name : '';
    if (targeting.kind === 'action') {
      const a = targeting.action;
      src = a.cardId ? (myHand.find((c) => c.id === a.cardId) || {}).name || '' : nameOf(a.permId) + 'の能力';
    }
    prompt.append(targeting.kind === 'choosePerm'
      ? h('div', {}, `👑 ${dec.name}：相手にコントロールを渡すものを1つ選んでください（マナ総量が最も大きいもの）`)
      : h('div', {}, '🎯 ', src ? h('b', { class: 'src' }, `《${src}》`) : null, `の対象を選んでください（${i + 1}/${targeting.slots.length}）: `, h('b', {}, curSlot.label || specJa(curSlot.spec))));
    // 対象の候補ボタン: だれのものか・P/T・ライフを書き、相手のものを先に並べる（自分を強化する呪文などは自分のものを先に）
    let srcCard = null;
    if (targeting.kind === 'action') srcCard = targeting.action.cardId ? myHand.find((c) => c.id === targeting.action.cardId) : v.battlefield.find((c) => c.id === targeting.action.permId);
    const chipList = targetChips(v, curSlot.options, srcCard);
    // タッチ操作では、1回目のタップで盤面のカードを光らせて「この対象に決定」に変え、2回目で決定する（押し間違い防止）。
    // マウスでは1回のクリックで決定する
    const armChip = (btn, t) => {
      for (const b of btn.parentNode.querySelectorAll('.tchip.armed')) { b.classList.remove('armed'); b.textContent = b.dataset.label; hlTarget(b.dataset.tid, false); }
      btn.classList.add('armed');
      btn.textContent = '';
      btn.append(h('b', {}, '✓ この対象に決定'), h('small', {}, t.label));
      hlTarget(t.id, true);
      const tgt = document.querySelector(`#scr-game .slot[data-tid~="${t.id}"], #scr-game .pbar[data-tid="${t.id}"]`);
      if (tgt && tgt.scrollIntoView) tgt.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    prompt.append(h('div', { class: 'chips' }, chipList.map((t) => h('button', {
      class: `tchip ${t.mine ? 'mine' : 'theirs'}`, 'data-tid': t.id, 'data-label': t.label, title: t.title,
      onclick: (e) => {
        const btn = e.currentTarget;
        if (lastPointerType !== 'mouse' && !btn.classList.contains('armed')) { armChip(btn, t); return; }
        pickTarget(t.id);
      },
      onpointerenter: (e) => { hlTarget(t.id, true); if (t.card && e.pointerType === 'mouse') showPreview(t.card); }, onpointerleave: (e) => { if (!e.currentTarget.classList.contains('armed')) hlTarget(t.id, false); }, onpointerdown: () => hlTarget(t.id, true),
      onfocus: () => hlTarget(t.id, true), onblur: (e) => { if (!e.currentTarget.classList.contains('armed')) hlTarget(t.id, false); },
    }, t.label)),
      curSlot.optional ? h('button', { onclick: () => pickTarget(null), style: 'border-style:dashed' }, '選ばない（0体）') : null));
    if (targeting.kind === 'action') buttons.append(h('button', { onclick: () => { S.ui = {}; renderGame(); } }, 'キャンセル'));
  } else if (dec) {
    switch (dec.kind) {
      case 'mulligan': prompt.append('手札をキープしますか？'); break;
      case 'scry': prompt.append(`🔮 占術${dec.n}：ライブラリーの上のカードを確認しています`); break;
      case 'payWard':
        prompt.append(`🛡 護法：${dec.name} を打ち消されないために ${dec.cost} を支払いますか？`);
        buttons.append(h('button', { class: 'primary', onclick: () => act({ type: 'payWard', pay: true }) }, `${dec.cost} を支払う`),
          h('button', { onclick: () => act({ type: 'payWard', pay: false }) }, '支払わない（打ち消される）'));
        break;
      case 'searchLibrary': prompt.append(`🔍 ${dec.name}：ライブラリーからカードを1枚選んでください`); break;
      case 'bottom': case 'discard': {
        ui.sel = ui.sel || new Set();
        prompt.append(dec.kind === 'bottom' ? `ライブラリーの一番下に置くカードを ${dec.n} 枚選んでください` : `捨てるカードを ${dec.n} 枚選んでください`, ` （${ui.sel.size}/${dec.n}）`);
        buttons.append(h('button', { class: 'primary', disabled: ui.sel.size !== dec.n, onclick: () => act({ type: dec.kind, cardIds: [...ui.sel] }) }, '決定'));
        break;
      }
      case 'attackers': {
        ui.attackers = ui.attackers || new Set(dec.required || []);
        if ((dec.required || []).length) prompt.append(h('div', { class: 'muted', style: 'font-size:12px' }, '※ 「可能なら攻撃する」クリーチャーは必ず攻撃に含めてください'));
        prompt.append('⚔ 攻撃するクリーチャーを選んでください');
        buttons.append(
          h('button', { onclick: () => { ui.attackers = new Set(dec.options); renderGame(); } }, '全員'),
          h('button', { class: 'primary', onclick: () => act({ type: 'declareAttackers', attackers: [...ui.attackers] }) }, ui.attackers.size ? `攻撃する（${ui.attackers.size}体）` : '攻撃しない'));
        break;
      }
      case 'blockers': {
        ui.blocks = ui.blocks || [];
        prompt.append(ui.selBlocker ? `🛡 《${nameOf(ui.selBlocker)}》でブロックする攻撃クリーチャー（①②…）を選んでください` : '🛡 ブロックに使うクリーチャーを選んでください（もう一度押すと解除）');
        // 正しくブロックされた攻撃クリーチャーだけを「止めた」と数える。トランプルは超過分が通る
        const ok = ui.blocks.filter((b) => !illegalWhy(b.blocker, b.attacker));
        const card = (id) => v.battlefield.find((c) => c.id === id) || {};
        const hasKw = (c, k) => (c.keywords || []).includes(k);
        const menaceShort = attackers.filter((a) => { const n = ok.filter((b) => b.attacker === a.id).length; return n > 0 && n < minNeed(a.id); });
        const dmg = attackers.reduce((sum, a) => {
          const A = card(a.id);
          const pw = Math.max(0, A.power || 0);
          const hits = hasKw(A, 'double_strike') ? 2 : 1;
          const bl = menaceShort.includes(a) ? [] : ok.filter((b) => b.attacker === a.id).map((b) => card(b.blocker));
          if (!bl.length) return sum + pw * hits;
          if (!hasKw(A, 'trample')) return sum;
          const need = bl.reduce((t, B) => t + (hasKw(A, 'deathtouch') ? 1 : Math.max(0, (B.toughness || 0) - (B.damage || 0))), 0);
          const excess = Math.max(0, pw - need);
          return sum + excess + (hits === 2 && excess > 0 ? pw : 0);
        }, 0);
        const life = v.players[me].life;
        prompt.append(h('div', { class: `forecast ${life - dmg <= 0 ? 'lethal' : ''}` }, `受けるダメージ予定: ${dmg}（ライフ ${life}→${life - dmg}）`, life - dmg <= 0 ? '　⚠ このままだと敗北します' : ''));
        if (menaceShort.length) prompt.append(h('div', { class: 'forecast lethal' }, `⚠ ${menaceShort.map((a) => atkName(a.id)).join('・')} は威迫を持つので、2体以上でブロックするかブロックをやめてください`));
        buttons.append(h('button', { class: 'primary', onclick: () => {
          const bad = ui.blocks.map((b) => illegalWhy(b.blocker, b.attacker)).find(Boolean);
          if (bad) { toast(bad); return; }
          if (menaceShort.length) { toast(`${menaceShort.map((a) => nameOf(a.id)).join('・')} は威迫を持つので、2体以上のクリーチャーでブロックする必要があります`); return; }
          act({ type: 'declareBlockers', blocks: ui.blocks });
        } }, ui.blocks.length ? `ブロック決定（${ui.blocks.length}）` : 'ブロックしない'));
        break;
      }
      default: break;
    }
  } else if (v.decision && v.decision.kind === 'waiting') {
    prompt.append(h('span', { class: 'muted' }, { mulligan: '相手がマリガンを検討中…', attackers: '相手が攻撃を選んでいます…', blockers: '相手がブロックを選んでいます…', targets: '相手が対象を選んでいます…', scry: '相手が占術を行っています…', payWard: '相手が護法のコストを支払うか選んでいます…', searchLibrary: '相手がライブラリーを探しています…', choosePermanent: '相手がコントロールを渡すものを選んでいます…', discard: '相手がカードを捨てています…', bottom: '相手がカードを選んでいます…' }[v.decision.for] || '相手の選択を待っています…'));
  } else if (selCard) {
    prompt.append(h('div', {}, h('b', { class: 'src' }, `《${selCard.name}》`), 'をどうしますか？'),
      h('div', { class: 'muted hint' }, mobile ? 'もう一度タップでも実行・ほかの場所をタップでやめる' : 'もう一度クリック（ダブルクリック）でも実行・Escでやめる'));
    buttons.classList.add('sel-actions');
    buttons.append(...selActs.map((a, i) => h('button', { class: i === 0 ? 'primary' : '', onclick: () => startAction(a) }, actionLabel(a))),
      h('button', { onclick: () => { ui.handSel = null; renderGame(); } }, 'やめる'));
  } else if (v.priority === me) {
    if (v.stack.length) {
      const top = v.stack[v.stack.length - 1];
      prompt.append(`スタックの一番上: `, h('b', {}, top.name), top.controller === me ? '' : '（相手）', ' — 対応しますか？');
      buttons.append(h('button', { class: 'primary', onclick: () => act({ type: 'pass' }) }, 'パス（解決させる）'));
    } else {
      prompt.append(myTurn ? `あなたの${v.stepJa}ステップ` : `相手の${v.stepJa}ステップ — 対応できます`);
      if (v.actions.length) prompt.append(h('span', { class: 'muted hint' }, mobile ? '　（光るカードをタップして使う）' : '　（金色に光るカードを使えます）'));
      // 第2メインで、まだ土地を置ける／唱えられるのにターンを終えようとしたら1回だけ確認する
      const warnKey = `${v.turn}:${v.step}`;
      if (v.warnEndTurn && v.step === 'main2' && S.ui.endWarned !== warnKey) {
        buttons.append(h('button', { class: 'primary', onclick: () => {
          S.ui.endWarned = warnKey;
          toast('まだ使えるカードがあります（金色に光っています）。もう一度押すとターンを終了します', 'info');
          renderGame();
        } }, passLabel(v)));
      } else {
        buttons.append(h('button', { class: 'primary', onclick: () => act({ type: 'pass' }) }, S.ui.endWarned === warnKey && v.warnEndTurn ? 'それでもターン終了' : passLabel(v)));
      }
    }
  } else {
    prompt.append(h('span', { class: 'muted' }, '相手の行動を待っています…'));
  }

  // 手札
  const castingId = targeting && targeting.kind === 'action' ? targeting.action.cardId : null;
  const hand = h('div', { class: 'handzone' }, myHand.map((c) => {
    let cls = '';
    let onclick = null;
    if (dec && (dec.kind === 'bottom' || dec.kind === 'discard')) {
      const sel = ui.sel || (ui.sel = new Set());
      cls = sel.has(c.id) ? 'selected' : 'can-act';
      onclick = () => { sel.has(c.id) ? sel.delete(c.id) : sel.size < dec.n && sel.add(c.id); renderGame(); };
    } else if (castingId === c.id) {
      cls = 'casting';
    } else if (!targeting && !dec) {
      const acts = actionsFor(c.id);
      if (acts.length) {
        cls = ui.handSel === c.id ? 'hand-card hand-sel' : 'hand-card can-act';
        onclick = () => {
          if (ui.handSel === c.id) startAction(acts[0]);
          else { ui.handSel = c.id; renderGame(); }
        };
      } else if (handUsable) cls = 'dim';
    }
    return cardEl(c, { cls, onclick });
  }));

  // スタック
  const stack = h('div', { class: 'stack' }, v.stack.map((s) => {
    const t = s.card && isTarget(s.card.id);
    return h('div', { class: `item ${s.controller === me ? 'mine' : 'theirs'}`, 'data-tid': s.card ? s.card.id : null, title: s.targets.length ? '対象: ' + s.targets.map((x) => x.name).join('、') : '' },
      s.card ? cardEl(s.card, { small: true, cls: t ? 'targetable' : '', onclick: t ? () => pickTarget(s.card.id) : null })
        : h('div', { class: 'ab' }, h('b', {}, s.name), ' の能力', s.targets.length ? h('div', {}, '→ ' + s.targets.map((x) => x.name).join('、')) : null));
  }));

  const phases = h('div', { class: 'phases' }, h('span', { class: 'turn' }, `T${v.turn} ${myTurn ? 'あなた' : '相手'}`),
    STEP_SHORT.map(([k, l]) => h('span', { class: v.step === k || (k === 'combatDamage' && v.step === 'firstStrikeDamage') ? 'on' : '' }, l)));

  const center = h('div', { class: 'center' }, h('div', { class: 'c-info' }, phases, v.stack.length ? stack : null), mobile ? null : prompt, mobile ? null : buttons);
  // 横向きのスマホ: 高さが足りないので、ターン・ステップ表示とスタックは右の操作欄に入れ、盤面を広く使う
  const sideCenter = mobile && LANDSCAPE_MQ.matches;
  const fmain = h('div', { class: 'fmain' }, pbar(op), bfHalf(op), sideCenter ? null : center, bfHalf(me), pbar(me), hand);
  let actbar = null;
  if (mobile) {
    const menuBtn = h('button', { class: 'menu-btn', title: 'メニュー（ログ・投了）', 'aria-label': 'メニュー（ログ・投了）',
      onclick: () => openSheet('メニュー', gameMenuBody(S.view), null, 'game') }, '☰');
    actbar = h('div', { class: 'actbar' }, sideCenter ? center : null, prompt, h('div', { class: 'act-row' }, buttons, menuBtn));
  }
  // 操作欄の意味が、自分の操作以外で変わったか（ステップ・優先権・スタック・相手やゲームからの選択の要求）。
  // 手札のカードを選ぶなど自分で変えたときは止めない（すばやい操作のじゃまをしない）
  prompt.classList.add('act-guard'); buttons.classList.add('act-guard');
  const guardKey = [v.turn, v.step, v.priority, v.stack.length, v.winner, dec ? dec.kind : v.decision ? 'wait' : ''].join('|');
  const field = h('div', { class: 'field' }, fmain, actbar);

  const log = h('div', { class: 'log' }, v.log.slice().reverse().map((l) => h('div', {}, l)));
  const pv = h('div', { class: 'preview' });
  if (selCard) pv.append(cardEl(selCard, { preview: false }));
  else pv.append(h('div', { class: 'muted', style: 'align-self:center' }, 'カードにマウスを乗せると拡大表示'));
  const side = mobile ? null : h('div', { class: 'side' }, pv, log, h('div', { class: 'tools' }, ...gameTools(v, false)));
  el.append(h('div', { class: 'board' }, field, side));
  actGuardUpdate(guardKey);
  layoutBattlefield();
  if (sheetOpen('game')) { const b = $('#sheet .sheet-body'); if (b) b.replaceChildren(...gameMenuBody(v).filter(Boolean)); }

  // マリガンのモーダル / 結果
  const modal = $('#modal');
  const pickWord = NO_HOVER.matches ? 'タップ' : 'クリック';
  if (dec && dec.kind === 'searchLibrary') {
    // ライブラリー探索: 1枚選んで決定（並びはマナ総量順で、ライブラリーの順番は分からない）
    modal.innerHTML = '';
    const sel = ui.searchSel;
    modal.append(h('div', { class: 'box mbox', style: 'width:min(1100px,94vw)' },
      h('h2', {}, `${dec.name}：ライブラリーを探す`),
      h('p', { class: 'muted' }, `ライブラリーのカード ${dec.cards.length}枚（同じカードはまとめて表示、土地以外が先）。1枚${pickWord}して選び、「決定」を押してください。`),
      h('div', { class: 'mbody' }, h('div', { class: 'grid mgrid', style: 'justify-content:center' }, (() => {
        // 同名カード（同じ defId）は1枚にまとめて枚数を表示
        const groups = [];
        for (const c of dec.cards) {
          const key = c.defId || c.name;
          const g = groups.find((x) => x.key === key);
          if (g) g.ids.push(c.id); else groups.push({ key, card: c, ids: [c.id] });
        }
        const isLand = (c) => (c.types || []).includes('Land');
        groups.sort((a, b) => isLand(a.card) - isLand(b.card));
        return groups.map((g) => h('div', { class: 'cell' },
          cardEl(g.card, { cls: g.ids.includes(sel) ? 'selected' : 'can-act', onclick: () => { ui.searchSel = g.ids[0]; renderGame(); } }),
          h('div', { class: g.ids.length > 1 ? 'count-badge' : 'count-badge zero' }, '×' + g.ids.length)));
      })())),
      h('div', { class: 'row mfoot act-guard' },
        h('button', { class: 'primary', disabled: !sel, onclick: () => { modal.classList.add('hidden'); act({ type: 'searchLibrary', id: sel }); } }, sel ? `「${(dec.cards.find((c) => c.id === sel) || {}).name}」に決定` : '決定'),
        dec.optional ? h('button', { onclick: () => { modal.classList.add('hidden'); act({ type: 'searchLibrary', id: null }); } }, '見つからなかったことにする') : null)));
    modal.classList.remove('hidden');
    modal.onclick = null;
  } else if (dec && dec.kind === 'scry') {
    // 占術: クリックで「上に残す」「一番下へ」を切り替える
    ui.scryBottom = ui.scryBottom || new Set();
    modal.innerHTML = '';
    modal.append(h('div', { class: 'box mbox' },
      h('h2', {}, `占術${dec.n}`),
      h('p', { class: 'muted' }, `ライブラリーの上から見たカードです（左が一番上）。${pickWord}で「一番下へ」と「上に残す」を切り替えます。`),
      h('div', { class: 'mbody' }, h('div', { class: 'grid mgrid', style: 'justify-content:center' }, dec.cards.map((c) => {
        const down = ui.scryBottom.has(c.id);
        return h('div', { class: 'cell', style: down ? 'opacity:.55' : '' },
          cardEl(c, { cls: down ? '' : 'can-act', onclick: () => { down ? ui.scryBottom.delete(c.id) : ui.scryBottom.add(c.id); renderGame(); } }),
          h('div', { class: 'under', style: `font-weight:700;color:${down ? '#ff9c9c' : 'var(--ok)'}` }, down ? '↓ 一番下へ' : '↑ 上に残す'));
      }))),
      h('div', { class: 'row mfoot act-guard' }, h('button', { class: 'primary', onclick: () => { modal.classList.add('hidden'); act({ type: 'scry', bottom: [...ui.scryBottom] }); } }, '決定'))));
    modal.classList.remove('hidden');
    modal.onclick = null;
  } else if (dec && dec.kind === 'mulligan') {
    modal.innerHTML = '';
    const mul = v.players[me].mulligans;
    const first = v.active === me;
    modal.append(h('div', { class: 'box mbox' }, h('h2', {}, mul ? `マリガン ${mul}回目（キープ後 ${mul}枚をライブラリーの下へ）` : '初期手札'),
      h('div', { class: `mfirst ${first ? 'first' : 'second'}` }, h('b', {}, first ? 'あなたは先攻です' : 'あなたは後攻です'),
        h('span', {}, first ? '（1ターン目はカードを引きません）' : '（相手が先にターンを始めます）')),
      h('div', { class: 'mbody' }, h('div', { class: 'mrow' }, v.players[me].hand.map((c) => cardEl(c)))),
      h('div', { class: 'row mfoot act-guard' }, h('button', { class: 'primary', onclick: () => { modal.classList.add('hidden'); act({ type: 'mulligan', keep: true }); } }, 'キープ'),
        h('button', { onclick: () => { modal.classList.add('hidden'); act({ type: 'mulligan', keep: false }); } }, 'マリガン'))));
    modal.classList.remove('hidden');
    modal.onclick = null;
  } else if (S.matchEnd) {
    renderResultModal(modal);
  } else if (!modal.classList.contains('hidden') && !modal.querySelector('.grid .targetable') && modal.dataset.keep !== '1') {
    // 墓地表示などはそのまま、マリガン後は閉じる
    if (modal.querySelector('.result') || modal.textContent.includes('初期手札') || modal.textContent.includes('マリガン') || modal.textContent.includes('占術') || modal.textContent.includes('ライブラリーを探す')) modal.classList.add('hidden');
  }
  actGuardPaint();
}

// ---------- カード名の横幅調整 ----------
// マナ・コストを優先して1行に表示し、名前が入り切らない場合は文字の横幅を縮めて収める
function fitCardNames(root = document) {
  for (const box of root.querySelectorAll('.card .c-name, .card .c-type')) {
    const inner = box.firstElementChild;
    if (!inner) continue;
    const cs = getComputedStyle(box);
    const avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (!box.clientWidth) continue; // 非表示中は測れないので、表示されたときに再調整する
    inner.style.transform = '';
    const need = inner.offsetWidth;
    inner.style.transform = need > avail ? `scaleX(${Math.max(avail / need, 0.4).toFixed(3)})` : '';
  }
}
// 能力の文章が枠に収まらない場合は文字を小さくし、それでも入らなければ絵の領域を少し縮める
const TEXT_EM = 0.74; // style.css の .c-text の font-size と同じ
function fitCardText(root = document) {
  for (const box of root.querySelectorAll('.card:not(.small):not(.full) .c-text')) {
    if (!box.clientHeight) continue; // 非表示中は測れない
    const card = box.closest('.card');
    const fits = () => box.scrollHeight <= box.clientHeight + 1;
    box.style.fontSize = '';
    const flavor = box.querySelector('.c-flavor');
    if (flavor) flavor.style.display = '';
    if (fits()) continue;
    // 文字を0.8倍まで縮めても入らない長文は、先に絵の領域を縮める（クラス変更後の次の回で再調整される）
    box.style.fontSize = `${TEXT_EM * 0.8}em`;
    if (!fits() && !card.classList.contains('dense')) { box.style.fontSize = ''; card.classList.add('dense'); continue; }
    // 収まる最大の大きさ（0.55倍〜1倍）を二分探索
    let lo = 0.55, hi = 1;
    box.style.fontSize = `${TEXT_EM * lo}em`;
    // いちばん小さくしても入らないときは、実物のカードと同じくフレーバーテキストを省く
    if (!fits() && flavor) { flavor.style.display = 'none'; box.style.fontSize = ''; if (fits()) continue; box.style.fontSize = `${TEXT_EM * lo}em`; }
    // それでも入らない長文（枠つき画像の小さな文章欄など）は、さらに小さく（0.42倍まで）する
    if (!fits()) { hi = lo; lo = 0.42; box.style.fontSize = `${TEXT_EM * lo}em`; if (!fits()) continue; }
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2;
      box.style.fontSize = `${TEXT_EM * mid}em`;
      if (fits()) lo = mid; else hi = mid;
    }
    box.style.fontSize = `${TEXT_EM * lo}em`;
  }
}
// 盤面のキーワード: どれかが入り切らない（「ト…」のように切れる）カードは、すべて1文字表記にする
function fitKeywords(root = document) {
  for (const box of root.querySelectorAll('.card .kws')) {
    box.removeAttribute('data-short');
    const spans = [...box.querySelectorAll('span[data-kw]')];
    if (!spans.length || !box.offsetWidth) continue;
    const card = box.closest('.card');
    if (!card) continue;
    // 欄の幅（カードの64%）に、どれか1語が入り切らないか、2段を超えて文章を隠すなら短くする
    const room = card.offsetWidth * 0.64 - 6;
    const tooWide = spans.some((x) => { const l = x.querySelector('.kl'); return l && l.offsetWidth > room; });
    const tooTall = box.offsetHeight > card.offsetHeight * 0.36;
    if (tooWide || tooTall) box.setAttribute('data-short', '');
  }
}
// 縦向きのスマホ: 盤面のカードが少ないときは、パーマネントと土地を横に並べて欄の高さいっぱいまで大きくする。
// 縦に分けたほうが大きくなるとき（枚数が多いとき）は縦に分ける
function layoutBattlefield() {
  const portrait = isMobile() && !LANDSCAPE_MQ.matches;
  for (const bf of document.querySelectorAll('#scr-game .bf-half')) {
    const perms = bf.querySelector('.zone.perms');
    const lands = bf.querySelector('.zone.lands');
    bf.classList.remove('bf-row');
    if (!portrait || !perms || !lands) continue;
    const nP = perms.children.length ? parseFloat(perms.style.getPropertyValue('--n')) || 1 : 0;
    const nL = lands.children.length ? parseFloat(lands.style.getPropertyValue('--n')) || 1 : 0;
    if (!nP) continue;
    const H = bf.clientHeight;
    const W = bf.clientWidth - 8;
    // style.css の --maxw-perm / --maxw-land と同じ上限（スマホ 90/56、タブレット 140/76）
    const phone = innerWidth < 600;
    const cap = phone ? 90 : 140;
    const landCap = phone ? 56 : 76;
    const gap = 7;
    const vpad = 18;
    // 縦に分けたとき（パーマネント 70%・土地 30%）
    const colW = Math.min(cap, (H * 0.7 - vpad) / 1.4, (W - 8) / nP - gap);
    // 横に並べたとき（style.css の .bf-half.side と同じ配分）
    const fp = nP + 1;
    const fl = nL ? nL * 0.45 + 0.8 : 0;
    const pw = (W - (nL ? 8 : 0)) * fp / (fp + fl);
    const rowW = Math.min(cap, (H - vpad) / 1.4, (pw - 8) / nP - gap);
    const landW = nL ? Math.min(landCap, (H - vpad) * 0.82 / 1.4, (W - pw - 8) / nL - gap) : 99;
    if (rowW > colW + 4 && landW >= 30) bf.classList.add('bf-row');
  }
}
window.addEventListener('resize', () => { if (S.screen === 'game') layoutBattlefield(); });
function fitCards() { fitCardNames(); fitCardText(); fitKeywords(); }
let fitPending = false;
new MutationObserver(() => {
  if (fitPending) return;
  fitPending = true;
  requestAnimationFrame(() => { fitPending = false; fitCards(); });
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
window.addEventListener('resize', () => fitCards());
// フォントの読み込みが終わると文字幅が変わるので再調整する
if (document.fonts) { document.fonts.ready.then(() => fitCards()); document.fonts.addEventListener('loadingdone', () => fitCards()); }

// ---------- 起動 ----------
(async function init() {
  await Promise.all([loadProfile(), loadCards()]);
  renderWho();
  renderSfxToggle();
  $('#zoom').onclick = () => { if (Date.now() - Number($('#zoom').dataset.opened || 0) > 250) closeZoom(); };
  connect();
  go(S.status.mode === 'match' ? 'game' : 'top');
})();
