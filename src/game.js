// CLAUDE VANIA — メトロイドヴァニア叩き台
// 依存なしの Canvas 2D。物理は 60fps 固定ステップ。
(() => {
'use strict';

// ───────────────────────── 定数 ─────────────────────────
const T = 16, W = 32, H = 18, VW = W * T, VH = H * T;
const FONT = "'Hiragino Kaku Gothic ProN','Yu Gothic','Meiryo','Noto Sans CJK JP',sans-serif";
const SAVE_KEY = 'claude_vania_save_v1';

const RUN = 1.9, GRAV = 0.42, MAX_FALL = 7;
const JUMP_V = -7.4, DJ_V = -6.8, JUMP_CUT = -2.6;
const DASH_V = 5.5, DASH_T = 13, DASH_CD = 24;
const ATK_T = 12, ATK_CD = 18;

const THEMES = {
  cave:    { bg1: '#0a0d1c', bg2: '#17203d', rock: '#262d4a', top: '#4a5a8c', acc: '#6ee7ff' },
  moss:    { bg1: '#08140f', bg2: '#12301f', rock: '#1f3b2c', top: '#4f9a5c', acc: '#b6ff8a' },
  crystal: { bg1: '#08121c', bg2: '#10334a', rock: '#1d3a55', top: '#59b8e6', acc: '#9ff4ff' },
  deep:    { bg1: '#05060f', bg2: '#0c1230', rock: '#1a2040', top: '#3a4694', acc: '#8c9bff' },
  ruin:    { bg1: '#110a18', bg2: '#2a1536', rock: '#3a2548', top: '#8a5cb0', acc: '#e0a8ff' },
  blood:   { bg1: '#160808', bg2: '#3a1114', rock: '#4a1f24', top: '#b04a52', acc: '#ff9a8a' },
};

// ───────────────────────── 入力 ─────────────────────────
const BIND = {
  left:   ['ArrowLeft', 'KeyA'],
  right:  ['ArrowRight', 'KeyD'],
  up:     ['ArrowUp', 'KeyW'],
  down:   ['ArrowDown', 'KeyS'],
  jump:   ['KeyZ', 'Space', 'KeyK'],
  attack: ['KeyX', 'KeyJ'],
  dash:   ['KeyC', 'ShiftLeft', 'ShiftRight', 'KeyL'],
  map:    ['KeyM', 'Tab'],
  ok:     ['Enter'],
  pause:  ['KeyP', 'Escape'],
  newgame:['KeyN'],
};
const gameKeys = new Set(Object.values(BIND).flat());
const keys = new Set(), just = new Set();
addEventListener('keydown', (e) => {
  if (gameKeys.has(e.code)) e.preventDefault();
  initAudio();
  if (e.repeat) return;
  keys.add(e.code); just.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); if (G.mode === 'play' && !touchOn) G.mode = 'pause'; });
const held = (a) => BIND[a].some((k) => keys.has(k));
const hit = (a) => BIND[a].some((k) => just.has(k));

// ───────────────────────── 音 ─────────────────────────
let AC = null;
function initAudio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
}
function tone(f0, f1, dur, type = 'square', vol = 0.04, delay = 0) {
  if (!AC) return;
  const t = AC.currentTime + delay;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  jump: () => tone(280, 560, 0.12),
  dj:   () => tone(480, 960, 0.14, 'triangle', 0.06),
  dash: () => tone(900, 180, 0.16, 'sawtooth', 0.035),
  slash:() => tone(760, 260, 0.09, 'triangle', 0.05),
  hit:  () => tone(220, 70, 0.12, 'square', 0.05),
  hurt: () => tone(300, 60, 0.28, 'sawtooth', 0.06),
  kill: () => { tone(400, 80, 0.18, 'square', 0.05); tone(200, 40, 0.25, 'sawtooth', 0.04, 0.05); },
  brk:  () => { tone(180, 40, 0.3, 'sawtooth', 0.07); tone(90, 30, 0.3, 'square', 0.05); },
  item: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.16, 'triangle', 0.06, i * 0.09)),
  save: () => [392, 587].forEach((f, i) => tone(f, f * 1.01, 0.22, 'sine', 0.07, i * 0.1)),
  clear:() => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.3, 'triangle', 0.06, i * 0.12)),
};

// ───────────────────────── ワールドデータ ─────────────────────────
const roomById = {}, roomAt = {};
for (const r of ROOMS) {
  roomById[r.id] = r; roomAt[r.gx + ',' + r.gy] = r;
  r.spawns = []; r.things = [];
  r.grid = r.map.map((row, y) => row.split('').map((c, x) => {
    if (c === 'P') { r.start = { x, y }; return '.'; }
    if (c === 'e' || c === 'f') { r.spawns.push({ type: c === 'e' ? 'walker' : 'flyer', x, y }); return '.'; }
    const thing = { S: 'save', J: 'jump', D: 'dash', h: 'heart', C: 'crystal' }[c];
    if (thing) { r.things.push({ type: thing, x, y, key: r.id + ':' + x + ',' + y }); return '.'; }
    return c;
  }));
}
const neighbor = (r, dx, dy) => roomAt[(r.gx + dx) + ',' + (r.gy + dy)];

// ───────────────────────── ゲーム状態 ─────────────────────────
const G = { mode: 'title', P: null, room: null, grid: null, enemies: [], parts: [], motes: [],
            banner: null, shake: 0, hitstop: 0, fade: 0, roomTitleT: 0, tileCv: null, bgCv: null,
            deadT: 0, trail: [], t: 0 };
let S = null; // 永続する進行状況

function newSave() {
  const a = roomById.A, st = a.start;
  return { saveRoom: 'A', saveX: st.x * T + (T - 10) / 2, saveY: (st.y + 1) * T - 14,
           hp: 5, maxHp: 5, abil: { dj: false, dash: false }, broken: {}, taken: {}, visited: {}, time: 0 };
}
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && roomById[s.saveRoom] ? s : null; } catch (e) { return null; }
}
function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* 無視 */ } }

