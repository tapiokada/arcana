'use strict';
/* Arcana Duel: 遊び続ける動機づけの画面部品（トップの各パネル・対戦結果・ショップの補助表示）
   app.js の h / S / api / send / go / toast / cardEl / COLOR_JA を使う（どちらも通常の script なので共有される） */

function metaToday() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const colorsJa = (cs) => (cs && cs.length ? cs.map((c) => COLOR_JA[c] || c).join('') : '');
const RESULT_JA = { win: '勝ち', loss: '負け', draw: '分け' };

/** 戦績の合計 */
function metaTotals(p) {
  const st = (p && p.stats) || {};
  const ai = st.ai || { w: 0, l: 0, d: 0 };
  const on = st.online || { w: 0, l: 0, d: 0 };
  const w = ai.w + on.w, l = ai.l + on.l, d = ai.d + on.d;
  const n = w + l + d;
  return { ai, on, w, l, d, n, rate: n ? Math.round((w / n) * 100) : null, streak: st.streak || 0, best: st.bestStreak || 0 };
}

function metaBar(pct, cls = '') {
  return h('div', { class: 'm-bar ' + cls }, h('div', { style: `width:${Math.max(0, Math.min(100, pct))}%` }));
}

function metaClaim(q) {
  return async () => {
    const r = await api('/api/daily/claim', 'POST', { id: q.id });
    if (!r.ok) { SFX.play('error'); return toast(r.error); }
    SFX.play('coin');
    toast(`クエスト達成報酬 +${r.reward} G`, 'info');
    await loadProfile();
    renderWho();
    if (S.screen === 'top') renderTop();
  };
}

/** 新しいプレイヤー向けの「次にやること」 */
function metaGuide(p) {
  const t = metaTotals(p);
  const daily = p.daily || { quests: [] };
  const tips = [];
  const claimable = daily.quests.filter((q) => q.progress >= q.goal && !q.claimed);
  const nextStage = metaNextStage();
  if (t.n === 0) tips.push(nextStage ? [`まずはキャンペーン${nextStage.no}「${nextStage.name}」に挑戦しよう（かんたんなAI対戦）`, '対戦へ', 'battle'] : ['まずはAI対戦で1勝してみよう', '対戦へ', 'battle']);
  if (claimable.length) tips.push([`達成したクエストが${claimable.length}つあります。下の「デイリー」で報酬を受け取ろう`, null, null]);
  if (t.n > 0 && nextStage) tips.push([`キャンペーン${nextStage.no}「${nextStage.name}」に挑戦しよう（初回クリア報酬: ${nextStage.reward}）`, '対戦へ', 'battle']);
  if (t.n > 0 && !daily.firstWinDone) tips.push([`今日の初勝利で +100 G のボーナス`, '対戦へ', 'battle']);
  if (p.gold >= (S.packPrice || 150)) tips.push(['ゴールドがたまりました。パックを買ってデッキを強化しよう', 'ショップへ', 'shop']);
  if (t.n > 0 && t.n < 5 && p.decks.length <= 3) tips.push(['手に入れたカードでデッキを組み替えてみよう', 'デッキ作成へ', 'deck']);
  if (!tips.length) tips.push(['デイリークエストを進めて、ゴールドをためよう', '対戦へ', 'battle']);
  return h('div', { class: 'm-guide' }, h('span', { class: 'm-guide-label' }, '次にやること'),
    tips.slice(0, 2).map(([txt, btn, g]) => h('div', { class: 'm-guide-item' }, h('span', {}, txt), btn ? h('button', { class: 'primary small', 'data-go': g }, btn) : null)));
}

/** キャンペーンで次に挑戦できる（未クリアで解放済みの）ステージ。S.campaign が未取得なら null */
function metaNextStage() {
  const c = S.campaign;
  return (c && c.stages && c.stages.find((x) => x.unlocked && !x.cleared)) || null;
}

