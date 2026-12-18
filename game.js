'use strict';

/* =========================================================
   Salta, Drac!  v2: vista en perspectiva.
   Un joc de creuar carrils amb aire barceloní i modernista.
   Tot el grafisme es dibuixa amb codi (canvas 2D) i una
   càmera en perspectiva que segueix el drac.
   ========================================================= */

// ---------- Món i càmera ----------
// Unitats del món: 1 = una casella. x lateral (-6.5 .. 6.5), z cap al fons, y amunt.
// Dues composicions: horitzontal (com a l'ordinador) i vertical (mòbil dret).
const LAYOUTS = {
  landscape: { W: 1200, H: 800, HOR: 175, cols: 13 },
  // en vertical es veuen menys columnes (la càmera segueix el drac de costat)
  // i la càmera és més alta perquè les files ocupin tota l'alçada
  portrait: { W: 800, H: 1200, cols: 7.5 },
};
let layoutName = '';
let W = 1200;
let H = 800;
let HOR = 175;                   // línia de l'horitzó a la pantalla
const CAM_BACK = 5;              // distància de la càmera darrere el drac
const VIEW_BEHIND = 1.8;         // caselles que es veuen per darrere del drac
let F = W * CAM_BACK / 13;       // columnes que hi caben a la fila del drac
let CAM_H = 4.5;                 // alçada de la càmera
const CAM_MAX_Z = 7.5;           // la càmera no s'acosta més a la façana
let CAMX_MAX = 0;                // fins on es pot desplaçar la càmera de costat
let camX = 0;

const START_Z = 0;
const MEDIAN_Z = 6;
const GOAL_Z = 12;
const X_MIN = -6;
const X_MAX = 6;
const SLOT_X = [-5, -2, 0, 2, 5];
const WRAP = 22;                 // els objectes reapareixen fora de la vista
const TIME_LIMIT = 30;
const HOP_TIME = 0.14;
const START_LIVES = 3;

// ---------- Carrils ----------
// speed en caselles per segon (negatiu = cap a l'esquerra). ride = alçada on va el drac a sobre.
const LANE_DEFS = [
  { z: 1,  type: 'road', kind: 'taxi',       len: 1.5, spacing: 5,   speed: -1.25 },
  { z: 2,  type: 'road', kind: 'bici',       len: 0.9, spacing: 5,   speed: 1.9, bike: true },
  { z: 3,  type: 'road', kind: 'tourist',    len: 3.2, spacing: 8.5, speed: -0.95 },
  { z: 4,  type: 'road', kind: 'patinet',    len: 0.8, spacing: 7.5, speed: 2.7 },
  { z: 5,  type: 'road', kind: 'artic',      len: 4.6, spacing: 10,  speed: -1.15 },
  { z: 7,  type: 'sea',  kind: 'buoys',      len: 2,   spacing: 4,   speed: -1.15, count: 2, sink: true, ride: 0.15 },
  { z: 8,  type: 'sea',  kind: 'golondrina', len: 2.6, spacing: 5.5, speed: 1.05, ride: 0.45 },
  // els carrils del mar alternen el sentit perquè les plataformes no vagin aparellades
  { z: 9,  type: 'sea',  kind: 'ferry',      len: 5.8, spacing: 10,  speed: -0.75, ride: 0.42 },
  { z: 10, type: 'sea',  kind: 'buoys',      len: 3,   spacing: 5.5, speed: 1.2, count: 3, sink: true, ride: 0.15 },
  { z: 11, type: 'sea',  kind: 'padel',      len: 1.6, spacing: 4.5, speed: -1.35, ride: 0.05 },
];

// ---------- Canvas ----------
const canvas = document.getElementById('game');
const DPR = Math.min(1.5, window.devicePixelRatio || 1);
const mainCtx = canvas.getContext('2d');
let ctx = mainCtx; // les funcions de dibuix fan servir el context actiu

// ratio = alçada / amplada disponible. En vertical el tauler s'estira fins a omplir la pantalla:
// l'horitzó i l'alçada de la càmera s'ajusten perquè les files ocupin l'espai de més.
function applyLayout(name, ratio) {
  const L = LAYOUTS[name];
  let h = L.H;
  if (name === 'portrait') h = Math.round(clamp(L.W * ratio, 1100, 1560) / 10) * 10;
  const key = name + h;
  if (key === layoutName) return false;
  layoutName = key;
  W = L.W;
  H = h;
  F = W * CAM_BACK / L.cols;
  HOR = name === 'portrait' ? Math.round(H * 0.2) : L.HOR;
  // L'alçada de la càmera es tria perquè la fila de darrere del drac
  // (fins a VIEW_BEHIND caselles enrere) quedi sencera dins la pantalla:
  // cal veure-la per poder tirar enrere.
  const bottom = H * 0.985;
  CAM_H = (bottom - HOR) * (CAM_BACK - VIEW_BEHIND) / F;
  CAMX_MAX = Math.max(0, 6.5 - L.cols / 2);
  camX = clamp(camX, -CAMX_MAX, CAMX_MAX);
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  return true;
}

function withCtx(g, fn) {
  const old = ctx;
  ctx = g;
  fn();
  ctx = old;
}

let camZ = START_Z - CAM_BACK;

function P(x, y, z) {
  const dz = Math.max(0.25, z - camZ);
  return { x: W / 2 + F * (x - camX) / dz, y: HOR + F * (CAM_H - y) / dz, s: F / dz, dz };
}

// ---------- Utilitats ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function poly(pts, fill, stroke, lw) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function rect(x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
function rrect(x, y, w, h, r, fill) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fill();
}
function circle(x, y, r, fill, stroke, lw) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function line(x1, y1, x2, y2, color, lw) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.stroke();
}

// ---------- Textures ----------
const PAL_MIX = ['#2f6db5', '#3e9ad6', '#f2c230', '#e8762d', '#c93c2b', '#4fa35a', '#86c46b', '#f5efe0', '#1f8a8a'];
const PAL_DRAGON = ['#2e8b57', '#4fb06a', '#9ccf5a', '#f2c230', '#2f6db5', '#3e9ad6', '#e8762d', '#1f8a8a'];
const PAL_BUOY = ['#c93c2b', '#e8762d', '#f2c230', '#f5efe0', '#a8322a', '#2f6db5'];

function makeTrencadis(palette, seed, size, cells) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(seed);
  const step = size / cells;
  const pts = [];
  for (let j = 0; j <= cells; j++) {
    pts[j] = [];
    for (let i = 0; i <= cells; i++) {
      const edge = i === 0 || j === 0 || i === cells || j === cells;
      pts[j][i] = [i * step + (edge ? 0 : (r() - 0.5) * step * 0.7), j * step + (edge ? 0 : (r() - 0.5) * step * 0.7)];
    }
  }
  g.fillStyle = '#f3ede0';
  g.fillRect(0, 0, size, size);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = pts[j][i], b = pts[j][i + 1], cc = pts[j + 1][i + 1], d = pts[j + 1][i];
    const polys = r() < 0.45 ? [[a, b, cc], [a, cc, d]] : [[a, b, cc, d]];
    for (const p of polys) {
      g.beginPath();
      g.moveTo(p[0][0], p[0][1]);
      for (let k = 1; k < p.length; k++) g.lineTo(p[k][0], p[k][1]);
      g.closePath();
      g.fillStyle = palette[Math.floor(r() * palette.length)];
      g.fill();
      g.lineWidth = 1.6;
      g.strokeStyle = '#f3ede0';
      g.stroke();
    }
  }
  return c;
}
function pattern(g, tex, scale) {
  const p = g.createPattern(tex, 'repeat');
  if (scale !== 1 && p.setTransform) p.setTransform(new DOMMatrix().scale(scale));
  return p;
}
const texMix = makeTrencadis(PAL_MIX, 3, 96, 6);
const texDragon = makeTrencadis(PAL_DRAGON, 11, 64, 5);
const texBuoy = makeTrencadis(PAL_BUOY, 29, 48, 4);
const patDragonPx = pattern(mainCtx, texDragon, 1);
const patBuoy = pattern(mainCtx, texBuoy, 1 / 70);