function makePlayer(x, y) {
  return { x, y, w: 10, h: 14, vx: 0, vy: 0, face: 1, onGround: false, coyote: 0, jumpBuf: 0, djUsed: false,
           airDashUsed: false, dashT: 0, dashCD: 0, atkT: 0, atkCD: 0, atkHit: null, inv: 0, hurtT: 0,
           dropT: 0, safe: { x, y }, anim: 0 };
}

function startGame(fresh) {
  S = fresh ? newSave() : (loadSave() || newSave());
  S.hp = S.maxHp;
  G.P = makePlayer(S.saveX, S.saveY);
  G.parts = []; G.trail = []; G.banner = null;
  enterRoom(S.saveRoom, null);
  G.mode = 'play';
}

function enterRoom(id, pos) {
  const r = roomById[id];
  G.room = r;
  G.grid = r.grid.map((row, y) => row.map((c, x) => (c === 'b' && S.broken[r.id + ':' + x + ',' + y] ? '.' : c)));
  G.things = r.things.filter((t) => !(t.type !== 'save' && t.type !== 'crystal' && S.taken[t.key]));
  G.enemies = r.spawns.map((s) => makeEnemy(s));
  G.parts = [];
  S.visited[id] = 1;
  if (pos) { G.P.x = pos.x; G.P.y = pos.y; }
  G.P.safe = { x: G.P.x, y: G.P.y };
  G.fade = 12; G.roomTitleT = 150;
  makeMotes(); buildLayers();
}

function makeEnemy(s) {
  if (s.type === 'walker') return { type: 'walker', x: s.x * T + 2, y: s.y * T + 2, w: 12, h: 14, vy: 0, dir: -1, hp: 2, flash: 0, kb: 0, onGround: false };
  return { type: 'flyer', x: s.x * T + 2, y: s.y * T + 3, w: 12, h: 10, by: s.y * T + 3, hp: 1, flash: 0, kb: 0, t: Math.random() * 100, dir: 1 };
}

// ───────────────────────── タイル判定 ─────────────────────────
function tileAt(tx, ty) {
  if (tx < 0 || tx >= W || ty < 0 || ty >= H) {
    const r = G.room;
    const n = neighbor(r, tx < 0 ? -1 : tx >= W ? 1 : 0, ty < 0 ? -1 : ty >= H ? 1 : 0);
    return n ? '.' : '#';
  }
  return G.grid[ty][tx];
}
const isSolid = (c) => c === '#' || c === 'b';
function rectSolid(x, y, w, h) {
  const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 1e-3) / T), y0 = Math.floor(y / T), y1 = Math.floor((y + h - 1e-3) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (isSolid(tileAt(tx, ty))) return true;
  return false;
}
function platBelow(x, w, pb, nb) {
  const r = Math.floor(nb / T);
  if (!(pb <= r * T + 0.001 && nb > r * T)) return false;
  const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 1e-3) / T);
  for (let tx = x0; tx <= x1; tx++) if (tileAt(tx, r) === 'p') return true;
  return false;
}
// 1px 刻みで移動し、衝突したらタイル境界にスナップ。戻り値: 衝突したか
function moveX(e, dx) {
  const s = Math.sign(dx); let n = Math.abs(dx);
  while (n > 1e-6) {
    const st = Math.min(1, n) * s;
    if (rectSolid(e.x + st, e.y, e.w, e.h)) {
      e.x = st > 0 ? Math.floor((e.x + e.w + st) / T) * T - e.w : Math.floor((e.x + st) / T) * T + T;
      return true;
    }
    e.x += st; n -= Math.abs(st);
  }
  return false;
}
function moveY(e, dy, platforms) {
  const s = Math.sign(dy); let n = Math.abs(dy);
  while (n > 1e-6) {
    const st = Math.min(1, n) * s;
    const hitSolid = rectSolid(e.x, e.y + st, e.w, e.h);
    const hitPlat = platforms && st > 0 && platBelow(e.x, e.w, e.y + e.h, e.y + e.h + st);
    if (hitSolid || hitPlat) {
      e.y = st > 0 ? Math.floor((e.y + e.h + st) / T) * T - e.h : Math.floor((e.y + st) / T) * T + T;
      return true;
    }
    e.y += st; n -= Math.abs(st);
  }
  return false;
}
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// ───────────────────────── パーティクル ─────────────────────────
function burst(x, y, n, color, spd = 2, life = 24, g = 0.08) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5, life: life * (0.6 + Math.random() * 0.6), max: life, color, size: 1 + (Math.random() * 2 | 0), g });
  }
}
function makeMotes() {
  G.motes = Array.from({ length: 22 }, () => ({ x: Math.random() * VW, y: Math.random() * VH, v: 0.05 + Math.random() * 0.15, p: Math.random() * 6 }));
}

// ───────────────────────── 更新 ─────────────────────────
function update() {
  if (G.mode === 'title') {
    if (hit('ok')) startGame(false);
    if (hit('newgame')) startGame(true);
    return;
  }
  if (G.mode === 'pause') { if (hit('pause') || hit('ok')) G.mode = 'play'; return; }
  if (G.mode === 'map') { if (hit('map') || hit('pause') || hit('ok')) G.mode = 'play'; return; }
  if (G.mode === 'dead') {
    G.deadT++; tickParts();
    if (G.deadT > 70 && hit('ok')) respawn();
    return;
  }
  if (G.mode === 'won') { tickParts(); if (hit('ok')) G.mode = 'play'; return; }

  // play
  if (hit('map')) { G.mode = 'map'; return; }
  if (hit('pause')) { G.mode = 'pause'; return; }
  if (G.hitstop > 0) { G.hitstop--; return; }
  G.t++; S.time++;
  if (G.fade > 0) G.fade--;
  if (G.roomTitleT > 0) G.roomTitleT--;
  if (G.banner && --G.banner.t <= 0) G.banner = null;
  if (G.shake > 0) G.shake *= 0.85;

  updatePlayer();
  for (const e of G.enemies) updateEnemy(e);
  G.enemies = G.enemies.filter((e) => e.hp > 0);
  updateThings();
  tickParts();
}

