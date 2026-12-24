'use strict';
// プレイヤー・プロフィール（所持カード・ゴールド・デッキ・設定）とショップ
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateDeck, isBasic, DECK_RULES, curvePick } = require('./decks');
const M = require('./meta');

const PRICES = { common: 20, uncommon: 60, rare: 200, mythic: 500, basic: 0 };
// 売却: デッキに入れられる上限（4枚）を超えた分は定価の24%、4枚目までは10%。
// パックを開けてすべて売っても期待値は約105G（パック150G）になり、買って売るだけでは増えない。
const SELL_RATE = 0.24;
const SELL_RATE_CORE = 0.1;
const SELL_KEEP = DECK_RULES.maxCopies;
const PACK_PRICE = 150;
const PACK_SLOTS = { common: 5, uncommon: 2, rare: 1 };
const PACK_SIZE = Object.values(PACK_SLOTS).reduce((a, b) => a + b, 0);
const REWARDS = { online: { win: 100, loss: 30 }, ai: { win: 50, loss: 10 } };

class Profile {
  constructor(file, store) {
    this.file = file;
    this.store = store;
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    if (!this.data) {
      this.data = {
        name: 'プレイヤー' + Math.floor(Math.random() * 9000 + 1000), gold: 1000, collection: {}, decks: [],
        settings: { serverUrl: 'ws://localhost:7700', stopAll: false }, stats: M.emptyStats(), starterGranted: [],
        history: [], achievements: {}, starterMythics: [],
      };
    }
    this.now = () => new Date();
    this.migrate();
    this.grantStarters();
    this.campaignState();
    this.save();
  }

  /** 古い形式のプロフィールを現在の形式へ移行する */
  migrate() {
    const d = this.data;
    const st = d.stats || {};
    if (!st.ai || !st.online) {
      const s = M.emptyStats();
      s.online.w = st.wins || 0;
      s.online.l = st.losses || 0;
      d.stats = s;
    }
    if (!Array.isArray(d.history)) d.history = [];
    if (!d.achievements || typeof d.achievements !== 'object') d.achievements = {};
    if (!Array.isArray(d.starterMythics)) d.starterMythics = [];
  }

  /** キャンペーンの進行状況（初回クリアしたステージID）。古いプロフィールには自動で追加 */
  campaignState() {
    if (!this.data.campaign || !Array.isArray(this.data.campaign.cleared)) this.data.campaign = { cleared: [] };
    return this.data.campaign;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }

  /** set.starter=true のセットは初回に配布し、スターターデッキを作る */
  grantStarters() {
    for (const s of this.store.sets) {
      // set.grant: 数値 N を指定すると、基本土地以外の各カードを N 枚ずつ配布（デッキは作らない）
      if (s.grant && !s.starter) {
        // カード単位で配布済みを記録するので、後からセットに追加されたカードも1回だけ配布される
        const granted = (this.data.grantedCards = this.data.grantedCards || []);
        const cards = Object.values(this.store.defs).filter((x) => x.set === s.code && !isBasic(x));
        if (this.data.starterGranted.includes(s.code) && !cards.some((d) => granted.includes(d.id))) {
          // 旧形式（セット単位で記録）からの移行: 既に持っているカードは配布済みとみなす
          for (const d of cards) if (this.data.collection[d.id]) granted.push(d.id);
        }
        for (const d of cards) {
          if (granted.includes(d.id)) continue;
          this.data.collection[d.id] = (this.data.collection[d.id] || 0) + Math.max(0, Math.floor(s.grant));
          granted.push(d.id);
        }
        if (!this.data.starterGranted.includes(s.code)) this.data.starterGranted.push(s.code);
        continue;
      }
      if (!s.starter) continue;
      const defs = Object.values(this.store.defs).filter((d) => d.set === s.code);
      // 神話レアも1枚ずつ配布（既存プロフィールにも1回だけ配布する）
      if (!this.data.starterMythics.includes(s.code)) {
        for (const d of defs) if (d.rarity === 'mythic') this.data.collection[d.id] = (this.data.collection[d.id] || 0) + 1;
        this.data.starterMythics.push(s.code);
      }
      if (this.data.starterGranted.includes(s.code)) continue;
      for (const d of defs) {
        const n = { common: 4, uncommon: 2, rare: 1 }[d.rarity] || 0;
        if (n) this.data.collection[d.id] = (this.data.collection[d.id] || 0) + n;
      }
      for (const colors of [['R', 'G'], ['W', 'U'], ['B', 'R']]) {
        const deck = this.buildDeck(defs, colors);
        if (deck) this.data.decks.push(deck);
      }
      this.data.starterGranted.push(s.code);
    }
  }

