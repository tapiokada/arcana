'use strict';
// 対戦セッション管理（AI対戦 / オンライン対戦のホスト・ゲスト）
const WebSocket = require('ws');
const { Game, STEPS } = require('../../engine/game');
const { chooseAction, LEVELS, AI_STOPS } = require('../../engine/ai');
const { normalizeDef, validateSet, FORMAT } = require('../../engine/cards');
const { expandDeck, buildAIDeckInfo, validateDeck } = require('./decks');
const campaign = require('./campaign');
const { PROTOCOL } = require('../../server/relay');
const { MatchTracker } = require('./tracker');

const ALL_STOPS = STEPS.flatMap((s) => ['my_' + s, 'opp_' + s]);

class Session {
  constructor({ store, profile, broadcast }) {
    this.store = store;
    this.profile = profile;
    this.broadcast = broadcast;
    this.reset();
  }

  reset() {
    if (this.ws) { try { this.ws.close(); } catch { /* ignore */ } }
    clearTimeout(this.aiTimer);
    this.ws = null;
    this.mode = 'idle'; // idle | searching | match
    this.kind = null; // ai | online
    this.aiLevel = null; // easy | normal | hard
    this.campaignStage = null;
    this.role = null; // host | guest
    this.game = null;
    this.lastView = null;
    this.rewarded = false;
    this.statusText = '';
    this.roomCode = null;
    this.opponentName = null;
    this.remoteDeck = null;
    this.tracker = null;
    this.deckId = null;
    this.deckName = '';
    this.oppColors = null;
    this.lastEnd = null;
    this.store.setMatchCards({}, {});
  }

  status() {
    return { mode: this.mode, kind: this.kind, role: this.role, text: this.statusText, code: this.roomCode, opponent: this.opponentName, ended: !!this.lastEnd };
  }
  pushStatus() { this.broadcast({ t: 'status', status: this.status() }); }
  error(msg) { this.broadcast({ t: 'error', msg }); }

  onUiConnect(send) {
    send({ t: 'status', status: this.status() });
    if (this.lastView) send({ t: 'view', view: this.lastView });
    // 再読み込みしても終了した試合の結果画面に戻れるようにする
    if (this.lastEnd) send(this.lastEnd);
  }

  handle(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return this.error('メッセージの形式が不正です');
    switch (m.t) {
      case 'startAI': return this.startAI(m.deckId, { level: m.level, stage: m.stage });
      case 'online': return this.startOnline(m.mode, m.deckId, m.code);
      case 'cancel': case 'leaveMatch': this.leave(); return;
      case 'action': return this.localAction(m.action);
      case 'ackEnd': return this.ackEnd(m);
      default: return this.error('不明な操作です');
    }
  }

  /** 結果画面の確認済みを記録する（別のブラウザで開き直したとき、実績の通知・結果画面を繰り返し出さない）
   *  what: 'toasts'（実績の通知を表示した） | 'closed'（結果画面を閉じた） */
  ackEnd(m) {
    const e = this.lastEnd;
    if (!e || m.endId !== e.endId) return;
    if (m.what === 'toasts') e.toastsAcked = true;
    else if (m.what === 'closed') { e.toastsAcked = true; e.closedAcked = true; }
  }

  /** 勝敗のついていない試合の最中か（新しい対戦を始める前に、今の試合を壊さないための確認） */
  inLiveMatch() {
    if (this.mode !== 'match' || this.rewarded) return false;
    if (this.game) return this.game.winner === null;
    return !!(this.lastView && this.lastView.winner === null);
  }

  /** 新しい対戦を始める前の共通チェック。問題があればエラーメッセージを返す（今の試合・状態は変えない） */
  startError(deckId) {
    if (this.inLiveMatch()) return '対戦中です。新しい対戦を始めるには、先に今の対戦を終えてください';
    if (typeof deckId !== 'string' || !deckId) return 'デッキを選択してください';
    const d = this.myDeck(deckId);
    return d.error || null;
  }

  myDeck(deckId) {
    const deck = this.profile.getDeck(deckId);
    if (!deck) return { error: 'デッキを選択してください' };
    const errs = this.profile.deckErrors(deck);
    if (errs.length) return { error: 'デッキが不正です: ' + errs.join(' / ') };
    return { list: expandDeck(deck), deck };
  }