function tickParts() {
  for (const p of G.parts) { p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life--; }
  G.parts = G.parts.filter((p) => p.life > 0);
}

function updatePlayer() {
  const P = G.P;
  const dir = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
  if (P.inv > 0) P.inv--;
  if (P.hurtT > 0) P.hurtT--;
  if (P.atkCD > 0) P.atkCD--;
  if (P.dashCD > 0) P.dashCD--;
  if (P.dropT > 0) P.dropT--;
  P.jumpBuf = hit('jump') ? 6 : Math.max(0, P.jumpBuf - 1);
  const canAct = P.hurtT <= 0;

  // ダッシュ
  if (canAct && hit('dash') && S.abil.dash && P.dashT <= 0 && P.dashCD <= 0 && !(P.airDashUsed && !P.onGround)) {
    P.dashT = DASH_T; P.dashCD = DASH_CD; P.face = dir || P.face;
    if (!P.onGround) P.airDashUsed = true;
    P.atkT = 0; sfx.dash();
  }
  // 攻撃
  if (canAct && hit('attack') && P.atkCD <= 0 && P.dashT <= 0) {
    P.atkT = ATK_T; P.atkCD = ATK_CD; P.atkHit = new Set(); sfx.slash();
  }
  if (P.atkT > 0) P.atkT--;

  // 横移動
  if (P.dashT > 0) {
    P.vx = P.face * DASH_V; P.vy = 0; P.dashT--;
    if (P.dashT === 0) P.vx = P.face * RUN;
    G.trail.push({ x: P.x, y: P.y, face: P.face, t: 10 });
    if (G.t % 2 === 0) burst(P.x + 5, P.y + 8, 1, '#9ff4ff', 0.6, 14, 0);
    breakBlocks();
  } else if (!canAct) {
    P.vx *= 0.92; P.vy = Math.min(MAX_FALL, P.vy + GRAV);
  } else {
    const a = P.onGround ? 0.6 : 0.4, target = dir * RUN;
    P.vx += Math.max(-a, Math.min(a, target - P.vx));
    if (dir) P.face = dir;
    P.vy = Math.min(MAX_FALL, P.vy + GRAV);
  }

  // ジャンプ
  if (P.onGround) { P.coyote = 6; P.djUsed = false; P.airDashUsed = false; } else if (P.coyote > 0) P.coyote--;
  if (canAct && P.dashT <= 0 && P.jumpBuf > 0) {
    if (held('down') && P.onGround && standingOnPlatform()) {
      P.dropT = 12; P.y += 1; P.jumpBuf = 0; P.onGround = false;
    } else if (P.coyote > 0) {
      P.vy = JUMP_V; P.coyote = 0; P.jumpBuf = 0; P.onGround = false; sfx.jump();
      burst(P.x + 5, P.y + 14, 4, '#8a93b8', 1, 14, 0.02);
    } else if (S.abil.dj && !P.djUsed) {
      P.vy = DJ_V; P.djUsed = true; P.jumpBuf = 0; sfx.dj();
      burst(P.x + 5, P.y + 14, 10, '#9ff4ff', 1.6, 18, 0.03);
    }
  }
  if (P.dashT <= 0 && canAct && !held('jump') && P.vy < JUMP_CUT) P.vy = JUMP_CUT;
  // ↓ だけでも薄い足場から降りられる
  if (P.onGround && canAct && held('down') && P.dashT <= 0 && standingOnPlatform()) { P.dropT = 12; P.y += 1; P.onGround = false; }

  // 移動
  const wasGround = P.onGround;
  moveX(P, P.vx);
  P.onGround = false;
  const landed = moveY(P, P.vy, P.dropT <= 0);
  if (landed) { if (P.vy > 0) P.onGround = true; P.vy = P.vy > 0 ? 0 : 0.5; }
  if (P.onGround && !wasGround && P.vy === 0) burst(P.x + 5, P.y + 14, 3, '#8a93b8', 0.8, 10, 0.02);
  if (P.onGround) P.anim += Math.abs(P.vx) > 0.3 ? 1 : 0;
  if (P.onGround && P.hurtT <= 0 && !hazardNear(P)) P.safe = { x: P.x, y: P.y };

  // 攻撃判定
  if (P.atkT > 0 && P.atkT < ATK_T - 1) {
    const box = atkBox();
    for (const e of G.enemies) {
      if (!P.atkHit.has(e) && overlap(box, e)) {
        P.atkHit.add(e); damageEnemy(e, 1, P.face);
      }
    }
  }

  // ハザード / 敵との接触
  if (touchSpike(P)) {
    hurtPlayer(1, P.x + P.w / 2, true);
  } else if (P.inv <= 0) {
    for (const e of G.enemies) if (overlap(P, e)) { hurtPlayer(1, e.x + e.w / 2); break; }
  }

  // 部屋の移動
  const cx = P.x + P.w / 2, cy = P.y + P.h / 2;
  if (cx < 0) changeRoom(-1, 0); else if (cx > VW) changeRoom(1, 0);
  else if (cy < 0) changeRoom(0, -1); else if (cy > VH) changeRoom(0, 1);

  G.trail = G.trail.filter((t) => --t.t > 0);
}

const atkBox = () => { const P = G.P; return { x: P.face > 0 ? P.x + P.w - 2 : P.x - 22 + 2, y: P.y - 2, w: 22, h: 18 }; };

function standingOnPlatform() {
  const P = G.P, r = Math.floor((P.y + P.h) / T);
  for (let tx = Math.floor(P.x / T); tx <= Math.floor((P.x + P.w - 1e-3) / T); tx++) {
    const c = tileAt(tx, r);
    if (isSolid(c)) return false;
  }
  for (let tx = Math.floor(P.x / T); tx <= Math.floor((P.x + P.w - 1e-3) / T); tx++) if (tileAt(tx, r) === 'p') return true;
  return false;
}