  buildDeck(defs, colors) {
    // マナ・カーブを意識して選ぶ（軽いカードばかりにならないように）
    const pool = defs.filter((d) => !d.isLand && d.colors.length && d.colors.every((c) => colors.includes(c)) && this.data.collection[d.id]);
    const cards = curvePick(pool, (d) => Math.min(4, this.data.collection[d.id] || 0), { creatures: 23, spells: 13, maxCopies: 4, noise: 0 });
    const n = Object.values(cards).reduce((a, b) => a + b, 0);
    const sub = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
    const lands = 60 - n;
    colors.forEach((c, i) => {
      const l = defs.find((d) => isBasic(d) && d.subtypes.includes(sub[c]));
      if (l) cards[l.id] = i === 0 ? Math.ceil(lands / 2) : Math.floor(lands / 2);
    });
    const names = { W: '白', U: '青', B: '黒', R: '赤', G: '緑' };
    return { id: crypto.randomUUID(), name: `スターター（${colors.map((c) => names[c]).join('')}）`, cards };
  }

  public() {
    return { ...this.data, shopRules: { sellRate: SELL_RATE, sellRateCore: SELL_RATE_CORE, sellKeep: SELL_KEEP }, daily: this.getDaily(), collectionSummary: this.collectionSummary(), achievementList: this.achievementList(), decks: this.data.decks.map((d) => ({ ...d, errors: this.deckErrors(d), count: Object.values(d.cards).reduce((a, b) => a + b, 0) })) };
  }

  update({ name, settings }) {
    if (name !== undefined) this.data.name = String(name).slice(0, 24) || this.data.name;
    if (settings) this.data.settings = { ...this.data.settings, ...settings };
    this.save();
  }

  deckErrors(deck) { return validateDeck(deck, this.store.defs, this.data.collection); }

  saveDeck(deck) {
    const d = { id: deck.id || crypto.randomUUID(), name: String(deck.name || '新しいデッキ').slice(0, 40), cards: {} };
    for (const [id, n] of Object.entries(deck.cards || {})) if (n > 0 && this.store.defs[id]) d.cards[id] = Math.floor(n);
    const i = this.data.decks.findIndex((x) => x.id === d.id);
    if (i >= 0) this.data.decks[i] = d; else this.data.decks.push(d);
    this.save();
    return { ok: true, deck: d, errors: this.deckErrors(d) };
  }

  deleteDeck(id) {
    this.data.decks = this.data.decks.filter((d) => d.id !== id);
    this.save();
    return { ok: true };
  }

  getDeck(id) { return this.data.decks.find((d) => d.id === id); }

  // ---- ショップ ----
  price(def) { return def.price ?? PRICES[def.rarity] ?? 0; }
  /** have 枚持っているときに1枚売った場合の売値（4枚を超える分は高く売れる） */
  sellPrice(def, have = this.data.collection[def.id] || 0) {
    return Math.floor(this.price(def) * (have > SELL_KEEP ? SELL_RATE : SELL_RATE_CORE));
  }

