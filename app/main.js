'use strict';
// Arcana Duel ローカル・アプリ本体。
// 起動: node app/main.js [--port 3000] [--relay 7700] [--no-open] [--data <dir>]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { WebSocketServer } = require('ws');
const { CardStore } = require('./lib/cardstore');
const { Profile, intIn, BUY_MAX, PRICES, PACK_PRICE, PACK_SIZE, SELL_RATE, SELL_RATE_CORE, SELL_KEEP } = require('./lib/profile');
const { Session, probeRelay } = require('./lib/session');
const { DECK_RULES } = require('./lib/decks');
const { typeLine } = require('../engine/cards');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def; };
const PORT = Number(arg('--port', process.env.PORT || 3000));
const DATA = path.resolve(arg('--data', process.env.ARCANA_DATA || path.join(__dirname, '..', 'data')));
const ROOT = path.join(__dirname, '..');

const store = new CardStore(path.join(ROOT, 'sets'), path.join(DATA, 'sets'));
const profile = new Profile(path.join(DATA, 'profile.json'), store);
const uiSockets = new Set();
const broadcast = (msg) => { const s = JSON.stringify(msg); for (const ws of uiSockets) if (ws.readyState === 1) ws.send(s); };
const session = new Session({ store, profile, broadcast });

function cardList() {
  const col = profile.data.collection;
  return Object.values(store.defs).map((d) => ({
    id: d.id, set: d.set, name: d.name, cost: d.cost, mv: d.mv, colors: d.colors, types: d.types, subtypes: d.subtypes,
    supertypes: d.supertypes, typeLine: typeLine(d), power: d.power, toughness: d.toughness, text: d.text, flavor: d.flavor,
    rarity: d.rarity, image: `/img/${encodeURIComponent(d.id)}`, imageType: d.imageType, frameLayout: d.frameLayout, owned: col[d.id] || 0,
    basic: d.isLand && d.supertypes.includes('Basic'), price: profile.price(d), sellPrice: profile.sellPrice(d), sellPriceExcess: profile.sellPrice(d, SELL_KEEP + 1), sellRisk: profile.sellRisk(d),
  }));
}

