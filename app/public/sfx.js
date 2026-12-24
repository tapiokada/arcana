'use strict';
/* 効果音: 外部の音声ファイルは使わず、Web Audio API でその場で合成する。
 * 設定（ON/OFF・音量）はこの端末のブラウザに保存する。 */
const SFX = (() => {
  let ctx = null;
  let master = null;
  const KEY = 'arcana.sfx';
  let conf = { on: true, vol: 0.5 };
  try { Object.assign(conf, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* 保存できない環境では既定値 */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(conf)); } catch (e) { /* 無視 */ } };

  function ensure() {
    if (!conf.on) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    master.gain.value = conf.vol * 0.6;
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // ブラウザはユーザー操作の後でないと音を出せないので、最初の操作で準備する
  const unlock = () => { if (conf.on) ensure(); };
  addEventListener('pointerdown', unlock, { once: true, capture: true });
  addEventListener('keydown', unlock, { once: true, capture: true });

  // 基本の音: 周波数 f から f2 へ変化する音を dur 秒鳴らす
  function tone(f, dur, { type = 'sine', f2 = f, vol = 0.5, at = 0, attack = 0.005 } = {}) {
    const c = ensure(); if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2 !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  // ノイズ（紙のこすれ・衝撃）
  function noise(dur, { at = 0, vol = 0.3, freq = 1200, q = 0.8, type = 'bandpass' } = {}) {
    const c = ensure(); if (!c) return;
    const t = c.currentTime + at;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = buf;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; fl.Q.value = q;
    const g = c.createGain(); g.gain.value = vol;
    s.connect(fl).connect(g).connect(master);
    s.start(t);
  }

  const sounds = {
    click: () => tone(900, 0.05, { type: 'triangle', vol: 0.15 }),
    draw: () => noise(0.12, { freq: 2600, vol: 0.25, q: 0.6 }),
    land: () => { tone(110, 0.18, { type: 'sine', f2: 70, vol: 0.5 }); noise(0.08, { freq: 400, vol: 0.2 }); },
    cast: () => { tone(523, 0.25, { type: 'triangle', vol: 0.25 }); tone(784, 0.35, { type: 'triangle', vol: 0.2, at: 0.06 }); tone(1046, 0.4, { type: 'sine', vol: 0.12, at: 0.12 }); },
    enter: () => { tone(196, 0.22, { type: 'sawtooth', f2: 262, vol: 0.12 }); tone(392, 0.25, { type: 'triangle', vol: 0.18, at: 0.05 }); },
    attack: () => { noise(0.35, { freq: 900, vol: 0.35, q: 1.5, type: 'bandpass' }); tone(220, 0.3, { type: 'sawtooth', f2: 110, vol: 0.08 }); },
    damage: () => { tone(160, 0.2, { type: 'square', f2: 60, vol: 0.18 }); noise(0.1, { freq: 300, vol: 0.35, type: 'lowpass' }); },
    gain: () => { tone(660, 0.18, { type: 'sine', vol: 0.18 }); tone(880, 0.25, { type: 'sine', vol: 0.15, at: 0.08 }); },
    die: () => { tone(300, 0.45, { type: 'triangle', f2: 90, vol: 0.2 }); noise(0.3, { freq: 500, vol: 0.12, type: 'lowpass', at: 0.05 }); },
    turn: () => { tone(587, 0.5, { type: 'sine', vol: 0.18 }); tone(880, 0.6, { type: 'sine', vol: 0.1, at: 0.01 }); },
    counter: () => { tone(700, 0.3, { type: 'square', f2: 200, vol: 0.1 }); },
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i === 3 ? 0.9 : 0.25, { type: 'triangle', vol: 0.25, at: i * 0.14 })),
    lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, i === 3 ? 0.9 : 0.3, { type: 'sine', vol: 0.22, at: i * 0.2 })),
    error: () => tone(140, 0.18, { type: 'square', vol: 0.12 }),
    coin: () => { tone(988, 0.08, { type: 'square', vol: 0.1 }); tone(1319, 0.3, { type: 'square', vol: 0.1, at: 0.08 }); },
  };

  let lastAt = {};
  function play(name) {
    if (!conf.on || !sounds[name]) return;
    const now = performance.now();
    if (now - (lastAt[name] || 0) < 60) return; // 同じ音の連打を防ぐ
    lastAt[name] = now;
    try { sounds[name](); } catch (e) { /* 音が出せなくてもゲームは続ける */ }
  }

  // 盤面の変化から鳴らす音を決める（1回の更新で多くても3つまで、少しずつずらして鳴らす）
  function fromViews(a, b) {
    if (!a || !b || a === b) return;
    const out = [];
    const me = b.you;
    if (b.turn !== a.turn && b.active === me) out.push('turn');
    const ids = (v) => new Set(v.battlefield.map((c) => c.id));
    const ia = ids(a);
    const ib = ids(b);
    const entered = b.battlefield.filter((c) => !ia.has(c.id));
    if (entered.some((c) => (c.types || []).includes('Land'))) out.push('land');
    if (entered.some((c) => !(c.types || []).includes('Land'))) out.push('enter');
    if (b.stack.length > a.stack.length) out.push('cast');
    const gy = (v) => v.players.reduce((n, p) => n + p.graveyard.length, 0);
    const left = a.battlefield.filter((c) => !ib.has(c.id) && (c.types || []).includes('Creature'));
    if (left.length && gy(b) > gy(a)) out.push('die');
    const atk = (v) => (v.combat ? v.combat.attackers.length : 0);
    if (atk(b) > 0 && atk(a) === 0) out.push('attack');
    for (let p = 0; p < 2; p++) {
      if (b.players[p].life < a.players[p].life) { out.push('damage'); break; }
    }
    if (b.players.some((p, i) => p.life > a.players[i].life)) out.push('gain');
    if (b.players[me].handCount > a.players[me].handCount && b.turn === a.turn && b.step === 'draw') out.push('draw');
    out.slice(0, 3).forEach((n, i) => setTimeout(() => play(n), i * 110));
  }

  return {
    play, fromViews,
    get on() { return conf.on; }, set on(v) { conf.on = !!v; save(); if (v) ensure(); },
    get vol() { return conf.vol; }, set vol(v) { conf.vol = Math.max(0, Math.min(1, +v)); save(); if (master) master.gain.value = conf.vol * 0.6; },
  };
})();