  buyPack(setCode) {
    const defs = Object.values(this.store.defs).filter((d) => d.set === setCode && d.rarity !== 'basic' && d.rarity !== 'token');
    if (defs.length < PACK_SIZE) return { ok: false, error: 'このセットはカードが少ないためパック販売はありません（シングル購入をご利用ください）' };
    if (this.data.gold < PACK_PRICE) return { ok: false, error: 'ゴールドが足りません' };
    const pick = (r) => { const l = defs.filter((d) => d.rarity === r); return l.length ? l[Math.floor(Math.random() * l.length)] : null; };
    const got = [];
    for (const [r, n] of Object.entries(PACK_SLOTS)) {
      for (let i = 0; i < n; i++) {
        let rar = r;
        if (r === 'rare' && Math.random() < 1 / 8) rar = 'mythic';
        const d = pick(rar) || pick(r) || pick('common') || defs[Math.floor(Math.random() * defs.length)];
        got.push(d.id);
      }
    }
    this.data.gold -= PACK_PRICE;
    const before = {};
    for (const id of got) if (!(id in before)) before[id] = this.data.collection[id] || 0;
    for (const id of got) this.data.collection[id] = (this.data.collection[id] || 0) + 1;
    const achievements = this.checkAchievements();
    this.save();
    return { ok: true, cards: got, before, gold: this.data.gold, achievements, collection: this.collectionSummary().find((x) => x.code === setCode) };
  }

  buy(defId, count = 1) {
    const d = this.store.defs[defId];
    if (!d || isBasic(d)) return { ok: false, error: '購入できないカードです' };
    const cost = this.price(d) * count;
    if (this.data.gold < cost) return { ok: false, error: 'ゴールドが足りません' };
    this.data.gold -= cost;
    this.data.collection[defId] = (this.data.collection[defId] || 0) + count;
    const achievements = this.checkAchievements();
    this.save();
    return { ok: true, gold: this.data.gold, achievements };
  }

  sell(defId, count = 1) {
    const d = this.store.defs[defId];
    const have = this.data.collection[defId] || 0;
    if (!d || have < count) return { ok: false, error: '所持数が足りません' };
    // デッキで使用中の枚数を下回らないか確認
    const used = Math.max(0, ...this.data.decks.map((k) => k.cards[defId] || 0));
    let g = 0;
    for (let i = 0; i < count; i++) g += this.sellPrice(d, have - i);
    this.data.collection[defId] = have - count;
    this.data.gold += g;
    this.save();
    return { ok: true, gold: this.data.gold, earned: g, warning: have - count < used ? 'デッキで使用中のカードが所持数を下回りました' : null };
  }

  // ---- デイリー・クエスト ----
  /** 今日（ローカル日付）のクエスト。日付が変わっていたら作り直す */
  getDaily() {
    const date = M.localDate(this.now());
    if (!this.data.daily || this.data.daily.date !== date) {
      this.data.daily = { date, quests: M.questsFor(date), firstWinDone: false };
    }
    return this.data.daily;
  }

  claimQuest(id) {
    const q = this.getDaily().quests.find((x) => x.id === id);
    if (!q) return { ok: false, error: 'クエストが見つかりません' };
    if (q.claimed) return { ok: false, error: '受け取り済みです' };
    if (q.progress < q.goal) return { ok: false, error: 'まだ達成していません' };
    q.claimed = true;
    this.data.gold += q.reward;
    this.save();
    return { ok: true, gold: this.data.gold, reward: q.reward, daily: this.data.daily };
  }

  // ---- コレクション・実績 ----
  /** セットごとの所持種類数（基本土地・トークンを除く） */
  collectionSummary() {
    const col = this.data.collection;
    return this.store.sets.map((s) => {
      const defs = Object.values(this.store.defs).filter((d) => d.set === s.code && !isBasic(d) && d.rarity !== 'token');
      const owned = defs.filter((d) => (col[d.id] || 0) > 0).length;
      return { code: s.code, name: s.name, owned, total: defs.length, pct: defs.length ? Math.floor((owned / defs.length) * 100) : 0, free: !!(s.starter || s.grant) };
    }).filter((x) => x.total > 0);
  }

  achievementList() {
    return M.achievementDefs(this.collectionSummary()).map(({ check, ...a }) => ({ ...a, unlocked: this.data.achievements[a.id] || null }));
  }