// Panot de flor: unes quantes variants pre-dibuixades.
const PANOT_PX = 128;
function makePanotTile(seed) {
  const c = document.createElement('canvas');
  c.width = c.height = PANOT_PX;
  const g = c.getContext('2d');
  const r = rng(seed);
  const shade = Math.floor(148 + r() * 20);
  g.fillStyle = `rgb(${shade},${shade},${shade - 6})`;
  g.fillRect(0, 0, PANOT_PX, PANOT_PX);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
    g.fillRect(r() * PANOT_PX, r() * PANOT_PX, 2, 2);
  }
  g.strokeStyle = '#5f5f5a';
  g.lineWidth = 5;
  g.strokeRect(2.5, 2.5, PANOT_PX - 5, PANOT_PX - 5);
  const u = PANOT_PX / 0.5; // píxels per casella
  const m = PANOT_PX / 2;
  const o = 0.085 * u, pr = 0.078 * u;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    g.beginPath();
    g.arc(m + sx * o, m + sy * o, pr, 0, Math.PI * 2);
    g.strokeStyle = '#6c6c67';
    g.lineWidth = 6.5;
    g.stroke();
    g.beginPath();
    g.arc(m + sx * o + 2, m + sy * o - 2, pr * 0.62, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,250,0.16)';
    g.fill();
  }
  g.beginPath();
  g.arc(m, m, 0.07 * u, 0, Math.PI * 2);
  g.fillStyle = `rgb(${shade + 14},${shade + 14},${shade + 8})`;
  g.fill();
  g.strokeStyle = '#6c6c67';
  g.lineWidth = 6.5;
  g.stroke();
  g.beginPath();
  g.arc(m + 3, m - 3, 0.035 * u, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,250,0.18)';
  g.fill();
  return c;
}
const panotTiles = [makePanotTile(1), makePanotTile(2), makePanotTile(3), makePanotTile(4)];

