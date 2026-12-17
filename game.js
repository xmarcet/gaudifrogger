'use strict';

/* =========================================================
   Salta, Drac!  Un joc de creuar carrils amb aire de Gaudí.
   Tot el grafisme es dibuixa amb codi (canvas 2D).
   ========================================================= */

// ---------- Constants del tauler ----------
const TILE = 48;
const COLS = 13;
const ROWS = 13;
const W = COLS * TILE;
const H = ROWS * TILE;

const GOAL_ROW = 0;      // façana de la Pedrera amb els nínxols
const MEDIAN_ROW = 6;    // passeig amb panot
const START_ROW = 12;    // vorera de sortida
const SLOT_COLS = [1, 4, 6, 8, 11];
const TIME_LIMIT = 30;   // segons per vida
const HOP_TIME = 0.13;   // durada d'un salt
const START_LIVES = 3;

// ---------- Paletes de trencadís ----------
const PAL_MIX = ['#2f6db5', '#3e9ad6', '#f2c230', '#e8762d', '#c93c2b', '#4fa35a', '#86c46b', '#f5efe0', '#1f8a8a'];
const PAL_DRAGON = ['#2e8b57', '#4fb06a', '#9ccf5a', '#f2c230', '#2f6db5', '#3e9ad6', '#e8762d', '#1f8a8a'];
const PAL_BUOY = ['#c93c2b', '#e8762d', '#f2c230', '#f5efe0', '#a8322a', '#2f6db5'];

// ---------- Carrils ----------
// speed en píxels per segon (negatiu = cap a l'esquerra); len i spacing en caselles.
const LANE_DEFS = [
  { row: 11, type: 'road', kind: 'taxi',       len: 1.5, n: 3, spacing: 5,   speed: -60 },
  { row: 10, type: 'road', kind: 'bici',       len: 1,   n: 3, spacing: 5,   speed: 90 },
  { row: 9,  type: 'road', kind: 'bus',        len: 3,   n: 2, spacing: 8,   speed: -45 },
  { row: 8,  type: 'road', kind: 'patinet',    len: 1,   n: 2, spacing: 7.5, speed: 130 },
  { row: 7,  type: 'road', kind: 'tram',       len: 4,   n: 2, spacing: 9,   speed: -55 },
  { row: 5,  type: 'sea',  kind: 'boies',      len: 2,   n: 4, spacing: 4,   speed: -55, sink: true },
  { row: 4,  type: 'sea',  kind: 'llagut',     len: 2.5, n: 3, spacing: 5.5, speed: 50 },
  { row: 3,  type: 'sea',  kind: 'golondrina', len: 4.5, n: 2, spacing: 9,   speed: 75 },
  { row: 2,  type: 'sea',  kind: 'boies',      len: 3,   n: 3, spacing: 5.5, speed: -60, sink: true },
  { row: 1,  type: 'sea',  kind: 'padel',      len: 2,   n: 3, spacing: 5.5, speed: 65 },
];

// ---------- Canvas ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const DPR = Math.min(2, window.devicePixelRatio || 1);
canvas.width = W * DPR;
canvas.height = H * DPR;
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

// ---------- Utilitats ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

// Genera una textura de trencadís: peces irregulars amb junta blanca.
function makeTrencadis(palette, seed, size = 96, cells = 6) {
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
      pts[j][i] = [
        i * step + (edge ? 0 : (r() - 0.5) * step * 0.7),
        j * step + (edge ? 0 : (r() - 0.5) * step * 0.7),
      ];
    }
  }
  g.fillStyle = '#f3ede0';
  g.fillRect(0, 0, size, size);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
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
  }
  return c;
}

const texMix = makeTrencadis(PAL_MIX, 3, 96, 6);
const texDragon = makeTrencadis(PAL_DRAGON, 11, 64, 5);
const texBuoy = makeTrencadis(PAL_BUOY, 29, 48, 4);
const patDragon = ctx.createPattern(texDragon, 'repeat');
const patBuoy = ctx.createPattern(texBuoy, 'repeat');
const patMix = ctx.createPattern(texMix, 'repeat');