/** トップ画面: キャンペーンの進行を取得して「次にやること」を更新する */
function metaRefreshCampaign() {
  api('/api/campaign').then((c) => {
    if (!c || !c.stages) return;
    const before = JSON.stringify(metaNextStage());
    S.campaign = c;
    const g = S.screen === 'top' && $('#scr-top .m-guide');
    if (g && JSON.stringify(metaNextStage()) !== before) g.replaceWith(metaGuide(S.profile));
  }).catch(() => {});
}

function metaDailyPanel(p) {
  const d = p.daily || { quests: [] };
  return h('div', { class: 'panel m-panel' },
    h('h3', {}, 'デイリー', h('span', { class: 'm-sub' }, `${d.date || ''} ・ 毎日0時に更新`)),
    h('div', { class: 'm-firstwin ' + (d.firstWinDone ? 'done' : '') }, d.firstWinDone ? '✔ 本日の初勝利ボーナス 獲得済み' : '★ 本日の初勝利で +100 G'),
    d.quests.map((q) => {
      const done = q.progress >= q.goal;
      return h('div', { class: 'm-quest' + (q.claimed ? ' claimed' : '') },
        h('div', { class: 'm-quest-head' }, h('span', { class: 'm-quest-desc' }, q.desc), h('span', { class: 'm-quest-num' }, `${q.progress}/${q.goal}`)),
        h('div', { class: 'm-quest-row' }, metaBar((q.progress / q.goal) * 100, done ? 'ok' : ''),
          q.claimed ? h('span', { class: 'm-claimed' }, '受取済')
            : h('button', { class: 'm-claim ' + (done ? 'primary small' : 'small'), disabled: !done, onclick: metaClaim(q), title: `報酬 ${q.reward} G` },
              done ? `受け取る ${q.reward}G` : '未達成')));
    }));
}

/** 対戦記録の相手（色つき）。例: 見習い剣士ルーク（キャンペーン1） 白緑 */
function metaOppLabel(x) {
  const name = x.opponent || (x.kind === 'ai' ? 'AI' : '通信相手');
  return x.oppColors && x.oppColors.length ? `${name} ${colorsJa(x.oppColors)}` : name;
}

function metaHistoryPanel(p) {
  const t = metaTotals(p);
  const hist = (p.history || []).slice(0, 5);
  return h('div', { class: 'panel m-panel' },
    h('h3', {}, '最近の対戦', h('span', { class: 'm-sub' }, t.n ? `勝率 ${t.rate}%（${t.w}勝${t.l}敗${t.d ? t.d + '分' : ''}）` : 'まだ対戦していません')),
    h('div', { class: 'm-recs' },
      h('span', {}, `AI ${t.ai.w}-${t.ai.l}${t.ai.d ? '-' + t.ai.d : ''}`), h('span', {}, `通信 ${t.on.w}-${t.on.l}${t.on.d ? '-' + t.on.d : ''}`),
      h('span', {}, `連勝 ${t.streak}（最高 ${t.best}）`)),
    hist.length ? h('div', { class: 'm-hist' }, hist.map((x) => h('div', { class: 'm-hist-row ' + x.result },
      h('span', { class: 'm-res' }, RESULT_JA[x.result] || x.result),
      h('span', { class: 'm-opp', title: metaOppLabel(x) }, x.opponent || (x.kind === 'ai' ? 'AI' : '通信相手'),
        x.oppColors && x.oppColors.length ? h('small', { class: 'm-opp-col' }, colorsJa(x.oppColors)) : null),
      h('span', { class: 'm-deck' }, x.deck || ''),
      h('span', { class: 'm-turns' }, `${x.turns}T`),
      h('span', { class: 'm-gold' }, `+${x.reward}G`))))
      : h('p', { class: 'muted' }, '対戦すると、ここに結果が表示されます。'));
}

function metaCollectionPanel(p) {
  const cs = p.collectionSummary || [];
  return h('div', { class: 'panel m-panel' },
    h('h3', {}, 'コレクション'),
    cs.map((c) => h('div', { class: 'm-col' },
      h('div', { class: 'm-col-head' }, h('b', {}, c.code), h('span', { class: 'm-col-name' }, c.name), h('span', {}, `${c.owned}/${c.total}（${c.pct}%）`)),
      metaBar(c.pct, c.pct >= 100 ? 'ok' : ''))));
}