  stopsSetting() { return this.profile.data.settings.stopAll ? ALL_STOPS : undefined; }

  // ---------- AI対戦 ----------
  // opts.level: 'easy' | 'normal' | 'hard'（フリー対戦）/ opts.stage: キャンペーンのステージID
  startAI(deckId, opts = {}) {
    // 入力をすべて確認してから今の状態を片付ける（不正な要求で今の試合が投了扱いにならないように）
    const err = this.startError(deckId);
    if (err) return this.error(err);
    if (opts.stage !== undefined && opts.stage !== null && typeof opts.stage !== 'string') return this.error('ステージの指定が不正です');
    if (opts.level !== undefined && opts.level !== null && !['easy', 'normal', 'hard'].includes(opts.level)) return this.error('難易度の指定が不正です');
    const stage = opts.stage ? campaign.getStage(opts.stage) : null;
    if (opts.stage && (!stage || !campaign.isUnlocked(this.profile, opts.stage))) return this.error('このステージはまだ挑戦できません');
    if (this.mode !== 'idle') this.leave();
    const d = this.myDeck(deckId);
    const defs = this.store.defs;
    const defList = Object.values(defs).filter((x) => x.set);
    const level = stage ? stage.level : (LEVELS[opts.level] ? opts.level : 'normal');
    const aiDeck = stage ? campaign.stageDeck(stage, defList, Date.now()) : buildAIDeckInfo(defList, Date.now(), { level });
    this.kind = 'ai';
    this.mode = 'match';
    this.aiLevel = level;
    this.campaignStage = stage ? stage.id : null;
    const aiName = stage ? stage.name : `AI（${LEVELS[level].name}）`;
    this.opponentName = aiName;
    this.deckId = deckId;
    this.deckName = d.deck.name;
    this.oppColors = deckColors(aiDeck.list, defs);
    this.game = new Game({ defs, players: [{ name: this.profile.data.name, deck: d.list, stops: this.stopsSetting() }, { name: aiName, deck: aiDeck.list, stops: AI_STOPS }], seed: Date.now() });
    this.tracker = new MatchTracker(0);
    this.tracker.attach(this.game);
    this.pushStatus();
    this.afterChange();
  }

