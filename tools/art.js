'use strict';
// カード用の仮イラスト（SVG）を生成するライブラリ。
// 背景（scene）× 主題（motif）の組み合わせで、カードごとに描き分ける。
// 画像は 300×220（imageType: "art"）。あとで自作の絵に差し替える前提の仮画像。

const ACCENT = { W: '#f8e7a2', U: '#7cc6ff', B: '#c49bff', R: '#ff8a4c', G: '#8fe07c', C: '#dfe5ea' };

// ---------------- 背景 ----------------
const sky = (id, a, b) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="220" fill="url(#${id})"/>`;
const ground = (col, y = 188) => `<path d="M0 ${y} Q75 ${y - 8} 150 ${y} T300 ${y} V220 H0Z" fill="${col}"/>`;
const column = (x, h, col, broken) => `<rect x="${x}" y="${190 - h}" width="18" height="${h}" fill="${col}"/>${broken ? `<path d="M${x} ${190 - h} l6 -8 l5 6 l7 -4 v6 h-18z" fill="${col}"/>` : `<rect x="${x - 4}" y="${186 - h}" width="26" height="6" fill="${col}"/>`}`;
const stars = (n, seed) => { let s = ''; for (let i = 0; i < n; i++) { const x = (seed * 37 + i * 61) % 300; const y = (seed * 13 + i * 29) % 110; s += `<circle cx="${x}" cy="${y}" r="${(i % 3) * 0.5 + 0.6}" fill="#fff" opacity=".8"/>`; } return s; };

const SCENES = {
  ruins: () => sky('s', '#f3c99a', '#8a6f8f') + column(18, 90, '#5d4b5e', true) + column(52, 60, '#6b5869', false) + column(244, 110, '#5d4b5e', false) + column(268, 50, '#6b5869', true) + ground('#4a3c48'),
  temple: () => sky('s', '#fff3d6', '#c9b48a') + '<path d="M40 70 L150 30 L260 70Z" fill="#b8a27a" opacity=".6"/>' + [50, 90, 192, 232].map((x) => `<rect x="${x}" y="72" width="16" height="110" fill="#a88f66" opacity=".7"/>`).join('') + '<rect x="20" y="182" width="260" height="10" fill="#8d7652"/><rect x="0" y="192" width="300" height="28" fill="#76603f"/>',
  sky: () => sky('s', '#9fd3ff', '#fff0cf') + '<g fill="#fff" opacity=".85"><ellipse cx="60" cy="60" rx="45" ry="14"/><ellipse cx="85" cy="52" rx="28" ry="14"/><ellipse cx="240" cy="150" rx="55" ry="16"/><ellipse cx="215" cy="140" rx="28" ry="14"/><ellipse cx="40" cy="190" rx="60" ry="18"/></g>',
  dawn: () => sky('s', '#ffb68a', '#ffe9b8') + '<circle cx="150" cy="200" r="70" fill="#fff4c4" opacity=".9"/><g fill="#fff" opacity=".6"><ellipse cx="50" cy="70" rx="50" ry="10"/><ellipse cx="250" cy="50" rx="45" ry="9"/></g>',
  night: () => sky('s', '#0e1430', '#3b2d5c') + stars(40, 3) + '<circle cx="245" cy="45" r="20" fill="#f3efd2"/><circle cx="253" cy="40" r="18" fill="#141a3a"/>' + ground('#1a1530'),
  library: () => sky('s', '#5a3a26', '#2c1d14') + [20, 70, 120].map((y) => `<rect x="0" y="${y}" width="300" height="6" fill="#7a5236"/>`).join('') + (() => { let s = ''; for (let r = 0; r < 3; r++) for (let i = 0; i < 26; i++) { const h = 30 + ((i * 7 + r * 5) % 14); s += `<rect x="${i * 12 + 2}" y="${20 + r * 50 - h}" width="9" height="${h}" fill="${['#8b2e2e', '#2e5b8b', '#3e7a45', '#9a7b2e', '#5b3e7a'][(i + r) % 5]}" opacity=".75"/>`; } return s; })() + '<rect x="0" y="180" width="300" height="40" fill="#3b2618"/>',
  sea: () => sky('s', '#5fa8d8', '#bfe6f7') + '<rect y="130" width="300" height="90" fill="#2a6d9c"/>' + [140, 160, 182, 204].map((y, i) => `<path d="M0 ${y} q25 -10 50 0 t50 0 t50 0 t50 0 t50 0 t50 0" stroke="#bfe6f7" stroke-width="3" fill="none" opacity="${0.8 - i * 0.15}"/>`).join(''),
  desert: () => sky('s', '#ffd58a', '#f29e5c') + '<circle cx="230" cy="60" r="28" fill="#fff1c4"/><path d="M0 170 Q80 130 160 165 T300 150 V220 H0Z" fill="#d9944a"/><path d="M0 195 Q100 165 200 190 T300 185 V220 H0Z" fill="#b8733a"/>',
  cave: () => sky('s', '#2b2b33', '#121217') + '<path d="M60 220 Q60 60 150 60 Q240 60 240 220Z" fill="#46465a" opacity=".7"/>' + [30, 80, 200, 260].map((x, i) => `<path d="M${x} 0 l8 ${30 + i * 8} l8 -${30 + i * 8}z" fill="#3a3a48"/>`).join('') + ground('#1d1d24', 196),
  crypt: () => sky('s', '#4a4560', '#22202e') + '<circle cx="60" cy="50" r="22" fill="#d9d4f0" opacity=".85"/>' + [[30, 30], [230, 36], [270, 26]].map(([x, h]) => `<path d="M${x} 192 v-${h} a12 12 0 0 1 24 0 v${h}z" fill="#3a364a"/>`).join('') + ground('#2a2738'),
  swamp: () => sky('s', '#6d7a5a', '#2f3a2a') + '<ellipse cx="150" cy="200" rx="170" ry="30" fill="#3d4a30"/>' + [20, 40, 255, 280].map((x) => `<path d="M${x} 205 q-4 -40 2 -60 M${x + 6} 205 q4 -35 -2 -50" stroke="#5a6b3d" stroke-width="3" fill="none"/>`).join('') + '<g fill="#b9c79a" opacity=".25"><ellipse cx="90" cy="150" rx="90" ry="14"/><ellipse cx="220" cy="120" rx="80" ry="12"/></g>',
  volcano: () => sky('s', '#4a1e1e', '#d0552c') + '<path d="M40 200 L120 70 L180 70 L260 200Z" fill="#3a2020"/><path d="M128 72 L150 110 L172 72Z" fill="#ff7a2e"/><path d="M150 110 q-10 40 -30 90 h12 q14 -40 22 -88z" fill="#ff9a3e" opacity=".8"/>' + ground('#2a1414', 198),
  forest: () => sky('s', '#cfe8b8', '#5f8f52') + [[20, 120], [60, 95], [235, 110], [275, 90]].map(([x, h]) => `<rect x="${x - 4}" y="${200 - h * 0.4}" width="8" height="${h * 0.4}" fill="#4b3826"/><path d="M${x} ${200 - h} l-26 ${h * 0.65} h52z" fill="#2f6b38"/>`).join('') + ground('#3b5e2f'),
};

// ---------------- 主題（モチーフ） ----------------
// c = { ink: 主題の影色, glow: カード色のアクセント, light: 明るい差し色 }
const head = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.ink}"/>`;
const robe = (x, y, w, h, c) => `<path d="M${x - w / 3} ${y} L${x + w / 3} ${y} L${x + w / 2} ${y + h} L${x - w / 2} ${y + h}Z" fill="${c.ink}"/>`;
const line = (x1, y1, x2, y2, col, w = 4) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;
const glowDot = (x, y, r, col) => `<circle cx="${x}" cy="${y}" r="${r * 2}" fill="${col}" opacity=".25"/><circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`;
const wingPath = (x, y, s, dir, col) => `<path d="M${x} ${y} q${dir * 30 * s} -${40 * s} ${dir * 75 * s} -${30 * s} q-${dir * 15 * s} ${12 * s} -${dir * 10 * s} ${22 * s} q-${dir * 14 * s} ${2 * s} -${dir * 12 * s} ${18 * s} q-${dir * 18 * s} 0 -${dir * 20 * s} ${14 * s} q-${dir * 18 * s} 0 -${dir * 33 * s} -${24 * s}z" fill="${col}"/>`;