function spikeBox(tx, ty) { return { x: tx * T + 2, y: ty * T + 8, w: 12, h: 8 }; }
function touchSpike(e) {
  for (let ty = Math.floor(e.y / T); ty <= Math.floor((e.y + e.h - 1e-3) / T); ty++)
    for (let tx = Math.floor(e.x / T); tx <= Math.floor((e.x + e.w - 1e-3) / T); tx++)
      if (tileAt(tx, ty) === '^' && overlap(e, spikeBox(tx, ty))) return true;
  return false;
}
function hazardNear(e) {
  for (let ty = Math.floor(e.y / T) - 1; ty <= Math.floor(e.y / T) + 2; ty++)
    for (let tx = Math.floor(e.x / T) - 2; tx <= Math.floor(e.x / T) + 2; tx++) if (tileAt(tx, ty) === '^') return true;
  return false;
}

function breakBlocks() {
  const P = G.P, probe = { x: P.x + P.face * 3, y: P.y, w: P.w, h: P.h };
  for (let ty = Math.floor(probe.y / T); ty <= Math.floor((probe.y + probe.h - 1) / T); ty++)
    for (let tx = Math.floor(probe.x / T); tx <= Math.floor((probe.x + probe.w - 1) / T); tx++) {
      if (tileAt(tx, ty) !== 'b') continue;
      // 同じ列のひび割れ壁をまとめて崩す
      for (let y = 0; y < H; y++) if (G.grid[y][tx] === 'b') {
        G.grid[y][tx] = '.'; S.broken[G.room.id + ':' + tx + ',' + y] = 1;
        burst(tx * T + 8, y * T + 8, 6, '#b08a8a', 2.2, 30, 0.12);
      }
      G.shake = 6; G.hitstop = 3; sfx.brk(); buildLayers();
    }
}

function hurtPlayer(dmg, fromX, spike) {
  const P = G.P;
  if (P.inv > 0 && !spike) return;
  S.hp -= dmg; sfx.hurt(); G.shake = 7; G.hitstop = 5;
  burst(P.x + 5, P.y + 7, 10, '#ff5d73', 2.2, 26);
  P.dashT = 0; P.atkT = 0;
  if (S.hp <= 0) return die();
  P.inv = 80;
  if (spike) { P.x = P.safe.x; P.y = P.safe.y; P.vx = P.vy = 0; P.hurtT = 0; G.fade = 10; return; }
  P.hurtT = 14; P.vx = (P.x + P.w / 2 < fromX ? -1 : 1) * 2.6; P.vy = -3.4; P.onGround = false;
}

function die() {
  G.mode = 'dead'; G.deadT = 0;
  burst(G.P.x + 5, G.P.y + 7, 40, '#ff5d73', 3, 50);
  burst(G.P.x + 5, G.P.y + 7, 20, '#e8ecff', 2, 40);
}
function respawn() {
  S.hp = S.maxHp;
  G.P = makePlayer(S.saveX, S.saveY);
  enterRoom(S.saveRoom, null);
  G.mode = 'play';
}

function changeRoom(dx, dy) {
  const P = G.P, n = neighbor(G.room, dx, dy);
  if (!n) return;
  if (dx < 0) P.x = VW - P.w - 1;
  if (dx > 0) P.x = 1;
  if (dy < 0) { P.y = (H - 1) * T - P.h; P.vy = Math.max(P.vy, -2); P.onGround = false; } // 下の薄い足場の上に出る
  if (dy > 0) P.y = 1;
  enterRoom(n.id, null);
}

// ── 敵 ──
function damageEnemy(e, dmg, dir) {
  e.hp -= dmg; e.flash = 6; e.kb = dir * 3.2; G.hitstop = 3; sfx.hit();
  burst(e.x + e.w / 2, e.y + e.h / 2, 6, '#ffe9a8', 2, 14);
  if (e.hp <= 0) { sfx.kill(); G.shake = 4; burst(e.x + e.w / 2, e.y + e.h / 2, 18, e.type === 'walker' ? '#c58cff' : '#7ae6ff', 2.6, 30); }
}
function updateEnemy(e) {
  const P = G.P;
  if (e.flash > 0) e.flash--;
  if (e.type === 'walker') {
    e.vy = Math.min(MAX_FALL, e.vy + GRAV);
    e.onGround = false;
    if (moveY(e, e.vy, true)) { if (e.vy > 0) e.onGround = true; e.vy = 0; }
    if (Math.abs(e.kb) > 0.2) { moveX(e, e.kb); e.kb *= 0.8; return; }
    const ahead = e.dir > 0 ? e.x + e.w + 1 : e.x - 1;
    const floor = tileAt(Math.floor(ahead / T), Math.floor((e.y + e.h + 2) / T));
    if (e.onGround && !isSolid(floor) && floor !== 'p') e.dir *= -1;
    if (moveX(e, e.dir * 0.55)) e.dir *= -1;
  } else {
    e.t++;
    if (Math.abs(e.kb) > 0.2) { moveX(e, e.kb); e.kb *= 0.8; }
    else if (Math.abs(P.x - e.x) < 120 && Math.abs(P.y - e.by) < 90) {
      e.dir = Math.sign(P.x - e.x) || e.dir; moveX(e, e.dir * 0.5);
      e.by += Math.sign(P.y - e.by) * 0.15;
    }
    e.y = e.by + Math.sin(e.t * 0.07) * 9;
  }
}