// ---------- Fons estàtic ----------
function drawHex(g, cx, cy, r) {
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 3;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
}

// Panot hexagonal, com el del Passeig de Gràcia.
function drawPanot(g, y0, h) {
  g.save();
  g.beginPath();
  g.rect(0, y0, W, h);
  g.clip();
  g.fillStyle = '#7f928b';
  g.fillRect(0, y0, W, h);
  const r = 13;
  const w = Math.sqrt(3) * r;
  for (let j = -1; y0 + j * 1.5 * r < y0 + h + r; j++) {
    const cy = y0 + j * 1.5 * r;
    const off = (((j % 2) + 2) % 2) * w / 2;
    for (let cx = -w; cx < W + w; cx += w) {
      const x = cx + off;
      drawHex(g, x, cy, r - 0.8);
      g.fillStyle = '#a9bab3';
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = '#6d807a';
      g.stroke();
      // relleu en espiral
      g.beginPath();
      g.arc(x, cy, r * 0.45, 0.3, Math.PI * 1.7);
      g.strokeStyle = '#8b9e97';
      g.lineWidth = 1.5;
      g.stroke();
      g.beginPath();
      g.arc(x + 1.5, cy - 1, 1.6, 0, Math.PI * 2);
      g.fillStyle = '#8b9e97';
      g.fill();
    }
  }
  g.restore();
}

// Xemeneia de la Pedrera ("guerrer") amb casc de trencadís.
function drawChimney(g, cx) {
  const base = TILE - 3;
  g.fillStyle = '#d9cbac';
  g.beginPath();
  g.moveTo(cx - 8, base);
  g.quadraticCurveTo(cx - 3, 30, cx - 6, 17);
  g.lineTo(cx + 6, 17);
  g.quadraticCurveTo(cx + 3, 30, cx + 8, base);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(120,100,70,0.55)';
  g.lineWidth = 1.2;
  g.stroke();
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    g.moveTo(cx - 7, 22 + k * 6);
    g.quadraticCurveTo(cx, 18 + k * 6, cx + 7, 24 + k * 6);
    g.stroke();
  }
  g.fillStyle = g.createPattern(texMix, 'repeat');
  g.beginPath();
  g.ellipse(cx, 12, 10, 8, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#8a7a5c';
  g.stroke();
  g.fillStyle = '#2b2620';
  g.fillRect(cx - 6, 11, 12, 2.5);
}

function drawFacade(g) {
  g.fillStyle = '#e7dcc3';
  g.fillRect(0, 0, W, TILE);
  // franges ondulades de pedra
  g.strokeStyle = 'rgba(150,130,100,0.35)';
  g.lineWidth = 1.5;
  for (let k = 0; k < 3; k++) {
    g.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const y = 10 + k * 13 + Math.sin(x / 38 + k * 1.3) * 4;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.fillStyle = 'rgba(90,70,40,0.35)';
  g.fillRect(0, TILE - 4, W, 4);

  // nínxols (finestres ondulades)
  for (const c of SLOT_COLS) {
    const cx = (c + 0.5) * TILE;
    g.beginPath();
    g.moveTo(cx - 21, TILE - 2);
    g.lineTo(cx - 21, 17);
    g.bezierCurveTo(cx - 21, 1, cx + 21, 1, cx + 21, 17);
    g.lineTo(cx + 21, TILE - 2);
    g.closePath();
    g.fillStyle = '#2b2620';
    g.fill();
    g.strokeStyle = '#cbbd9f';
    g.lineWidth = 3;
    g.stroke();
    // barana de ferro forjat
    g.strokeStyle = '#7a6d5a';
    g.lineWidth = 1.4;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.arc(cx + i * 8, TILE - 7, 3.5, Math.PI * 0.9, Math.PI * 2.1);
      g.stroke();
    }
  }

  const chimneys = [0.35, 3.0, 5.5, 7.5, 10.0, 12.65];
  for (const c of chimneys) drawChimney(g, c * TILE);
}