const MOTIFS = {
  // ---- 白 ----
  spearman: (c) => head(140, 92, 11, c) + robe(140, 104, 40, 82, c) + `<path d="M118 120 h26 v34 q-13 10 -26 0z" fill="${c.glow}" stroke="${c.ink}" stroke-width="3"/>` + line(170, 190, 170, 52, c.ink, 4) + `<path d="M170 40 l-7 16 h14z" fill="${c.light}"/>`,
  priestess: (c) => `<circle cx="150" cy="80" r="22" fill="none" stroke="${c.glow}" stroke-width="4"/>` + head(150, 86, 12, c) + robe(150, 98, 54, 92, c) + line(150, 125, 128, 112, c.ink, 6) + line(150, 125, 172, 112, c.ink, 6) + glowDot(150, 108, 5, c.light),
  griffin: (c) => `<g stroke="${c.ink}" stroke-width="2.5">` + wingPath(150, 110, 1.1, -1, '#c8923a') + wingPath(150, 110, 1.1, 1, '#c8923a') + '</g>' + `<ellipse cx="150" cy="140" rx="42" ry="22" fill="${c.ink}"/><circle cx="188" cy="118" r="13" fill="${c.ink}"/><path d="M198 116 l14 4 l-13 5z" fill="${c.light}"/>` + line(122, 156, 116, 186, c.ink, 7) + line(176, 156, 182, 186, c.ink, 7) + `<path d="M108 140 q-22 -6 -24 18" stroke="${c.ink}" stroke-width="5" fill="none"/>`,
  keeper: (c) => head(150, 88, 12, c) + robe(150, 100, 48, 88, c) + line(150, 120, 176, 108, c.ink, 6) + glowDot(184, 102, 10, c.glow) + `<rect x="114" y="160" width="20" height="16" fill="${c.light}" stroke="${c.ink}" stroke-width="2"/>`,
  sealCircle: (c) => `<circle cx="150" cy="112" r="62" fill="none" stroke="${c.glow}" stroke-width="4"/><circle cx="150" cy="112" r="44" fill="none" stroke="${c.light}" stroke-width="2" stroke-dasharray="6 5"/><path d="M150 54 L201 141 H99Z M150 170 L99 83 H201Z" fill="none" stroke="${c.glow}" stroke-width="3"/>` + glowDot(150, 112, 10, '#fff'),
  knight: (c) => `<path d="M134 78 h32 v22 q-16 12 -32 0z" fill="${c.ink}"/><rect x="138" y="86" width="24" height="4" fill="${c.glow}"/>` + robe(150, 104, 52, 84, c) + line(170, 116, 196, 50, c.light, 6) + line(186, 84, 204, 92, c.ink, 5) + `<path d="M196 50 l-3 -14 l8 10z" fill="${c.light}"/>`,
  banner: (c) => line(110, 196, 110, 36, c.ink, 6) + `<path d="M112 44 h96 l-18 30 l18 30 h-96z" fill="${c.glow}" stroke="${c.ink}" stroke-width="3"/><path d="M150 58 l8 16 l-8 16 l-8 -16z" fill="${c.ink}"/>` + glowDot(110, 32, 6, c.light),
  wings: (c) => `<g stroke="#8a6a1e" stroke-width="3">` + wingPath(150, 118, 1.35, -1, '#f2cf62') + wingPath(150, 118, 1.35, 1, '#f2cf62') + '</g>' + glowDot(150, 118, 14, c.light) + `<path d="M150 104 v28 M136 118 h28" stroke="#fff" stroke-width="3"/>`,
  commander: (c) => `<path d="M118 108 q32 -12 64 0 l14 82 h-92z" fill="${c.glow}" opacity=".85"/>` + head(150, 84, 13, c) + `<path d="M138 70 l4 -12 l8 8 l8 -8 l4 12z" fill="${c.light}"/>` + robe(150, 98, 44, 92, c) + line(166, 120, 166, 196, c.light, 5) + line(158, 126, 174, 126, c.ink, 4),
  angel: (c) => wingPath(150, 110, 1.5, -1, '#fff') + wingPath(150, 110, 1.5, 1, '#fff') + `<ellipse cx="150" cy="70" rx="16" ry="5" fill="none" stroke="${c.glow}" stroke-width="3"/>` + head(150, 86, 11, c) + robe(150, 98, 40, 90, c) + line(150, 118, 196, 152, c.light, 4),
  // ---- 青 ----
  scribe: (c) => `<rect x="96" y="150" width="108" height="10" fill="${c.ink}"/>` + head(150, 98, 12, c) + robe(150, 110, 46, 40, c) + `<path d="M170 132 l30 -40" stroke="${c.light}" stroke-width="3"/><path d="M200 92 q10 -14 4 -24 q-10 8 -10 22z" fill="${c.light}"/><rect x="108" y="138" width="40" height="12" fill="#f4ead1"/>`,
  scroll: (c) => `<rect x="80" y="70" width="140" height="90" fill="#f4ead1"/><rect x="70" y="62" width="16" height="106" rx="8" fill="${c.ink}"/><rect x="214" y="62" width="16" height="106" rx="8" fill="${c.ink}"/>` + [88, 104, 120, 136].map((y, i) => `<path d="M98 ${y} h${80 - i * 12}" stroke="${c.glow}" stroke-width="5" stroke-dasharray="8 4"/>`).join('') + glowDot(196, 140, 6, c.glow),
  owl: (c) => `<path d="M112 186 q-6 -70 38 -100 q44 30 38 100z" fill="${c.ink}"/><path d="M118 92 l-6 -20 l20 12 M182 92 l6 -20 l-20 12" fill="${c.ink}" stroke="${c.ink}" stroke-width="4"/>` + glowDot(134, 114, 9, c.glow) + glowDot(166, 114, 9, c.glow) + `<path d="M144 128 l6 10 l6 -10z" fill="${c.light}"/>` + wingPath(112, 150, 0.6, -1, c.ink) + wingPath(188, 150, 0.6, 1, c.ink),
  vortex: (c) => [70, 54, 38, 22].map((r, i) => `<path d="M${150 + r} 118 a${r} ${r * 0.7} 0 1 1 -${r * 0.4} -${r * 0.6}" stroke="${i % 2 ? c.light : c.glow}" stroke-width="${8 - i}" fill="none"/>`).join('') + glowDot(150, 118, 6, '#fff'),
  rune: (c) => `<path d="M150 50 L206 82 V146 L150 178 L94 146 V82Z" fill="${c.ink}" stroke="${c.glow}" stroke-width="4"/>` + line(120, 88, 180, 140, c.light, 6) + line(180, 88, 120, 140, c.light, 6) + `<circle cx="150" cy="114" r="20" fill="none" stroke="${c.glow}" stroke-width="3"/>`,
  gearMage: (c) => gear(196, 92, 24, c.glow, c.ink) + head(132, 92, 12, c) + robe(132, 104, 46, 86, c) + line(132, 124, 176, 100, c.ink, 6) + `<path d="M120 80 l12 -26 l12 26z" fill="${c.ink}"/>`,
  hourglass: (c) => `<rect x="104" y="44" width="92" height="10" fill="${c.ink}"/><rect x="104" y="176" width="92" height="10" fill="${c.ink}"/><path d="M114 54 h72 q0 44 -32 60 q32 16 32 62 h-72 q0 -46 32 -62 q-32 -16 -32 -60z" fill="#fff" opacity=".35" stroke="${c.ink}" stroke-width="4"/><path d="M126 70 h48 q-6 26 -24 40 q-18 -14 -24 -40z M150 120 v40 M124 174 q26 -30 52 0z" fill="${c.glow}" stroke="${c.glow}" stroke-width="3"/>`,
  fountain: (c) => `<path d="M90 160 h120 l-12 30 h-96z" fill="${c.ink}"/><rect x="142" y="110" width="16" height="52" fill="${c.ink}"/><path d="M118 112 h64 l-8 10 h-48z" fill="${c.ink}"/>` + `<path d="M150 106 q-30 -50 -48 50 M150 106 q30 -50 48 50 M150 106 v-46" stroke="${c.glow}" stroke-width="4" fill="none"/>` + glowDot(150, 56, 7, c.light),
  spirit: (c) => `<path d="M150 60 q34 0 34 40 q0 40 18 90 q-20 -14 -26 -2 q-10 -14 -26 0 q-14 -14 -26 0 q-6 -12 -26 2 q18 -50 18 -90 q0 -40 34 -40z" fill="${c.glow}" opacity=".75"/>` + `<circle cx="138" cy="96" r="6" fill="${c.ink}"/><circle cx="162" cy="96" r="6" fill="${c.ink}"/>` + `<path d="M140 116 q10 8 20 0" stroke="${c.ink}" stroke-width="3" fill="none"/>`,
  colossusEye: (c) => `<path d="M90 190 V96 q0 -56 60 -56 q60 0 60 56 V190z" fill="${c.ink}"/><path d="M104 112 q46 -36 92 0 q-46 36 -92 0z" fill="#fff"/>` + glowDot(150, 112, 14, c.glow) + `<circle cx="150" cy="112" r="6" fill="${c.ink}"/>` + [60, 82].map((y) => `<path d="M100 ${y + 90} h100" stroke="${c.glow}" stroke-width="3" opacity=".7"/>`).join(''),
  // ---- 黒 ----
  zombie: (c) => head(136, 96, 12, c) + `<path d="M122 108 q30 -6 40 20 l-8 64 h-40 z" fill="${c.ink}"/>` + line(150, 118, 196, 120, c.ink, 7) + line(146, 132, 194, 136, c.ink, 7) + `<circle cx="132" cy="94" r="3" fill="${c.glow}"/>` + `<path d="M196 120 l8 -4 M196 120 l9 1 M194 136 l8 -3 M194 136 l9 2" stroke="${c.ink}" stroke-width="3"/>`,
  hand: (c) => `<path d="M118 200 q-4 -40 8 -60 l-14 -48 q-2 -10 8 -10 q8 0 10 10 l10 36 l2 -60 q2 -10 10 -10 q8 0 8 10 l2 58 l10 -54 q2 -10 10 -8 q8 2 6 12 l-8 58 l14 -36 q4 -8 12 -4 q6 4 2 14 l-20 70 q-4 16 -6 22z" fill="${c.ink}"/>` + [[118, 82], [140, 22], [170, 28], [196, 54]].map(([x, y]) => `<path d="M${x} ${y} l-4 -12 l8 4z" fill="${c.glow}"/>`).join(''),
  bat: (c) => `<path d="M150 112 q-30 -40 -100 -30 q20 10 14 24 q14 -4 20 8 q14 -6 22 8 q18 -6 30 2z M150 112 q30 -40 100 -30 q-20 10 -14 24 q-14 -4 -20 8 q-14 -6 -22 8 q-18 -6 -30 2z" fill="${c.ink}"/><ellipse cx="150" cy="118" rx="14" ry="20" fill="${c.ink}"/><path d="M140 100 l-2 -14 l8 8z M160 100 l2 -14 l-8 8z" fill="${c.ink}"/>` + `<circle cx="145" cy="110" r="3" fill="${c.glow}"/><circle cx="155" cy="110" r="3" fill="${c.glow}"/>`,
  scythe: (c) => line(110, 196, 180, 50, c.ink, 7) + `<path d="M180 50 q-80 -20 -120 40 q50 -30 112 -22z" fill="${c.light}" stroke="${c.ink}" stroke-width="3"/>` + glowDot(140, 128, 8, c.glow),
  digger: (c) => `<circle cx="140" cy="92" r="13" fill="#e8e2d4"/><circle cx="135" cy="90" r="3" fill="#222"/><circle cx="145" cy="90" r="3" fill="#222"/>` + [108, 118, 128, 138].map((y) => `<path d="M126 ${y} h28" stroke="#e8e2d4" stroke-width="4"/>`).join('') + line(140, 104, 140, 150, '#e8e2d4', 4) + line(140, 150, 126, 190, '#e8e2d4', 4) + line(140, 150, 154, 190, '#e8e2d4', 4) + line(154, 112, 196, 168, c.ink, 6) + `<path d="M188 162 l20 14 l-8 16 l-20 -14z" fill="${c.glow}"/>`,
  necromancer: (c) => `<path d="M130 76 q20 -20 40 0 l20 114 h-80z" fill="${c.ink}"/>` + `<circle cx="144" cy="90" r="3" fill="${c.glow}"/><circle cx="156" cy="90" r="3" fill="${c.glow}"/>` + line(196, 196, 196, 64, c.ink, 5) + `<circle cx="196" cy="56" r="11" fill="#e8e2d4"/><circle cx="192" cy="55" r="2.5" fill="#222"/><circle cx="200" cy="55" r="2.5" fill="#222"/>` + glowDot(196, 56, 3, c.glow),
  skullCloud: (c) => `<g fill="${c.glow}" opacity=".55"><ellipse cx="150" cy="120" rx="100" ry="40"/><ellipse cx="110" cy="96" rx="44" ry="30"/><ellipse cx="190" cy="100" rx="40" ry="26"/></g><path d="M150 76 q32 0 32 30 q0 18 -12 24 v14 h-40 v-14 q-12 -6 -12 -24 q0 -30 32 -30z" fill="#e8e2d4"/><circle cx="138" cy="106" r="7" fill="${c.ink}"/><circle cx="162" cy="106" r="7" fill="${c.ink}"/><path d="M146 122 l4 -8 l4 8z" fill="${c.ink}"/>`,
  tome: (c) => `<path d="M96 70 h104 q8 0 8 8 v100 h-104 q-8 0 -8 -8z" fill="${c.ink}"/><rect x="104" y="76" width="100" height="94" fill="#3b2a44"/><path d="M196 110 h20 v20 h-20" fill="none" stroke="${c.light}" stroke-width="5"/>` + `<path d="M150 96 q14 22 0 34 q-14 -12 0 -34z" fill="#c0263a"/>` + `<circle cx="150" cy="146" r="10" fill="none" stroke="${c.glow}" stroke-width="3"/>`,
  vampireQueen: (c) => `<path d="M150 84 q-60 30 -64 106 h128 q-4 -76 -64 -106z" fill="#6b1028"/><path d="M118 100 q32 -24 64 0 l-8 -26 l-24 14 l-24 -14z" fill="#3a0a18"/>` + head(150, 92, 12, c) + `<path d="M138 78 l4 -12 l8 8 l8 -8 l4 12z" fill="${c.glow}"/>` + robe(150, 104, 36, 86, c) + `<circle cx="146" cy="92" r="2" fill="#ff3355"/><circle cx="154" cy="92" r="2" fill="#ff3355"/>`,
  lichKing: (c) => `<path d="M104 70 q-14 -30 -30 -34 q10 24 20 46z M196 70 q14 -30 30 -34 q-10 24 -20 46z" fill="${c.ink}"/><path d="M150 60 q46 0 46 46 q0 26 -18 36 v22 h-56 v-22 q-18 -10 -18 -36 q0 -46 46 -46z" fill="#e8e2d4"/><path d="M118 58 l8 -24 l12 16 l12 -22 l12 22 l12 -16 l8 24z" fill="${c.glow}"/>` + glowDot(132, 104, 8, c.glow) + glowDot(168, 104, 8, c.glow) + `<path d="M144 128 l6 -10 l6 10z" fill="${c.ink}"/><path d="M130 150 h40" stroke="${c.ink}" stroke-width="3" stroke-dasharray="4 3"/>`,
  // ---- 赤 ----
  goblin: (c) => `<path d="M118 96 l-26 -14 l20 22z M162 96 l26 -14 l-20 22z" fill="${c.ink}"/>` + head(140, 100, 16, c) + `<circle cx="134" cy="98" r="3" fill="${c.glow}"/><circle cx="146" cy="98" r="3" fill="${c.glow}"/>` + robe(140, 114, 36, 74, c) + `<ellipse cx="184" cy="150" rx="22" ry="26" fill="#8a6a3a"/><path d="M174 126 l10 -10 l10 10" stroke="#5a4020" stroke-width="4" fill="none"/>` + glowDot(184, 152, 5, c.light),
  eruption: (c) => `<path d="M90 196 l30 -40 h60 l30 40z" fill="${c.ink}"/><path d="M130 158 q-20 -60 20 -110 q40 50 20 110z" fill="${c.glow}"/><path d="M140 158 q-8 -40 10 -76 q18 36 10 76z" fill="${c.light}"/>` + [[100, 70], [200, 60], [80, 110], [220, 100]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c.glow}"/>`).join(''),
  hound: (c) => `<path d="M96 140 q4 -26 36 -28 h46 l16 -22 l8 14 l14 6 l-6 12 h-14 q-6 16 -16 20 v38 h-10 v-30 h-48 v30 h-10 v-32 q-14 -2 -16 -8z" fill="${c.ink}"/>` + `<path d="M100 132 q-10 -26 4 -40 q2 16 12 20 q-2 -18 12 -26 q-2 20 8 30z" fill="${c.glow}"/>` + `<circle cx="202" cy="100" r="3" fill="${c.light}"/>`,
  fist: (c) => `<path d="M100 196 l20 -40 l40 10 l30 -16 l20 46z" fill="#6b5a50"/><path d="M118 150 l14 -24 M182 154 l18 -20 M150 160 l-4 -30" stroke="${c.glow}" stroke-width="4"/>` + `<path d="M126 40 h52 q10 0 10 10 v40 q0 14 -14 14 h-44 q-14 0 -14 -14 v-40 q0 -10 10 -10z" fill="${c.ink}"/>` + [138, 152, 166].map((x) => `<path d="M${x} 44 v26" stroke="${c.light}" stroke-width="2"/>`).join('') + `<path d="M150 104 v18" stroke="${c.glow}" stroke-width="6"/>`,
  dancer: (c) => head(150, 84, 11, c) + `<path d="M150 96 l-20 40 l10 4 l-6 50 h10 l12 -40 l12 40 h10 l-6 -50 l10 -4z" fill="${c.ink}"/>` + line(144, 104, 108, 76, c.ink, 5) + line(156, 104, 192, 76, c.ink, 5) + `<path d="M108 76 q-30 20 -10 60 q10 -30 -2 -40 M192 76 q30 20 10 60 q-10 -30 2 -40" stroke="${c.glow}" stroke-width="6" fill="none"/>`,
  furnace: (c) => `<path d="M96 196 v-92 q0 -40 54 -40 q54 0 54 40 v92z" fill="${c.ink}"/><path d="M120 196 v-50 q0 -24 30 -24 q30 0 30 24 v50z" fill="#2a1410"/><path d="M128 196 q-6 -30 10 -50 q2 18 12 22 q-2 -24 14 -36 q8 30 8 64z" fill="${c.glow}"/><rect x="138" y="36" width="24" height="30" fill="${c.ink}"/>` + `<g fill="#9a9a9a" opacity=".6"><circle cx="150" cy="26" r="10"/><circle cx="162" cy="12" r="8"/></g>`,
  whelp: (c) => `<ellipse cx="146" cy="140" rx="34" ry="22" fill="${c.ink}"/><path d="M174 128 q16 -20 24 -24 q6 10 -6 24z" fill="${c.ink}"/><circle cx="196" cy="104" r="10" fill="${c.ink}"/><path d="M202 100 l12 4 l-12 4z" fill="${c.glow}"/><path d="M190 96 l-4 -10 l8 6z" fill="${c.ink}"/>` + wingPath(140, 126, 0.75, -1, c.glow) + `<path d="M112 146 q-24 6 -30 24 q14 -10 26 -10" fill="${c.ink}"/>` + line(132, 158, 130, 180, c.ink, 6) + line(160, 158, 162, 180, c.ink, 6),
  warhorn: (c) => `<path d="M90 140 q60 10 110 -60 l14 10 q-30 70 -110 80z" fill="#c9a26a" stroke="${c.ink}" stroke-width="4"/><ellipse cx="208" cy="84" rx="14" ry="24" transform="rotate(35 208 84)" fill="${c.ink}"/>` + [0, 1, 2].map((i) => `<path d="M${226 + i * 14} ${58 - i * 10} q10 10 0 24" stroke="${c.glow}" stroke-width="4" fill="none"/>`).join('') + `<path d="M120 146 l6 -12 M150 138 l6 -14 M176 120 l8 -12" stroke="${c.ink}" stroke-width="3"/>`,
  giant: (c) => head(150, 54, 16, c) + `<path d="M112 72 h76 l12 70 h-22 l-6 50 h-18 l-4 -40 l-4 40 h-18 l-6 -50 h-22z" fill="${c.ink}"/>` + `<path d="M200 80 l30 -40 q14 -6 14 10 l-30 44z" fill="#6b4a2e"/>` + line(188, 80, 206, 94, c.ink, 9) + `<path d="M124 96 q26 18 52 0" stroke="${c.glow}" stroke-width="5" fill="none"/>` + `<circle cx="144" cy="52" r="3" fill="${c.glow}"/><circle cx="156" cy="52" r="3" fill="${c.glow}"/>`,
  dragon: (c) => wingPath(140, 104, 1.4, -1, c.glow) + wingPath(160, 104, 1.4, 1, c.glow) + `<path d="M120 120 q30 -26 60 0 q10 40 -30 66 q-40 -26 -30 -66z" fill="${c.ink}"/><path d="M150 100 q-4 -30 10 -50 q16 -6 24 4 l-12 4 q-12 8 -10 34z" fill="${c.ink}"/><path d="M166 48 l-4 -14 l10 10 M180 50 l4 -12 l2 14" stroke="${c.ink}" stroke-width="4"/>` + `<circle cx="174" cy="56" r="3" fill="${c.light}"/>` + `<path d="M150 186 q40 10 70 -10" stroke="${c.ink}" stroke-width="8" fill="none"/>`,
  // ---- 緑 ----
  mossStatue: (c) => `<path d="M108 196 v-30 h84 v30z" fill="#7d7d70"/><path d="M118 166 v-70 q0 -40 32 -40 q32 0 32 40 v70z" fill="#9a9a8a"/><path d="M134 100 h10 M156 100 h10 M142 130 h16" stroke="#5a5a50" stroke-width="4"/>` + `<path d="M118 70 q20 -30 64 0 q-10 10 -18 0 q-10 10 -16 0 q-8 10 -16 0 q-6 10 -14 0z M118 140 q-14 10 -8 30 M182 120 q16 14 6 36" fill="${c.glow}" stroke="${c.glow}" stroke-width="5"/>`,
  vine: (c) => `<path d="M150 200 q-60 -40 0 -80 q60 -40 0 -80" stroke="${c.ink}" stroke-width="8" fill="none"/>` + [[118, 160], [182, 120], [118, 80], [170, 48]].map(([x, y], i) => `<path d="M${x} ${y} q${i % 2 ? 20 : -20} -16 ${i % 2 ? 4 : -4} -30 q${i % 2 ? -18 : 18} 10 ${i % 2 ? -4 : 4} 30z" fill="${c.glow}"/>`).join('') + glowDot(150, 40, 6, c.light),
  boar: (c) => `<path d="M80 150 q0 -44 60 -48 q50 -2 64 24 l14 4 l-4 16 l-12 2 q-6 14 -20 18 v30 h-12 v-26 h-56 v26 h-12 v-30 q-22 -4 -22 -16z" fill="${c.ink}"/><path d="M90 106 l6 -10 l6 10 l6 -12 l6 12 l6 -10 l6 10" stroke="${c.ink}" stroke-width="4" fill="none"/>` + `<path d="M204 140 q12 -4 12 -18" stroke="#f4ead1" stroke-width="5" fill="none"/><circle cx="196" cy="122" r="3" fill="${c.glow}"/>`,
  elfScout: (c) => `<path d="M134 76 q16 -26 32 0 l6 24 h-44z" fill="${c.glow}"/>` + head(150, 92, 11, c) + robe(150, 104, 40, 86, c) + `<path d="M186 66 q-34 50 0 100" stroke="#6b4a2e" stroke-width="5" fill="none"/>` + line(186, 66, 186, 166, c.light, 1.5) + line(150, 116, 186, 116, c.ink, 5) + `<path d="M120 104 l-6 40" stroke="#6b4a2e" stroke-width="7"/>`,
  sprout: (c) => `<ellipse cx="150" cy="190" rx="50" ry="10" fill="#4b3826"/><path d="M150 190 v-70" stroke="${c.ink}" stroke-width="7"/><path d="M150 140 q-50 -10 -56 -50 q44 4 56 50z M150 124 q44 -18 58 -60 q-46 6 -58 60z" fill="${c.glow}"/>` + glowDot(150, 112, 5, c.light),
  roots: (c) => `<rect x="126" y="40" width="48" height="150" fill="#8a8478"/><path d="M126 70 l20 20 l-8 20 l22 24 l-6 22 l20 20" stroke="#4a463e" stroke-width="3" fill="none"/>` + `<path d="M80 196 q30 -30 60 -40 q-20 -40 0 -100 M220 196 q-30 -30 -50 -50 q30 -30 10 -80 M120 196 q20 -20 40 -20" stroke="${c.ink}" stroke-width="9" fill="none"/>` + glowDot(176, 60, 5, c.glow),
  beast: (c) => `<path d="M76 190 v-40 q0 -60 70 -64 q50 0 70 30 l12 -2 l6 16 l-10 10 q-4 20 -20 26 v24 h-16 v-20 h-70 v20z" fill="${c.ink}"/><path d="M150 86 q4 -10 14 -10 q-4 8 -2 14 M178 90 q6 -10 16 -8 q-6 6 -4 14" fill="${c.glow}" stroke="${c.glow}" stroke-width="5"/>` + `<path d="M90 120 q10 -20 30 -24 M100 150 q10 -16 26 -18" stroke="${c.glow}" stroke-width="5" fill="none"/>` + `<circle cx="212" cy="116" r="3" fill="${c.light}"/>`,
  druid: (c) => head(140, 90, 12, c) + robe(140, 102, 48, 88, c) + line(178, 196, 172, 60, '#6b4a2e', 6) + `<path d="M172 60 q-18 -18 -6 -34 q8 14 10 26 q4 -20 20 -24 q-2 20 -24 32z" fill="${c.glow}"/>` + `<path d="M128 80 q12 -14 24 0" stroke="${c.glow}" stroke-width="5" fill="none"/>`,
  treeChapel: (c) => `<rect x="134" y="90" width="32" height="104" fill="#5a4026"/><path d="M142 194 q8 -40 8 -64 q0 24 8 64z" fill="#2a1d12"/><path d="M150 130 q-8 -10 -8 -20 q8 4 8 0 q0 4 8 0 q0 10 -8 20z" fill="${c.light}"/>` + `<g fill="${c.glow}"><circle cx="150" cy="62" r="40"/><circle cx="108" cy="80" r="28"/><circle cx="192" cy="80" r="28"/></g>` + `<path d="M134 194 q-30 -6 -40 0 M166 194 q30 -6 40 0" stroke="#5a4026" stroke-width="6" fill="none"/>`,
  behemoth: (c) => `<path d="M60 196 v-36 q0 -66 90 -70 q70 0 92 40 l14 0 l4 18 l-14 8 q-4 16 -18 22 v18 h-18 v-16 h-100 v16z" fill="${c.ink}"/>` + `<rect x="112" y="56" width="22" height="40" fill="#8a8478"/><rect x="140" y="44" width="26" height="50" fill="#9a9488"/><path d="M108 56 h30 M136 44 h34" stroke="#6b665c" stroke-width="5"/>` + `<path d="M110 96 q20 -10 60 0" stroke="${c.glow}" stroke-width="6" fill="none"/><circle cx="236" cy="134" r="4" fill="${c.light}"/>`,
  // ---- 無色 ----
  sentinel: (c) => `<rect x="124" y="40" width="52" height="150" fill="${c.ink}"/><rect x="132" y="56" width="36" height="22" fill="#2a2e34"/>` + glowDot(150, 67, 6, c.glow) + [96, 120, 144, 168].map((y) => `<rect x="124" y="${y}" width="52" height="3" fill="#2a2e34"/>`).join('') + `<rect x="110" y="88" width="14" height="60" fill="${c.ink}"/><rect x="176" y="88" width="14" height="60" fill="${c.ink}"/>`,
  golem: (c) => `<rect x="118" y="44" width="64" height="44" rx="6" fill="${c.ink}"/><rect x="100" y="92" width="100" height="70" rx="8" fill="${c.ink}"/><rect x="74" y="96" width="24" height="70" rx="8" fill="${c.ink}"/><rect x="202" y="96" width="24" height="70" rx="8" fill="${c.ink}"/><rect x="112" y="164" width="30" height="30" fill="${c.ink}"/><rect x="158" y="164" width="30" height="30" fill="${c.ink}"/>` + `<rect x="132" y="60" width="12" height="8" fill="${c.glow}"/><rect x="156" y="60" width="12" height="8" fill="${c.glow}"/>` + `<path d="M150 108 l14 16 l-14 16 l-14 -16z" fill="${c.glow}"/>`,
  compass: (c) => `<circle cx="150" cy="116" r="66" fill="#c9a26a" stroke="${c.ink}" stroke-width="6"/><circle cx="150" cy="116" r="54" fill="#f4ead1"/>` + [0, 90, 180, 270].map((a) => `<path d="M150 70 v10" stroke="${c.ink}" stroke-width="3" transform="rotate(${a} 150 116)"/>`).join('') + `<path d="M150 70 l10 46 l-10 46 l-10 -46z" fill="${c.ink}" transform="rotate(30 150 116)"/><path d="M150 70 l10 46 h-20z" fill="#c0263a" transform="rotate(30 150 116)"/><circle cx="150" cy="116" r="5" fill="${c.ink}"/><rect x="142" y="40" width="16" height="12" fill="${c.ink}"/>`,
  spider: (c) => [-1, 1].map((d) => [0, 1, 2, 3].map((i) => `<path d="M${150 + d * 14} ${120 + i * 6} q${d * 40} -${40 - i * 12} ${d * (70 + i * 4)} ${10 + i * 22}" stroke="${c.ink}" stroke-width="5" fill="none"/>`).join('')).join('') + `<ellipse cx="150" cy="142" rx="26" ry="30" fill="${c.ink}"/><circle cx="150" cy="104" r="16" fill="${c.ink}"/>` + [[143, 100], [157, 100], [146, 108], [154, 108]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c.glow}"/>`).join('') + `<path d="M138 140 h24 M140 152 h20" stroke="${c.glow}" stroke-width="2"/>`,
  key: (c) => `<circle cx="104" cy="112" r="34" fill="none" stroke="#d9b45a" stroke-width="14"/><circle cx="104" cy="112" r="10" fill="${c.glow}"/>` + `<rect x="136" y="104" width="100" height="16" fill="#d9b45a"/><rect x="200" y="120" width="12" height="26" fill="#d9b45a"/><rect x="222" y="120" width="12" height="18" fill="#d9b45a"/>` + `<path d="M150 104 v16 M168 104 v16" stroke="${c.ink}" stroke-width="3"/>`,
  machineCore: (c) => gear(110, 90, 30, c.ink, '#555c66') + gear(196, 140, 34, c.ink, '#555c66') + gear(190, 66, 20, c.ink, '#555c66') + glowDot(150, 116, 22, c.glow) + `<circle cx="150" cy="116" r="12" fill="#fff"/>`,
};