// ---------- Cel i horitzó (pre-dibuixat) ----------
// Es dibuixa sempre amb la mida horitzontal; en vertical s'escala i s'allarga el cel per dalt.
const SKY_W = 1200;
const SKY_HOR = 175;
function drawSkyInto() {
  const W = SKY_W, HOR = SKY_HOR;
  const g = ctx.createLinearGradient(0, 0, 0, HOR);
  g.addColorStop(0, '#6fa9db');
  g.addColorStop(0.7, '#b9d6ea');
  g.addColorStop(1, '#f4dfbf');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HOR + 2);
  const sun = ctx.createRadialGradient(190, HOR - 70, 5, 190, HOR - 70, 160);
  sun.addColorStop(0, 'rgba(255,246,214,0.95)');
  sun.addColorStop(0.15, 'rgba(255,236,190,0.6)');
  sun.addColorStop(1, 'rgba(255,236,190,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 420, HOR);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (const [x, y, s] of [[520, 70, 1], [880, 52, 1.3], [1080, 95, 0.8], [330, 40, 0.7]]) {
    for (const [dx, dy, r] of [[0, 0, 26], [24, 6, 20], [-22, 8, 18], [44, 12, 14]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * s, y + dy * s, r * s * 1.4, r * s * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // ciutat baixa
  const r = rng(5);
  ctx.fillStyle = '#b4c2cd';
  for (let x = 330; x < W; x += 14 + r() * 18) ctx.fillRect(x, HOR - 10 - r() * 22, 16 + r() * 14, 40);
  // Montjuïc
  const far = '#9fb1c0', mid = '#93a5b5';
  ctx.fillStyle = far;
  ctx.beginPath();
  ctx.moveTo(-10, HOR);
  ctx.bezierCurveTo(40, HOR - 40, 90, HOR - 72, 150, HOR - 74);
  ctx.bezierCurveTo(220, HOR - 74, 280, HOR - 40, 340, HOR);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(132, HOR - 84, 38, 12);
  ctx.fillRect(140, HOR - 92, 8, 10);
  // torre del telefèric del port
  const tx = 400;
  for (const s of [-1, 1]) line(tx + s * 9, HOR, tx + s * 5, HOR - 100, mid, 2);
  for (let y = HOR - 8; y > HOR - 100; y -= 9) line(tx - 8, y, tx + 8, y - 8, mid, 1.2);
  ctx.fillStyle = mid;
  ctx.fillRect(tx - 9, HOR - 112, 18, 12);
  ctx.fillRect(tx - 4, HOR - 122, 8, 10);
  line(tx, HOR - 108, 170, HOR - 82, 'rgba(110,125,140,0.7)', 1);
  // Sagrada Família
  ctx.fillStyle = '#a7b0b9';
  for (const [dx, h, w] of [[-34, 112, 9], [-20, 126, 10], [-4, 168, 13], [14, 130, 10], [28, 116, 9], [44, 96, 8]]) {
    const x = 880 + dx;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, HOR);
    ctx.lineTo(x - w * 0.35, HOR - h * 0.85);
    ctx.quadraticCurveTo(x, HOR - h - 8, x + w * 0.35, HOR - h * 0.85);
    ctx.lineTo(x + w / 2, HOR);
    ctx.fill();
  }
  ctx.fillRect(838, HOR - 40, 92, 40);
  // Torre Glòries
  ctx.fillStyle = '#9aaab8';
  ctx.beginPath();
  ctx.moveTo(1048, HOR);
  ctx.lineTo(1048, HOR - 80);
  ctx.bezierCurveTo(1048, HOR - 128, 1092, HOR - 128, 1092, HOR - 80);
  ctx.lineTo(1092, HOR);
  ctx.fill();
  const r2 = rng(9);
  for (let y = HOR - 100; y < HOR - 4; y += 6) for (let x = 1052; x < 1090; x += 6) {
    if (r2() < 0.35) { ctx.fillStyle = r2() < 0.5 ? 'rgba(80,140,200,0.45)' : 'rgba(220,90,70,0.35)'; ctx.fillRect(x, y, 3, 3); }
  }
}

const skyCanvas = document.createElement('canvas');
skyCanvas.width = SKY_W * DPR;
skyCanvas.height = (SKY_HOR + 2) * DPR;
{
  const g = skyCanvas.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  withCtx(g, drawSkyInto);
}

// ---------- Façana de la Pedrera (pre-dibuixada) ----------
const FAC_PXU = 90;      // píxels per casella a la textura
const FAC_W = 13;
const FAC_H = 4.3;
const facadeCanvas = document.createElement('canvas');
facadeCanvas.width = Math.round(FAC_W * FAC_PXU * DPR);
facadeCanvas.height = Math.round(FAC_H * FAC_PXU * DPR);

function drawFacadeInto(patHelm) {
  const top = x => -3.0 - 0.22 * Math.sin(x * 1.1) - 0.14 * Math.sin(x * 2.7 + 1);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(13, 0);
  for (let x = 13; x >= 0; x -= 0.1) ctx.lineTo(x, top(x));
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -3.3, 0, 0);
  g.addColorStop(0, '#efe6d1');
  g.addColorStop(1, '#d8cbad');
  ctx.fillStyle = g;
  ctx.fill();
  for (const fy of [-0.95, -1.72, -2.45]) {
    ctx.beginPath();
    for (let x = 0; x <= 13; x += 0.1) {
      const y = fy + 0.1 * Math.sin(x * 1.3 + fy * 3);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#bfae8a';
    ctx.lineWidth = 0.05;
    ctx.stroke();
  }
  for (const fy of [-1.62, -2.35]) {
    for (let x = 0.55; x < 12.8; x += 1.15) {
      const wy = fy + 0.1 * Math.sin(x * 1.3 + fy * 3);
      ctx.beginPath();
      ctx.ellipse(x, wy + 0.25, 0.32, 0.28, 0, Math.PI, 0);
      ctx.lineTo(x + 0.32, wy + 0.5);
      ctx.lineTo(x - 0.32, wy + 0.5);
      ctx.closePath();
      // vidre clar (no és un forat): així no es confon amb els nínxols
      const glass = ctx.createLinearGradient(0, wy, 0, wy + 0.5);
      glass.addColorStop(0, '#b9cbd3');
      glass.addColorStop(1, '#8ea3ad');
      ctx.fillStyle = glass;
      ctx.fill();
      ctx.strokeStyle = '#c9b994';
      ctx.lineWidth = 0.04;
      ctx.stroke();
      ctx.strokeStyle = '#26231f';
      ctx.lineWidth = 0.03;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(x - 0.3 + i * 0.15, wy + 0.42, 0.08, Math.PI * (0.8 + i * 0.1), Math.PI * (2.2 + i * 0.1));
        ctx.stroke();
      }
    }
  }
  // nínxols (on ha d'entrar el drac): arc amb marc de trencadís i llum càlida a dins
  for (const sx of SLOT_X) {
    const x = sx + 6.5;
    const arch = () => {
      ctx.beginPath();
      ctx.moveTo(x - 0.45, 0);
      ctx.lineTo(x - 0.45, -0.6);
      ctx.bezierCurveTo(x - 0.45, -1.05, x + 0.45, -1.05, x + 0.45, -0.6);
      ctx.lineTo(x + 0.45, 0);
    };
    arch();
    ctx.strokeStyle = patHelm;
    ctx.lineWidth = 0.22;
    ctx.stroke();
    arch();
    ctx.closePath();
    const glow = ctx.createLinearGradient(0, -0.95, 0, 0);
    glow.addColorStop(0, '#3a2a14');
    glow.addColorStop(1, '#a8701e');
    ctx.fillStyle = glow;
    ctx.fill();
    arch();
    ctx.strokeStyle = '#f2c230';
    ctx.lineWidth = 0.04;
    ctx.stroke();
  }
  // xemeneies "guerrers" amb casc de trencadís
  for (const [x, hh] of [[0.7, 0.7], [2.5, 0.85], [4.6, 0.7], [6.5, 0.95], [8.4, 0.75], [10.5, 0.85], [12.3, 0.7]]) {
    const by = top(x) + 0.05;
    poly([[x - 0.17, by], [x - 0.12, by - hh], [x + 0.12, by - hh], [x + 0.17, by]], '#dcd0b4', '#a8977a', 0.02);
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(x - 0.15, by - hh * k / 4);
      ctx.quadraticCurveTo(x, by - hh * k / 4 - 0.06, x + 0.15, by - hh * k / 4 + 0.04);
      ctx.strokeStyle = '#a8977a';
      ctx.lineWidth = 0.02;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(x, by - hh - 0.08, 0.2, 0.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = patHelm;
    ctx.fill();
    ctx.strokeStyle = '#8a7a5c';
    ctx.lineWidth = 0.02;
    ctx.stroke();
    rect(x - 0.12, by - hh - 0.1, 0.24, 0.04, '#2b2620');
  }
}
{
  const g = facadeCanvas.getContext('2d');
  const k = FAC_PXU * DPR;
  g.setTransform(k, 0, 0, k, 0, FAC_H * k);
  withCtx(g, () => drawFacadeInto(pattern(g, texMix, 1 / (FAC_PXU * 0.9))));
}

// ---------- Onades (posicions fixes al món) ----------
const WAVES = [];
{
  const r = rng(21);
  for (let i = 0; i < 480; i++) {
    const z = 6.6 + Math.pow(r(), 1.6) * 60;
    WAVES.push({ z, x: (r() - 0.5) * (16 + z * 2.4), len: 0.35 + r() * 0.5, ph: r() * 6.28 });
  }
}

// ---------- Estat del joc ----------
let state = 'title'; // title | playing | dying | levelup | paused | gameover
let pausedFrom = 'playing';
let lanes = [];
let laneByZ = {};
let score = 0;
let best = 0;
let level = 1;
let lives = START_LIVES;
let timeLeft = TIME_LIMIT;
let filled = [false, false, false, false, false];
let particles = [];
let clock = 0;
let deathTimer = 0;
let bannerTimer = 0;
let bannerText = '';
let muted = false;

try { best = parseInt(localStorage.getItem('saltaDrac.record') || '0', 10) || 0; } catch (e) { best = 0; }

const player = {
  x: 0, z: START_Z, fromZ: START_Z, toZ: START_Z,
  hopStartX: 0, hopTargetX: 0, hopT: 0, hopping: false,
  dir: 'up', riding: 0, rideY: 0, fromRideY: 0, maxZ: START_Z, queued: null,
};

function buildLanes() {
  lanes = LANE_DEFS.map((d, li) => {
    const n = Math.ceil((2 * WRAP + d.len) / d.spacing);
    const period = n * d.spacing;
    const off = (li * 1.37) % d.spacing;
    const items = [];
    for (let i = 0; i < n; i++) {
      items.push({ x: -WRAP + i * d.spacing + off, sinks: !!d.sink && i % 2 === 0, phase: i * 1.7 + li, seed: li * 31 + i });
    }
    return { ...d, baseSpeed: d.speed, period, items };
  });
  laneByZ = {};
  for (const l of lanes) laneByZ[l.z] = l;
  applyLevelSpeed();
}

function applyLevelSpeed() {
  const mult = 1 + 0.18 * (level - 1);
  for (const l of lanes) l.speed = l.baseSpeed * mult;
}

function updateLanes(dt) {
  for (const l of lanes) {
    for (const it of l.items) {
      it.x += l.speed * dt;
      if (l.speed > 0 && it.x > WRAP) it.x -= l.period;
      if (l.speed < 0 && it.x + l.len < -WRAP) it.x += l.period;
    }
  }
}

// Profunditat d'una boia que s'enfonsa: 0 = a la superfície, 1 = sota l'aigua.
function sinkDepth(it) {
  if (!it.sinks) return 0;
  const cycle = 6;
  const t = (((clock + it.phase) % cycle) + cycle) % cycle;
  if (t < 3.6) return 0;
  if (t < 4.2) return (t - 3.6) / 0.6;
  if (t < 5.4) return 1;
  return 1 - (t - 5.4) / 0.6;
}

function resetPlayer() {
  player.x = 0;
  player.z = player.fromZ = player.toZ = START_Z;
  player.hopping = false;
  player.hopT = 0;
  player.dir = 'up';
  player.riding = 0;
  player.rideY = 0;
  player.fromRideY = 0;
  player.maxZ = START_Z;
  player.queued = null;
  timeLeft = TIME_LIMIT;
}

function startGame() {
  score = 0;
  lives = START_LIVES;
  level = 1;
  filled = [false, false, false, false, false];
  particles = [];
  buildLanes();
  resetPlayer();
  camZ = START_Z - CAM_BACK;
  camX = 0;
  state = 'playing';
  showOverlay(null);
  sfx('start');
}

function gameOver() {
  state = 'gameover';
  const isRecord = score > best;
  if (isRecord) {
    best = score;
    try { localStorage.setItem('saltaDrac.record', String(best)); } catch (e) { /* sense emmagatzematge */ }
  }
  document.getElementById('final-score').textContent = `${score} punts`;
  document.getElementById('final-note').textContent = isRecord
    ? 'Nou rècord! Gaudí n\'estaria orgullós.'
    : `Has arribat al nivell ${level}. Rècord: ${best}.`;
  showOverlay('over');
  sfx('over');
}

// ---------- Moviment ----------
const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

function input(dir) {
  if (state !== 'playing') return;
  if (player.hopping) {
    if (player.hopT > 0.4) player.queued = dir;
    return;
  }
  startHop(dir);
}

function startHop(dir) {
  const d = DIRS[dir];
  player.dir = dir;
  const toZ = clamp(player.z + d[1], START_Z, GOAL_Z);
  let toX = player.x + d[0];
  if (d[0] !== 0 && (toX < X_MIN - 0.01 || toX > X_MAX + 0.01)) toX = player.x;
  if (toZ === player.z && toX === player.x) return;
  player.fromZ = player.z;
  player.toZ = toZ;
  player.z = toZ;
  player.hopStartX = player.x;
  player.hopTargetX = toX;
  player.fromRideY = player.rideY;
  player.hopT = 0;
  player.hopping = true;
  sfx('hop');
}

function land() {
  player.hopping = false;
  player.x = player.hopTargetX;
  if (player.z > player.maxZ) {
    score += 10 * (player.z - player.maxZ);
    player.maxZ = player.z;
  }
  if (player.z === GOAL_Z) {
    reachGoal();
    return;
  }
  if (player.queued) {
    const q = player.queued;
    player.queued = null;
    startHop(q);
  }
}

function reachGoal() {
  let idx = -1;
  SLOT_X.forEach((sx, i) => { if (Math.abs(player.x - sx) < 0.5) idx = i; });
  if (idx < 0 || filled[idx]) {
    die('wall');
    return;
  }
  filled[idx] = true;
  score += 50 + Math.ceil(timeLeft) * 10;
  const p = P(SLOT_X[idx], 0.6, GOAL_Z + 0.4);
  burst(p.x, p.y, 'sparkle', p.s / 48);
  if (filled.every(Boolean)) {
    score += 1000;
    state = 'levelup';
    bannerTimer = 2.4;
    bannerText = `Nivell ${level + 1}!`;
    sfx('level');
  } else {
    sfx('home');
  }
  resetPlayer();
}

const DEATH_TEXT = {
  car: 'Atropellat!',
  sea: 'Al mar!',
  time: "S'ha acabat el temps!",
  wall: 'Contra la façana!',
};

function die(reason) {
  if (state !== 'playing') return;
  state = 'dying';
  deathTimer = 1.4;
  bannerText = DEATH_TEXT[reason];
  const p = P(player.x, playerY(), visualZ());
  if (reason === 'sea') {
    burst(p.x, p.y, 'splash', p.s / 48);
    sfx('splash');
  } else {
    burst(p.x, p.y - 8 * p.s / 48, 'shatter', p.s / 48);
    sfx('crash');
  }
}

function visualZ() {
  if (!player.hopping) return player.z;
  return lerp(player.fromZ, player.toZ, Math.min(1, player.hopT));
}
function visualLaneZ() {
  if (!player.hopping) return player.z;
  return player.hopT < 0.5 ? player.fromZ : player.toZ;
}
function playerY() {
  if (!player.hopping) return player.rideY;
  const t = Math.min(1, player.hopT);
  const lane = laneByZ[player.toZ];
  const toY = lane && lane.type === 'sea' ? lane.ride : 0;
  return lerp(player.fromRideY, toY, t) + 0.45 * Math.sin(Math.PI * t);
}

function checkCollisions() {
  const road = laneByZ[visualLaneZ()];
  if (road && road.type === 'road') {
    const a = player.x - 0.27, b = player.x + 0.27;
    for (const it of road.items) {
      if (b > it.x + 0.08 && a < it.x + road.len - 0.08) {
        die('car');
        return;
      }
    }
  }
  if (!player.hopping) {
    const sea = laneByZ[player.z];
    if (sea && sea.type === 'sea') {
      let on = null;
      for (const it of sea.items) {
        if (player.x >= it.x + 0.06 && player.x <= it.x + sea.len - 0.06 && sinkDepth(it) < 0.8) {
          on = it;
          break;
        }
      }
      if (!on) {
        die('sea');
        return;
      }
      player.riding = sea.speed;
      player.rideY = sea.ride * (1 - sinkDepth(on) * 0.6);
    } else {
      player.riding = 0;
      player.rideY = 0;
    }
  }
  if (player.riding && (player.x < -6.6 || player.x > 6.6)) die('sea');
}

// ---------- Partícules (en coordenades de pantalla) ----------
function burst(x, y, kind, k) {
  const n = kind === 'sparkle' ? 22 : kind === 'splash' ? 24 : 28;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (kind === 'sparkle' ? 60 + Math.random() * 90 : 70 + Math.random() * 150) * k;
    let color;
    if (kind === 'splash') color = Math.random() < 0.5 ? '#e8f4ff' : '#7cc2ec';
    else if (kind === 'sparkle') color = PAL_MIX[Math.floor(Math.random() * PAL_MIX.length)];
    else color = PAL_DRAGON[Math.floor(Math.random() * PAL_DRAGON.length)];
    particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - (kind === 'splash' ? 90 * k : 0),
      life: 0,
      max: 0.7 + Math.random() * 0.5,
      size: (kind === 'splash' ? 2 + Math.random() * 3 : 3 + Math.random() * 4) * k,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 12,
      g: 300 * k,
      kind, color,
    });
  }
  if (kind === 'splash') particles.push({ x, y, vx: 0, vy: 0, life: 0, max: 0.9, size: 8 * k, rot: 0, vr: 0, g: 0, kind: 'ring', color: '#fff' });
}