function buildBackground() {
  const c = document.createElement('canvas');
  c.width = W * DPR;
  c.height = H * DPR;
  const g = c.getContext('2d');
  g.scale(DPR, DPR);

  // carretera
  g.fillStyle = '#3a3c41';
  g.fillRect(0, 7 * TILE, W, 5 * TILE);
  const r = rng(7);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
    g.fillRect(r() * W, 7 * TILE + r() * 5 * TILE, 2, 2);
  }
  // carril bici
  g.fillStyle = 'rgba(76,140,90,0.28)';
  g.fillRect(0, 10 * TILE + 3, W, TILE - 6);
  // línies discontínues
  g.strokeStyle = 'rgba(235,228,210,0.75)';
  g.lineWidth = 2;
  g.setLineDash([18, 14]);
  for (let row = 8; row <= 11; row++) {
    g.beginPath();
    g.moveTo(0, row * TILE);
    g.lineTo(W, row * TILE);
    g.stroke();
  }
  g.setLineDash([]);

  drawPanot(g, MEDIAN_ROW * TILE, TILE);
  drawPanot(g, START_ROW * TILE, TILE);

  // voreres i moll
  g.fillStyle = '#cfc5b0';
  g.fillRect(0, 7 * TILE - 3, W, 3);
  g.fillRect(0, 12 * TILE, W, 3);
  g.fillStyle = '#b8a888';
  g.fillRect(0, MEDIAN_ROW * TILE, W, 4);

  drawFacade(g);
  return c;
}

const background = buildBackground();

// ---------- Estat del joc ----------
let state = 'title'; // title | playing | dying | levelup | paused | gameover
let pausedFrom = 'playing';
let lanes = [];
let laneByRow = [];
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
  x: 6.5 * TILE, row: START_ROW, fromRow: START_ROW, toRow: START_ROW,
  hopStartX: 0, hopTargetX: 0, hopT: 0, hopping: false,
  dir: 'up', riding: 0, maxRow: START_ROW, queued: null,
};

function buildLanes() {
  lanes = LANE_DEFS.map((d, li) => {
    const period = d.n * d.spacing * TILE;
    const offset = (li * 37) % (d.spacing * TILE);
    const items = [];
    for (let i = 0; i < d.n; i++) {
      items.push({
        x: i * d.spacing * TILE + offset,
        w: d.len * TILE,
        sinks: !!d.sink && i % 2 === 0,
        phase: i * 1.7 + li,
      });
    }
    return { ...d, baseSpeed: d.speed, period, items };
  });
  laneByRow = [];
  for (const l of lanes) laneByRow[l.row] = l;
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
      if (l.speed > 0 && it.x > W) it.x -= l.period;
      if (l.speed < 0 && it.x + it.w < 0) it.x += l.period;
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
  player.x = 6.5 * TILE;
  player.row = player.fromRow = player.toRow = START_ROW;
  player.hopping = false;
  player.hopT = 0;
  player.dir = 'up';
  player.riding = 0;
  player.maxRow = START_ROW;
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
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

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
  const toRow = clamp(player.row + d[1], 0, START_ROW);
  let toX = player.x + d[0] * TILE;
  if (d[0] !== 0 && (toX < TILE / 2 || toX > W - TILE / 2)) toX = player.x;
  if (toRow === player.row && toX === player.x) return;
  player.fromRow = player.row;
  player.toRow = toRow;
  player.row = toRow;
  player.hopStartX = player.x;
  player.hopTargetX = toX;
  player.hopT = 0;
  player.hopping = true;
  sfx('hop');
}

