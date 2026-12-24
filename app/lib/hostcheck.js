'use strict';
// 同一オリジン確認（他のWebサイトからの書き換え・DNSリバインディング対策）
const os = require('os');

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

/** "host:port" / "[v6]:port" からホスト名部分（小文字・角かっこなし）を取り出す。不正なら null */
function hostName(host) {
  if (typeof host !== 'string' || !host || host.length > 300) return null;
  const m = host.match(/^\[([0-9a-f:.]+)\](?::\d{1,5})?$/i) || host.match(/^([^:\s[\]/@]+)(?::\d{1,5})?$/);
  return m ? m[1].toLowerCase() : null;
}

/** このマシン自身のIPアドレス（呼び出し時点のもの。Wi-Fiの切り替えなどにも追従する） */
function ownAddresses() {
  const out = new Set();
  for (const list of Object.values(os.networkInterfaces())) {
    for (const x of list || []) if (x && x.address) out.add(x.address.toLowerCase().replace(/%.*$/, ''));
  }
  return out;
}

/**
 * Host ヘッダーがこのアプリを指しているか。
 * 通常: localhost / 127.0.0.1 / [::1] のみ。
 * LAN モード: それに加えて、このマシンのネットワーク・インターフェースのIPアドレスのみ
 * （任意のドメイン名は DNS リバインディングに使われるため拒否する）。
 */
function hostOk(req, { lan = false, addrs = ownAddresses } = {}) {
  const host = req.headers.host;
  if (!host) return true; // Host のない HTTP/1.0 などブラウザ以外のツール
  if (LOCAL_HOST_RE.test(host)) return true;
  if (!lan) return false;
  const name = hostName(host);
  if (!name) return false;
  const own = typeof addrs === 'function' ? addrs() : addrs;
  return own.has(name);
}

/** Origin ヘッダーが無い（ブラウザ以外のツール）か、自分自身と同じオリジンなら許可 */
function originOk(req, { lan = false } = {}) {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (u.protocol !== 'http:') return false;
  const host = req.headers.host || '';
  // 同一オリジン（Origin の host:port と Host ヘッダーが完全に一致）。LAN モードでの IP アドレス指定もここで許可
  if (u.host.toLowerCase() === host.toLowerCase()) return lan || LOCAL_HOST_RE.test(host);
  if (!LOCAL_HOST_RE.test(u.host)) return false;
  const port = (h) => (h.match(/:(\d+)$/) || [])[1] || '80';
  // localhost と 127.0.0.1 の違いだけなら（ポートが同じなら）許可
  return port(u.host) === port(host) && LOCAL_HOST_RE.test(host);
}

module.exports = { hostOk, originOk, hostName, ownAddresses, LOCAL_HOST_RE };