// ── アイテム・セーブ・ゴール ──
function updateThings() {
  const P = G.P;
  for (const t of G.things.slice()) {
    const box = { x: t.x * T, y: t.y * T, w: T, h: T };
    const near = overlap(P, box);
    if (t.type === 'save') {
      if (near && !t.used) {
        t.used = true; S.hp = S.maxHp; S.saveRoom = G.room.id;
        S.saveX = t.x * T + (T - P.w) / 2; S.saveY = (t.y + 1) * T - P.h;
        writeSave(); sfx.save(); burst(t.x * T + 8, t.y * T + 8, 16, '#9ff4ff', 1.8, 30, -0.02);
        G.banner = { text: 'SAVED', sub: 'HP が全回復した', t: 110 };
      } else if (!near) t.used = false;
    } else if (near && t.type === 'crystal') {
      G.mode = 'won'; sfx.clear(); burst(t.x * T + 8, t.y * T + 8, 60, '#ffd166', 3.5, 80, 0.02);
    } else if (near) {
      S.taken[t.key] = 1; G.things.splice(G.things.indexOf(t), 1); sfx.item();
      burst(t.x * T + 8, t.y * T + 8, 30, '#ffd166', 3, 40, 0.02);
      if (t.type === 'jump') { S.abil.dj = true; G.banner = { text: 'ダブルジャンプ', sub: '空中でもう一度ジャンプできる', t: 240 }; }
      if (t.type === 'dash') { S.abil.dash = true; G.banner = { text: 'ダッシュ', sub: 'C / Shift で突進。ひび割れた壁も砕ける', t: 240 }; }
      if (t.type === 'heart') { S.maxHp++; S.hp = S.maxHp; G.banner = { text: 'ライフの欠片', sub: '最大 HP が 1 増えた', t: 200 }; }
    }
  }
}

// ───────────────────────── 描画 ─────────────────────────
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
cv.width = VW; cv.height = VH;
let touchOn = false;
function fit() {
  const s = Math.max(0.3, Math.min(innerWidth / VW, (innerHeight - (touchOn ? 190 : 0)) / VH));
  const k = s >= 2 ? Math.floor(s) : s;
  cv.style.marginBottom = touchOn ? '190px' : '0';
  cv.style.width = VW * k + 'px'; cv.style.height = VH * k + 'px';
}
addEventListener('resize', fit); fit();