function updateParticles(dt) {
  for (const p of particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.g * dt;
    p.rot += p.vr * dt;
  }
  particles = particles.filter(p => p.life < p.max);
}

function drawParticles() {
  for (const p of particles) {
    const a = 1 - p.life / p.max;
    ctx.save();
    ctx.globalAlpha = a;
    if (p.kind === 'ring') {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.size + p.life * 60, (p.size + p.life * 60) * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'splash') {
      circle(p.x, p.y, p.size, p.color);
    } else {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      poly([[-p.size, -p.size * 0.6], [p.size * 0.8, -p.size], [p.size, p.size * 0.7], [-p.size * 0.6, p.size]], p.color, '#f3ede0', 1);
    }
    ctx.restore();
  }
}

// ---------- Dibuix: terra ----------
function groundQuad(z0, z1, x0, x1, fill, y = 0) {
  z0 = Math.max(z0, camZ + 0.3);
  if (z1 <= z0) return;
  const a = P(x0, y, z0), b = P(x1, y, z0), c = P(x1, y, z1), d = P(x0, y, z1);
  if (Math.min(a.y, d.y) > H + 2) return;
  poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], fill);
}

function dimSides(z0, z1) {
  groundQuad(z0, z1, -40, -6.5, 'rgba(10,8,6,0.28)');
  groundQuad(z0, z1, 6.5, 40, 'rgba(10,8,6,0.28)');
}