function land() {
  player.hopping = false;
  player.x = player.hopTargetX;
  if (player.row < player.maxRow) {
    score += 10 * (player.maxRow - player.row);
    player.maxRow = player.row;
  }
  if (player.row === GOAL_ROW) {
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
  SLOT_COLS.forEach((c, i) => {
    if (Math.abs(player.x - (c + 0.5) * TILE) < TILE * 0.5) idx = i;
  });
  if (idx < 0 || filled[idx]) {
    die('wall');
    return;
  }
  filled[idx] = true;
  score += 50 + Math.ceil(timeLeft) * 10;
  burst((SLOT_COLS[idx] + 0.5) * TILE, TILE / 2, 'sparkle');
  if (filled.every(Boolean)) {
    score += 1000;
    state = 'levelup';
    bannerTimer = 2.2;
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
  deathTimer = 1.3;
  bannerText = DEATH_TEXT[reason];
  const y = visualY() + TILE / 2;
  if (reason === 'sea') {
    burst(player.x, y, 'splash');
    sfx('splash');
  } else {
    burst(player.x, y, 'shatter');
    sfx('crash');
  }
}

function visualRow() {
  if (!player.hopping) return player.row;
  return player.hopT < 0.5 ? player.fromRow : player.toRow;
}

function visualY() {
  if (!player.hopping) return player.row * TILE;
  const t = Math.min(1, player.hopT);
  return lerp(player.fromRow, player.toRow, t) * TILE;
}

function checkCollisions() {
  // carretera
  const vr = visualRow();
  const road = laneByRow[vr];
  if (road && road.type === 'road') {
    const a = player.x - 13, b = player.x + 13;
    for (const it of road.items) {
      if (b > it.x + 4 && a < it.x + it.w - 4) {
        die('car');
        return;
      }
    }
  }
  // mar
  if (!player.hopping) {
    const sea = laneByRow[player.row];
    if (sea && sea.type === 'sea') {
      let on = null;
      for (const it of sea.items) {
        if (player.x >= it.x + 4 && player.x <= it.x + it.w - 4 && sinkDepth(it) < 0.8) {
          on = it;
          break;
        }
      }
      if (!on) {
        die('sea');
        return;
      }
      player.riding = sea.speed;
    } else {
      player.riding = 0;
    }
  }
  if (player.riding && (player.x < 0 || player.x > W)) die('sea');
}

// ---------- Partícules ----------
function burst(x, y, kind) {
  const n = kind === 'sparkle' ? 18 : kind === 'splash' ? 20 : 24;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = kind === 'sparkle' ? 60 + Math.random() * 90 : 70 + Math.random() * 150;
    let color;
    if (kind === 'splash') color = Math.random() < 0.5 ? '#e8f4ff' : '#7cc2ec';
    else if (kind === 'sparkle') color = PAL_MIX[Math.floor(Math.random() * PAL_MIX.length)];
    else color = PAL_DRAGON[Math.floor(Math.random() * PAL_DRAGON.length)];
    particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - (kind === 'splash' ? 60 : 0),
      life: 0,
      max: 0.7 + Math.random() * 0.5,
      size: kind === 'splash' ? 2 + Math.random() * 3 : 3 + Math.random() * 4,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 12,
      kind, color,
    });
  }
  if (kind === 'splash') particles.push({ x, y, vx: 0, vy: 0, life: 0, max: 0.9, size: 6, rot: 0, vr: 0, kind: 'ring', color: '#fff' });
}

function updateParticles(dt) {
  for (const p of particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind !== 'ring') p.vy += 260 * dt;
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
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size + p.life * 40, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'splash') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(-p.size, -p.size * 0.6);
      ctx.lineTo(p.size * 0.8, -p.size);
      ctx.lineTo(p.size, p.size * 0.7);
      ctx.lineTo(-p.size * 0.6, p.size);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f3ede0';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------- Dibuix: vehicles i embarcacions ----------
function shadow(hw, hh, r) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, -hw + 4, -hh + 4, hw * 2 - 4, hh * 2, r);
  ctx.fill();
}

function drawTaxi(hw) {
  shadow(hw, 14, 7);
  ctx.fillStyle = '#17181b';
  roundRect(ctx, -hw + 2, -14, hw * 2 - 4, 28, 7);
  ctx.fill();
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(-hw * 0.45, -14, hw * 0.9, 5);
  ctx.fillRect(-hw * 0.45, 9, hw * 0.9, 5);
  ctx.fillStyle = '#7fb2d6';
  roundRect(ctx, hw * 0.22, -10, hw * 0.35, 20, 3);
  ctx.fill();
  ctx.fillStyle = '#5c87a6';
  roundRect(ctx, -hw * 0.78, -9, hw * 0.28, 18, 3);
  ctx.fill();
  ctx.fillStyle = '#3ddc6a';
  ctx.fillRect(-4, -3, 7, 6);
  ctx.fillStyle = '#fff6c8';
  ctx.fillRect(hw - 6, -12, 3, 5);
  ctx.fillRect(hw - 6, 7, 3, 5);
}