  // ---------- オンライン ----------
  startOnline(mode, deckId, code) {
    const err = this.startError(deckId);
    if (err) return this.error(err);
    if (!['queue', 'create', 'join'].includes(mode)) return this.error('対戦方法の指定が不正です');
    if (mode === 'join' && (typeof code !== 'string' || !/^[A-Za-z0-9]{1,16}$/.test(code.trim()))) return this.error('ルームコードを正しく入力してください');
    if (mode === 'join') code = code.trim().toUpperCase();
    if (this.mode !== 'idle') this.leave();
    const d = this.myDeck(deckId);
    const url = this.profile.data.settings.serverUrl;
    this.kind = 'online';
    this.mode = 'searching';
    this.myList = d.list;
    this.deckId = deckId;
    this.deckName = d.deck.name;
    this.tracker = new MatchTracker(0);
    this.statusText = `サーバーに接続中… (${url})`;
    this.pushStatus();
    let ws;
    try { ws = new WebSocket(url, { maxPayload: 32 * 1024 * 1024 }); } catch (e) { this.reset(); this.pushStatus(); return this.error('サーバーURLが不正です: ' + e.message); }
    this.ws = ws;
    const send = (msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
    this.netSend = send;
    ws.on('open', () => {
      send({ t: 'hello', name: this.profile.data.name, protocol: PROTOCOL });
      if (mode === 'queue') send({ t: 'queue' });
      else if (mode === 'create') send({ t: 'createRoom' });
      else send({ t: 'joinRoom', code });
    });
    ws.on('error', (e) => {
      if (this.ws !== ws) return;
      this.error(netErrorJa(e));
      this.reset(); this.pushStatus();
    });
    ws.on('close', () => {
      if (this.ws !== ws) return;
      if (this.mode === 'match' && this.lastView && this.lastView.winner === null) this.opponentGone('サーバーとの接続が切れました');
      else if (this.mode === 'searching') { this.reset(); this.pushStatus(); }
    });
    ws.on('message', (buf) => {
      let m;
      try { m = JSON.parse(buf); } catch { return; }
      this.onNet(m);
    });
  }

  onNet(m) {
    switch (m.t) {
      case 'error': this.error(m.msg); if (this.mode === 'searching' && !this.roomCode) { this.reset(); this.pushStatus(); } break;
      case 'queued': this.statusText = '対戦相手を探しています…'; this.pushStatus(); break;
      case 'roomCreated': this.roomCode = m.code; this.statusText = `ルームコード ${m.code} を相手に伝えてください`; this.pushStatus(); break;
      case 'matched':
        this.role = m.role;
        this.opponentName = m.opponent;
        this.statusText = `${m.opponent} とマッチしました。デッキを交換中…`;
        this.pushStatus();
        this.netSend({ t: 'relay', data: { k: 'deck', format: FORMAT, name: this.profile.data.name, list: this.myList, ...this.store.deckPackage(this.myList) } });
        break;
      case 'opponentLeft': this.opponentGone('対戦相手が切断しました'); break;
      case 'relay': this.onPeer(m.data || {}); break;
      default: break;
    }
  }

  onPeer(d) {
    if (d.k === 'deck') {
      if (this.role === 'host') this.hostStart(d);
      else this.store.setMatchCards({}, d.images || {});
    } else if (d.k === 'view' && this.role === 'guest') {
      this.mode = 'match';
      this.statusText = '';
      if (!this.lastView) this.pushStatus();
      this.onView(d.view);
    } else if (d.k === 'action' && this.role === 'host' && this.game) {
      const r = this.game.act(1, d.action);
      if (!r.ok) this.netSend({ t: 'relay', data: { k: 'error', msg: r.error } });
      this.afterChange();
    } else if (d.k === 'error') {
      this.error(d.msg);
    }
  }

  hostStart(d) {
    // 相手カード定義の検証と名前空間の衝突回避
    const cards = Array.isArray(d.cards) ? d.cards : [];
    const v = validateSet({ format: FORMAT, set: { code: 'REMOTE', name: 'remote' }, cards });
    if (v.errors.length) { this.error('相手のカードデータが不正です'); this.netSend({ t: 'relay', data: { k: 'error', msg: 'カードデータが不正なため開始できません: ' + v.errors.slice(0, 3).join(' / ') } }); return this.leave(); }
    const rename = {};
    const defs = {};
    for (const id of new Set(this.myList)) defs[id] = this.store.defs[id];
    const images = {};
    for (const c of cards) {
      let id = c.id;
      const mine = this.store.raw[id];
      const same = mine && JSON.stringify(normalizeDef({ ...mine, image: null })) === JSON.stringify(normalizeDef({ ...c, image: null }));
      if (mine && !same) id = 'opp:' + c.id;
      rename[c.id] = id;
      if (!defs[id]) defs[id] = normalizeDef({ ...c, id }, c.set || 'REMOTE');
      if (d.images && d.images[c.id]) images[id] = d.images[c.id];
    }
    const list = (d.list || []).map((id) => rename[id]).filter(Boolean);
    const errs = validateDeck({ cards: list.reduce((a, id) => ((a[id] = (a[id] || 0) + 1), a), {}) }, defs, null);
    if (errs.length || list.length !== (d.list || []).length) {
      this.netSend({ t: 'relay', data: { k: 'error', msg: 'デッキが不正です: ' + errs.join(' / ') } });
      this.error('相手のデッキが不正です');
      return this.leave();
    }
    this.store.setMatchCards({}, images);
    this.mode = 'match';
    this.statusText = '';
    this.game = new Game({ defs, players: [{ name: this.profile.data.name, deck: this.myList, stops: this.stopsSetting() }, { name: d.name || this.opponentName, deck: list, stops: d.stops }], seed: Math.floor(Math.random() * 2 ** 31) });
    this.oppColors = deckColors(list, defs);
    this.tracker = new MatchTracker(0);
    this.tracker.attach(this.game);
    this.pushStatus();
    this.afterChange();
  }

  localAction(action) {
    const bad = actionError(action);
    if (bad) return this.error(bad);
    if (this.mode !== 'match') return;
    if (this.kind === 'online' && this.role === 'guest') {
      this.netSend({ t: 'relay', data: { k: 'action', action } });
      return;
    }
    if (!this.game) return;
    const r = this.game.act(0, action);
    if (!r.ok) this.error(jaError(r.error));
    this.afterChange();
  }

  afterChange() {
    if (!this.game) return;
    this.onView(this.game.view(0));
    if (this.kind === 'online' && this.role === 'host') this.netSend({ t: 'relay', data: { k: 'view', view: this.game.view(1) } });
    if (this.kind === 'ai') this.scheduleAI();
  }

  scheduleAI() {
    clearTimeout(this.aiTimer);
    const g = this.game;
    if (!g || g.winner !== null) return;
    const a = chooseAction(g, 1, this.aiLevel || 'normal');
    if (!a) return;
    const delay = a.type === 'pass' ? 30 : 700;
    this.aiTimer = setTimeout(() => {
      if (this.game !== g) return;
      const r = g.act(1, a);
      if (!r.ok) { console.error('AI illegal action', a, r.error); g.act(1, { type: 'concede' }); }
      this.afterChange();
    }, delay);
  }

  onView(view) {
    this.lastView = view;
    if (this.tracker) this.tracker.observe(view);
    this.broadcast({ t: 'view', view });
    if (view.winner !== null && !this.rewarded) {
      const result = view.winner === 'draw' ? 'draw' : view.winner === view.you ? 'win' : 'loss';
      const tail = view.log.slice(-6);
      const conceded = tail.some((l) => l.includes('が投了しました'));
      this.finishMatch(result, endReason(tail, result, view.players[view.you].name), conceded, view);
    }
  }

  /** 試合終了: 戦績・報酬・クエストを記録し、結果を画面へ送る */
  finishMatch(result, reason, conceded, view = this.lastView) {
    this.rewarded = true;
    clearTimeout(this.aiTimer);
    const tr = this.tracker || new MatchTracker(0);
    const counters = tr.counters();
    const oppColors = this.oppColors || [...tr.oppColors];
    const campaignRes = this.kind === 'ai' && result === 'win' && this.campaignStage ? campaign.grantClear(this.profile, this.store, this.campaignStage) : null;
    const r = this.profile.recordMatch({
      kind: this.kind, result, conceded, oppColors, deckName: this.deckName,
      opponent: (this.kind === 'ai' && this.campaignStage && campaign.stageLabel(this.campaignStage)) || this.opponentName,
      stage: this.kind === 'ai' ? this.campaignStage : null, level: this.kind === 'ai' ? this.aiLevel : null,
      turns: view ? view.turn : 0, counters,
      // キャンペーン報酬（パック開封など）で解除した実績も結果画面の内訳・通知に含める
      extraAchievements: campaignRes ? campaignRes.achievements : [],
    });
    this.lastEnd = {
      // endId: 同じ結果を再読み込みで受け取ったとき、実績の通知を2回出さないための識別子
      t: 'matchEnd', endId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, won: result === 'win', draw: result === 'draw', result, reason, kind: this.kind, opponent: this.opponentName, oppColors,
      turns: view ? view.turn : 0, myTurns: counters.myTurns, counters, ...r,
      campaign: campaignRes,
      again: this.kind === 'ai' && this.deckId ? (this.campaignStage ? { t: 'startAI', deckId: this.deckId, stage: this.campaignStage } : { t: 'startAI', deckId: this.deckId, level: this.aiLevel }) : null,
    };
    // キャンペーンで勝ったら、次のステージにそのまま挑戦できるようにする
    if (campaignRes && campaignRes.nextId && this.deckId) this.lastEnd.next = { t: 'startAI', deckId: this.deckId, stage: campaignRes.nextId };
    this.broadcast(this.lastEnd);
    this.pushStatus();
  }

  opponentGone(msg) {
    // 決着後に相手が退出しただけなら、結果画面をそのまま残す
    if (this.rewarded && this.lastEnd) return;
    if (this.mode === 'match' && !this.rewarded) {
      this.finishMatch('win', msg, true);
    } else this.error(msg);
    this.reset();
    this.lastView = null;
    this.pushStatus();
  }

  leave() {
    if (this.mode === 'match' && this.game && this.game.winner === null) this.game.act(0, { type: 'concede' });
    if (this.mode === 'match' && this.kind === 'online' && this.role === 'guest' && this.lastView && this.lastView.winner === null) this.netSend({ t: 'relay', data: { k: 'action', action: { type: 'concede' } } });
    if (this.game) this.afterChange();
    if (this.ws) { try { this.netSend({ t: 'leave' }); } catch { /* ignore */ } }
    this.reset();
    this.pushStatus();
  }
}

/** 画面から届いた操作の形式チェック。問題があれば日本語のメッセージ */
const RELAY_DOWN = '中継サーバーに接続できません（設定のサーバーURLを確認するか、サーバーを起動してください）';
/** 中継サーバーへの接続エラーを日本語にする（ECONNREFUSED などの生のメッセージは出さない） */
function netErrorJa(e) {
  const code = (e && e.code) || '';
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN', 'ENOTFOUND', 'ETIMEDOUT'].includes(code)) return RELAY_DOWN;
  if (/Unexpected server response/.test((e && e.message) || '')) return '中継サーバーに接続できません（サーバーURLが Arcana Duel の中継サーバーではないようです。設定を確認してください）';
  return RELAY_DOWN;
}
/** 中継サーバーにつながるかを軽く確かめる（接続してすぐ閉じる）。{ ok, error? } */
function probeRelay(url, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let ws;
    let done = false;
    const fin = (r) => { if (done) return; done = true; clearTimeout(timer); try { ws && ws.terminate(); } catch { /* 閉じ済み */ } resolve(r); };
    const timer = setTimeout(() => fin({ ok: false, error: RELAY_DOWN }), timeoutMs);
    try { ws = new WebSocket(url, { maxPayload: 64 * 1024, handshakeTimeout: timeoutMs }); } catch { return fin({ ok: false, error: 'サーバーURLが不正です。設定を確認してください' }); }
    ws.on('open', () => fin({ ok: true }));
    ws.on('error', (e) => fin({ ok: false, error: netErrorJa(e) }));
  });
}