function drawPanotArea(z0, z1) {
  const T = 0.5;
  const k = T / PANOT_PX;
  for (let z = z0; z < z1 - 0.001; z += T) {
    const cz = z + T / 2;
    const dz = cz - camZ;
    if (dz < 0.6) continue;
    const yRow = HOR + F * CAM_H / dz;
    if (yRow > H + 80 || yRow < HOR) continue;
    const half = (W / 2) * dz / F + 1;
    const x0 = Math.floor((camX - half) / T) * T;
    for (let x = x0; x < camX + half; x += T) {
      const cx = x + T / 2;
      const rx = cx - camX;
      const sx = W / 2 + F * rx / dz;
      const a = F / dz, c = -F * rx / (dz * dz), d = -F * CAM_H / (dz * dz);
      ctx.setTransform(DPR * a * k, 0, DPR * c * k, DPR * d * k, DPR * sx, DPR * yRow);
      const ix = Math.round(cx / T), iz = Math.round(cz / T);
      const v = ((ix * 73856093) ^ (iz * 19349663)) & 3;
      ctx.drawImage(panotTiles[v], -PANOT_PX / 2, -PANOT_PX / 2);
    }
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function drawSea() {
  const near = 6.5 - camZ > 0.3 ? Math.min(H, P(0, 0, 6.5).y) : H;
  const g = ctx.createLinearGradient(0, HOR, 0, Math.max(near, HOR + 50));
  g.addColorStop(0, '#8dbcd8');
  g.addColorStop(0.25, '#3f8fc0');
  g.addColorStop(1, '#17598f');
  ctx.fillStyle = g;
  ctx.fillRect(0, HOR, W, near - HOR);
  const sunX = 190 * W / SKY_W;
  const rg = ctx.createRadialGradient(sunX, HOR + 8, 2, sunX, HOR + 8, 120);
  rg.addColorStop(0, 'rgba(255,240,200,0.55)');
  rg.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(sunX - 130, HOR, 260, 60);
  for (const w of WAVES) {
    if (w.z - camZ < 0.6) continue;
    const p = P(w.x + Math.sin(clock * 0.7 + w.ph) * 0.18, 0, w.z);
    if (p.y < HOR + 1 || p.y > near || p.x < -60 || p.x > W + 60) continue;
    const len = w.len * p.s;
    const bob = Math.sin(clock * 1.6 + w.ph) * p.s * 0.03;
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + 0.25 * Math.min(1, p.s / 60)})`;
    ctx.lineWidth = Math.max(0.6, p.s * 0.035);
    ctx.beginPath();
    ctx.moveTo(p.x - len / 2, p.y + bob);
    ctx.quadraticCurveTo(p.x, p.y + bob - p.s * 0.05, p.x + len / 2, p.y + bob);
    ctx.stroke();
  }
}

// ---------- Dibuix: objectes amb volum ----------
function topFace(xc, zc, x0, x1, y, depth, fill, flip) {
  if (flip) { const t = x0; x0 = -x1; x1 = -t; }
  const zn = Math.max(zc - depth / 2, camZ + 0.3), zf = zc + depth / 2;
  if (zf <= zn) return;
  const a = P(xc + x0, y, zn), b = P(xc + x1, y, zn), c = P(xc + x1, y, zf), d = P(xc + x0, y, zf);
  poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], fill);
}

// Perfil lateral (en caselles, base a y=0, amunt negatiu) dibuixat al pla davanter de l'objecte.
function sprite(xc, z, fn, flip) {
  const p = P(xc, 0, z);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(p.s, p.s);
  if (flip) ctx.scale(-1, 1);
  fn();
  ctx.restore();
}

function wheel(x, r, hub) {
  circle(x, -r, r, '#141414');
  circle(x, -r, r * 0.5, hub);
  circle(x, -r, r * 0.15, '#333');
}

function drawTaxi() {
  const h = 0.75;
  rrect(-h + 0.03, -0.38, 1.44, 0.27, 0.07, '#16171a');
  poly([[-0.48, -0.37], [-0.32, -0.58], [0.3, -0.58], [0.48, -0.37]], '#16171a');
  poly([[-0.41, -0.39], [-0.28, -0.54], [-0.03, -0.54], [-0.03, -0.39]], '#8fb5cf');
  poly([[0.02, -0.39], [0.02, -0.54], [0.27, -0.54], [0.4, -0.39]], '#8fb5cf');
  rect(-0.44, -0.36, 0.88, 0.2, '#f2c230');
  line(0, -0.36, 0, -0.16, '#16171a', 0.015);
  rect(-0.07, -0.63, 0.14, 0.05, '#3ddc6a');
  rect(h - 0.07, -0.32, 0.05, 0.06, '#fff3b0');
  rect(-h + 0.03, -0.32, 0.04, 0.06, '#c62828');
  wheel(-0.47, 0.12, '#9a9a9a');
  wheel(0.47, 0.12, '#9a9a9a');
}

function drawTouristBus(seed) {
  const red = '#d62f2a';
  rrect(-1.58, -0.8, 3.16, 0.68, 0.06, red);
  rect(-1.25, -0.72, 2.15, 0.3, '#2a2f36');
  for (let x = -0.95; x < 0.9; x += 0.42) line(x, -0.72, x, -0.42, red, 0.03);
  rect(0.95, -0.72, 0.2, 0.58, '#2a2f36');
  line(1.05, -0.72, 1.05, -0.14, '#555', 0.012);
  rect(1.3, -0.78, 0.26, 0.42, '#252b33');
  circle(1.42, -0.55, 0.06, '#f0c9a0');
  rect(1.36, -0.5, 0.12, 0.12, '#e7a0b8');
  rect(-1.58, -1.04, 3.16, 0.26, red);
  poly([[0.1, -1.04], [1.22, -1.04], [1.22, -0.8], [0.42, -0.8]], '#5fae3a');
  rect(1.3, -1.42, 0.27, 0.64, '#252b33');
  rrect(0.95, -1.5, 0.64, 0.08, 0.04, '#1d1d1f');
  const r = rng(seed);
  const skins = ['#f0c9a0', '#d9a77a', '#a8754a', '#f3d3b5'];
  const shirts = ['#3e9ad6', '#f2c230', '#ffffff', '#4fa35a', '#e8762d', '#c93c2b'];
  const wave = Math.sin(clock * 5 + seed) * 0.04;
  for (let x = -1.42; x < 1.15; x += 0.22 + r() * 0.06) {
    rect(x - 0.06, -1.16, 0.12, 0.13, shirts[Math.floor(r() * shirts.length)]);
    circle(x, -1.22, 0.06, skins[Math.floor(r() * skins.length)]);
    if (r() < 0.25) line(x + 0.05, -1.14, x + 0.12 + wave, -1.42, skins[0], 0.035);
  }
  line(-1.55, -1.25, 1.28, -1.25, '#e8c53a', 0.03);
  for (let x = -1.5; x < 1.3; x += 0.32) line(x, -1.04, x, -1.25, '#e8c53a', 0.02);
  rect(1.52, -0.3, 0.05, 0.07, '#fff3b0');
  wheel(-1.15, 0.17, red);
  wheel(-0.78, 0.17, red);
  wheel(1.0, 0.17, red);
}

function drawArticulated() {
  const silver = '#d4cfc7', glass = '#2a2f37', roof = '#2b2b2e', red = '#cf262b';
  for (const [a, b] of [[-2.3, -0.58], [-0.3, 2.3]]) {
    rrect(a, -1.02, b - a, 0.9, 0.05, silver);
    rect(a, -0.88, b - a, 0.44, glass);
    rect(a, -1.02, b - a, 0.14, roof);
    line(a + 0.05, -0.95, b - 0.05, -0.95, red, 0.025);
    rect(a + 0.15, -1.08, 0.5, 0.06, '#bdb8b0');
    for (let x = a + 0.45; x < b - 0.2; x += 0.5) line(x, -0.86, x, -0.46, '#1d2128', 0.02);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.03;
    for (let x = a + 0.2; x < b; x += 0.7) { ctx.beginPath(); ctx.moveTo(x, -0.86); ctx.lineTo(x + 0.25, -0.46); ctx.stroke(); }
  }
  rect(-0.58, -0.98, 0.28, 0.82, '#1b1b1d');
  for (let x = -0.55; x < -0.32; x += 0.045) line(x, -0.96, x, -0.18, '#3a3a3d', 0.015);
  poly([[1.95, -0.12], [2.3, -0.12], [2.32, -0.5], [1.95, -0.5]], red);
  rect(2.06, -0.96, 0.24, 0.46, '#20252c');
  rect(2.08, -0.96, 0.2, 0.06, '#ffb347');
  rect(2.27, -0.26, 0.04, 0.06, '#fff3b0');
  wheel(-1.75, 0.16, '#9a9a9a');
  wheel(0.55, 0.16, '#9a9a9a');
  wheel(1.7, 0.16, '#9a9a9a');
}

function drawRider(x, top, shirt) {
  line(x - 0.03, -0.45, x + 0.04, top, shirt, 0.14);
  circle(x + 0.07, top - 0.1, 0.075, '#e9c39b');
  ctx.beginPath();
  ctx.arc(x + 0.07, top - 0.11, 0.08, Math.PI, 0);
  ctx.fillStyle = '#ffd23f';
  ctx.fill();
}

function drawBici() {
  for (const x of [-0.3, 0.3]) circle(x, -0.17, 0.16, null, '#1b1b1b', 0.035);
  poly([[-0.3, -0.17], [0, -0.17], [0.12, -0.44], [-0.12, -0.44]], null, '#d1352b', 0.04);
  line(0.12, -0.44, 0.3, -0.17, '#d1352b', 0.04);
  line(0.12, -0.44, 0.2, -0.55, '#333', 0.03);
  drawRider(-0.08, -0.85, '#3a6ea5');
  line(0.0, -0.75, 0.2, -0.55, '#3a6ea5', 0.05);
  const a = clock * 8;
  line(0, -0.17, Math.cos(a) * 0.08, -0.17 + Math.sin(a) * 0.08, '#2b2b40', 0.06);
  line(-0.06, -0.47, Math.cos(a) * 0.08, -0.17 + Math.sin(a) * 0.08, '#2b2b40', 0.06);
}

function drawPatinet() {
  rect(-0.3, -0.11, 0.55, 0.05, '#3c3c3c');
  circle(-0.28, -0.06, 0.06, '#141414');
  circle(0.28, -0.06, 0.06, '#141414');
  line(0.28, -0.08, 0.22, -0.82, '#222', 0.03);
  line(0.15, -0.82, 0.3, -0.82, '#222', 0.03);
  line(-0.08, -0.11, -0.05, -0.45, '#2b2b40', 0.06);
  drawRider(-0.05, -0.85, '#8a3fa0');
  line(0.0, -0.75, 0.22, -0.8, '#8a3fa0', 0.05);
}

function foam(x0, x1) {
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let x = x0; x < x1; x += 0.18) {
    ctx.beginPath();
    ctx.ellipse(x, Math.sin(clock * 6 + x * 9) * 0.01, 0.14, 0.035, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGolondrina() {
  foam(-1.7, -1.2);
  poly([[-1.3, -0.36], [1.3, -0.42], [1.18, -0.1], [1.0, 0.03], [-1.24, 0.03]], '#f6f4ee');
  poly([[-1.26, -0.1], [1.18, -0.1], [1.0, 0.03], [-1.24, 0.03]], '#1f5fa8');
  line(-1.3, -0.36, 1.3, -0.42, '#1f5fa8', 0.04);
  for (const x of [-0.55, 0.35]) { ctx.beginPath(); ctx.ellipse(x, -0.2, 0.05, 0.09, 0, 0, Math.PI * 2); ctx.fillStyle = '#1b3f73'; ctx.fill(); }
  let k = 0;
  for (let x = -0.75; x < 1.0; x += 0.3) rect(x + 0.03, -0.5, 0.22, 0.06, k++ % 2 ? '#f2c230' : '#3e7fc2');
  for (let x = -0.78; x <= 1.05; x += 0.3) line(x, -0.37, x, -0.8, '#2a6fb5', 0.04);
  rect(-1.0, -0.86, 2.12, 0.07, '#f6f4ee');
  for (let x = -0.7; x < 1.05; x += 0.14) {
    circle(x, -0.93, 0.06, '#f07a2a');
    circle(x, -0.93, 0.03, '#f6f4ee');
  }
  rect(-1.27, -1.1, 0.45, 0.74, '#f6f4ee');
  rect(-1.22, -1.0, 0.35, 0.18, '#2a3a4a');
  rect(-1.3, -1.14, 0.51, 0.05, '#e2dfd6');
  circle(1.3, -0.32, 0.08, '#f07a2a');
}

const FERRY_SQUASH = 0.62; // ferri baix i allargat perquè no tapi la filera del fons

function drawFerry() {
  foam(-3.6, -2.7);
  ctx.scale(1, FERRY_SQUASH);
  poly([[-2.9, -0.62], [2.55, -0.62], [2.95, -0.7], [2.7, -0.2], [2.4, 0.04], [-2.85, 0.04]], '#f7f7f4');
  poly([[-2.9, -0.62], [-1.65, -0.62], [-1.95, 0.04], [-2.85, 0.04]], '#2f8f84');
  poly([[-2.86, -0.06], [2.55, -0.06], [2.4, 0.04], [-2.85, 0.04]], '#c8322b');
  rect(-2.2, -1.32, 4.3, 0.7, '#f7f7f4');
  rect(-2.2, -1.38, 4.3, 0.06, '#3b6fb0');
  for (let x = -2.05; x < 2.0; x += 0.18) rect(x, -1.0, 0.08, 0.06, '#24303c');
  for (let x = -1.9; x < 1.2; x += 0.3) rect(x, -0.78, 0.06, 0.05, '#24303c');
  rect(1.35, -1.6, 0.85, 0.28, '#f7f7f4');
  rect(1.4, -1.5, 0.78, 0.07, '#24303c');
  line(1.75, -1.6, 1.75, -2.1, '#9a9a9a', 0.03);
  line(1.62, -1.95, 1.88, -1.95, '#9a9a9a', 0.02);
  poly([[-2.62, -1.36], [-1.95, -1.36], [-2.0, -1.9], [-2.5, -1.9]], '#2f8f84');
  rect(-2.53, -1.72, 0.5, 0.08, '#f2c230');
  for (let x = -2.5; x < -2.05; x += 0.1) rect(x, -1.72, 0.05, 0.08, '#1d1d1d');
  for (const x of [-0.5, 0.6]) { ctx.beginPath(); ctx.ellipse(x, -1.08, 0.26, 0.07, 0, 0, Math.PI * 2); ctx.fillStyle = '#f07a2a'; ctx.fill(); }
}

function drawPadel() {
  ctx.beginPath();
  ctx.ellipse(0, -0.02, 0.8, 0.04, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#f5efe0';
  ctx.fill();
  line(-0.6, -0.03, 0.6, -0.03, '#e8762d', 0.02);
  line(-0.08, -0.05, -0.08, -0.45, '#2b2b40', 0.05);
  line(0.04, -0.05, 0.02, -0.45, '#2b2b40', 0.05);
  rect(-0.12, -0.82, 0.18, 0.38, '#1f8a8a');
  circle(-0.02, -0.92, 0.08, '#e9c39b');
  const sw = Math.sin(clock * 3) * 0.12;
  line(0.2 + sw, -1.05, 0.45 + sw, -0.02, '#3a2a1a', 0.025);
  ctx.beginPath();
  ctx.ellipse(0.45 + sw, -0.06, 0.03, 0.08, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = '#3a2a1a';
  ctx.fill();
  line(0.05, -0.72, 0.28 + sw, -0.75, '#1f8a8a', 0.05);
}

function drawBuoys(n, depth, len) {
  const stepX = len / n;
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + stepX * (k + 0.5);
    const r = 0.3;
    const y = -0.18 + depth * 0.32 + Math.sin(clock * 2 + k) * 0.015;
    if (depth > 0) {
      for (const rr of [0.42, 0.58]) {
        ctx.beginPath();
        ctx.ellipse(x, 0, rr + depth * 0.1, 0.06, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * depth})`;
        ctx.lineWidth = 0.02;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.globalAlpha *= 1 - 0.7 * depth;
    ctx.beginPath();
    ctx.rect(x - 0.5, -1, 1, 1);
    ctx.clip();
    circle(x, y, r, patBuoy, '#7a2a1a', 0.025);
    circle(x - 0.1, y - 0.1, 0.08, 'rgba(255,255,255,0.4)');
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(x, 0, 0.3, 0.05, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.02;
    ctx.stroke();
  }
}

function drawTree() {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(0.15, 0, 0.6, 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  rect(-0.08, -1.5, 0.16, 1.5, '#cdc4ad');
  const r = rng(77);
  for (let i = 0; i < 10; i++) rect(-0.08 + r() * 0.1, -1.4 + r() * 1.3, 0.06, 0.08, '#a29a80');
  for (const [x, y, rr, c] of [[-0.35, -1.85, 0.42, '#3f6a32'], [0.3, -1.9, 0.45, '#4d7a3a'], [0, -2.25, 0.5, '#5b8a3f'], [-0.1, -1.7, 0.4, '#6a9a45'], [0.4, -2.3, 0.32, '#4d7a3a']]) circle(x, y, rr, c);
}

function drawLaneItem(lane, it, back) {
  // back = quantes files queda per darrere del drac (negatiu si és davant)
  const behind = back > 0.01;
  const len = lane.len;
  const xc = it.x + len / 2;
  const z = lane.z;
  if (z - camZ < 0.9) return;
  const p = P(xc, 0, z);
  const halfPx = (len / 2 + 0.6) * p.s;
  if (p.x + halfPx < 0 || p.x - halfPx > W || p.y - 2.2 * p.s > H) return;
  const flip = lane.speed < 0;
  const tops = !behind;
  // fora del tauler (|x| > 6.5) els objectes es veuen esvaïts
  const outside = Math.abs(xc) - len / 2 > 6.5;
  // la fila just de darrere es veu prou clara per poder-hi tornar
  const fade = behind ? (back < 1.2 ? 0.8 : 0.4) : 1;
  ctx.globalAlpha = outside ? fade * 0.45 : fade;
  switch (lane.kind) {
    case 'taxi':
      if (tops) {
        topFace(xc, z - 0.1, -0.72, 0.72, 0.38, 0.4, '#45464c', flip);
        topFace(xc, z - 0.1, -0.3, 0.3, 0.58, 0.36, '#2c2d31', flip);
      }
      sprite(xc, z - 0.3, drawTaxi, flip);
      break;
    case 'tourist':
      // sostres prims: amb més fondària la perspectiva els deforma massa
      if (tops) {
        topFace(xc, z - 0.15, -1.58, 1.58, 1.04, 0.2, '#9c2823', flip);
        topFace(xc, z - 0.15, 0.95, 1.58, 1.5, 0.2, '#2c2c30', flip);
      }
      sprite(xc, z - 0.25, () => drawTouristBus(it.seed), flip);
      break;
    case 'artic':
      if (tops) topFace(xc, z - 0.15, -2.3, 2.3, 1.02, 0.2, '#6a6a70', flip);
      sprite(xc, z - 0.25, drawArticulated, flip);
      break;
    case 'bici': sprite(xc, z - 0.05, drawBici, flip); break;
    case 'patinet': sprite(xc, z - 0.05, drawPatinet, flip); break;
    case 'golondrina':
      if (tops) {
        topFace(xc, z - 0.1, -1.27, 1.25, 0.37, 0.5, '#c99a62', flip);
        topFace(xc, z - 0.1, -1.0, 1.12, 0.86, 0.45, '#dedad0', flip);
      }
      sprite(xc, z - 0.35, drawGolondrina, flip);
      break;
    case 'ferry':
      if (tops) {
        topFace(xc, z - 0.15, -2.85, 2.7, 0.62 * FERRY_SQUASH, 0.7, '#3b6fb0', flip);
        topFace(xc, z - 0.2, -2.2, 2.1, 1.38 * FERRY_SQUASH, 0.6, '#4a7fc0', flip);
      }
      sprite(xc, z - 0.5, drawFerry, flip);
      break;
    case 'padel': sprite(xc, z - 0.1, drawPadel, flip); break;
    case 'buoys': sprite(xc, z, () => drawBuoys(lane.count, sinkDepth(it), len), false); break;
  }
  ctx.globalAlpha = 1;
}

// ---------- El drac de trencadís ----------
const ANGLES = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 };

function drawDragon(x, y, z, angle, scl, groundY) {
  if (z - camZ < 0.8) return;
  // ombra a terra o sobre la plataforma
  const g = P(x, groundY, z);
  const kg = g.s / 48 * scl;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(g.x + 2 * kg, g.y, 15 * kg, 7 * kg, 0, 0, Math.PI * 2);
  ctx.fill();

  const p = P(x, y, z);
  const k = p.s / 48 * scl;
  ctx.save();
  ctx.translate(p.x, p.y - 6 * k);
  ctx.scale(k * 1.05, k * 0.62);
  ctx.rotate(angle);
  ctx.strokeStyle = '#1d4a37';
  ctx.lineWidth = 1.5;
  ctx.fillStyle = patDragonPx;
  ctx.beginPath();
  ctx.moveTo(-5, 12);
  ctx.quadraticCurveTo(-3, 24, 9, 26);
  ctx.quadraticCurveTo(2, 20, 5, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2f7a4f';
  for (const [lx, ly, a] of [[-11, -6, -0.6], [11, -6, 0.6], [-11, 9, 0.6], [11, 9, -0.6]]) {
    ctx.beginPath();
    ctx.ellipse(lx, ly, 6, 3.2, a, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = patDragonPx;
  ctx.beginPath();
  ctx.ellipse(0, 3, 10, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -13, 8, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8762d';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(0, -6 + i * 5, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const ex of [-4.5, 4.5]) {
    circle(ex, -16, 2.8, '#fff', '#1d4a37', 0.8);
    circle(ex, -17, 1.3, '#111');
  }
  ctx.restore();
}

function drawPlayer() {
  const show = state === 'playing' || state === 'paused' || state === 'title';
  if (!show) return;
  const t = player.hopping ? Math.min(1, player.hopT) : 0;
  const lane = laneByZ[player.hopping ? player.toZ : player.z];
  const ground = player.hopping
    ? lerp(player.fromRideY, lane && lane.type === 'sea' ? lane.ride : 0, t)
    : player.rideY;
  drawDragon(player.x, playerY(), visualZ(), ANGLES[player.dir], 1, ground);
}

// ---------- Escena ----------
function drawBanner(text, sub) {
  ctx.save();
  ctx.fillStyle = 'rgba(29,26,22,0.72)';
  ctx.fillRect(0, H / 2 - 56, W, sub ? 118 : 96);
  ctx.fillStyle = pattern(ctx, texMix, 1);
  ctx.fillRect(0, H / 2 - 60, W, 5);
  ctx.fillRect(0, H / 2 + (sub ? 62 : 40), W, 5);
  ctx.fillStyle = '#f3ede0';
  ctx.font = 'bold 50px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2 - 8);
  if (sub) {
    ctx.font = '22px Georgia, serif';
    ctx.fillStyle = '#cbbd9f';
    ctx.fillText(sub, W / 2, H / 2 + 36);
  }
  ctx.restore();
}

function drawSky() {
  const bandH = (SKY_HOR + 2) * W / SKY_W;
  const top = HOR + 2 - bandH;
  if (top > 0) {
    // en vertical el cel és més alt: s'allarga per dalt amb un blau més intens
    const g = ctx.createLinearGradient(0, 0, 0, top + 1);
    g.addColorStop(0, '#3f7fc4');
    g.addColorStop(1, '#6fa9db');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, top + 1);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (const [x, y, s] of [[0.22, 0.35, 1], [0.7, 0.6, 1.2], [0.9, 0.2, 0.7]]) {
      for (const [dx, dy, r] of [[0, 0, 26], [24, 6, 20], [-22, 8, 18], [44, 12, 14]]) {
        ctx.beginPath();
        ctx.ellipse(x * W + dx * s, y * top + dy * s, r * s * 1.4, r * s * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.drawImage(skyCanvas, 0, top, W, bandH);
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawSky();
  drawSea();

  // terrassa i façana de la Pedrera
  if (GOAL_Z + 0.6 - camZ > 0.5) {
    groundQuad(11.5, 12.6, -6.5, 6.5, '#e2d6bb', 0.25);
    const a = P(-6.5, 0, 11.5), b = P(6.5, 0, 11.5), c = P(6.5, 0.25, 11.5), d = P(-6.5, 0.25, 11.5);
    if (11.5 - camZ > 0.3) poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], '#bfae8c');
    const p = P(-6.5, 0.25, 12.6);
    ctx.drawImage(facadeCanvas, p.x, p.y - FAC_H * p.s, FAC_W * p.s, FAC_H * p.s);
    const pulse = 0.5 + 0.5 * Math.sin(clock * 4);
    filled.forEach((f, i) => {
      if (f) {
        drawDragon(SLOT_X[i], 0.3, 12.3, Math.PI, 0.85, 0.25);
        return;
      }
      // nínxol buit: llum que batega a dins i una marca daurada a terra
      const n = P(SLOT_X[i], 0.25 + 0.45, 12.6);
      const rg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, 0.7 * n.s);
      rg.addColorStop(0, `rgba(255,214,110,${0.35 + 0.35 * pulse})`);
      rg.addColorStop(1, 'rgba(255,214,110,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(n.x - 0.7 * n.s, n.y - 0.7 * n.s, 1.4 * n.s, 1.4 * n.s);
      const m = P(SLOT_X[i], 0.25, 12.1);
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, 0.42 * m.s, 0.42 * m.s * 0.28, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242,194,48,${0.25 + 0.3 * pulse})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,0.8)';
      ctx.lineWidth = Math.max(1, 0.03 * m.s);
      ctx.stroke();
    });
  }

  const pz = visualZ();

  // mar, del fons cap endavant
  for (let i = lanes.length - 1; i >= 0; i--) {
    const lane = lanes[i];
    if (lane.type !== 'sea') continue;
    for (const it of lane.items) drawLaneItem(lane, it, pz - lane.z);
  }

  // passeig del mig
  drawPanotArea(5.5, 6.5);
  groundQuad(6.42, 6.5, -40, 40, '#c8bba0');
  dimSides(5.5, 6.5);
  for (const tx of [-6.95, 6.95]) if (6.3 - camZ > 1) sprite(tx, 6.3, drawTree, false);

  // carretera
  for (let i = lanes.length - 1; i >= 0; i--) {
    const lane = lanes[i];
    if (lane.type !== 'road') continue;
    const z = lane.z;
    if (z + 0.5 - camZ < 0.3) continue;
    groundQuad(z - 0.5, z + 0.5, -40, 40, '#3a3c41');
    if (lane.bike) groundQuad(z - 0.45, z + 0.45, -40, 40, 'rgba(76,140,90,0.32)');
    if (z > 1) for (let x = -24; x < 24; x += 1) groundQuad(z - 0.53, z - 0.47, x, x + 0.55, 'rgba(235,228,210,0.8)');
    dimSides(z - 0.5, z + 0.5);
    for (const it of lane.items) drawLaneItem(lane, it, pz - z);
  }
  groundQuad(5.47, 5.53, -40, 40, '#cfc5b0');

  // vorera de sortida
  drawPanotArea(-3, 0.5);
  groundQuad(0.47, 0.53, -40, 40, '#cfc5b0');
  dimSides(-3, 0.5);
  for (const tx of [-6.95, 6.95]) if (0.3 - camZ > 1) sprite(tx, 0.3, drawTree, false);

  drawPlayer();
  drawParticles();

  if (state === 'dying') drawBanner(bannerText);
  else if (state === 'levelup') drawBanner(bannerText, 'Ara tot va més de pressa...');
  else if (state === 'paused') drawBanner('Pausa', IS_TOUCH ? 'Toca la pantalla per continuar' : 'Prem P per continuar');
}

// ---------- HUD ----------
const el = {
  score: document.getElementById('score'),
  best: document.getElementById('best'),
  level: document.getElementById('level'),
  lives: document.getElementById('lives'),
  timebar: document.getElementById('timebar'),
  overlay: document.getElementById('overlay'),
  cardTitle: document.getElementById('card-title'),
  cardOver: document.getElementById('card-over'),
  mute: document.getElementById('btn-mute'),
  pause: document.getElementById('btn-pause'),
};
const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', IS_TOUCH);
const hudCache = {};

function setText(key, node, value) {
  if (hudCache[key] !== value) {
    hudCache[key] = value;
    node.textContent = value;
  }
}

function updateHud() {
  setText('score', el.score, String(score));
  setText('best', el.best, String(Math.max(best, score)));
  setText('level', el.level, String(level));
  if (hudCache.lives !== lives) {
    hudCache.lives = lives;
    el.lives.innerHTML = '';
    for (let i = 0; i < lives; i++) {
      const s = document.createElement('span');
      s.className = 'life';
      el.lives.appendChild(s);
    }
  }
  const pct = clamp(timeLeft / TIME_LIMIT, 0, 1) * 100;
  el.timebar.style.width = pct.toFixed(1) + '%';
  el.timebar.classList.toggle('low', timeLeft < 8);
  setText('pause', el.pause, state === 'paused' ? 'Continua' : 'Pausa');
}

function showOverlay(which) {
  el.overlay.classList.toggle('hidden', !which);
  el.cardTitle.classList.toggle('hidden', which !== 'title');
  el.cardOver.classList.toggle('hidden', which !== 'over');
}

// ---------- So (Web Audio) ----------
let actx = null;

function tone(freq, dur, type = 'square', vol = 0.05, slide = 0, delay = 0) {
  if (muted) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime + delay;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(actx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  } catch (e) { /* sense àudio */ }
}

function sfx(name) {
  switch (name) {
    case 'hop': tone(520, 0.06, 'square', 0.035, 220); break;
    case 'splash': tone(420, 0.4, 'sawtooth', 0.04, -330); break;
    case 'crash': tone(140, 0.35, 'sawtooth', 0.06, -90); break;
    case 'home': [660, 880, 1100].forEach((f, i) => tone(f, 0.12, 'triangle', 0.06, 0, i * 0.09)); break;
    case 'level': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.06, 0, i * 0.11)); break;
    case 'start': [392, 523, 659].forEach((f, i) => tone(f, 0.1, 'triangle', 0.05, 0, i * 0.08)); break;
    case 'over': [440, 349, 294, 220].forEach((f, i) => tone(f, 0.22, 'triangle', 0.06, 0, i * 0.18)); break;
  }
}

function toggleMute() {
  muted = !muted;
  el.mute.textContent = muted ? 'So: desactivat' : 'So: activat';
}

function togglePause() {
  if (state === 'playing' || state === 'dying' || state === 'levelup') {
    pausedFrom = state;
    state = 'paused';
  } else if (state === 'paused') {
    state = pausedFrom;
  }
}

// ---------- Controls ----------
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

document.addEventListener('keydown', (e) => {
  const dir = KEYMAP[e.code];
  if (dir) {
    e.preventDefault();
    if (!e.repeat) input(dir);
  } else if (e.code === 'Space' || e.code === 'Enter') {
    if (state === 'title' || state === 'gameover') {
      e.preventDefault();
      startGame();
    }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    togglePause();
  } else if (e.code === 'KeyM') {
    toggleMute();
  }
});

// Pantalla tàctil: lliscar el dit fa saltar cap a aquella banda; un toc fa saltar endavant.
// Funciona a tota la pantalla mentre es juga (no cal encertar el tauler).
const SWIPE_MIN = 24; // píxels
let touch = null;

function swipeDir(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}
function findTouch(list) {
  for (const t of list) if (touch && t.identifier === touch.id) return t;
  return null;
}
function inGame() {
  return state === 'playing' || state === 'dying' || state === 'levelup' || state === 'paused';
}

document.addEventListener('touchstart', (e) => {
  if (!inGame() || touch) return;
  if (e.target.closest && e.target.closest('button')) return;
  const t = e.changedTouches[0];
  touch = { id: t.identifier, x: t.clientX, y: t.clientY, done: false };
  e.preventDefault();
}, { passive: false });

document.addEventListener('touchmove', (e) => {
  if (!touch) return;
  e.preventDefault();
  const t = findTouch(e.changedTouches);
  if (!t || touch.done || state === 'paused') return;
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  if (Math.hypot(dx, dy) >= SWIPE_MIN) {
    // el salt surt quan el dit encara es mou: resposta més ràpida
    touch.done = true;
    input(swipeDir(dx, dy));
  }
}, { passive: false });

document.addEventListener('touchend', (e) => {
  const t = findTouch(e.changedTouches);
  if (!t) return;
  e.preventDefault();
  const done = touch.done;
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  touch = null;
  if (state === 'paused') { togglePause(); return; }
  if (done) return;
  input(Math.hypot(dx, dy) >= SWIPE_MIN ? swipeDir(dx, dy) : 'up');
}, { passive: false });

document.addEventListener('touchcancel', () => { touch = null; });

document.getElementById('btn-start').addEventListener('click', startGame);
document.getElementById('btn-again').addEventListener('click', startGame);
el.mute.addEventListener('click', toggleMute);
el.pause.addEventListener('click', togglePause);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});