function metaAchievementPanel(p) {
  const list = p.achievementList || [];
  const got = list.filter((a) => a.unlocked).length;
  return h('div', { class: 'panel m-panel' },
    h('h3', {}, '実績', h('span', { class: 'm-sub' }, `${got}/${list.length} 解除`)),
    h('div', { class: 'm-ach' }, list.map((a) => h('div', { class: 'm-ach-item' + (a.unlocked ? ' on' : ''), title: a.desc },
      h('span', { class: 'm-ach-ico' }, a.unlocked ? '🏆' : '🔒'),
      h('span', { class: 'm-ach-txt' }, h('b', {}, a.name), h('small', {}, a.desc)),
      h('span', { class: 'm-ach-g' }, `${a.reward}G`)))));
}

/** トップ画面のパネル群 */
function metaTopPanels(p) {
  return h('div', { class: 'm-grid' }, metaDailyPanel(p), metaHistoryPanel(p), metaCollectionPanel(p), metaAchievementPanel(p));
}

/** 実績の解除を通知する（同じ通知は1回だけ） */
function metaToastAchievements(list) {
  for (const a of list || []) toast(`🏆 実績「${a.name}」を解除！ +${a.reward} G`, 'info');
}

/** 対戦結果のモーダル */
function renderResultModal(modal) {
  const m = S.matchEnd;
  if (m.dismissed) {
    if (modal.querySelector('.m-result')) modal.classList.add('hidden');
    return;
  }
  if (!m.toasted) { m.toasted = true; metaToastAchievements(m.achievements); }
  // 同じ結果を描き直さない（開封演出のやり直しやスクロール位置のリセットを防ぐ）
  if (modal.querySelector('.m-result') && modal._metaEnd === m && !modal.classList.contains('hidden')) return;
  modal._metaEnd = m;
  const res = m.result || (m.draw ? 'draw' : m.won ? 'win' : 'loss');
  const title = { win: 'VICTORY', loss: 'DEFEAT', draw: 'DRAW' }[res];
  const close = () => { modal.classList.add('hidden'); S.matchEnd = null; S.view = null; };
  const opp = `${m.opponent || (m.kind === 'ai' ? 'AI' : '相手')}${m.oppColors && m.oppColors.length ? `（${colorsJa(m.oppColors)}）` : ''}`;
  const rows = (m.breakdown || []).map((b) => h('div', { class: 'm-rw' }, h('span', {}, b.achievement ? '🏆 ' : '', b.label), h('b', {}, `+${b.gold} G`)));
  modal.innerHTML = '';
  modal.append(h('div', { class: 'box m-result' },
    h('div', { class: `result ${res === 'win' ? 'win' : res === 'draw' ? 'draw' : 'lose'}` }, title),
    m.reason ? h('p', { class: 'muted m-reason' }, m.reason) : null,
    h('div', { class: 'm-facts' }, h('span', {}, `全${m.turns || 0}ターン`), h('span', {}, `相手: ${opp}`),
      m.counters ? h('span', {}, `与えたダメージ ${m.counters.damage}`) : null,
      m.streak >= 2 && res === 'win' ? h('span', { class: 'm-streak' }, `🔥 ${m.streak}連勝中`) : null),
    h('div', { class: 'm-rewards' },
      h('div', { class: 'm-rw-title' }, '報酬'),
      m.valid === false ? h('div', { class: 'm-invalid' }, m.invalidReason) : rows,
      h('div', { class: 'm-rw total' }, h('span', {}, '合計'), h('b', {}, `+${m.reward || 0} G`)),
      h('div', { class: 'm-gold-now' }, `所持 ${(m.gold || 0).toLocaleString()} G`)),
    m.campaign ? h('div', { class: 'm-rewards m-campaign' }, h('div', { class: 'm-rw-title' }, `キャンペーン「${m.campaign.name}」${m.campaign.firstClear ? '初クリア！' : 'クリア'}`),
      m.campaign.firstClear ? h('div', { class: 'm-rw' }, h('span', {}, '初回クリア報酬'), h('b', {}, m.campaign.text || '')) : h('div', { class: 'm-gold-now' }, '初回クリア報酬は受け取り済みです'),
      metaRewardCards(m.campaign),
      m.campaign.next && !m.next ? h('div', { class: 'm-gold-now' }, `次の相手「${m.campaign.next}」に挑戦できます`) : null) : null,
    m.quests && m.quests.length ? h('div', { class: 'm-rewards' }, h('div', { class: 'm-rw-title' }, 'デイリークエスト'),
      m.quests.some((q) => q.done) ? h('div', { class: 'm-gold-now' }, '達成したクエストの報酬はトップ画面で受け取れます') : null,
      m.quests.map((q) => h('div', { class: 'm-qrow' + (q.done ? ' done' : '') },
        h('span', {}, q.desc), h('b', {}, q.done ? `達成！ ${q.reward} G` : `${q.progress}/${q.goal}（+${q.add}）`)))) : null,
    h('div', { class: 'm-btns' },
      m.next ? h('button', { class: 'primary m-next', onclick: () => { close(); S.campaign = null; send(m.next); } }, `次のステージへ（${m.campaign.next}）`) : null,
      m.again ? h('button', { class: m.next ? '' : 'primary', onclick: () => { close(); send(m.again); } }, m.next ? 'もう一度' : 'もう一度（同じ設定で）') : null,
      h('button', { class: m.again || m.next ? '' : 'primary', onclick: () => { close(); send({ t: 'leaveMatch' }); go('top'); } }, 'トップへ戻る'),
      h('button', { onclick: () => { m.dismissed = true; modal.classList.add('hidden'); } }, '盤面を見る'))));
  modal.classList.remove('hidden');
  modal.onclick = null;
}