function hash(a, b) { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function text(str, x, y, o = {}) {
  ctx.font = `${o.bold ? 'bold ' : ''}${o.size || 10}px ${FONT}`;
  ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic';
  if (o.shadow !== false) { ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillText(str, x + 1, y + 1); }
  ctx.fillStyle = o.color || '#e8ecff'; ctx.fillText(str, x, y);
}

function buildLayers() {
  const th = THEMES[G.room.theme];
  const mk = (k) => { const c = G[k] || (G[k] = document.createElement('canvas')); c.width = VW; c.height = VH; return c.getContext('2d'); };
  // 背景
  let g = mk('bgCv');
  const grad = g.createLinearGradient(0, 0, 0, VH); grad.addColorStop(0, th.bg1); grad.addColorStop(1, th.bg2);
  g.fillStyle = grad; g.fillRect(0, 0, VW, VH);
  const seed = G.room.id.charCodeAt(0);
  for (let i = 0; i < 9; i++) { // 奥の岩柱シルエット
    const x = hash(seed, i) * VW, w = 18 + hash(seed, i + 50) * 40, hh = 60 + hash(seed, i + 90) * 130;
    g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(x, VH - hh, w, hh);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + w * 0.6, VH - hh, w * 0.4, hh);
  }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.04 + hash(seed, i + 200) * 0.08})`; g.fillRect(hash(seed, i + 300) * VW | 0, hash(seed, i + 400) * VH | 0, 1, 1); }
  // タイル
  g = mk('tileCv');
  const solid = (x, y) => isSolid(tileAt(x, y));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = G.grid[y][x], px = x * T, py = y * T;
    if (c === '#') {
      const v = hash(x + seed * 31, y);
      g.fillStyle = th.rock; g.fillRect(px, py, T, T);
      g.fillStyle = `rgba(255,255,255,${0.02 + v * 0.05})`; g.fillRect(px + 2, py + 2, 6 + (v * 5 | 0), 5);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px, py + T - 2, T, 2); g.fillRect(px + T - 2, py, 2, T);
      if (!solid(x, y - 1)) { g.fillStyle = th.top; g.fillRect(px, py, T, 2); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(px, py, T, 1); }
    } else if (c === 'b') {
      g.fillStyle = '#5a3a3f'; g.fillRect(px, py, T, T);
      g.fillStyle = '#7a5258'; g.fillRect(px + 1, py + 1, T - 2, T - 2);
      g.strokeStyle = '#2a1519'; g.lineWidth = 1; g.beginPath();
      g.moveTo(px + 3, py); g.lineTo(px + 7, py + 6); g.lineTo(px + 4, py + 11); g.lineTo(px + 9, py + 16);
      g.moveTo(px + 7, py + 6); g.lineTo(px + 14, py + 8); g.stroke();
    } else if (c === 'p') {
      g.fillStyle = th.top; g.fillRect(px, py, T, 3);
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(px, py, T, 1);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(px + 2, py + 3, 2, 3); g.fillRect(px + T - 4, py + 3, 2, 3);
    } else if (c === '^') {
      g.fillStyle = '#c9d2f2';
      for (let i = 0; i < 2; i++) { g.beginPath(); g.moveTo(px + i * 8, py + T); g.lineTo(px + i * 8 + 4, py + 7); g.lineTo(px + i * 8 + 8, py + T); g.fill(); }
      g.fillStyle = '#ff5d73'; g.fillRect(px, py + T - 2, T, 2);
    }
  }
}

function drawPlayer() {
  const P = G.P;
  for (const t of G.trail) { ctx.globalAlpha = t.t / 24; ctx.fillStyle = '#6ee7ff'; ctx.fillRect(Math.round(t.x), Math.round(t.y) + 3, 10, 11); }
  ctx.globalAlpha = 1;
  if (P.inv > 0 && P.hurtT <= 0 && ((P.inv / 3) | 0) % 2) return;
  const x = Math.round(P.x), y = Math.round(P.y), f = P.face;
  const step = P.onGround && Math.abs(P.vx) > 0.3 ? ((P.anim / 6) | 0) % 2 : 0;
  const th = THEMES[G.room.theme];
  // マフラー
  const sway = Math.sin(G.t * 0.25) * 1.5, len = 4 + Math.min(5, Math.abs(P.vx) * 2) + (P.vy < 0 ? 0 : 0);
  ctx.fillStyle = '#ff5d73';
  ctx.fillRect(f > 0 ? x - len : x + 10, y + 5 + (P.vy < -1 ? 1 : 0) + sway * 0.4, len, 2);
  // 足
  ctx.fillStyle = '#2a3566';
  if (P.onGround) { ctx.fillRect(x + 1, y + 11, 3, 3 - step); ctx.fillRect(x + 6, y + 11, 3, 2 + step); } else { ctx.fillRect(x + 1, y + 11, 3, 3); ctx.fillRect(x + 6, y + 11, 3, 3); }
  // 体・外套
  ctx.fillStyle = '#3b4a8a'; ctx.fillRect(x, y + 5, 10, 7);
  ctx.fillStyle = '#5468b8'; ctx.fillRect(x + (f > 0 ? 1 : 5), y + 6, 4, 5);
  // 頭
  ctx.fillStyle = '#e8ecff'; ctx.fillRect(x + 1, y, 8, 6);
  ctx.fillStyle = '#c4cbe8'; ctx.fillRect(x + 1, y + 5, 8, 1);
  ctx.fillStyle = th.acc; ctx.fillRect(x + (f > 0 ? 5 : 2), y + 2, 3, 2);
  // 角
  ctx.fillStyle = '#e8ecff'; ctx.fillRect(x + 1, y - 2, 2, 2); ctx.fillRect(x + 7, y - 2, 2, 2);
  // 斬撃
  if (P.atkT > 0) {
    const k = 1 - P.atkT / ATK_T, cx = x + 5 + f * 6, cy = y + 7;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(f, 1);
    ctx.strokeStyle = `rgba(255,255,255,${1 - k * 0.7})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 13, -1.2 + k * 0.6, 1.2 + k * 0.6 - 0.4); ctx.stroke();
    ctx.strokeStyle = `rgba(110,231,255,${0.8 - k * 0.7})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 16, -1.1 + k * 0.6, 1.1 + k * 0.6 - 0.4); ctx.stroke();
    ctx.restore();
  }
}

function drawEnemy(e) {
  const x = Math.round(e.x), y = Math.round(e.y), fl = e.flash > 0;
  if (e.type === 'walker') {
    ctx.fillStyle = fl ? '#fff' : '#7a3fb0'; ctx.fillRect(x, y + 3, 12, 11);
    ctx.fillStyle = fl ? '#fff' : '#a35fe0'; ctx.fillRect(x + 1, y, 10, 5);
    ctx.fillStyle = fl ? '#fff' : '#4a2470'; const w = ((G.t / 8) | 0) % 2; ctx.fillRect(x + 1, y + 12, 3, 2 + w); ctx.fillRect(x + 8, y + 12, 3, 3 - w);
    ctx.fillStyle = '#ffe36e'; ctx.fillRect(x + (e.dir > 0 ? 7 : 2), y + 3, 3, 3);
  } else {
    const flap = Math.sin(e.t * 0.5) * 3;
    ctx.fillStyle = fl ? '#fff' : '#2c8fb0';
    ctx.beginPath(); ctx.moveTo(x + 6, y + 4); ctx.lineTo(x - 3, y + 1 - flap); ctx.lineTo(x + 3, y + 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 6, y + 4); ctx.lineTo(x + 15, y + 1 - flap); ctx.lineTo(x + 9, y + 6); ctx.fill();
    ctx.fillStyle = fl ? '#fff' : '#58d4f5'; ctx.fillRect(x + 2, y + 2, 8, 8);
    ctx.fillStyle = '#ff5d73'; ctx.fillRect(x + 4, y + 4, 4, 3);
  }
}

function drawThing(t) {
  const x = t.x * T, y = t.y * T, bob = Math.sin(G.t * 0.07 + t.x) * 2, th = THEMES[G.room.theme];
  if (t.type === 'save') {
    const glow = 0.5 + Math.sin(G.t * 0.06) * 0.25;
    ctx.fillStyle = `rgba(110,231,255,${glow * 0.25})`; ctx.beginPath(); ctx.arc(x + 8, y + 6, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a4466'; ctx.fillRect(x + 2, y + 12, 12, 4); ctx.fillRect(x + 4, y + 10, 8, 2);
    ctx.fillStyle = t.used ? '#fff' : '#6ee7ff';
    ctx.beginPath(); ctx.moveTo(x + 8, y + 1 + bob * 0.5); ctx.lineTo(x + 12, y + 7); ctx.lineTo(x + 8, y + 11); ctx.lineTo(x + 4, y + 7); ctx.fill();
  } else if (t.type === 'crystal') {
    ctx.fillStyle = `rgba(255,209,102,${0.25 + Math.sin(G.t * 0.08) * 0.1})`; ctx.beginPath(); ctx.arc(x + 8, y + 4, 22, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(x + 8, y - 10 + bob); ctx.lineTo(x + 15, y + 2 + bob); ctx.lineTo(x + 8, y + 15 + bob * 0.5); ctx.lineTo(x + 1, y + 2 + bob); ctx.fill();
    ctx.fillStyle = '#fff6d0'; ctx.fillRect(x + 6, y - 4 + bob, 2, 6);
  } else {
    const col = t.type === 'heart' ? '#ff5d73' : '#ffd166';
    ctx.fillStyle = col + '40'; ctx.beginPath(); ctx.arc(x + 8, y + 8 + bob, 11, 0, 7); ctx.fill();
    ctx.fillStyle = col;
    if (t.type === 'heart') heart(x + 4, y + 5 + bob, 8);
    else { ctx.beginPath(); ctx.moveTo(x + 8, y + 1 + bob); ctx.lineTo(x + 14, y + 8 + bob); ctx.lineTo(x + 8, y + 15 + bob); ctx.lineTo(x + 2, y + 8 + bob); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold 8px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(t.type === 'jump' ? '2' : '»', x + 8, y + 11 + bob); }
  }
}
function heart(x, y, s) {
  ctx.beginPath(); ctx.moveTo(x + s / 2, y + s);
  ctx.lineTo(x, y + s * 0.4); ctx.arc(x + s * 0.25, y + s * 0.28, s * 0.25, Math.PI, 0); ctx.arc(x + s * 0.75, y + s * 0.28, s * 0.25, Math.PI, 0);
  ctx.lineTo(x + s / 2, y + s); ctx.fill();
}

function drawHUD() {
  for (let i = 0; i < S.maxHp; i++) {
    ctx.fillStyle = i < S.hp ? '#ff5d73' : '#3a2a36'; heart(8 + i * 11, 8, 9);
  }
  let ax = 8;
  const icon = (on, label, col) => { ctx.fillStyle = on ? col : '#2a2f45'; ctx.fillRect(ax, 22, 14, 10); text(label, ax + 7, 30, { size: 8, align: 'center', color: on ? '#10131f' : '#555c7a', shadow: false, bold: true }); ax += 17; };
  icon(S.abil.dj, 'DJ', '#9ff4ff'); icon(S.abil.dash, 'DS', '#ffd166');
  if (G.roomTitleT > 0) {
    const a = Math.min(1, G.roomTitleT / 40);
    ctx.globalAlpha = a; text(G.room.name, VW - 10, 18, { size: 12, align: 'right', bold: true }); ctx.globalAlpha = 1;
  }
  if (G.room.hint && G.t < 99999) {
    const a = Math.min(1, G.roomTitleT / 40 + 0.55);
    ctx.globalAlpha = a * 0.85; text(G.room.hint, VW / 2, 44, { size: 9, align: 'center', color: '#c8d0f0' }); ctx.globalAlpha = 1;
  }
  if (G.banner) {
    const a = Math.min(1, G.banner.t / 30, (240 - G.banner.t) / 15 + 0.3);
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(0, 96, VW, 52);
    text(G.banner.text, VW / 2, 122, { size: 18, align: 'center', bold: true, color: '#ffd166' });
    text(G.banner.sub, VW / 2, 140, { size: 10, align: 'center' });
    ctx.globalAlpha = 1;
  }
}

function drawMap() {
  ctx.fillStyle = 'rgba(5,7,16,.92)'; ctx.fillRect(0, 0, VW, VH);
  text('MAP', VW / 2, 24, { size: 14, align: 'center', bold: true, color: '#9ff4ff' });
  const cw = 34, ch = 20, rooms = ROOMS.filter((r) => S.visited[r.id]);
  const minX = Math.min(...ROOMS.map((r) => r.gx)), maxX = Math.max(...ROOMS.map((r) => r.gx));
  const minY = Math.min(...ROOMS.map((r) => r.gy)), maxY = Math.max(...ROOMS.map((r) => r.gy));
  const ox = (VW - (maxX - minX + 1) * (cw + 4)) / 2, oy = 52 + (VH - 120 - (maxY - minY + 1) * (ch + 4)) / 2;
  const pos = (r) => ({ x: ox + (r.gx - minX) * (cw + 4), y: oy + (r.gy - minY) * (ch + 4) });
  const openAt = (r, side) => { // その辺に開口部があるか
    const g = r.grid;
    if (side === 'r') return g.some((row) => !isSolid(row[W - 1]) && row[W - 1] !== '^');
    if (side === 'l') return g.some((row) => !isSolid(row[0]));
    if (side === 'd') return g[H - 1].some((c) => !isSolid(c) && c !== '^');
    return g[0].some((c) => !isSolid(c));
  };
  for (const r of rooms) {
    const p = pos(r);
    // 未踏の隣室を "?" で示す
    for (const [side, dx, dy] of [['r', 1, 0], ['l', -1, 0], ['d', 0, 1], ['u', 0, -1]]) {
      const n = neighbor(r, dx, dy);
      if (n && !S.visited[n.id] && openAt(r, side)) {
        const q = pos(n); ctx.fillStyle = '#161a30'; ctx.fillRect(q.x, q.y, cw, ch);
        text('?', q.x + cw / 2, q.y + 14, { size: 11, align: 'center', color: '#555c7a', shadow: false });
      }
    }
  }
  for (const r of rooms) {
    const p = pos(r), th = THEMES[r.theme], cur = r === G.room;
    ctx.fillStyle = th.rock; ctx.fillRect(p.x, p.y, cw, ch);
    ctx.strokeStyle = cur ? '#fff' : th.top; ctx.lineWidth = cur ? 2 : 1; ctx.strokeRect(p.x + 0.5, p.y + 0.5, cw - 1, ch - 1);
    ctx.fillStyle = '#0a0d1c'; // 開口部
    if (openAt(r, 'r') && neighbor(r, 1, 0)) ctx.fillRect(p.x + cw - 2, p.y + ch - 8, 4, 5);
    if (openAt(r, 'l') && neighbor(r, -1, 0)) ctx.fillRect(p.x - 2, p.y + ch - 8, 4, 5);
    if (openAt(r, 'd') && neighbor(r, 0, 1)) ctx.fillRect(p.x + cw / 2 - 3, p.y + ch - 2, 6, 4);
    if (openAt(r, 'u') && neighbor(r, 0, -1)) ctx.fillRect(p.x + cw / 2 - 3, p.y - 2, 6, 4);
    if (r.things.some((t) => t.type === 'save')) { ctx.fillStyle = '#6ee7ff'; ctx.fillRect(p.x + 3, p.y + 3, 4, 4); }
    if (r.things.some((t) => t.type === 'crystal')) { ctx.fillStyle = '#ffd166'; ctx.fillRect(p.x + cw - 8, p.y + 3, 5, 5); }
    if (cur && ((G.t / 20) | 0) % 2 === 0) { ctx.fillStyle = '#ff5d73'; ctx.fillRect(p.x + cw / 2 - 3, p.y + ch / 2 - 3, 6, 6); }
  }
  text(G.room.name, VW / 2, VH - 44, { size: 11, align: 'center' });
  text('水色 = セーブ   金色 = 目的地   赤の点滅 = 現在地      M / Esc で閉じる', VW / 2, VH - 24, { size: 9, align: 'center', color: '#8a93b8' });
}

function overlay(title, sub, lines) {
  ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(0, 0, VW, VH);
  text(title, VW / 2, 110, { size: 26, align: 'center', bold: true, color: '#ffd166' });
  text(sub, VW / 2, 136, { size: 11, align: 'center' });
  lines.forEach((l, i) => text(l, VW / 2, 170 + i * 16, { size: 10, align: 'center', color: '#9aa3c8' }));
}

function render() {
  ctx.save();
  if (G.mode === 'title') { drawTitle(); ctx.restore(); return; }
  if (G.shake > 0.3) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  ctx.drawImage(G.bgCv, 0, 0);
  for (const m of G.motes) { m.y -= m.v; m.x += Math.sin(m.p + G.t * 0.01) * 0.1; if (m.y < 0) m.y = VH; ctx.fillStyle = 'rgba(200,220,255,.25)'; ctx.fillRect(m.x | 0, m.y | 0, 1, 1); }
  ctx.drawImage(G.tileCv, 0, 0);
  for (const t of G.things) drawThing(t);
  for (const e of G.enemies) drawEnemy(e);
  if (G.mode !== 'dead') drawPlayer();
  for (const p of G.parts) { ctx.globalAlpha = Math.min(1, p.life / (p.max * 0.5)); ctx.fillStyle = p.color; ctx.fillRect(p.x | 0, p.y | 0, p.size, p.size); }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (G.mode !== 'map') drawHUD();
  if (G.fade > 0) { ctx.fillStyle = `rgba(0,0,0,${G.fade / 12})`; ctx.fillRect(0, 0, VW, VH); }
  if (G.mode === 'map') drawMap();
  if (G.mode === 'pause') overlay('PAUSE', 'P / Esc / Enter で再開', ['← → 移動   Z Space ジャンプ   X 攻撃   C Shift ダッシュ   M マップ']);
  if (G.mode === 'dead') {
    ctx.fillStyle = `rgba(20,0,5,${Math.min(0.75, G.deadT / 60)})`; ctx.fillRect(0, 0, VW, VH);
    if (G.deadT > 40) text('YOU DIED', VW / 2, 140, { size: 28, align: 'center', bold: true, color: '#ff5d73' });
    if (G.deadT > 70) text('Enter でセーブ地点から再開', VW / 2, 166, { size: 11, align: 'center' });
  }
  if (G.mode === 'won') {
    const m = (S.time / 60) | 0;
    overlay('DEMO CLEAR', 'クリスタルを手に入れた — 探索はまだ始まったばかり', [
      `クリア時間 ${String((m / 60) | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, 'Enter で探索を続ける']);
  }
}