function actionError(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a) || typeof a.type !== 'string' || a.type.length > 40) return '操作の形式が不正です';
  if (a.type === 'setStops') {
    if (!Array.isArray(a.stops) || a.stops.length > ALL_STOPS.length || !a.stops.every((x) => typeof x === 'string' && ALL_STOPS.includes(x))) return 'ストップ（自動で止まるタイミング）の設定が不正です';
  }
  return null;
}

/** エンジン内部の例外（英語）は、そのまま画面に出さず日本語の汎用メッセージにする */
function jaError(msg) {
  if (typeof msg === 'string' && /[\u3040-\u30ff\u4e00-\u9fff]/.test(msg)) return msg;
  console.error('[session] 操作エラー:', msg);
  return 'その操作はできません';
}

/** デッキ（カードIDの配列）の色。土地以外のカードの色を多い順に */
function deckColors(list, defs) {
  const n = {};
  for (const id of list) { const d = defs[id]; if (d && !d.isLand) for (const c of d.colors || []) n[c] = (n[c] || 0) + 1; }
  return Object.keys(n).sort((a, b) => n[b] - n[a]);
}

/** ログの末尾から決着の理由を作る */
function endReason(tail, result, myName) {
  const line = tail.slice().reverse().find((l) => /投了|ライフが0以下|空のライブラリー|敗北|引き分け/.test(l) && !/の勝利！$/.test(l));
  if (!line) return result === 'draw' ? '引き分け' : '';
  // 自分の名前は「あなた」に置き換える（例: あなたはライフが0以下になった）
  return myName && line.startsWith(myName + ' ') ? 'あなた' + line.slice(myName.length + 1) : line;
}

module.exports = { Session, ALL_STOPS, deckColors, endReason, actionError, netErrorJa, probeRelay };