// ---------- Bucle principal ----------
function updateCamera(dt) {
  const target = clamp(visualZ() - CAM_BACK, START_Z - CAM_BACK, CAM_MAX_Z);
  camZ += (target - camZ) * Math.min(1, dt * 5);
  const targetX = clamp(player.x, -CAMX_MAX, CAMX_MAX);
  camX += (targetX - camX) * Math.min(1, dt * 6);
}

function update(dt) {
  if (state === 'paused') return;
  clock += dt;
  updateLanes(dt);
  updateParticles(dt);

  if (state === 'playing') {
    if (player.riding) {
      const dx = player.riding * dt;
      if (player.hopping) {
        player.hopStartX += dx;
        player.hopTargetX += dx;
      }
      player.x += dx;
    }
    if (player.hopping) {
      player.hopT += dt / HOP_TIME;
      player.x = lerp(player.hopStartX, player.hopTargetX, Math.min(1, player.hopT));
      if (player.hopT >= 1) land();
    }
    if (state === 'playing') {
      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft = 0;
        die('time');
      } else {
        checkCollisions();
      }
    }
  } else if (state === 'dying') {
    deathTimer -= dt;
    if (deathTimer <= 0) {
      lives -= 1;
      if (lives <= 0) {
        lives = 0;
        gameOver();
      } else {
        state = 'playing';
        resetPlayer();
      }
    }
  } else if (state === 'levelup') {
    bannerTimer -= dt;
    if (bannerTimer <= 0) {
      level += 1;
      applyLevelSpeed();
      filled = [false, false, false, false, false];
      resetPlayer();
      state = 'playing';
    }
  }
  if (state !== 'dying') updateCamera(dt);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  updateHud();
  requestAnimationFrame(frame);
}

