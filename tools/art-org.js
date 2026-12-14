'use strict';
// ミニエキスパンション「ドラえも○ ― 22世紀の遺産」用の仮イラスト。
// 原作キャラクターや道具の決まったデザインは描かず、各カードの能力を表す独自のモチーフで描き分ける。
const art = require('./art-ad1'); // 第1弾・第2弾の背景と主題を読み込んだ上で追加する
const { sky, ground, stars, line, glowDot, gear } = art.helpers;

function add(target, entries, kind) {
  for (const [k, v] of Object.entries(entries)) {
    if (target[k]) throw new Error(`${kind} "${k}" は既に定義されています（使い回し禁止）`);
    target[k] = v;
  }
}

// ---------------- 背景 ----------------
add(art.SCENES, {
  town: () => sky('s', '#9fd3ff', '#eaf6ff') + '<g fill="#fff" opacity=".85"><ellipse cx="70" cy="40" rx="40" ry="11"/><ellipse cx="230" cy="55" rx="50" ry="12"/></g>'
    + [[10, 120, '#c96a4a'], [70, 135, '#6a8fc9'], [200, 125, '#c9a24a'], [255, 138, '#8a6ac9']].map(([x, y, roof]) => `<rect x="${x}" y="${y}" width="46" height="${190 - y}" fill="#efe6d6"/><path d="M${x - 6} ${y} L${x + 23} ${y - 26} L${x + 52} ${y}Z" fill="${roof}"/><rect x="${x + 16}" y="${y + 18}" width="12" height="12" fill="#7aa7c9"/>`).join('')
    + ground('#8cbf6a', 192),
  room: () => sky('s', '#f3e2c2', '#d9c09a') + '<rect x="190" y="30" width="80" height="70" fill="#a9d8f5" stroke="#8a6a44" stroke-width="6"/><path d="M230 30 v70 M190 65 h80" stroke="#8a6a44" stroke-width="4"/>'
    + '<rect x="0" y="170" width="300" height="50" fill="#b98f5e"/>' + [0, 1, 2, 3, 4, 5].map((i) => `<path d="M${i * 50} 170 v50" stroke="#a37c4e" stroke-width="2"/>`).join(''),
  future: () => sky('s', '#2a3b7a', '#7fb8ff') + stars(14, 5)
    + [[20, 90], [60, 140], [110, 70], [170, 120], [220, 60], [262, 110]].map(([x, h]) => `<rect x="${x}" y="${200 - h}" width="26" height="${h}" fill="#3a4e8f"/><rect x="${x + 6}" y="${206 - h}" width="14" height="4" fill="#9fe7ff"/>`).join('')
    + '<ellipse cx="150" cy="60" rx="110" ry="10" fill="none" stroke="#9fe7ff" stroke-width="2" opacity=".6"/>' + ground('#22305e', 200),
}, 'scene');