function gear(x, y, r, col, hole) {
  let teeth = '';
  for (let i = 0; i < 8; i++) teeth += `<rect x="${x - r * 0.18}" y="${y - r - r * 0.25}" width="${r * 0.36}" height="${r * 0.4}" fill="${col}" transform="rotate(${i * 45} ${x} ${y})"/>`;
  return `${teeth}<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/><circle cx="${x}" cy="${y}" r="${r * 0.4}" fill="${hole}"/>`;
}

// 土地用の風景前景
const LANDMARKS = {
  crumbledTemple: (c) => [70, 110, 172, 212].map((x, i) => `<rect x="${x}" y="${90 + (i % 2) * 30}" width="18" height="${100 - (i % 2) * 30}" fill="#7d6a4c"/>`).join('') + `<rect x="50" y="188" width="200" height="10" fill="#5e4e36"/><path d="M60 92 L150 50 L180 64" stroke="#7d6a4c" stroke-width="10" fill="none"/>` + glowDot(150, 120, 6, c.glow),
  sunkenArchive: (c) => `<rect x="90" y="70" width="120" height="110" fill="#4a3a2a"/>` + [86, 116, 146].map((y) => `<rect x="96" y="${y}" width="108" height="24" fill="#7a5a3a"/>`).join('') + `<rect y="150" width="300" height="70" fill="#2a6d9c" opacity=".75"/>` + glowDot(150, 60, 6, c.glow),
  emberCrypt: (c) => `<path d="M80 196 v-80 q0 -50 70 -50 q70 0 70 50 v80z" fill="#2a1a1a"/><path d="M118 196 v-50 q0 -30 32 -30 q32 0 32 30 v50z" fill="#ff7a2e"/><path d="M134 196 v-40 q0 -16 16 -16 q16 0 16 16 v40z" fill="#ffc46a"/>`,
  mossValley: (c) => `<path d="M0 196 L80 96 L150 160 L220 90 L300 196z" fill="#3a5a2a"/><path d="M80 96 l20 24 h-40z M220 90 l20 24 h-40z" fill="#6a8a4a"/><path d="M150 196 q-10 -20 0 -36 q10 16 0 36z" fill="#ff8a3e"/>` + glowDot(150, 172, 4, '#ffcf6a'),
  ivyChapel: (c) => `<path d="M100 196 v-90 l50 -40 l50 40 v90z" fill="#d8ccb0"/><path d="M134 196 v-40 q0 -16 16 -16 q16 0 16 16 v40z" fill="#3a2a1a"/><circle cx="150" cy="104" r="10" fill="${c.glow}"/>` + `<path d="M100 110 q20 20 10 40 q-14 20 4 46 M200 110 q-20 24 -6 44 q12 20 -4 42" stroke="#3f8a3a" stroke-width="7" fill="none"/>`,
};