// ---------- Mida de la pantalla ----------
// Vertical si la finestra és més alta que ampla. El tauler s'ajusta perquè hi càpiga sencer.
const stageEl = document.querySelector('.stage');
const appEl = document.querySelector('.app');
const timerEl = document.querySelector('.timer');

function fitStage() {
  const name = window.innerHeight > window.innerWidth * 1.05 ? 'portrait' : 'landscape';
  document.body.classList.toggle('portrait', name === 'portrait');
  stageEl.style.width = '100%';
  const full = stageEl.offsetWidth;
  const other = appEl.offsetHeight - stageEl.offsetHeight;
  const avail = Math.max(200, window.innerHeight - other);
  applyLayout(name, avail / full);
  stageEl.style.aspectRatio = `${W} / ${H}`;
  const w = Math.max(220, Math.min(full, avail * W / H));
  stageEl.style.width = w + 'px';
  timerEl.style.width = w + 'px';
}

let fitPending = false;
function scheduleFit() {
  if (fitPending) return;
  fitPending = true;
  requestAnimationFrame(() => { fitPending = false; fitStage(); });
}
window.addEventListener('resize', scheduleFit);
window.addEventListener('orientationchange', () => setTimeout(fitStage, 150));

buildLanes();
resetPlayer();
fitStage();
showOverlay('title');
updateHud();
requestAnimationFrame(frame);

// Accés per a proves automàtiques
window.__saltaDrac = {
  get state() { return state; },
  get score() { return score; },
  get lives() { return lives; },
  get filled() { return filled.slice(); },
  get camZ() { return camZ; },
  get camX() { return camX; },
  get layout() { return { name: layoutName, W, H, HOR, CAM_H, F }; },
  fitStage,
  player, lanes: () => lanes, startGame, input, render,
  step(seconds) { for (let t = 0; t < seconds; t += 1 / 60) update(1 / 60); },
};