function drawTitle() {
  const g = ctx.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, '#05060f'); g.addColorStop(1, '#1a2248');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(255,255,255,${0.1 + hash(1, i) * 0.4 * (0.6 + 0.4 * Math.sin(G.t * 0.03 + i))})`; ctx.fillRect(hash(2, i) * VW | 0, hash(3, i) * VH * 0.7 | 0, 1, 1); }
  ctx.fillStyle = '#0b0e20';
  for (let i = 0; i < 14; i++) { const x = i * 40 - 10, h = 40 + hash(9, i) * 70; ctx.beginPath(); ctx.moveTo(x, VH); ctx.lineTo(x + 20, VH - h); ctx.lineTo(x + 44, VH); ctx.fill(); }
  text('CLAUDE VANIA', VW / 2, 100, { size: 34, align: 'center', bold: true, color: '#9ff4ff' });
  text('— a metroidvania prototype —', VW / 2, 122, { size: 11, align: 'center', color: '#8a93b8' });
  const has = !!loadSave();
  if (((G.t / 30) | 0) % 2 === 0 || true) text((touchOn ? 'タップ: ' : 'Enter: ') + (has ? 'つづきから' : 'はじめる'), VW / 2, 176, { size: 13, align: 'center', bold: true });
  if (has) text((touchOn ? 'NEW ボタン: ' : 'N: ') + 'ニューゲーム', VW / 2, 194, { size: 11, align: 'center', color: '#9aa3c8' });
  text('← → / A D 移動   Z・Space ジャンプ   X 攻撃   C・Shift ダッシュ(入手後)   M マップ   P 一時停止', VW / 2, VH - 16, { size: 9, align: 'center', color: '#8a93b8' });
}

// ───────────────────────── メインループ ─────────────────────────
let last = performance.now(), acc = 0;
const STEP = 1000 / 60;
function frame(now) {
  acc += Math.min(100, now - last); last = now;
  while (acc >= STEP) { update(); just.clear(); acc -= STEP; if (G.mode === 'title') G.t++; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);


// ───────────────────────── タッチ操作 ─────────────────────────
const touchUI = document.getElementById('touch');
function enableTouch() {
  if (touchOn) return;
  touchOn = true; touchUI.style.display = 'block';
  const h = document.getElementById('hint'); if (h) h.style.display = 'none';
  fit();
}
if (window.matchMedia && matchMedia('(pointer: coarse)').matches) enableTouch();
addEventListener('touchstart', enableTouch, { passive: true });
touchUI.querySelectorAll('[data-k]').forEach((b) => {
  const k = b.dataset.k;
  const on = (e) => { e.preventDefault(); initAudio(); try { b.setPointerCapture(e.pointerId); } catch (x) {} if (!keys.has(k)) { keys.add(k); just.add(k); } b.classList.add('on'); };
  const off = (e) => { e.preventDefault(); keys.delete(k); b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
// 画面タップ: プレイ中以外(タイトル/死亡/クリア/マップ/ポーズ)は Enter 扱い
cv.addEventListener('pointerdown', () => { initAudio(); if (G.mode !== 'play') just.add('Enter'); });

// テスト・デバッグ用フック
window.vania = { G, get S() { return S; }, startGame, enterRoom, keys, just, step() { update(); just.clear(); } };
})();