function drawBus(hw) {
  shadow(hw, 17, 6);
  ctx.fillStyle = '#d8342b';
  roundRect(ctx, -hw + 2, -17, hw * 2 - 4, 34, 6);
  ctx.fill();
  ctx.fillStyle = '#e9564c';
  roundRect(ctx, -hw + 12, -11, hw * 2 - 34, 22, 4);
  ctx.fill();
  ctx.fillStyle = '#d6d6d2';
  ctx.fillRect(-hw * 0.55, -7, 18, 14);
  ctx.fillRect(hw * 0.1, -7, 18, 14);
  ctx.fillStyle = '#263240';
  roundRect(ctx, hw - 13, -14, 9, 28, 3);
  ctx.fill();
  ctx.fillStyle = '#fff6c8';
  ctx.fillRect(hw - 4, -14, 2, 5);
  ctx.fillRect(hw - 4, 9, 2, 5);
}

function drawTram(hw) {
  shadow(hw, 16, 8);
  ctx.fillStyle = '#f1f1ec';
  roundRect(ctx, -hw + 2, -16, hw * 2 - 4, 32, 10);
  ctx.fill();
  ctx.fillStyle = '#2e9e5b';
  ctx.fillRect(-hw + 8, -16, hw * 2 - 16, 4);
  ctx.fillRect(-hw + 8, 12, hw * 2 - 16, 4);
  ctx.strokeStyle = '#b9bab4';
  ctx.lineWidth = 2;
  for (let k = 1; k < 4; k++) {
    const x = -hw + (hw * 2) * k / 4;
    ctx.beginPath();
    ctx.moveTo(x, -12);
    ctx.lineTo(x, 12);
    ctx.stroke();
  }
  ctx.fillStyle = '#263240';
  roundRect(ctx, hw - 12, -12, 8, 24, 4);
  ctx.fill();
  roundRect(ctx, -hw + 4, -12, 8, 24, 4);
  ctx.fill();
  // pantògraf
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-12, -6);
  ctx.lineTo(0, 6);
  ctx.lineTo(12, -6);
  ctx.stroke();
}