const TINT = { W: '#fff3c0', U: '#4aa0ff', B: '#7a4aff', R: '#ff5a2a', G: '#3aa03a', C: '#9aa4ae' };

// 背景ごとの光源（光の位置・色）。油彩調の陰影づけに使う
const LIGHT = {
  ruins: [220, 40, '#ffd9a0'], temple: [150, 20, '#fff2c8'], sky: [80, 30, '#fff8e0'], dawn: [150, 200, '#ffd08a'],
  night: [245, 45, '#cfd8ff'], library: [60, 30, '#ffcf8a'], sea: [230, 30, '#fff4d0'], desert: [230, 60, '#fff0b0'],
  cave: [150, 70, '#9fb4ff'], crypt: [60, 50, '#d8d0ff'], swamp: [200, 40, '#e0f0b0'], volcano: [150, 90, '#ff8a3a'],
  forest: [200, 10, '#fff6c0'], meadow: [60, 20, '#fff8d8'], castle: [240, 30, '#fff2d0'], shore: [220, 30, '#fff8e0'],
  peaks: [80, 20, '#ffffff'], glade: [130, 0, '#fff4b0'], storm: [150, 10, '#c8d0ff'], dusk: [150, 190, '#ffb070'],
};

function rays(lx, ly, col, seed) {
  let out = '';
  for (let i = 0; i < 6; i++) {
    const ang = ((seed * 37 + i * 61) % 140 + 20) * Math.PI / 180 + (ly > 150 ? Math.PI : 0);
    const len = 320;
    const w = 0.05 + ((seed + i) % 3) * 0.025;
    const x1 = lx + Math.cos(ang - w) * len, y1 = ly + Math.sin(ang - w) * len;
    const x2 = lx + Math.cos(ang + w) * len, y2 = ly + Math.sin(ang + w) * len;
    out += `<path d="M${lx} ${ly} L${x1.toFixed(0)} ${y1.toFixed(0)} L${x2.toFixed(0)} ${y2.toFixed(0)}Z" fill="${col}" opacity="${(0.05 + (i % 3) * 0.025).toFixed(3)}"/>`;
  }
  return `<g filter="url(#soft)" style="mix-blend-mode:screen">${out}</g>`;
}