/** セットの表示用情報: 収集対象（基本土地・トークンを除く）の種類数、基本土地の数、パックの絵に使うカード */
function setInfo(code) {
  const defs = Object.values(store.defs).filter((d) => d.set === code);
  const pool = defs.filter((d) => d.rarity !== 'basic' && d.rarity !== 'token');
  const collectible = defs.filter((d) => !(d.isLand && d.supertypes.includes('Basic')) && d.rarity !== 'token');
  const pick = pool.find((d) => d.rarity === 'mythic') || pool.find((d) => d.rarity === 'rare') || pool[0];
  return { packable: pool.length >= PACK_SIZE, collectible: collectible.length, basicCount: defs.length - collectible.length - defs.filter((d) => d.rarity === 'token').length,
    featured: pick ? pick.id : null, featuredImage: pick ? `/img/${encodeURIComponent(pick.id)}` : null };
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('リクエストが大きすぎます')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(n ? JSON.parse(Buffer.concat(chunks)) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

/** JSON 本文を読み、オブジェクトでなければ 400 を返すための例外にする */
async function readObj(req, limit) {
  let b;
  try { b = await readBody(req, limit); } catch (e) { throw Object.assign(new Error('リクエストの形式が不正です'), { status: 400 }); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw Object.assign(new Error('リクエストの形式が不正です'), { status: 400 });
  return b;
}

// ---- 同一オリジン確認（他のWebサイトからの書き換え・DNSリバインディング対策） ----
// --lan 指定時は同じネットワークのスマホ・タブレットから接続できる（このマシンのIPアドレス宛てのみ。書き込みは同一オリジンのみ）
const LAN = !!arg('--lan', false);
const hostcheck = require('./lib/hostcheck');
const hostOk = (req) => hostcheck.hostOk(req, { lan: LAN });
const originOk = (req) => hostcheck.originOk(req, { lan: LAN });
const isStr = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;

const STATIC = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json' };

async function api(req, res, url) {
  const p = url.pathname;
  const M = req.method;
  if (!hostOk(req)) return sendJson(res, 403, { ok: false, error: '許可されていないホストです' });
  if (M !== 'GET' && M !== 'HEAD' && !originOk(req)) return sendJson(res, 403, { ok: false, error: '許可されていない呼び出し元です' });
  if (p === '/api/profile' && M === 'GET') return sendJson(res, 200, { profile: profile.public(), rules: DECK_RULES, prices: PRICES, packPrice: PACK_PRICE, sellRate: SELL_RATE, sellRateCore: SELL_RATE_CORE, sellKeep: SELL_KEEP, status: session.status() });
  if (p === '/api/profile' && M === 'POST') { profile.update(await readObj(req, 64 * 1024)); return sendJson(res, 200, { ok: true, profile: profile.public() }); }
  if (p === '/api/relay/check' && M === 'GET') return sendJson(res, 200, { url: profile.data.settings.serverUrl, ...(await probeRelay(profile.data.settings.serverUrl)) });
  if (p === '/api/cards' && M === 'GET') return sendJson(res, 200, { cards: cardList() });
  if (p === '/api/campaign' && M === 'GET') return sendJson(res, 200, require('./lib/campaign').campaignList(profile, store));
  if (p === '/api/sets' && M === 'GET') return sendJson(res, 200, { sets: store.sets.map(({ dir, ...s }) => ({ ...s, ...setInfo(s.code) })), loadErrors: store.loadErrors });
  if (p === '/api/import' && M === 'POST') {
    const b = await readObj(req);
    const files = b.files === undefined ? {} : b.files;
    if (!b.setJson || !['string', 'object'].includes(typeof b.setJson) || !files || typeof files !== 'object' || Array.isArray(files) || Object.values(files).some((v) => typeof v !== 'string')) {
      return sendJson(res, 400, { ok: false, errors: ['インポートデータの形式が不正です'] });
    }
    let r;
    try { r = store.importSet(b.setJson, files); } catch (e) { r = { ok: false, errors: [e.message] }; }
    if (r.ok) profile.grantStarters();
    profile.save();
    return sendJson(res, r.ok ? 200 : 400, r);
  }
  if (p.startsWith('/api/sets/') && M === 'DELETE') return sendJson(res, 200, store.deleteSet(decodeURIComponent(p.slice(10))));
  if (p === '/api/decks' && M === 'POST') { const r = profile.saveDeck(await readObj(req, 1024 * 1024)); return sendJson(res, r.ok ? 200 : 400, r); }
  if (p.startsWith('/api/decks/') && M === 'DELETE') return sendJson(res, 200, profile.deleteDeck(decodeURIComponent(p.slice(11))));
  if (p === '/api/shop/pack' && M === 'POST') {
    const b = await readObj(req, 4096);
    if (!isStr(b.set, 16)) return sendJson(res, 400, { ok: false, error: 'セットが見つかりません' });
    return sendJson(res, 200, profile.buyPack(b.set));
  }
  if (p === '/api/shop/buy' && M === 'POST') {
    const b = await readObj(req, 4096);
    if (!isStr(b.id) || (b.count !== undefined && !intIn(b.count, 1, BUY_MAX))) return sendJson(res, 400, { ok: false, error: `カードIDと枚数（1〜${BUY_MAX}の整数）を正しく指定してください` });
    return sendJson(res, 200, profile.buy(b.id, b.count === undefined ? 1 : b.count));
  }
  if (p === '/api/daily' && M === 'GET') { const daily = profile.getDaily(); profile.save(); return sendJson(res, 200, { daily }); }
  if (p === '/api/daily/claim' && M === 'POST') {
    const b = await readObj(req, 4096);
    if (!isStr(b.id, 64)) return sendJson(res, 400, { ok: false, error: 'クエストが見つかりません' });
    return sendJson(res, 200, profile.claimQuest(b.id));
  }
  if (p === '/api/shop/sell' && M === 'POST') {
    const b = await readObj(req, 4096);
    if (!isStr(b.id) || (b.count !== undefined && !intIn(b.count, 1, 9999))) return sendJson(res, 400, { ok: false, error: 'カードIDと枚数（1以上の整数）を正しく指定してください' });
    if (b.force !== undefined && typeof b.force !== 'boolean') return sendJson(res, 400, { ok: false, error: 'force は true / false で指定してください' });
    if (b.confirmed !== undefined && typeof b.confirmed !== 'boolean') return sendJson(res, 400, { ok: false, error: 'confirmed は true / false で指定してください' });
    return sendJson(res, 200, profile.sell(b.id, b.count === undefined ? 1 : b.count, { force: b.force === true, requireConfirm: true, confirmed: b.confirmed === true }));
  }
  if (p === '/api/shop/undoSell' && M === 'POST') {
    const b = await readObj(req, 4096);
    if (!isStr(b.token, 64)) return sendJson(res, 400, { ok: false, error: '取り消しの指定が正しくありません' });
    return sendJson(res, 200, profile.undoSell(b.token));
  }
  return sendJson(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/img/')) {
      const img = store.image(decodeURIComponent(url.pathname.slice(5)));
      if (!img) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': img.mime, 'cache-control': 'no-cache' });
      return res.end(img.data);
    }
    if (url.pathname.startsWith('/docs/')) {
      const f = path.join(ROOT, 'docs', path.basename(decodeURIComponent(url.pathname)));
      if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': STATIC['.md'] }); return res.end(fs.readFileSync(f)); }
    }
    const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^[/\\]+/, '');
    const f = path.join(__dirname, 'public', rel);
    if (!f.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': STATIC[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  } catch (e) {
    if (!res.headersSent) sendJson(res, e.status || 500, { ok: false, error: e.message, errors: [e.message] });
  }
});

// 同じオリジン（このアプリの画面）からの接続のみ許可。不正なものはハンドシェイクの段階で 403 にする
const wss = new WebSocketServer({ server, path: '/ui', verifyClient: ({ req }) => hostOk(req) && originOk(req), maxPayload: 1024 * 1024 });
wss.on('connection', (ws) => {
  uiSockets.add(ws);
  session.onUiConnect((m) => ws.send(JSON.stringify(m)));
  ws.on('message', (buf) => {
    let m;
    try { m = JSON.parse(buf); } catch { return ws.send(JSON.stringify({ t: 'error', msg: 'メッセージの形式が不正です' })); }
    try { session.handle(m); } catch (e) {
      console.error('[ui] メッセージの処理に失敗:', e);
      ws.send(JSON.stringify({ t: 'error', msg: '操作を処理できませんでした' }));
    }
  });
  ws.on('close', () => uiSockets.delete(ws));
});

async function main() {
  const relayPort = arg('--relay', null);
  if (relayPort) {
    const { startRelay } = require('../server/relay');
    try {
      await startRelay(relayPort === true ? 7700 : Number(relayPort));
    } catch (e) {
      console.warn('[relay] 中継サーバーは起動しませんでした:', e.message);
    }
  }
  listenOn(PORT, 0);
}

function openBrowser(u) {
  if (arg('--no-open', false) || process.env.NO_OPEN) return;
  const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
  exec(cmd, () => {});
}

/** 既に Arcana Duel が動いているポートか確認する */
async function isArcanaRunning(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/profile`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return !!(j && j.profile && j.rules);
  } catch { return false; }
}

// ポートが使用中なら: Arcana Duel が起動済みならそれを開く / 別のプログラムなら次のポートを試す
function listenOn(port, attempt) {
  const onError = async (e) => {
    server.off('listening', onListening);
    if (e.code !== 'EADDRINUSE') { console.error('起動に失敗しました:', e.message); process.exit(1); }
    if (await isArcanaRunning(port)) {
      const u = `http://localhost:${port}/`;
      console.log(`Arcana Duel は既に起動しています: ${u}`);
      console.log('（同時に2つ動かす場合は --port 3001 --data ./data2 のように別ポート・別データで起動してください）');
      openBrowser(u);
      setTimeout(() => process.exit(0), 500);
      return;
    }
    if (attempt >= 20) { console.error(`ポート ${PORT}〜${port} がすべて使用中です。--port で空いているポートを指定してください。`); process.exit(1); }
    console.warn(`ポート ${port} は他のプログラムが使用中のため、${port + 1} を試します…`);
    listenOn(port + 1, attempt + 1);
  };
  const onListening = () => {
    server.off('error', onError);
    const u = `http://localhost:${port}/`;
    console.log(`Arcana Duel を起動しました: ${u}`);
    console.log(`データ保存先: ${DATA}`);
    if (store.loadErrors.length) console.warn('読み込めなかったセット:', JSON.stringify(store.loadErrors, null, 1));
    if (LAN) {
      const ips = Object.values(require('os').networkInterfaces()).flat().filter((x) => x && x.family === 'IPv4' && !x.internal).map((x) => x.address);
      for (const ip of ips) console.log(`スマホ・タブレットからは（同じWi-Fiで）: http://${ip}:${port}/`);
    }
    openBrowser(u);
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, LAN ? '0.0.0.0' : '127.0.0.1');
}
wss.on('error', () => {}); // ポート使用中エラーは server 側で処理する
main();