  /** 条件を満たした実績を解除してゴールドを付与し、新たに解除したものを返す */
  checkAchievements(match = null) {
    const collection = this.collectionSummary();
    const st = this.data.stats;
    const ctx = { stats: st, match, collection, totalWins: st.ai.w + st.online.w };
    const got = [];
    for (const a of M.achievementDefs(collection)) {
      if (this.data.achievements[a.id] || !a.check(ctx)) continue;
      this.data.achievements[a.id] = new Date().toISOString();
      this.data.gold += a.reward;
      got.push({ id: a.id, name: a.name, desc: a.desc, reward: a.reward });
    }
    return got;
  }

  // ---- 対戦結果 ----
  /**
   * 1試合の結果を記録し、報酬を付与する。
   * m = { kind: 'ai'|'online', result: 'win'|'loss'|'draw', conceded, opponent, oppColors, deckName, turns, counters }
   * 投了・切断で終わった試合は、自分のターンが3回以上あったか相手にダメージを与えていなければ報酬なし（投了による稼ぎ防止）。
   */
  recordMatch(m) {
    const c = { ...M.emptyCounters(), ...(m.counters || {}) };
    m = { ...m, counters: c };
    const st = this.data.stats;
    const rec = st[m.kind] || (st[m.kind] = { w: 0, l: 0, d: 0 });
    const valid = !m.conceded || c.myTurns >= M.MIN_TURNS_FOR_REWARD || c.damage > 0;
    const win = m.result === 'win';
    rec[{ win: 'w', loss: 'l', draw: 'd' }[m.result]]++;
    if (win && valid) { st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else if (m.result === 'loss') st.streak = 0;

    const daily = this.getDaily();
    const breakdown = [];
    const quests = [];
    if (valid) {
      const base = REWARDS[m.kind][win ? 'win' : 'loss'];
      breakdown.push({ label: win ? '勝利報酬' : m.result === 'draw' ? '引き分け報酬' : '参加報酬', gold: base });
      if (win && !daily.firstWinDone) { daily.firstWinDone = true; breakdown.push({ label: '本日の初勝利ボーナス', gold: M.FIRST_WIN_BONUS }); }
      if (win && st.streak >= 2) breakdown.push({ label: `${st.streak}連勝ボーナス`, gold: Math.min(M.STREAK_BONUS.max, (st.streak - 1) * M.STREAK_BONUS.per) });
      for (const q of daily.quests) {
        const def = M.QUEST_BY_ID[q.id];
        if (!def || q.progress >= q.goal) continue;
        const add = Math.max(0, Math.floor(def.progress(m) || 0));
        if (!add) continue;
        q.progress = Math.min(q.goal, q.progress + add);
        quests.push({ id: q.id, desc: q.desc, progress: q.progress, goal: q.goal, add, done: q.progress >= q.goal, reward: q.reward });
      }
    }
    const achievements = valid ? this.checkAchievements(m) : [];
    for (const a of achievements) breakdown.push({ label: `実績「${a.name}」`, gold: a.reward, achievement: true });
    const matchGold = breakdown.filter((b) => !b.achievement).reduce((a, b) => a + b.gold, 0);
    this.data.gold += matchGold; // 実績分は checkAchievements で付与済み
    const total = breakdown.reduce((a, b) => a + b.gold, 0);
    this.data.history.unshift({
      date: this.now().toISOString(), kind: m.kind, opponent: m.opponent || '', oppColors: m.oppColors || [], deck: m.deckName || '',
      result: m.result, turns: m.turns || 0, reward: total,
    });
    this.data.history.length = Math.min(this.data.history.length, M.HISTORY_MAX);
    this.save();
    return {
      valid, invalidReason: valid ? null : `自分のターンが${M.MIN_TURNS_FOR_REWARD}回未満で、ダメージも与えずに終わった試合のため報酬はありません`,
      breakdown, reward: total, quests, achievements, streak: st.streak, gold: this.data.gold,
    };
  }

  /** 互換用: 旧API（結果のみで記録する） */
  reward(kind, won) { return this.recordMatch({ kind, result: won ? 'win' : 'loss' }).reward; }
}

module.exports = { Profile, PRICES, PACK_PRICE, PACK_SLOTS, PACK_SIZE, SELL_RATE, SELL_RATE_CORE, SELL_KEEP, REWARDS };