function hashStr(s) { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }

/**
 * 油彩調の仕上げを掛けて SVG を返す。
 * - 筆致: 全体の輪郭を揺らす（feTurbulence + feDisplacementMap）
 * - 立体感: 主題に光源方向からの陰影とハイライト（feSpecularLighting）、落ち影
 * - 空気感: 地平線の霞、光源のにじみ、周辺減光
 * - 画肌: 筆のストローク模様とキャンバスの粒子
 * @param {object} spec { scene, motif, color }  color: W/U/B/R/G/C
 */
function render({ scene, motif, color = 'C' }) {
  const sc = SCENES[scene];
  const mo = MOTIFS[motif] || LANDMARKS[motif];
  if (!sc) throw new Error('unknown scene ' + scene);
  if (!mo) throw new Error('unknown motif ' + motif);
  const seed = hashStr(motif) % 997;
  const [lx, ly, lcol] = LIGHT[scene] || [150, 20, '#fff4d8'];
  const az = (Math.atan2(-(ly - 110), lx - 150) * 180) / Math.PI; // 主題の中心から見た光源の方向
  // 主題の影色は平板な黒でなく、上が明るく下が暗いグラデーション
  const c = { ink: 'url(#ink)', glow: ACCENT[color] || ACCENT.C, light: '#fff7e0' };
  const defs = `<defs>
<linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="${lx}" y1="${Math.min(ly, 40)}" x2="${300 - lx}" y2="205"><stop offset="0" stop-color="#4b3b44"/><stop offset=".5" stop-color="#241b24"/><stop offset="1" stop-color="#0d090f"/></linearGradient>
<radialGradient id="lightGlow" cx="${lx / 300}" cy="${ly / 220}" r=".75"><stop offset="0" stop-color="${lcol}" stop-opacity=".38"/><stop offset=".3" stop-color="${lcol}" stop-opacity=".1"/><stop offset="1" stop-color="${lcol}" stop-opacity="0"/></radialGradient>
<radialGradient id="vignette" cx=".5" cy=".48" r=".72"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#0a0608" stop-opacity=".72"/></radialGradient>
<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="${lcol}" stop-opacity="0"/><stop offset=".78" stop-color="${lcol}" stop-opacity=".22"/><stop offset="1" stop-color="${lcol}" stop-opacity=".05"/></linearGradient>
<filter id="paint" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${seed}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>
<filter id="soft"><feGaussianBlur stdDeviation="1.6"/></filter>
<filter id="volume" x="-20%" y="-20%" width="140%" height="140%">
  <feGaussianBlur in="SourceAlpha" stdDeviation="3.5" result="bump"/>
  <feSpecularLighting in="bump" surfaceScale="4" specularConstant="0.7" specularExponent="28" lighting-color="${lcol}" result="spec"><feDistantLight azimuth="${az.toFixed(0)}" elevation="38"/></feSpecularLighting>
  <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn"/>
  <feDiffuseLighting in="bump" surfaceScale="5" diffuseConstant="1" lighting-color="#ffffff" result="diff"><feDistantLight azimuth="${az.toFixed(0)}" elevation="50"/></feDiffuseLighting>
  <feComposite in="SourceGraphic" in2="diff" operator="arithmetic" k1="0.75" k2="0.3" k3="0" k4="0" result="shaded"/>
  <feComposite in="shaded" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="0.4" k4="0" result="lit"/>
  <feGaussianBlur in="SourceAlpha" stdDeviation="3" result="sb"/><feOffset in="sb" dx="${((150 - lx) / 40).toFixed(1)}" dy="5" result="so"/>
  <feFlood flood-color="#05030a" flood-opacity=".55"/><feComposite in2="so" operator="in" result="shadow"/>
  <feOffset in="SourceAlpha" dx="${(-(lx - 150) / 60).toFixed(1)}" dy="${(-(ly - 110) / 60 + 1).toFixed(1)}" result="away"/>
  <feComposite in="SourceAlpha" in2="away" operator="out" result="edge"/><feGaussianBlur in="edge" stdDeviation="0.8" result="edgeB"/>
  <feFlood flood-color="${lcol}" flood-opacity=".9"/><feComposite in2="edgeB" operator="in" result="rim"/>
  <feMerge><feMergeNode in="shadow"/><feMergeNode in="lit"/><feMergeNode in="rim"/></feMerge>
</filter>
<filter id="clouds" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.008 0.02" numOctaves="4" seed="${seed + 11}"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.97  0 0 0 0 0.92  0 0 0 2.2 -1.05"/><feGaussianBlur stdDeviation="1.2"/></filter>
<filter id="earth" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.03 0.08" numOctaves="3" seed="${seed + 5}"/><feColorMatrix type="matrix" values="0 0 0 0 0.1  0 0 0 0 0.07  0 0 0 0 0.05  0 0 0 1.8 -0.7"/></filter>
<linearGradient id="skyMask" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff"/><stop offset=".75" stop-color="#000"/></linearGradient>
<linearGradient id="earthMask" x1="0" y1="0" x2="0" y2="1"><stop offset=".72" stop-color="#000"/><stop offset=".85" stop-color="#fff"/></linearGradient>
<mask id="mSky"><rect width="300" height="220" fill="url(#skyMask)"/></mask>
<mask id="mEarth"><rect width="300" height="220" fill="url(#earthMask)"/></mask>
<filter id="strokes" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.16" numOctaves="3" seed="${seed + 3}"/><feColorMatrix type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1.6 -0.55"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed + 7}"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="0.45"/></feComponentTransfer></filter>
<filter id="grade"><feColorMatrix type="saturate" values="1.18" result="sat"/><feComponentTransfer in="sat"><feFuncR type="table" tableValues="0.02 0.22 0.55 0.86 1"/><feFuncG type="table" tableValues="0.02 0.2 0.52 0.84 0.98"/><feFuncB type="table" tableValues="0.04 0.2 0.5 0.8 0.95"/></feComponentTransfer></filter>
</defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220">${defs}
<g filter="url(#grade)">
 <g filter="url(#paint)">${sc()}
  <rect width="300" height="220" filter="url(#clouds)" mask="url(#mSky)" opacity="${['night', 'cave', 'crypt', 'library'].includes(scene) ? 0.12 : 0.38}" style="mix-blend-mode:soft-light"/>
  <rect width="300" height="220" filter="url(#earth)" mask="url(#mEarth)" opacity=".7" style="mix-blend-mode:multiply"/>
  <rect width="300" height="220" fill="url(#haze)"/><rect width="300" height="220" fill="${TINT[color] || TINT.C}" opacity=".10"/></g>
 <rect width="300" height="220" fill="url(#lightGlow)" style="mix-blend-mode:screen"/>
 ${['library'].includes(scene) ? '' : rays(lx, ly, lcol, seed)}
 <g filter="url(#paint)"><g filter="url(#volume)">${mo(c)}</g></g>
 <rect width="300" height="220" fill="url(#lightGlow)" opacity=".45" style="mix-blend-mode:soft-light"/>
</g>
<rect width="300" height="220" filter="url(#strokes)" style="mix-blend-mode:overlay" opacity=".4"/>
<rect width="300" height="220" filter="url(#grain)" style="mix-blend-mode:overlay" opacity=".35"/>
<rect width="300" height="220" fill="url(#vignette)"/>
</svg>`;
}

module.exports = { render, SCENES, MOTIFS, LANDMARKS, helpers: { sky, ground, column, stars, head, robe, line, glowDot, wingPath, gear } };