/** ショップ: パック・パネルのコレクション表示 */
function metaSetCollection(code) {
  return ((S.profile && S.profile.collectionSummary) || []).find((x) => x.code === code) || null;
}
function metaSetProgress(code) {
  const c = metaSetCollection(code);
  if (!c) return null;
  const missing = c.total - c.owned;
  return h('div', { class: 'm-col m-col-shop' },
    h('div', { class: 'm-col-head' }, h('span', {}, `収集 ${c.owned}/${c.total}種類（${c.pct}%）`),
      missing > 0 ? h('span', { class: 'm-missing' }, `未入手 ${missing}種類`) : h('span', { class: 'm-complete' }, 'コンプリート')),
    metaBar(c.pct, c.pct >= 100 ? 'ok' : ''));
}
/** ショップのパック順: 収集率の低い（新しいカードが出やすい）セットを先に */
function metaPackOrder(sets) {
  const pct = (s) => { const c = metaSetCollection(s.code); return c ? c.pct : 0; };
  return sets.map((s, i) => [s, i]).sort((a, b) => pct(a[0]) - pct(b[0]) || a[1] - b[1]).map(([s]) => s);
}

/** 対戦結果: キャンペーン報酬で手に入れたカード（パックの中身・カード報酬）。タップで拡大 */
function metaRewardCards(c) {
  if (!c || !c.firstClear || !c.cards || !c.cards.length) return null;
  const pack = { cards: c.cards, before: c.before || {} };
  const fresh = c.cards.filter((id, i) => !pack.before[id] && c.cards.indexOf(id) === i).length;
  const w = Math.max(72, Math.min(104, Math.floor((Math.min(innerWidth * 0.94, 480) - 60) / 4) - 8));
  return h('div', { class: 'm-reward-cards' },
    h('div', { class: 'm-rw-sub' }, `手に入れたカード ${c.cards.length}枚`, fresh ? h('span', { class: 'm-sub' }, `新しいカード ${fresh}種類`) : null, h('span', { class: 'm-hint' }, 'タップで拡大')),
    h('div', { class: 'grid reveal' }, c.cards.map((id, i) => metaPackCard(id, i, pack, { w, zoom: true }))));
}