function drawRider(x, shirt) {
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.ellipse(x, 0, 6, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e9c39b';
  ctx.beginPath();
  ctx.arc(x + 2, 0, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBici() {
  ctx.strokeStyle = '#1c1c1c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-19, 0);
  ctx.lineTo(19, 0);
  ctx.stroke();
  ctx.strokeStyle = '#d1352b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-9, 0);
  ctx.lineTo(10, 0);
  ctx.stroke();
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(11, -8);
  ctx.lineTo(11, 8);
  ctx.stroke();
  drawRider(-2, '#3a6ea5');
}

function drawPatinet() {
  ctx.fillStyle = '#444';
  roundRect(ctx, -15, -3, 28, 6, 3);
  ctx.fill();
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(13, -9);
  ctx.lineTo(13, 9);
  ctx.stroke();
  drawRider(0, '#8a3fa0');
}

function hullPath(hw, hh, bow) {
  ctx.beginPath();
  ctx.moveTo(-hw + 4, -hh);
  ctx.lineTo(hw - bow, -hh);
  ctx.quadraticCurveTo(hw, -hh * 0.4, hw, 0);
  ctx.quadraticCurveTo(hw, hh * 0.4, hw - bow, hh);
  ctx.lineTo(-hw + 4, hh);
  ctx.quadraticCurveTo(-hw, hh, -hw, hh - 4);
  ctx.lineTo(-hw, -hh + 4);
  ctx.quadraticCurveTo(-hw, -hh, -hw + 4, -hh);
  ctx.closePath();
}

function wake(hw) {
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-hw - 2, s * 6);
    ctx.lineTo(-hw - 14, s * 12);
    ctx.stroke();
  }
}

function drawLlagut(hw) {
  wake(hw);
  hullPath(hw, 14, 22);
  ctx.fillStyle = '#2f6db5';
  ctx.fill();
  ctx.strokeStyle = '#f3ede0';
  ctx.lineWidth = 2;
  ctx.stroke();
  hullPath(hw - 5, 9, 18);
  ctx.fillStyle = '#b07b45';
  ctx.fill();
  ctx.strokeStyle = '#8a5a2e';
  ctx.lineWidth = 2;
  for (let k = -1; k <= 1; k++) {
    ctx.beginPath();
    ctx.moveTo(k * hw * 0.45, -9);
    ctx.lineTo(k * hw * 0.45, 9);
    ctx.stroke();
  }
}

function drawGolondrina(hw) {
  wake(hw);
  hullPath(hw, 18, 34);
  ctx.fillStyle = '#f4f2ec';
  ctx.fill();
  ctx.strokeStyle = '#1f5f8b';
  ctx.lineWidth = 3;
  ctx.stroke();
  hullPath(hw - 6, 13, 28);
  ctx.fillStyle = '#c79a62';
  ctx.fill();
  ctx.fillStyle = '#2a6f97';
  roundRect(ctx, -hw * 0.6, -10, hw * 1.05, 20, 5);
  ctx.fill();
  ctx.fillStyle = '#e8edf0';
  roundRect(ctx, -hw * 0.55, -7, hw * 0.95, 14, 4);
  ctx.fill();
  // senyera a popa
  const fx = -hw + 4, fy = -8;
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(fx, fy, 14, 9);
  ctx.fillStyle = '#c93c2b';
  for (let k = 0; k < 4; k++) ctx.fillRect(fx, fy + 1 + k * 2, 14, 1);
}

function drawPadel(hw) {
  wake(hw);
  ctx.fillStyle = '#f5efe0';
  ctx.beginPath();
  ctx.ellipse(0, 0, hw - 4, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e8762d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-hw + 12, 0);
  ctx.lineTo(hw - 12, 0);
  ctx.stroke();
  ctx.strokeStyle = '#3a2a1a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-6, -16);
  ctx.lineTo(4, 14);
  ctx.stroke();
  drawRider(-2, '#1f8a8a');
}

function drawBoies(hw, it) {
  const depth = sinkDepth(it);
  const count = Math.round(it.w / TILE);
  const step = it.w / count;
  for (let k = 0; k < count; k++) {
    const cx = -hw + step * (k + 0.5);
    if (depth > 0) {
      ctx.strokeStyle = `rgba(255,255,255,${0.45 * depth})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, 0, 16 + 6 * depth, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    ctx.globalAlpha = 1 - 0.85 * depth;
    const r = 15 * (1 - 0.45 * depth);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(cx + 3, 3, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = patBuoy;
    ctx.beginPath();
    ctx.arc(cx, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7a2a1a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, -r * 0.35, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawItem(lane, it) {
  const hw = it.w / 2;
  ctx.save();
  ctx.translate(it.x + hw, lane.row * TILE + TILE / 2);
  if (lane.speed < 0) ctx.scale(-1, 1);
  switch (lane.kind) {
    case 'taxi': drawTaxi(hw); break;
    case 'bus': drawBus(hw); break;
    case 'tram': drawTram(hw); break;
    case 'bici': drawBici(); break;
    case 'patinet': drawPatinet(); break;
    case 'llagut': drawLlagut(hw); break;
    case 'golondrina': drawGolondrina(hw); break;
    case 'padel': drawPadel(hw); break;
    case 'boies': drawBoies(hw, it); break;
  }
  ctx.restore();
}

// ---------- Dibuix: el drac de trencadís ----------
const ANGLES = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 };

function drawDragon(x, y, angle, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(3, 5, 12, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1d4a37';
  ctx.lineWidth = 1.5;

  // cua
  ctx.fillStyle = patDragon;
  ctx.beginPath();
  ctx.moveTo(-5, 12);
  ctx.quadraticCurveTo(-3, 22, 8, 23);
  ctx.quadraticCurveTo(2, 19, 5, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // potes
  ctx.fillStyle = '#2f7a4f';
  for (const [lx, ly, a] of [[-11, -6, -0.6], [11, -6, 0.6], [-11, 9, 0.6], [11, 9, -0.6]]) {
    ctx.beginPath();
    ctx.ellipse(lx, ly, 6, 3.2, a, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // cos i cap
  ctx.fillStyle = patDragon;
  ctx.beginPath();
  ctx.ellipse(0, 3, 10, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -12, 8, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // ulls
  for (const ex of [-4, 4]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex, -14, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(ex, -14.6, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // cresta
  ctx.fillStyle = '#e8762d';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, -2 + i * 5, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- Dibuix general ----------
function drawSea() {
  const y0 = TILE, h = 5 * TILE;
  const grd = ctx.createLinearGradient(0, y0, 0, y0 + h);
  grd.addColorStop(0, '#155a8a');
  grd.addColorStop(1, '#2b88bf');
  ctx.fillStyle = grd;
  ctx.fillRect(0, y0, W, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  for (let r = 1; r <= 5; r++) {
    for (let k = 0; k < 2; k++) {
      const yy = r * TILE + 14 + k * 20;
      const dir = r % 2 ? 1 : -1;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const y = yy + Math.sin(x / 22 + clock * (1.4 + k * 0.5) * dir + r) * 2.5;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

function drawBanner(text, sub) {
  ctx.save();
  ctx.fillStyle = 'rgba(29,26,22,0.72)';
  ctx.fillRect(0, H / 2 - 38, W, sub ? 84 : 70);
  ctx.fillStyle = patMix;
  ctx.fillRect(0, H / 2 - 42, W, 4);
  ctx.fillRect(0, H / 2 + (sub ? 46 : 32), W, 4);
  ctx.fillStyle = '#f3ede0';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2 - 4);
  if (sub) {
    ctx.font = '16px Georgia, serif';
    ctx.fillStyle = '#cbbd9f';
    ctx.fillText(sub, W / 2, H / 2 + 28);
  }
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, W, H);
  drawSea();
  ctx.drawImage(background, 0, 0, W, H);

  for (const l of lanes) for (const it of l.items) {
    if (it.x + it.w > -2 && it.x < W + 2) drawItem(l, it);
  }

  filled.forEach((f, i) => {
    if (f) drawDragon((SLOT_COLS[i] + 0.5) * TILE, TILE / 2 + 3, Math.PI, 0.82);
  });

  const showPlayer = state === 'playing' || state === 'paused' || state === 'levelup';
  if (showPlayer && state !== 'levelup') {
    const t = player.hopping ? Math.min(1, player.hopT) : 0;
    const lift = 1 + 0.2 * Math.sin(Math.PI * t);
    drawDragon(player.x, visualY() + TILE / 2, ANGLES[player.dir], lift);
  }

  drawParticles();

  if (state === 'dying') drawBanner(bannerText);
  else if (state === 'levelup') drawBanner(bannerText, 'Ara tot va més de pressa...');
  else if (state === 'paused') drawBanner('Pausa', 'Prem P per continuar');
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
};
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

let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY };
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
  touchStart = null;
  e.preventDefault();
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) { input('up'); return; }
  if (Math.abs(dx) > Math.abs(dy)) input(dx > 0 ? 'right' : 'left');
  else input(dy > 0 ? 'down' : 'up');
}, { passive: false });

document.querySelectorAll('#pad button').forEach((b) => {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    input(b.dataset.dir);
  });
});

document.getElementById('btn-start').addEventListener('click', startGame);
document.getElementById('btn-again').addEventListener('click', startGame);
el.mute.addEventListener('click', toggleMute);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});

// ---------- Bucle principal ----------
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

buildLanes();
resetPlayer();
showOverlay('title');
updateHud();
requestAnimationFrame(frame);

// Accés per a proves automàtiques
window.__saltaDrac = {
  get state() { return state; },
  get score() { return score; },
  get lives() { return lives; },
  get filled() { return filled.slice(); },
  player, lanes: () => lanes, startGame, input,
  step(seconds) { for (let t = 0; t < seconds; t += 1 / 60) update(1 / 60); },
};