// ---------------- 主題 ----------------
add(art.MOTIFS, {
  // 白
  bullseye: (c) => [56, 42, 28, 14].map((r, i) => `<circle cx="150" cy="104" r="${r}" fill="${i % 2 ? '#f4ead1' : '#c0263a'}"/>`).join('')
    + `<path d="M232 30 L156 100" stroke="#6b4a2e" stroke-width="5"/><path d="M232 30 l14 -4 l-4 14z" fill="${c.glow}"/><path d="M156 100 l-6 -2 l4 8z" fill="#ccc"/>`
    + `<path d="M120 196 l30 -40 l30 40" stroke="#6b4a2e" stroke-width="6" fill="none"/>`,
  healingSpring: (c) => `<ellipse cx="150" cy="176" rx="90" ry="20" fill="#7cc6e8" opacity=".9"/><ellipse cx="150" cy="172" rx="70" ry="12" fill="#bfe8f7"/>`
    + [0, 1, 2].map((i) => `<path d="M${120 + i * 30} 160 q-12 -26 0 -46 q12 -20 0 -44" stroke="#fff" stroke-width="5" fill="none" opacity=".75"/>`).join('')
    + `<path d="M150 90 q-26 -26 -8 -40 q8 -6 8 6 q0 -12 8 -6 q18 14 -8 40z" fill="${c.glow}" stroke="#c0263a" stroke-width="3"/>`,
  oldPhoto: (c) => `<rect x="92" y="44" width="116" height="132" rx="6" fill="#8a6a44"/><rect x="102" y="54" width="96" height="104" fill="#e9d9b5"/>`
    + `<circle cx="150" cy="92" r="18" fill="#b89a6a"/><path d="M120 158 q30 -44 60 0z" fill="#b89a6a"/>`
    + glowDot(150, 196, 9, c.glow) + `<path d="M150 186 v-10" stroke="${c.glow}" stroke-width="3"/>`,
  // 青
  clockCloth: (c) => `<path d="M70 70 q40 -30 80 0 q40 30 80 0 v100 q-40 30 -80 0 q-40 -30 -80 0z" fill="#c0263a" stroke="#7a1020" stroke-width="3"/>`
    + `<circle cx="150" cy="120" r="34" fill="#f4ead1" stroke="${c.ink}" stroke-width="4"/><path d="M150 120 v-22 M150 120 l16 8" stroke="${c.ink}" stroke-width="4"/>`
    + [0, 1, 2].map((i) => `<path d="M${84 + i * 10} ${190 - i * 6} a60 60 0 0 1 132 0" stroke="${c.glow}" stroke-width="3" fill="none" opacity="${0.8 - i * 0.2}"/>`).join(''),
  // 黒
  coinChest: (c) => `<path d="M92 120 h116 v64 h-116z" fill="#7a4a24" stroke="${c.ink}" stroke-width="3"/><path d="M92 120 q58 -50 116 0z" fill="#8a5a2e" stroke="${c.ink}" stroke-width="3"/><rect x="142" y="126" width="16" height="22" fill="#d9b45a"/>`
    + [[110, 110], [130, 96], [158, 92], [184, 104], [120, 80], [170, 74]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#e8c24a" stroke="#a37c1a" stroke-width="2"/>`).join('')
    + glowDot(150, 60, 6, '#fff3b0'),
  bigRedButton: (c) => `<rect x="96" y="150" width="108" height="34" rx="6" fill="#3a3a44"/><ellipse cx="150" cy="150" rx="46" ry="14" fill="#2a2a32"/><path d="M110 150 v-22 a40 14 0 0 1 80 0 v22z" fill="#c0263a"/><ellipse cx="150" cy="128" rx="40" ry="14" fill="#e04848"/>`
    + [0, 1, 2].map((i) => `<circle cx="150" cy="128" r="${60 + i * 22}" fill="none" stroke="${c.glow}" stroke-width="2" opacity="${0.6 - i * 0.18}"/>`).join(''),
  devilPassport: (c) => `<rect x="104" y="56" width="92" height="124" rx="6" fill="#3a1020" stroke="#d9b45a" stroke-width="3"/>`
    + `<path d="M150 96 q-22 0 -22 22 q0 20 22 26 q22 -6 22 -26 q0 -22 -22 -22z" fill="#d9b45a"/><path d="M134 98 l-8 -16 l14 10 M166 98 l8 -16 l-14 10" stroke="#d9b45a" stroke-width="4" fill="none"/>`
    + `<rect x="118" y="154" width="64" height="6" fill="#d9b45a"/>` + glowDot(150, 120, 4, c.glow),
  // 赤
  micWaves: (c) => [0, 1, 2, 3].map((i) => `<path d="M${180 + i * 18} ${80 - i * 12} a${40 + i * 22} ${40 + i * 22} 0 0 1 0 ${80 + i * 24}" stroke="${c.glow}" stroke-width="${6 - i}" fill="none" opacity="${0.9 - i * 0.18}"/>`).join('')
    + `<rect x="118" y="80" width="40" height="56" rx="20" fill="#3a3a44"/>` + [90, 102, 114, 126].map((y) => `<path d="M122 ${y} h32" stroke="#777" stroke-width="2"/>`).join('')
    + `<path d="M138 136 v40 q0 14 -18 16" stroke="${c.ink}" stroke-width="6" fill="none"/>`,
  airBlast: (c) => `<rect x="58" y="98" width="100" height="44" rx="10" fill="#5a6070" stroke="${c.ink}" stroke-width="3"/><ellipse cx="158" cy="120" rx="10" ry="24" fill="#3a3e4a"/>`
    + [0, 1, 2].map((i) => `<ellipse cx="${190 + i * 30}" cy="120" rx="${10 + i * 6}" ry="${26 + i * 12}" fill="none" stroke="${c.glow}" stroke-width="${6 - i * 1.5}" opacity="${0.95 - i * 0.25}"/>`).join('')
    + `<path d="M70 142 l-10 40 h20 l10 -40z" fill="${c.ink}"/>`,
  ratPair: (c) => [[110, 150, 1], [190, 130, -1]].map(([x, y, d]) => `<path d="M${x - 34 * d} ${y + 20} q${4 * d} -30 ${34 * d} -32 q${26 * d} 0 ${34 * d} 18 l${12 * d} 4 l${-4 * d} 8 l${-10 * d} 2 q${-6 * d} 10 ${-22 * d} 10z" fill="#5a4a4a"/><circle cx="${x + 18 * d}" cy="${y - 8}" r="6" fill="#7a6a6a"/><circle cx="${x + 30 * d}" cy="${y + 2}" r="2" fill="${c.glow}"/><path d="M${x - 34 * d} ${y + 20} q${-26 * d} 6 ${-30 * d} -16" stroke="#5a4a4a" stroke-width="3" fill="none"/>`).join('')
    + [[70, 60], [230, 50], [150, 40]].map(([x, y]) => `<path d="M${x} ${y} l6 14 l-12 0z" fill="${c.glow}"/>`).join(''),
  // 緑
  babyDino: (c) => `<ellipse cx="96" cy="176" rx="30" ry="12" fill="#e9e2cf"/><path d="M76 176 l6 -10 l8 8 l8 -10 l8 10 l8 -8 l6 10" stroke="#c9c0a8" stroke-width="3" fill="none"/>`
    + `<path d="M140 180 q-6 -40 20 -60 q8 -30 30 -34 q20 0 22 16 q-2 10 -16 10 q-6 20 -6 34 q20 8 20 34 h-12 v-12 h-24 v12z" fill="#5aa05a"/><circle cx="200" cy="96" r="3" fill="${c.ink}"/>`
    + `<path d="M140 166 q-34 4 -42 -14" stroke="#5aa05a" stroke-width="10" fill="none" stroke-linecap="round"/>`,
  growBeam: (c) => `<path d="M60 70 l40 -16 l14 34 l-40 16z" fill="#5a6070" stroke="${c.ink}" stroke-width="3"/><path d="M110 70 L270 40 L270 200 L114 90z" fill="#fff6b0" opacity=".55"/>`
    + `<path d="M200 190 q-6 -50 16 -80 l10 -20 l10 20 q20 30 16 80z" fill="${c.ink}"/><path d="M226 92 l-10 -14 l10 6 l10 -6z" fill="${c.ink}"/>`
    + `<path d="M160 180 l14 -30 M180 184 l10 -18" stroke="${c.glow}" stroke-width="4"/>`,
  sweetPile: (c) => [[150, 160, 30], [110, 176, 24], [192, 178, 24], [130, 132, 20], [174, 134, 20], [152, 108, 18], [86, 190, 16], [214, 192, 16]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="#e9b45a" stroke="#a3701a" stroke-width="2"/><ellipse cx="${x}" cy="${y - r * 0.2}" rx="${r * 0.7}" ry="${r * 0.35}" fill="#f4e0b5"/>`).join('')
    + [0, 1, 2].map((i) => `<path d="M${120 + i * 30} 86 l8 -14 l8 14 M${124 + i * 30} 80 h8" stroke="${c.glow}" stroke-width="3" fill="none"/>`).join(''),
  // 多色
  gearWard: (c) => `<path d="M150 46 l64 22 v50 q0 50 -64 76 q-64 -26 -64 -76 v-50z" fill="none" stroke="${c.glow}" stroke-width="5" opacity=".8"/>`
    + gear(150, 120, 30, '#c9cfd8', '#7a808a') + gear(196, 160, 16, '#c9cfd8', '#7a808a') + gear(108, 162, 14, '#c9cfd8', '#7a808a')
    + glowDot(150, 120, 8, '#fff'),
  // 無色
  rotorCap: (c) => `<ellipse cx="150" cy="70" rx="96" ry="10" fill="${c.glow}" opacity=".35"/><path d="M60 70 q90 -18 180 0 q-90 14 -180 0z" fill="#c9cfd8" stroke="${c.ink}" stroke-width="2"/>`
    + `<rect x="144" y="70" width="12" height="40" fill="#8a909a"/><path d="M110 150 q0 -40 40 -40 q40 0 40 40z" fill="#d9b45a" stroke="${c.ink}" stroke-width="3"/>`
    + [0, 1, 2].map((i) => `<path d="M${90 + i * 60} 190 q6 -14 12 0" stroke="#fff" stroke-width="3" fill="none" opacity=".7"/>`).join(''),
  doorPortal: (c) => `<rect x="104" y="40" width="92" height="150" fill="#6a4a2e" stroke="${c.ink}" stroke-width="4"/><rect x="112" y="48" width="76" height="142" fill="#9fd3ff"/>`
    + `<path d="M112 150 Q150 120 188 150 V190 H112Z" fill="#6aa05a"/><circle cx="168" cy="76" r="10" fill="#fff6c0"/><path d="M118 110 h30" stroke="#fff" stroke-width="4" opacity=".7"/>`
    + `<path d="M188 48 l40 -10 v160 l-40 -8z" fill="#8a6a44" stroke="${c.ink}" stroke-width="3"/><circle cx="222" cy="120" r="4" fill="#d9b45a"/>`,
  timeVortex: (c) => [70, 54, 38, 22].map((r, i) => `<circle cx="150" cy="96" r="${r}" fill="none" stroke="${i % 2 ? '#9fe7ff' : c.glow}" stroke-width="${7 - i}" stroke-dasharray="${10 + i * 4} 6"/>`).join('')
    + `<path d="M150 96 v-26 M150 96 l18 12" stroke="#fff" stroke-width="4"/>` + `<path d="M80 188 h140 l-16 -22 h-108z" fill="#5a6070" stroke="${c.ink}" stroke-width="3"/>` + glowDot(150, 176, 6, '#9fe7ff'),
}, 'motif');

// ---------------- 土地 ----------------
add(art.LANDMARKS, {
  vacantLot: (c) => `<path d="M0 196 h300" stroke="#6a8a4a" stroke-width="2"/>` + [20, 50, 80, 220, 250, 280].map((x) => `<path d="M${x} 196 v-34" stroke="#8a6a44" stroke-width="4"/>`).join('') + '<path d="M16 172 h76 M216 172 h76" stroke="#8a6a44" stroke-width="3"/>'
    + `<circle cx="150" cy="182" r="10" fill="#fff" stroke="#333" stroke-width="2"/><path d="M144 176 l12 12 M156 176 l-12 12" stroke="#c0263a" stroke-width="2"/>` + `<path d="M120 196 q30 -12 60 0" fill="#9cc96a"/>`,
  studyRoom: (c) => `<rect x="40" y="120" width="110" height="10" fill="#8a5a2e"/><rect x="50" y="130" width="10" height="60" fill="#8a5a2e"/><rect x="130" y="130" width="10" height="60" fill="#8a5a2e"/>`
    + `<rect x="70" y="96" width="40" height="24" fill="#f4ead1"/><path d="M76 104 h28 M76 112 h20" stroke="#a89a7a" stroke-width="2"/><rect x="118" y="90" width="10" height="30" fill="#c0263a"/>`
    + `<rect x="170" y="140" width="110" height="40" rx="6" fill="#6a8fc9"/><rect x="170" y="130" width="30" height="16" rx="4" fill="#efe6d6"/>`,
  skyCity: (c) => [[60, 120], [150, 160], [240, 110]].map(([x, h]) => `<path d="M${x - 16} 200 V${200 - h} q16 -20 32 0 V200z" fill="#c9d8ff" opacity=".9"/><path d="M${x} ${180 - h} v-22" stroke="#9fe7ff" stroke-width="3"/>`).join('')
    + glowDot(150, 26, 6, '#9fe7ff') + '<path d="M40 150 q110 -40 220 0" stroke="#9fe7ff" stroke-width="3" fill="none" opacity=".7"/>',
}, 'landmark');

module.exports = art;