/** ショップ: 開封結果のカード（NEW と所持数の変化） */
function metaPackCard(id, i, pack, { w = 160, zoom = false } = {}) {
  const before = (pack.before && pack.before[id]) || 0;
  // 同じパックに同じカードが複数ある場合は、何枚目かで数える
  const k = pack.cards.slice(0, i).filter((x) => x === id).length;
  const from = before + k, to = from + 1;
  const cell = h('div', { class: 'cell m-pack-cell' });
  const def = S.cardMap[id] || { id, name: id };
  const c = cardEl(def, { w, onclick: zoom ? () => openZoom(def) : undefined });
  c.style.animationDelay = `${i * 0.12}s`;
  cell.append(c);
  if (from === 0) cell.append(h('div', { class: 'm-new' }, 'NEW'));
  cell.append(h('div', { class: 'under m-cnt' + (to > (((S.profile || {}).shopRules || {}).sellKeep || 4) ? ' extra' : '') }, `×${from} → ×${to}`));
  return cell;
}

/** ショップ: 売却の説明 */
function metaSellNote() {
  const r = (S.profile && S.profile.shopRules) || { sellRate: 0.24, sellRateCore: 0.1, sellKeep: 4 };
  const keep = r.sellKeep;
  return h('div', { class: 'panel m-sellnote' },
    h('b', {}, '売却価格'),
    h('div', {}, `${keep + 1}枚目以降（デッキに入れられない余り）は定価の${Math.round(r.sellRate * 100)}%、${keep}枚目までは${Math.round(r.sellRateCore * 100)}%で売れます。`),
    h('div', { class: 'muted' }, '例: レア（定価200G）の5枚目以降は48G、4枚目までは20G。'));
}

/** そのカードを使っているデッキ（枚数の多い順） */
function metaDeckUsage(id) {
  return ((S.profile && S.profile.decks) || []).filter((d) => d.cards && d.cards[id] > 0).map((d) => ({ name: d.name, n: d.cards[id] })).sort((a, b) => b.n - a.n);
}

/** 売却ボタンの処理。デッキで使っている枚数を下回るときは、影響するデッキを示して確認する */
async function metaSell(c) {
  const after = c.owned - 1;
  const affected = metaDeckUsage(c.id).filter((d) => d.n > after);
  let force = false;
  if (affected.length) {
    const names = affected.map((d) => `・${d.name}（${d.n}枚使用）`).join('\n');
    if (!confirm(`「${c.name}」はデッキで使用中です。\n${names}\n\n売却すると所持数が${after}枚になり、これらのデッキは枚数が足りず対戦に使えなくなります。売却しますか？`)) return null;
    force = true;
  }
  let r = await api('/api/shop/sell', 'POST', { id: c.id, force });
  // 画面の情報が古かった場合は、サーバーの返したデッキ名で確認する
  if (!r.ok && r.needConfirm && !force) {
    if (!confirm(r.error + '\n\n売却しますか？')) return null;
    r = await api('/api/shop/sell', 'POST', { id: c.id, force: true });
  }
  return r;
}

/** パック購入。コンプリート済みのセットなら確認する */
function metaConfirmPack(code) {
  const c = metaSetCollection(code);
  return !(c && c.total > 0 && c.owned >= c.total) || confirm('このセットはコンプリート済みです。買いますか？\n（新しいカードは出ません。余ったカードは売却できます）');
}

// 終了した試合の画面から、上部メニュー（ロゴなど）で離れたときは試合を片付ける
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (!g || S.status.mode !== 'match' || !(S.status.ended || (S.view && S.view.winner !== null))) return;
  $('#modal').classList.add('hidden');
  S.matchEnd = null; S.view = null;
  send({ t: 'leaveMatch' });
  S.status = { ...S.status, mode: 'idle', ended: false };
}, true);
