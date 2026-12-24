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
  if (claimable.length) tips.push([`達成したクエストが${claimable.length}つあります。「デイリー」で報酬を受け取ろう`, '受け取りへ', '#daily']);
  if (t.n > 0 && nextStage) tips.push([`キャンペーン${nextStage.no}「${nextStage.name}」に挑戦しよう（初回クリア報酬: ${nextStage.reward}）`, '対戦へ', 'battle']);
  if (t.n > 0 && !daily.firstWinDone) tips.push([`今日の初勝利で +100 G のボーナス`, '対戦へ', 'battle']);
  if (p.gold >= (S.packPrice || 150)) tips.push(['ゴールドがたまりました。パックを買ってデッキを強化しよう', 'ショップへ', 'shop']);
  if (t.n > 0 && t.n < 5 && p.decks.length <= 3) tips.push(['手に入れたカードでデッキを組み替えてみよう', 'デッキ作成へ', 'deck']);
  if (!tips.length) tips.push(['デイリークエストを進めて、ゴールドをためよう', '対戦へ', 'battle']);
  return h('div', { class: 'm-guide' }, h('span', { class: 'm-guide-label' }, '次にやること'),
    tips.slice(0, 2).map(([txt, btn, g]) => h('div', { class: 'm-guide-item' }, h('span', {}, txt),
      !btn ? null : g === '#daily' ? h('button', { class: 'primary small', onclick: metaScrollDaily }, btn) : h('button', { class: 'primary small', 'data-go': g }, btn))));
}
/** トップ画面: デイリーの欄までスクロールして、少しのあいだ光らせる */
function metaScrollDaily() {
  const d = $('#m-daily');
  if (!d) return;
  d.scrollIntoView({ behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth', block: 'start' });
  d.classList.remove('m-flash'); void d.offsetWidth; d.classList.add('m-flash');
  const b = d.querySelector('.m-claim');
  if (b) b.focus({ preventScroll: true });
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
  return h('div', { class: 'panel m-panel m-daily', id: 'm-daily' },
    h('h3', {}, 'デイリー', h('span', { class: 'm-sub' }, `${d.date || ''} ・ 毎日0時に更新`)),
    h('div', { class: 'm-firstwin ' + (d.firstWinDone ? 'done' : '') }, d.firstWinDone ? '✔ 本日の初勝利ボーナス 獲得済み' : '★ 本日の初勝利で +100 G'),
    d.quests.map((q) => {
      const done = q.progress >= q.goal;
      return h('div', { class: 'm-quest' + (q.claimed ? ' claimed' : '') },
        h('div', { class: 'm-quest-head' }, h('span', { class: 'm-quest-desc' }, q.desc), h('span', { class: 'm-quest-num' }, `${q.progress}/${q.goal}`)),
        h('div', { class: 'm-quest-row' }, metaBar((q.progress / q.goal) * 100, done ? 'ok' : ''),
          q.claimed ? h('span', { class: 'm-claimed' }, '受取済')
            : done ? h('button', { class: 'm-claim primary small', onclick: metaClaim(q), title: `報酬 ${q.reward} G` }, `受け取る ${q.reward}G`)
              // 未達成はボタンに見えないよう、ただの文字で出す
              : h('span', { class: 'm-unmet', title: `達成すると ${q.reward} G` }, `未達成・${q.reward}G`)));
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
  // 実績の通知は1回だけ（再読み込みで同じ結果を受け取っても出さない）
  if (!m.toasted) {
    m.toasted = true;
    const key = m.endId ? `toasted:${m.endId}` : null;
    let seen = false;
    try { seen = !!(key && sessionStorage.getItem(key)); if (key) sessionStorage.setItem(key, '1'); } catch { /* 保存できない環境では毎回出す */ }
    // 別のブラウザ（別の端末）で通知・結果画面を確認済みなら出さない（サーバーが覚えている）
    if (!seen && !m.toastsAcked) metaToastAchievements(m.achievements);
    if (!m.toastsAcked && m.endId) { m.toastsAcked = true; send({ t: 'ackEnd', endId: m.endId, what: 'toasts' }); }
  }
  // 同じ結果を描き直さない（開封演出のやり直しやスクロール位置のリセットを防ぐ）
  if (modal.querySelector('.m-result') && modal._metaEnd === m && !modal.classList.contains('hidden')) return;
  modal._metaEnd = m;
  const res = m.result || (m.draw ? 'draw' : m.won ? 'win' : 'loss');
  const title = { win: 'VICTORY', loss: 'DEFEAT', draw: 'DRAW' }[res];
  const close = () => { modal.classList.add('hidden'); S.matchEnd = null; S.view = null; };
  const opp = `${m.opponent || (m.kind === 'ai' ? 'AI' : '相手')}${m.oppColors && m.oppColors.length ? `（${colorsJa(m.oppColors)}）` : ''}`;
  // キャンペーンの初回クリア報酬のゴールドも内訳と合計に含める（カード・パックの報酬は下のキャンペーン欄）
  const campGold = (m.campaign && m.campaign.firstClear && m.campaign.gold) || 0;
  const rows = (m.breakdown || []).map((b) => h('div', { class: 'm-rw' }, h('span', {}, b.achievement ? '🏆 ' : '', b.label), h('b', {}, `+${b.gold} G`)));
  modal.innerHTML = '';
  // 縦向き: 上から順に並べる。横向きのスマホ（高さが低い）: 左に見出し・理由・概要、右に報酬とボタン（meta.css）
  modal.append(h('div', { class: 'box m-result' }, h('div', { class: 'm-res-head' },
    h('div', { class: `result ${res === 'win' ? 'win' : res === 'draw' ? 'draw' : 'lose'}` }, title),
    m.reason ? h('p', { class: 'muted m-reason' }, m.reason) : null,
    h('div', { class: 'm-facts' }, h('span', {}, `全${m.turns || 0}ターン`), h('span', {}, `相手: ${opp}`),
      m.counters ? h('span', {}, `与えたダメージ ${m.counters.damage}`) : null,
      m.streak >= 2 && res === 'win' ? h('span', { class: 'm-streak' }, `🔥 ${m.streak}連勝中`) : null)),
    h('div', { class: 'm-res-body' }, h('div', { class: 'm-rewards' },
      h('div', { class: 'm-rw-title' }, '報酬'),
      m.valid === false ? h('div', { class: 'm-invalid' }, m.invalidReason) : rows,
      campGold ? h('div', { class: 'm-rw' }, h('span', {}, 'キャンペーン初クリア'), h('b', {}, `+${campGold} G`)) : null,
      h('div', { class: 'm-rw total' }, h('span', {}, '合計'), h('b', {}, `+${(m.reward || 0) + campGold} G`)),
      h('div', { class: 'm-gold-now' }, `所持 ${(m.gold || 0).toLocaleString()} G`)),
    m.campaign ? h('div', { class: 'm-rewards m-campaign' }, h('div', { class: 'm-rw-title' }, `キャンペーン「${m.campaign.name}」${m.campaign.firstClear ? '初クリア！' : 'クリア'}`),
      m.campaign.firstClear ? h('div', { class: 'm-rw' }, h('span', {}, '初回クリア報酬'), h('b', {}, m.campaign.text || '')) : h('div', { class: 'm-gold-now' }, '初回クリア報酬は受け取り済みです'),
      metaRewardCards(m.campaign),
      m.campaign.next && !m.next ? h('div', { class: 'm-gold-now' }, `次の相手「${m.campaign.next}」に挑戦できます`) : null) : null,
    m.quests && m.quests.length ? h('div', { class: 'm-rewards' }, h('div', { class: 'm-rw-title' }, 'デイリークエスト'),
      m.quests.some((q) => q.done) ? h('div', { class: 'm-gold-now' }, '達成したクエストの報酬はトップ画面で受け取れます') : null,
      m.quests.map((q) => h('div', { class: 'm-qrow' + (q.done ? ' done' : '') },
        h('span', {}, q.desc), h('b', {}, q.done ? `達成！ ${q.reward} G` : `${q.progress}/${q.goal}（+${q.add}）`)))) : null),
    h('div', { class: 'm-btns' },
      m.next ? h('button', { class: 'primary m-next', onclick: () => { close(); S.campaign = null; send(m.next); } }, `次のステージへ（${m.campaign.next}）`) : null,
      m.again ? h('button', { class: m.next ? '' : 'primary', onclick: () => { close(); send(m.again); } }, m.next ? 'もう一度' : [h('span', { class: 'm-btn-long' }, 'もう一度（同じ設定で）'), h('span', { class: 'm-btn-short' }, 'もう一度')]) : null,
      h('button', { class: m.again || m.next ? '' : 'primary', onclick: () => { close(); send({ t: 'leaveMatch' }); go('top'); } }, 'トップへ戻る'),
      h('button', { onclick: () => { m.dismissed = true; modal.classList.add('hidden'); if (m.endId) send({ t: 'ackEnd', endId: m.endId, what: 'closed' }); } }, '盤面を見る'))));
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
    h('button', { class: 'small primary m-open-reward', onclick: () => metaPackModal(pack, { title: `「${c.name}」クリア報酬` }) }, 'パックを開ける'),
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
  const gem = metaRarityGem(def.rarity);
  if (gem) cell.append(gem);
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

/**
 * 売却ボタンの処理。次のときは売値を示して確認する:
 * デッキで使っている枚数を下回る / 最後の1枚 / 余りでないレア・神話レア / 売値100G以上
 */
async function metaSell(c) {
  const after = c.owned - 1;
  const affected = metaDeckUsage(c.id).filter((d) => d.n > after);
  const risk = c.sellRisk || [];
  const lines = [];
  if (affected.length) lines.push(`デッキで使用中です:\n${affected.map((d) => `・${d.name}（${d.n}枚使用）`).join('\n')}\n売却するとこれらのデッキは枚数が足りず対戦に使えなくなります。`);
  if (risk.includes('last')) lines.push('これが最後の1枚です。');
  else if (risk.includes('rare')) lines.push(`${c.rarity === 'mythic' ? '神話レア' : 'レア'}の${c.owned}枚目（余りではありません）です。`);
  let force = false;
  let confirmed = false;
  if (lines.length || risk.length) {
    if (!confirm(`「${c.name}」を ${c.sellPrice} G で売却します（定価 ${c.price} G）。\n\n${lines.join('\n\n')}${lines.length ? '\n\n' : ''}売却後の所持数: ${after}枚\n売却しますか？`)) return null;
    force = affected.length > 0;
    confirmed = true;
  }
  let r = await api('/api/shop/sell', 'POST', { id: c.id, force, confirmed });
  // 画面の情報が古かった場合は、サーバーの返した理由で確認する
  if (!r.ok && r.needConfirm) {
    if (!confirm(r.error + '\n\n売却しますか？')) return null;
    r = await api('/api/shop/sell', 'POST', { id: c.id, force: true, confirmed: true });
  }
  return r;
}

/** 売却した直後のトースト。「取り消す」で売った額ちょうどを払って買い戻す（10秒以内・直前の1回だけ） */
function metaSoldToast(c, r, refresh) {
  const ms = Math.max(1000, (r.undoMs || 10000) - 1500);
  const box = $('#toast');
  const d = h('div', { class: 'info m-undo-toast' }, `「${c.name}」を ${r.earned} G で売却しました`);
  const btn = h('button', { class: 'small m-undo', onclick: async () => {
    btn.disabled = true;
    const u = await api('/api/shop/undoSell', 'POST', { token: r.undoToken });
    d.remove();
    if (!u.ok) { toast(u.error); return; }
    toast(`売却を取り消しました（${u.paid} G を戻しました）`, 'info');
    await refresh();
  } }, '取り消す');
  if (r.undoToken) d.append(btn);
  d.style.animationDuration = `${ms}ms`;
  box.append(d);
  setTimeout(() => d.remove(), ms);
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


/* ---------- パック: 見た目と開封演出 ---------- */
const RARITY_JA = { common: 'コモン', uncommon: 'アンコモン', rare: 'レア', mythic: '神話レア' };
const RARITY_LETTER = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M' };
const metaReduced = () => typeof REDUCED_MOTION !== 'undefined' && REDUCED_MOTION.matches;

/** レアリティの印（C/U/R/M の色つき宝石） */
function metaRarityGem(r) {
  if (!RARITY_LETTER[r]) return null;
  return h('span', { class: 'm-gem ' + r, title: RARITY_JA[r] }, RARITY_LETTER[r]);
}

/** セットの種類数の表示（収集の数え方と合わせて、基本土地は除く） */
function metaSetCountText(s) {
  const n = s.collectible !== undefined ? s.collectible : s.cardCount;
  return s.basicCount ? `${n}種類（基本土地${s.basicCount}種を除く）` : `${n}種類`;
}

/** セットごとの色合い（コードから決める）と記号 */
function metaSetLook(code) {
  const fixed = { AD1: [268, '✦'], AD2: [32, '◈'], ORG: [196, '✪'] };
  if (fixed[code]) return { hue: fixed[code][0], sym: fixed[code][1] };
  let x = 0;
  for (const ch of String(code)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return { hue: x % 360, sym: ['❖', '✶', '⬢', '✧', '☗', '⚜'][x % 6] };
}

/** パックの絵（ショップ・開封画面で使う） */
function metaPackArt(s, { big = false } = {}) {
  const set = s || {};
  const { hue, sym } = metaSetLook(set.code);
  const img = set.featuredImage;
  return h('div', { class: 'm-packart' + (big ? ' big' : ''), style: `--h:${hue}`, 'aria-label': `${set.name || set.code} のパック` },
    h('div', { class: 'm-pa-foil' }),
    h('div', { class: 'm-pa-top' }, h('span', {}, 'ARCANA DUEL'), h('span', { class: 'm-pa-sym' }, sym)),
    h('div', { class: 'm-pa-win' }, img ? h('img', { src: img, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }) : null, h('span', { class: 'm-pa-symbig' }, sym)),
    h('div', { class: 'm-pa-name' }, set.name || set.code || ''),
    h('div', { class: 'm-pa-foot' }, h('b', {}, set.code || ''), h('span', {}, '8枚入り')));
}

/** ショップ: パックを買って開封画面を開く */
async function metaBuyPack(s) {
  if (!metaConfirmPack(s.code)) return null;
  const r = await api('/api/shop/pack', 'POST', { set: s.code });
  if (!r.ok) { SFX.play('error'); toast(r.error); return null; }
  SFX.play('coin');
  r.set = s;
  S.lastPack = r;
  metaToastAchievements(r.achievements);
  metaPackModal(r, { set: s, again: true });
  await Promise.all([loadProfile(), loadCards()]);
  renderWho();
  if (S.screen === 'shop') renderShop();
  metaPackModalGold();
  return r;
}

/** 開封画面の「もう1パック」ボタンの状態を所持ゴールドに合わせる */
function metaPackModalGold() {
  const b = document.querySelector('#m-packov .m-po-again');
  if (b) b.disabled = (S.profile.gold || 0) < (S.packPrice || 150);
}

/** 開封画面のカードの大きさ（8枚が画面に収まるように列数を選ぶ） */
function metaPackLayout(n) {
  const W = Math.min(innerWidth, 1400) - 28, H = innerHeight - (innerWidth < 600 ? 168 : 178);
  let best = { cols: 4, w: 60 };
  for (const cols of [8, 4, 3, 2]) {
    if (cols > n && cols !== 4) continue;
    const rows = Math.ceil(n / cols), gx = 10, gy = 36;
    const w = Math.floor(Math.min((W - gx * (cols - 1)) / cols, ((H - gy * rows) / rows) / 1.4, 200));
    if (w > best.w) best = { cols, w };
  }
  return best;
}

/**
 * パックの開封画面。pack = { cards: [id...], before: {id: 開封前の所持数} }
 * opts.set: セット（絵に使う）, opts.again: 「もう1パック」を出す, opts.revealed: 最初から全部表にする, opts.title: 見出し
 */
function metaPackModal(pack, opts = {}) {
  let ov = document.getElementById('m-packov');
  if (!ov) {
    ov = h('div', { id: 'm-packov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'パック開封' });
    document.body.append(ov);
    addEventListener('resize', () => { if (ov._relayout) ov._relayout(); });
    document.addEventListener('keydown', (e) => {
      if (ov.classList.contains('hidden') || !$('#zoom').classList.contains('hidden')) return;
      if (e.key === 'Escape') ov._close && ov._close();
      else if (e.key === ' ' || e.key === 'Enter') { if (ov._next && !e.target.closest('button')) { e.preventDefault(); ov._next(); } }
    });
  }
  const set = opts.set || (S.sets || []).find((x) => pack.cards[0] && S.cardMap[pack.cards[0]] && x.code === S.cardMap[pack.cards[0]].set) || null;
  const look = metaSetLook(set && set.code);
  const defs = pack.cards.map((id) => S.cardMap[id] || { id, name: id });
  const reduced = metaReduced();
  const state = { opened: !!opts.revealed, shown: new Set(opts.revealed ? defs.map((_, i) => i) : []) };
  const timers = [];
  const close = () => { timers.forEach(clearTimeout); ov.classList.add('hidden'); ov.innerHTML = ''; ov._next = ov._relayout = ov._close = null; };

  ov.innerHTML = '';
  ov.className = 'm-packov' + (reduced ? ' reduced' : '');
  ov.style.setProperty('--h', look.hue);
  const title = h('div', { class: 'm-po-title' }, h('b', {}, opts.title || (set ? set.name : 'パック開封')), h('span', { class: 'm-po-count' }));
  const body = h('div', { class: 'm-po-body' });
  const summary = h('div', { class: 'm-po-sum' });
  const allBtn = h('button', { class: 'primary m-po-all' }, 'すべて開く');
  const againBtn = opts.again && set ? h('button', { class: 'm-po-again', disabled: (S.profile.gold || 0) < (S.packPrice || 150) }, `もう1パック開ける（${S.packPrice || 150}G）`) : null;
  const closeBtn = h('button', { class: 'm-po-close' }, '閉じる');
  const hint = h('div', { class: 'm-po-hint' });
  ov.append(h('div', { class: 'm-po-inner' }, title, body, h('div', { class: 'm-po-foot' }, summary, hint, h('div', { class: 'm-po-btns' }, allBtn, againBtn, closeBtn))));

  const updateFoot = () => {
    const n = state.shown.size, all = n === defs.length;
    title.querySelector('.m-po-count').textContent = state.opened ? `${n}/${defs.length}枚` : '';
    allBtn.classList.toggle('hidden', all);
    if (againBtn) againBtn.classList.toggle('primary', all);
    closeBtn.classList.toggle('primary', all && !againBtn);
    hint.textContent = !state.opened ? '' : all ? (NO_HOVER.matches ? '長押しで拡大' : 'クリックで拡大') : 'カードをタップしてめくる';
    if (all) {
      const fresh = defs.filter((d, i) => !(pack.before || {})[d.id] && pack.cards.indexOf(d.id) === i).length;
      const best = defs.reduce((b, d) => (['mythic', 'rare'].indexOf(d.rarity) > -1 && (!b || d.rarity === 'mythic') ? d : b), null);
      summary.innerHTML = '';
      summary.append(fresh ? h('span', { class: 'm-po-fresh' }, `新しいカード ${fresh}種類`) : h('span', {}, '新しいカードはありませんでした'),
        best ? h('span', { class: 'm-po-best ' + best.rarity }, `${RARITY_JA[best.rarity]}: ${best.name}`) : null);
    } else summary.innerHTML = '';
  };

  // 1枚の表示: 裏面 → めくると表面（NEW・所持数・レアリティ）
  const slots = [];
  const grid = h('div', { class: 'm-po-grid' });
  const reveal = (i, { quiet = false } = {}) => {
    if (state.shown.has(i)) return;
    state.shown.add(i);
    const sl = slots[i];
    sl.classList.add('flipped');
    timers.push(setTimeout(() => sl.classList.add('done'), reduced ? 0 : 600));
    const r = defs[i].rarity;
    if (r === 'rare' || r === 'mythic') sl.classList.add('shine');
    if (!quiet) SFX.play(r === 'mythic' ? 'win' : r === 'rare' ? 'cast' : 'draw');
    updateFoot();
  };
  const nextIdx = () => defs.findIndex((_, i) => !state.shown.has(i));
  defs.forEach((d, i) => {
    const front = h('div', { class: 'm-po-face m-po-front' });
    const fc = metaPackCard(d.id, i, pack, { w: 100 });
    fc.querySelector('.card').style.animationDelay = '0s';
    front.append(fc);
    const back = h('div', { class: 'm-po-face m-po-back' }, h('span', {}, look.sym));
    const flip = h('div', { class: 'm-po-flip' }, back, front);
    const slot = h('div', { class: 'm-po-slot r-' + (d.rarity || 'common') }, flip);
    slot.addEventListener('click', (e) => {
      if (!state.shown.has(i)) { e.stopPropagation(); reveal(i); }
      else if (!NO_HOVER.matches) openZoom(d);
    });
    slots.push(slot);
    grid.append(slot);
  });

  // パック（タップで開封）
  const packEl = h('div', { class: 'm-po-pack', tabindex: '0' }, metaPackArt(set || { code: '?' }, { big: true }), h('div', { class: 'm-po-tap' }, 'タップして開封'));
  const openPack = () => {
    if (state.opened) return;
    state.opened = true;
    SFX.play('draw');
    const show = () => { body.innerHTML = ''; body.append(grid); updateFoot(); };
    if (reduced) show();
    else { packEl.classList.add('tear'); timers.push(setTimeout(show, 420)); }
    updateFoot();
  };
  packEl.addEventListener('click', openPack);

  const relayout = () => {
    const { cols, w } = metaPackLayout(defs.length);
    grid.style.setProperty('--cols', cols);
    grid.style.setProperty('--cw', w + 'px');
    grid.querySelectorAll('.card').forEach((c) => c.style.setProperty('--w', w + 'px'));
  };
  relayout();
  ov._relayout = relayout;
  ov._close = close;
  ov._next = () => { if (!state.opened) openPack(); else { const k = nextIdx(); if (k >= 0) reveal(k); } };

  allBtn.onclick = () => {
    if (!state.opened) { state.opened = true; body.innerHTML = ''; body.append(grid); }
    const rest = defs.map((_, i) => i).filter((i) => !state.shown.has(i));
    if (reduced) { rest.forEach((i) => reveal(i, { quiet: true })); }
    else rest.forEach((i, k) => timers.push(setTimeout(() => reveal(i, { quiet: k < rest.length - 1 && !['rare', 'mythic'].includes(defs[i].rarity) }), k * 140)));
    const top = rest.map((i) => defs[i].rarity).find((r) => r === 'mythic') || rest.map((i) => defs[i].rarity).find((r) => r === 'rare');
    if (reduced && top) SFX.play(top === 'mythic' ? 'win' : 'cast');
    updateFoot();
  };
  closeBtn.onclick = close;
  if (againBtn) againBtn.onclick = async () => { againBtn.disabled = true; const r = await metaBuyPack(set); if (!r) againBtn.disabled = false; };
  // 背景（カードの外）をタップしても次のカードをめくれる
  body.addEventListener('click', (e) => { if (e.target === body || e.target === grid) ov._next(); });

  if (state.opened) { body.append(grid); slots.forEach((sl, i) => { sl.classList.add('flipped', 'instant', 'done'); if (['rare', 'mythic'].includes(defs[i].rarity)) sl.classList.add('shine'); }); }
  else body.append(packEl);
  updateFoot();
  ov.classList.remove('hidden');
  (state.opened ? closeBtn : packEl).focus({ preventScroll: true });
  return ov;
}
