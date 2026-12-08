// Swap & Cover — Harbourlight Soccer
// A 6v6 arcade soccer game with one signature idea: you do not just switch
// control to another player, you SWAP PLACES with a covering teammate.
// The player you leave behind becomes the cover; the player you take over
// arrives exactly where the danger (or the opening) already is. Swap energy
// refills while your cover shadow holds its zone, so defence literally
// charges your next teleport. Original teams, names, art and sounds.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
const PITCH = { x: 92, y: 118, w: 1096, h: 512 };
const GOAL_H = 132;
const MATCH_SECONDS = 150; // shown as a 90-minute clock
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

const TEAL = { name: 'HARBOURLIGHT', short: 'HAR', shirt: '#12c2a0', dark: '#075e4f', trim: '#eafff8', skin: ['#f2c49b', '#c68642', '#8d5524', '#ffdbac'] };
const CORAL = { name: 'EMBERVALE', short: 'EMB', shirt: '#ff5a4e', dark: '#8f2118', trim: '#fff1ec', skin: ['#ffdbac', '#e0ac69', '#a0662c', '#f2c49b'] };
const ROLES = [
  { role: 'GK', hx: 0.045, hy: 0.50, pace: 0.72 },
  { role: 'LB', hx: 0.24, hy: 0.20, pace: 0.94 },
  { role: 'CB', hx: 0.20, hy: 0.52, pace: 0.88 },
  { role: 'RB', hx: 0.24, hy: 0.82, pace: 0.94 },
  { role: 'MID', hx: 0.43, hy: 0.38, pace: 1.0 },
  { role: 'FWD', hx: 0.58, hy: 0.60, pace: 1.06 },
];
const NAMES = {
  teal: ['Moss', 'Pell', 'Tarn', 'Wick', 'Sable', 'Rook'],
  coral: ['Vex', 'Ondine', 'Marl', 'Kite', 'Bram', 'Flint'],
};

let seed = 20261208;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function lerp(a, b, t) { return a + (b - a) * t; }

const keys = new Set();
const mouse = { x: W / 2, y: H / 2, down: false };
let audioCtx = null;
function beep(freq, dur = 0.09, type = 'sine', gain = 0.05) {
  if (SHOT) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch { /* sound is optional */ }
}
function whistle(times = 1) { for (let i = 0; i < times; i++) setTimeout(() => beep(2200, 0.16, 'square', 0.025), i * 220); }
function crowdSwell() { [392, 494, 587, 784].forEach((f, i) => setTimeout(() => beep(f, 0.35, 'triangle', 0.045), i * 90)); }

function makePlayer(team, i) {
  const r = ROLES[i];
  const dir = team === 'teal' ? 1 : -1;
  const hx = team === 'teal' ? PITCH.x + r.hx * PITCH.w : PITCH.x + (1 - r.hx) * PITCH.w;
  return {
    team, i, role: r.role, name: NAMES[team][i], num: [1, 3, 4, 2, 8, 9][i],
    x: hx, y: PITCH.y + r.hy * PITCH.h, homeX: hx, homeY: PITCH.y + r.hy * PITCH.h,
    vx: 0, vy: 0, dir, pace: r.pace, stamina: 1, kickCd: 0, stun: 0,
    skin: (team === 'teal' ? TEAL : CORAL).skin[i % 4], hair: ['#201612', '#4a2c14', '#0d0d0d', '#6b4423', '#2b2b2b', '#111'][i],
    phase: rnd() * Math.PI * 2, coverUntil: 0,
  };
}

const G = {
  mode: 'menu', // menu | play | goal | end | paused
  t: 0, clock: 0, score: { teal: 0, coral: 0 },
  players: [], ball: null, owner: null, controlled: null, coverMate: null,
  swapEnergy: 1, swapCd: 0, swaps: 0, tackles: 0, shots: { teal: 0, coral: 0 },
  possession: { teal: 0, coral: 0 }, lastTouch: 'teal',
  banner: '', bannerSub: '', bannerUntil: 0, ticker: 'Welcome to Harbourlight Park — swap places, hold the cover, strike.',
  trails: [], particles: [], confetti: [], message: '',
  difficulty: 1, kickoffTeam: 'teal', goalFlash: 0, shake: 0,
};

function resetPositions(kickoffTeam) {
  G.players = [];
  for (let i = 0; i < 6; i++) G.players.push(makePlayer('teal', i));
  for (let i = 0; i < 6; i++) G.players.push(makePlayer('coral', i));
  G.ball = { x: W / 2, y: PITCH.y + PITCH.h / 2, vx: 0, vy: 0, spin: 0, loose: 0 };
  const fwd = G.players.find(p => p.team === kickoffTeam && p.role === 'FWD');
  fwd.x = W / 2 - fwd.dir * 26; fwd.y = G.ball.y;
  G.owner = fwd; G.lastTouch = kickoffTeam;
  G.controlled = G.players.find(p => p.team === 'teal' && p.role === 'MID');
  pickCoverMate();
}
function pickCoverMate() {
  // The cover mate is the teal teammate whose zone best covers the ball side.
  const mates = G.players.filter(p => p.team === 'teal' && p !== G.controlled && p.role !== 'GK');
  mates.sort((a, b) => (Math.abs(a.y - G.ball.y) + dist(a, G.ball) * 0.35) - (Math.abs(b.y - G.ball.y) + dist(b, G.ball) * 0.35));
  G.coverMate = mates[0] || null;
}
function startMatch() {
  G.score = { teal: 0, coral: 0 }; G.clock = 0; G.swaps = 0; G.tackles = 0;
  G.shots = { teal: 0, coral: 0 }; G.possession = { teal: 0, coral: 0 };
  G.swapEnergy = 1; G.kickoffTeam = 'teal';
  resetPositions('teal'); G.mode = 'play';
  banner('KICK OFF', 'WASD move · J pass · K shoot · Q SWAP & COVER · L tackle');
  whistle(1);
}
function banner(text, sub = '', secs = 2.2) {
  G.banner = text; G.bannerSub = sub; G.bannerUntil = G.t + secs;
  statusEl.textContent = text + (sub ? '. ' + sub : '');
}
function say(text) { G.ticker = text; }

// ---------- core actions ----------
function trySwap(target) {
  if (G.mode !== 'play' || G.swapCd > 0 || G.swapEnergy < 0.34) {
    if (G.swapEnergy < 0.34) say('Swap energy low — let your cover shadow hold its zone to recharge.');
    return false;
  }
  const mate = target && target.team === 'teal' && target !== G.controlled ? target : G.coverMate;
  if (!mate || mate.role === 'GK') return false;
  const me = G.controlled;
  G.trails.push({ x1: me.x, y1: me.y, x2: mate.x, y2: mate.y, until: G.t + 0.55, hue: '#2ee6c8' });
  G.trails.push({ x1: mate.x, y1: mate.y, x2: me.x, y2: me.y, until: G.t + 0.55, hue: '#ffe066' });
  [me.x, mate.x] = [mate.x, me.x]; [me.y, mate.y] = [mate.y, me.y];
  [me.vx, mate.vx] = [mate.vx, me.vx]; [me.vy, mate.vy] = [mate.vy, me.vy];
  if (G.owner === me) G.owner = mate; // ball stays with the shirt you left: cover keeps possession safe
  G.controlled = mate; me.coverUntil = G.t + 3.2;
  G.swapEnergy -= 0.34; G.swapCd = 0.55; G.swaps++;
  burst(me.x, me.y, '#2ee6c8', 14); burst(mate.x, mate.y, '#ffe066', 14);
  beep(880, 0.12, 'triangle', 0.06); setTimeout(() => beep(1320, 0.14, 'triangle', 0.05), 70);
  say(`SWAP! ${mate.name} arrives in the danger zone — ${me.name} drops in as cover.`);
  pickCoverMate();
  return true;
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, s = 30 + rnd() * 130;
    G.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 0.55, color, r: 2 + rnd() * 3 });
  }
}
function kickBall(p, tx, ty, power, lift = 0) {
  const dx = tx - G.ball.x, dy = ty - G.ball.y, d = Math.hypot(dx, dy) || 1;
  G.ball.vx = dx / d * power; G.ball.vy = dy / d * power; G.ball.spin = lift;
  G.ball.loose = 0.28; G.owner = null; G.lastTouch = p.team; p.kickCd = 0.35;
  beep(180 + power * 0.25, 0.07, 'sine', 0.05);
}
function passBall(p) {
  const mates = G.players.filter(q => q.team === p.team && q !== p && q.role !== 'GK');
  // Aim assist: best mate in the direction the player faces / mouse points.
  const aim = p === G.controlled ? Math.atan2(mouse.y - p.y, mouse.x - p.x) : Math.atan2(p.dir * 0.2, p.dir);
  mates.sort((a, b) => {
    const score = q => Math.abs(angleDiff(Math.atan2(q.y - p.y, q.x - p.x), aim)) * 260 + dist(p, q) * 0.25;
    return score(a) - score(b);
  });
  const m = mates[0];
  kickBall(p, m.x + m.vx * 0.25, m.y + m.vy * 0.25, clamp(dist(p, m) * 2.1, 260, 560));
  say(`${p.name} threads it to ${m.name}.`);
}
function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
function shootBall(p) {
  const goalX = p.team === 'teal' ? PITCH.x + PITCH.w + 18 : PITCH.x - 18;
  const aimY = p === G.controlled
    ? clamp(mouse.y, PITCH.y + PITCH.h / 2 - GOAL_H / 2 + 8, PITCH.y + PITCH.h / 2 + GOAL_H / 2 - 8)
    : PITCH.y + PITCH.h / 2 + (rnd() - 0.5) * (GOAL_H - 30);
  G.shots[p.team]++;
  kickBall(p, goalX, aimY, 720, 1);
  say(`${p.name} SHOOTS for ${p.team === 'teal' ? TEAL.name : CORAL.name}!`);
}
function tackle(p) {
  if (!G.owner || G.owner.team === p.team) return;
  if (dist(p, G.owner) < 46) {
    const victim = G.owner;
    victim.stun = 0.8; G.owner = p; G.lastTouch = p.team; G.tackles++;
    burst(victim.x, victim.y, '#ffffff', 10); beep(140, 0.1, 'square', 0.04);
    say(`${p.name} wins it cleanly off ${victim.name}!`);
  } else {
    p.vx += p.dir * 160; say(`${p.name} lunges — too far away. Swap closer first!`);
  }
}

// ---------- simulation ----------
function moveToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const s = Math.min(speed, d / Math.max(dt, 0.001));
  p.vx = lerp(p.vx, dx / d * s, 0.18); p.vy = lerp(p.vy, dy / d * s, 0.18);
}
function aiThink(p, dt) {
  const ballSide = (G.ball.x - PITCH.x) / PITCH.w;
  const shift = (ballSide - 0.5) * 150 * (p.team === 'teal' ? 1 : 1);
  let tx = p.homeX + shift, ty = p.homeY + (G.ball.y - (PITCH.y + PITCH.h / 2)) * 0.16;
  const speedBase = 150 * p.pace * (p.team === 'coral' ? 0.92 + G.difficulty * 0.09 : 1);
  if (p.role === 'GK') {
    tx = p.team === 'teal' ? PITCH.x + 34 : PITCH.x + PITCH.w - 34;
    ty = clamp(G.ball.y, PITCH.y + PITCH.h / 2 - GOAL_H / 2 - 26, PITCH.y + PITCH.h / 2 + GOAL_H / 2 + 26);
    moveToward(p, tx, ty, 235, dt); return;
  }
  if (G.owner === p) {
    const goalX = p.team === 'teal' ? PITCH.x + PITCH.w : PITCH.x;
    tx = goalX; ty = PITCH.y + PITCH.h / 2 + Math.sin(G.t * 1.7 + p.phase) * 90;
    moveToward(p, tx, ty, speedBase * 1.12, dt);
    p.kickCd -= dt;
    const dGoal = Math.abs(goalX - p.x);
    const pressured = G.players.some(q => q.team !== p.team && dist(q, p) < 74);
    if (p.kickCd <= 0 && dGoal < 300) shootBall(p);
    else if (p.kickCd <= 0 && pressured && rnd() < 0.02) passBall(p);
    else if (p.kickCd <= 0 && rnd() < 0.004) passBall(p);
    return;
  }
  const mates = G.players.filter(q => q.team === p.team && q.role !== 'GK');
  const nearest = mates.slice().sort((a, b) => dist(a, G.ball) - dist(b, G.ball))[0];
  const second = mates.slice().sort((a, b) => dist(a, G.ball) - dist(b, G.ball))[1];
  if (!G.owner && p === nearest) { moveToward(p, G.ball.x, G.ball.y, speedBase * 1.18, dt); return; }
  if (G.owner && G.owner.team !== p.team) {
    if (p === nearest) { moveToward(p, G.owner.x, G.owner.y, speedBase * 1.16, dt);
      if (p.team === 'coral' && dist(p, G.owner) < 34 && rnd() < 0.03 + G.difficulty * 0.012) tackle(p);
      return; }
    if (p === second) { // the cover shadow: goal-side, cutting the lane
      const gx = p.team === 'teal' ? PITCH.x : PITCH.x + PITCH.w;
      moveToward(p, lerp(G.ball.x, gx, 0.34), lerp(G.ball.y, PITCH.y + PITCH.h / 2, 0.3), speedBase * 1.05, dt);
      return;
    }
  }
  if (G.owner && G.owner.team === p.team) { tx += p.dir * 90; ty += (p.homeY < PITCH.y + PITCH.h / 2 ? -46 : 46); }
  moveToward(p, tx, ty, speedBase, dt);
}
function update(dt) {
  G.t += dt;
  G.trails = G.trails.filter(t => t.until > G.t);
  G.particles = G.particles.filter(pt => (pt.life -= dt) > 0);
  for (const pt of G.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 220 * dt; }
  G.confetti = G.confetti.filter(c => c.y < H + 20);
  for (const c of G.confetti) { c.y += c.vy * dt; c.x += Math.sin(G.t * 3 + c.phase) * 40 * dt; c.rot += dt * 4; }
  if (G.mode !== 'play') return;
  G.clock += dt;
  G.swapCd = Math.max(0, G.swapCd - dt);
  // Cover recharges swap energy: a teammate holding a cover zone pays for the next swap.
  const covering = G.players.some(p => p.team === 'teal' && p.coverUntil > G.t);
  G.swapEnergy = clamp(G.swapEnergy + dt * (covering ? 0.16 : 0.055), 0, 1);
  if (G.owner) G.possession[G.owner.team] += dt;
  if (G.clock >= MATCH_SECONDS) { endMatch(); return; }

  const me = G.controlled;
  let mx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let my = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  const sprint = keys.has('shift') && me.stamina > 0.05;
  me.stamina = clamp(me.stamina + (sprint && (mx || my) ? -dt * 0.32 : dt * 0.16), 0, 1);
  if (mx || my) { const d = Math.hypot(mx, my); moveToward(me, me.x + mx / d * 80, me.y + my / d * 80, sprint ? 292 : 218, dt); }
  else { me.vx *= 0.82; me.vy *= 0.82; }

  for (const p of G.players) {
    if (p !== me && p.stun <= 0) aiThink(p, dt);
    p.stun = Math.max(0, p.stun - dt);
    p.x = clamp(p.x + p.vx * dt, PITCH.x - 26, PITCH.x + PITCH.w + 26);
    p.y = clamp(p.y + p.vy * dt, PITCH.y - 14, PITCH.y + PITCH.h + 14);
    p.phase += dt * (Math.hypot(p.vx, p.vy) > 30 ? 11 : 2);
  }
  // gentle separation so bodies never stack
  for (let i = 0; i < G.players.length; i++) for (let j = i + 1; j < G.players.length; j++) {
    const a = G.players[i], b = G.players[j], d = dist(a, b);
    if (d > 0 && d < 26) { const push = (26 - d) / 2, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push; }
  }
  updateBall(dt);
  pickCoverMate();
}
function updateBall(dt) {
  const b = G.ball;
  if (G.owner) {
    const o = G.owner, face = Math.atan2(o.vy, o.vx);
    const moving = Math.hypot(o.vx, o.vy) > 24;
    const tx = o.x + (moving ? Math.cos(face) * 20 : o.dir * 20);
    const ty = o.y + (moving ? Math.sin(face) * 20 : 8);
    b.x = lerp(b.x, tx, 0.55); b.y = lerp(b.y, ty, 0.55); b.vx = o.vx; b.vy = o.vy;
    return;
  }
  b.loose = Math.max(0, b.loose - dt);
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.vx *= Math.pow(0.32, dt); b.vy *= Math.pow(0.32, dt);
  const midY = PITCH.y + PITCH.h / 2;
  // goal?
  if ((b.x < PITCH.x - 14 || b.x > PITCH.x + PITCH.w + 14) && Math.abs(b.y - midY) < GOAL_H / 2) {
    goal(b.x > W / 2 ? 'teal' : 'coral'); return;
  }
  // posts + goal-line bounce outside the mouth
  if (b.x < PITCH.x + 4 && Math.abs(b.y - midY) >= GOAL_H / 2) { b.x = PITCH.x + 4; b.vx = Math.abs(b.vx) * 0.55; postClang(); }
  if (b.x > PITCH.x + PITCH.w - 4 && Math.abs(b.y - midY) >= GOAL_H / 2) { b.x = PITCH.x + PITCH.w - 4; b.vx = -Math.abs(b.vx) * 0.55; postClang(); }
  if (b.y < PITCH.y + 4) { b.y = PITCH.y + 4; b.vy = Math.abs(b.vy) * 0.6; }
  if (b.y > PITCH.y + PITCH.h - 4) { b.y = PITCH.y + PITCH.h - 4; b.vy = -Math.abs(b.vy) * 0.6; }
  // pickups, interceptions, GK saves
  if (b.loose <= 0) {
    for (const p of G.players) {
      if (p.stun > 0 || p.kickCd > 0.12) continue;
      const reach = p.role === 'GK' ? 34 : 24;
      if (dist(p, b) < reach) {
        const speed = Math.hypot(b.vx, b.vy);
        if (p.role === 'GK' && speed > 330) {
          b.vx = p.dir * 420; b.vy = (rnd() - 0.5) * 420; b.loose = 0.3;
          burst(b.x, b.y, '#ffe066', 16); say(`SAVED by ${p.name}! Strong wrists at Harbourlight Park.`);
          beep(520, 0.15, 'triangle', 0.06);
        } else {
          G.owner = p; G.lastTouch = p.team;
          if (p.team === 'teal' && p.role !== 'GK' && dist(p, b) < 24 && G.controlled !== p && rnd() < 0.5) G.controlled = p;
          say(`${p.name} collects it for ${p.team === 'teal' ? TEAL.name : CORAL.name}.`);
        }
        break;
      }
    }
  }
}
function postClang() { beep(1560, 0.18, 'square', 0.03); say('Off the woodwork! The frame is still rattling.'); }
function goal(team) {
  G.score[team]++; G.goalFlash = 1; G.shake = 9; G.mode = 'goal';
  const scorer = G.players.filter(p => p.team === team).sort((a, b) => dist(a, G.ball) - dist(b, G.ball))[0];
  banner(team === 'teal' ? 'GOAL — HARBOURLIGHT!' : 'GOAL — EMBERVALE',
    `${scorer.name} finishes it · ${TEAL.short} ${G.score.teal}–${G.score.coral} ${CORAL.short}`, 3);
  say(team === 'teal' ? 'The harbour end erupts! Swap, cover, strike — textbook.' : 'Embervale punish the gap. Swap earlier, cover deeper.');
  crowdSwell(); whistle(1);
  for (let i = 0; i < 130; i++) G.confetti.push({ x: rnd() * W, y: -20 - rnd() * 220, vy: 90 + rnd() * 150, phase: rnd() * 9, rot: rnd() * 9, color: ['#2ee6c8', '#ffe066', '#ff5a4e', '#ffffff'][i % 4] });
  setTimeout(() => { if (G.mode === 'goal') { resetPositions(team === 'teal' ? 'coral' : 'teal'); G.mode = 'play'; } }, SHOT ? 999999 : 2900);
}
function endMatch() {
  G.mode = 'end'; whistle(3);
  const verdict = G.score.teal > G.score.coral ? 'HARBOURLIGHT WIN THE CUP' : G.score.teal < G.score.coral ? 'EMBERVALE TAKE IT' : 'HONOURS EVEN — A DRAW';
  banner('FULL TIME', `${verdict} · ${TEAL.short} ${G.score.teal}–${G.score.coral} ${CORAL.short} · ${G.swaps} swaps`, 999);
  crowdSwell();
}

// ---------- rendering ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawStadium() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0a2036'); sky.addColorStop(0.55, '#0d2f2a'); sky.addColorStop(1, '#071a14');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // crowd banks: thousands of deterministic dots, teal left / coral right
  for (let i = 0; i < 2600; i++) {
    const x = (i * 37.7) % W, row = Math.floor(i / 130);
    const y = 66 + row * 5.2 + ((i * 13) % 3);
    if (y > 112) continue;
    ctx.fillStyle = x < W / 2 ? ['#1d7a68', '#2ee6c8', '#eafff8', '#155e50'][i % 4] : ['#a63a30', '#ff8a7a', '#fff1ec', '#7c2a22'][i % 4];
    ctx.globalAlpha = 0.5 + ((i * 7) % 10) / 22;
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.globalAlpha = 1;
  // floodlight glow
  for (const fx of [70, W - 70]) {
    const g = ctx.createRadialGradient(fx, 44, 4, fx, 44, 340);
    g.addColorStop(0, 'rgba(255,250,205,0.5)'); g.addColorStop(1, 'rgba(255,250,205,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 420);
    ctx.fillStyle = '#dfe9ee'; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) ctx.fillRect(fx - 24 + c * 13, 26 + r * 11, 9, 7);
  }
  // ad boards
  const boards = ['HARBOURLIGHT PARK', 'SWAP · COVER · STRIKE', 'EMBERVALE FC', 'TIDE & TIMBER CO.', 'NORTH PIER RADIO', 'CUP FINAL NIGHT'];
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  boards.forEach((text, i) => {
    const bw = PITCH.w / boards.length, x = PITCH.x + i * bw;
    ctx.fillStyle = i % 2 ? '#10283e' : '#0e3a30'; ctx.fillRect(x, PITCH.y + PITCH.h + 12, bw - 4, 30);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(x, PITCH.y + PITCH.h + 12, bw - 4, 30);
    ctx.fillStyle = i % 2 ? '#9fd8ff' : '#2ee6c8'; ctx.fillText(text, x + bw / 2, PITCH.y + PITCH.h + 32);
  });
}
function drawPitch() {
  const { x, y, w, h } = PITCH;
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = i % 2 ? '#1d7a3a' : '#229147';
    ctx.fillRect(x + i * w / 14, y, w / 14 + 1, h);
  }
  const sheen = ctx.createLinearGradient(x, y, x, y + h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sheen; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath(); ctx.moveTo(W / 2, y); ctx.lineTo(W / 2, y + h); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, y + h / 2, 74, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(W / 2, y + h / 2, 4, 0, Math.PI * 2); ctx.fill();
  for (const side of [0, 1]) {
    const gx = side ? x + w : x, dir = side ? -1 : 1;
    ctx.strokeRect(side ? gx - 150 : gx, y + h / 2 - 128, 150, 256);
    ctx.strokeRect(side ? gx - 62 : gx, y + h / 2 - 66, 62, 132);
    ctx.beginPath(); ctx.arc(gx + dir * 104, y + h / 2, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(gx + dir * 104, y + h / 2, 58, side ? Math.PI * 0.62 : -Math.PI * 0.38, side ? Math.PI * 1.38 : Math.PI * 0.38); ctx.stroke();
    // goal frame + net
    const gy = y + h / 2 - GOAL_H / 2;
    ctx.fillStyle = 'rgba(240,248,255,0.28)'; ctx.fillRect(side ? gx : gx - 30, gy, 30, GOAL_H);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
    for (let n = 0; n <= 6; n++) { ctx.beginPath(); ctx.moveTo(side ? gx : gx - 30, gy + n * GOAL_H / 6); ctx.lineTo(side ? gx + 30 : gx, gy + n * GOAL_H / 6); ctx.stroke(); }
    for (let n = 0; n <= 3; n++) { ctx.beginPath(); ctx.moveTo((side ? gx : gx - 30) + n * 10, gy); ctx.lineTo((side ? gx : gx - 30) + n * 10, gy + GOAL_H); ctx.stroke(); }
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5;
    ctx.strokeRect(side ? gx : gx - 30, gy, 30, GOAL_H);
    ctx.lineWidth = 3;
  }
  for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + (cy === y ? -22 : 22)); ctx.stroke();
    ctx.fillStyle = '#ffe066'; ctx.beginPath();
    ctx.moveTo(cx, cy + (cy === y ? -22 : 22)); ctx.lineTo(cx + (cx === x ? 16 : -16), cy + (cy === y ? -16 : 16)); ctx.lineTo(cx, cy + (cy === y ? -10 : 10)); ctx.fill();
  }
}
function drawCoverZones() {
  // The cover shadow each teal defender projects toward goal, plus swap link.
  for (const p of G.players) {
    if (p.team !== 'teal' || p.role === 'GK') continue;
    const active = p.coverUntil > G.t || p === G.coverMate;
    ctx.save();
    ctx.globalAlpha = active ? 0.20 : 0.07;
    ctx.fillStyle = '#2ee6c8';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - 96, p.y - 52); ctx.lineTo(p.x - 118, p.y); ctx.lineTo(p.x - 96, p.y + 52);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (G.controlled && G.coverMate && G.mode === 'play') {
    ctx.save();
    ctx.setLineDash([7, 7]); ctx.lineDashOffset = -G.t * 46;
    ctx.strokeStyle = G.swapEnergy >= 0.34 ? 'rgba(46,230,200,0.95)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(G.controlled.x, G.controlled.y); ctx.lineTo(G.coverMate.x, G.coverMate.y); ctx.stroke();
    const mx = (G.controlled.x + G.coverMate.x) / 2, my = (G.controlled.y + G.coverMate.y) / 2;
    ctx.setLineDash([]); ctx.fillStyle = '#07332a'; roundRect(mx - 34, my - 13, 68, 24, 12); ctx.fill();
    ctx.strokeStyle = '#2ee6c8'; ctx.stroke();
    ctx.fillStyle = '#eafff8'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('Q  SWAP', mx, my + 4);
    ctx.restore();
  }
  for (const t of G.trails) {
    ctx.save(); ctx.globalAlpha = clamp((t.until - G.t) / 0.55, 0, 1);
    ctx.strokeStyle = t.hue; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(t.x1, t.y1);
    ctx.quadraticCurveTo((t.x1 + t.x2) / 2, Math.min(t.y1, t.y2) - 74, t.x2, t.y2); ctx.stroke();
    ctx.restore();
  }
}
function drawPlayer(p) {
  const kit = p.team === 'teal' ? TEAL : CORAL;
  const run = Math.hypot(p.vx, p.vy) > 30;
  const bob = run ? Math.abs(Math.sin(p.phase)) * 3.2 : Math.sin(p.phase) * 0.8;
  const legSwing = run ? Math.sin(p.phase) * 9 : 3;
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(3, 17, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
  if (p === G.controlled) {
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 16, 22 + Math.sin(G.t * 6) * 2, 8, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffe066'; ctx.beginPath();
    ctx.moveTo(-7, -42 - Math.sin(G.t * 6) * 3); ctx.lineTo(7, -42 - Math.sin(G.t * 6) * 3); ctx.lineTo(0, -33 - Math.sin(G.t * 6) * 3); ctx.fill();
  }
  if (p === G.coverMate && G.mode === 'play') {
    ctx.strokeStyle = 'rgba(46,230,200,0.95)'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.ellipse(0, 16, 21, 8, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  // legs + boots
  ctx.strokeStyle = kit.dark; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, 4 - bob); ctx.lineTo(-4 - legSwing, 16); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, 4 - bob); ctx.lineTo(4 + legSwing, 16); ctx.stroke();
  ctx.fillStyle = '#14181d';
  ctx.fillRect(-9 - legSwing, 15, 10, 5); ctx.fillRect(1 + legSwing, 15, 10, 5);
  // shorts + shirt with sash
  ctx.fillStyle = kit.dark; roundRect(-10, -4 - bob, 20, 11, 4); ctx.fill();
  ctx.fillStyle = p.role === 'GK' ? '#ffd23e' : kit.shirt;
  roundRect(-12, -22 - bob, 24, 20, 7); ctx.fill();
  ctx.save(); roundRect(-12, -22 - bob, 24, 20, 7); ctx.clip();
  ctx.fillStyle = kit.trim; ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.moveTo(-12, -8 - bob); ctx.lineTo(12, -22 - bob); ctx.lineTo(12, -14 - bob); ctx.lineTo(-12, 0 - bob); ctx.fill();
  ctx.restore();
  // arms
  ctx.strokeStyle = p.skin; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-11, -18 - bob); ctx.lineTo(-16, -6 - bob + legSwing * 0.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(11, -18 - bob); ctx.lineTo(16, -6 - bob - legSwing * 0.5); ctx.stroke();
  // head + hair
  ctx.fillStyle = p.skin; ctx.beginPath(); ctx.arc(0, -30 - bob, 8.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.hair; ctx.beginPath(); ctx.arc(0, -33 - bob, 8.5, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillRect(-8.5, -34 - bob, 17, 3.5);
  // number
  ctx.fillStyle = kit.dark; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(String(p.num), 0, -8 - bob);
  ctx.restore();
  // name plate
  ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
  const label = `${p.name} · ${p.role}`;
  const tw = ctx.measureText(label).width + 12;
  ctx.fillStyle = p.team === 'teal' ? 'rgba(4,51,42,0.82)' : 'rgba(66,16,12,0.82)';
  roundRect(p.x - tw / 2, p.y + 21, tw, 16, 8); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillText(label, p.x, p.y + 33);
  if (p.stun > 0) { ctx.font = '15px system-ui'; ctx.fillText('✦ ✦', p.x, p.y - 44); }
}
function drawBall() {
  const b = G.ball, speed = Math.hypot(b.vx, b.vy);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(b.x + 3, b.y + 9, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  if (speed > 260 && !G.owner) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.055, b.y - b.vy * 0.055); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const g = ctx.createRadialGradient(b.x - 4, b.y - 5, 2, b.x, b.y, 13);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#c9d4dc');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#26313a'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#26313a';
  const rot = G.t * (2 + speed / 90);
  for (let i = 0; i < 5; i++) {
    const a = rot + i * Math.PI * 2 / 5;
    ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * 6.4, b.y + Math.sin(a) * 6.4, 2.7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(b.x, b.y, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function clockText() {
  const mins = Math.min(90, Math.floor(G.clock / MATCH_SECONDS * 90));
  const secs = Math.floor((G.clock / MATCH_SECONDS * 90 - mins) * 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
function drawHUD() {
  ctx.save();
  // scoreboard
  ctx.fillStyle = 'rgba(5,22,32,0.92)'; roundRect(352, 14, 576, 52, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(46,230,200,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#2ee6c8'; ctx.font = 'bold 21px system-ui';
  ctx.fillText(`${TEAL.name}  ${G.score.teal}`, 492, 48);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 17px system-ui'; ctx.fillText('—', 640, 47);
  ctx.fillStyle = '#ff8a7a'; ctx.font = 'bold 21px system-ui';
  ctx.fillText(`${G.score.coral}  ${CORAL.name}`, 788, 48);
  ctx.fillStyle = '#ffe066'; roundRect(598, 20, 84, 24, 8); ctx.fill();
  ctx.fillStyle = '#17202a'; ctx.font = 'bold 17px ui-monospace, monospace';
  ctx.fillText(clockText(), 640, 38);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '11px system-ui';
  ctx.fillText(G.mode === 'end' ? 'FULL TIME' : G.clock < MATCH_SECONDS / 2 ? '1ST HALF · CUP FINAL' : '2ND HALF · CUP FINAL', 640, 59);
  // left panel: swap energy + stamina
  ctx.fillStyle = 'rgba(5,22,32,0.88)'; roundRect(18, 14, 300, 86, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15px system-ui';
  ctx.fillText('⇄  SWAP & COVER ENERGY', 34, 38);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(34, 46, 268, 15, 7); ctx.fill();
  const eg = ctx.createLinearGradient(34, 0, 302, 0); eg.addColorStop(0, '#12c2a0'); eg.addColorStop(1, '#ffe066');
  ctx.fillStyle = eg; roundRect(34, 46, Math.max(14, 268 * G.swapEnergy), 15, 7); ctx.fill();
  for (let i = 1; i < 3; i++) { ctx.fillStyle = 'rgba(5,22,32,0.9)'; ctx.fillRect(34 + i * 268 / 3, 46, 3, 15); }
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '12px system-ui';
  ctx.fillText(`Q swap · click a teammate · ${G.swaps} swaps · ${G.tackles} tackles`, 34, 80);
  ctx.fillText(`Stamina ${'▰'.repeat(Math.round((G.controlled?.stamina || 1) * 8))}${'▱'.repeat(8 - Math.round((G.controlled?.stamina || 1) * 8))}`, 34, 95);
  // right panel: match stats
  const poss = G.possession.teal + G.possession.coral || 1;
  ctx.fillStyle = 'rgba(5,22,32,0.88)'; roundRect(962, 14, 300, 86, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15px system-ui'; ctx.fillText('MATCH CENTRE', 978, 38);
  ctx.font = '13px system-ui'; ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText(`Possession  ${Math.round(G.possession.teal / poss * 100)}% — ${Math.round(G.possession.coral / poss * 100)}%`, 978, 58);
  ctx.fillText(`Shots  ${G.shots.teal} — ${G.shots.coral}      Difficulty ${['', 'Amateur', 'Pro', 'Legend'][G.difficulty]} (1/2/3)`, 978, 76);
  ctx.fillText(G.owner ? `Ball: ${G.owner.name} (${G.owner.team === 'teal' ? TEAL.short : CORAL.short})` : 'Ball: loose — nearest player hunts it', 978, 94);
  // commentary ticker
  ctx.fillStyle = 'rgba(5,22,32,0.9)'; roundRect(190, 678, 900, 32, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,224,102,0.55)'; ctx.stroke();
  ctx.fillStyle = '#ffe066'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'left';
  ctx.fillText('● LIVE', 212, 699);
  ctx.fillStyle = '#ffffff'; ctx.font = '14px system-ui';
  ctx.fillText(G.ticker, 282, 699);
  ctx.restore();
}
function drawBanner() {
  if (G.t > G.bannerUntil || !G.banner) return;
  ctx.save(); ctx.textAlign = 'center';
  const pulse = 1 + Math.sin(G.t * 7) * 0.015;
  ctx.translate(W / 2, 300); ctx.scale(pulse, pulse);
  ctx.fillStyle = 'rgba(4,26,36,0.88)'; roundRect(-430, -62, 860, 124, 22); ctx.fill();
  ctx.strokeStyle = '#2ee6c8'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 54px system-ui';
  ctx.fillText(G.banner, 0, 2);
  ctx.fillStyle = '#ffe066'; ctx.font = 'bold 19px system-ui';
  ctx.fillText(G.bannerSub, 0, 38);
  ctx.restore();
}
function drawMenu() {
  ctx.save();
  ctx.fillStyle = 'rgba(3,16,24,0.62)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#2ee6c8'; ctx.font = 'bold 20px system-ui';
  ctx.fillText('H A R B O U R L I G H T   P A R K   ·   C U P   F I N A L', W / 2, 168);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 92px system-ui';
  ctx.fillText('SWAP & COVER', W / 2, 258);
  ctx.fillStyle = '#ffe066'; ctx.font = 'bold 25px system-ui';
  ctx.fillText('Don’t chase the danger. Trade places with the cover.', W / 2, 300);
  ctx.fillStyle = 'rgba(5,26,36,0.92)'; roundRect(290, 330, 700, 196, 20); ctx.fill();
  ctx.strokeStyle = 'rgba(46,230,200,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '19px system-ui';
  const lines = [
    'WASD / arrows — move        Shift — sprint',
    'J — pass to best lane        K — shoot at mouse',
    'Q — SWAP places with cover mate (click a teammate too)',
    'L — tackle        P — pause        R — restart        1/2/3 — difficulty',
    'Your old shirt becomes the cover shadow and recharges swap energy.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 372 + i * 34));
  ctx.fillStyle = '#12c2a0'; roundRect(490, 552, 300, 58, 29); ctx.fill();
  ctx.fillStyle = '#04231c'; ctx.font = '900 25px system-ui';
  ctx.fillText('▶  KICK OFF', W / 2, 590);
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '15px system-ui';
  ctx.fillText('Press Enter or click Kick Off · 6v6 · 90-minute clock in 150 seconds', W / 2, 642);
  ctx.restore();
}
function drawEnd() {
  if (G.mode !== 'end') return;
  ctx.save();
  ctx.fillStyle = 'rgba(3,16,24,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe066'; ctx.font = '900 64px system-ui';
  ctx.fillText('FULL TIME', W / 2, 238);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 44px system-ui';
  ctx.fillText(`${TEAL.name}  ${G.score.teal} — ${G.score.coral}  ${CORAL.name}`, W / 2, 302);
  const poss = G.possession.teal + G.possession.coral || 1;
  ctx.font = '21px system-ui'; ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(`Possession ${Math.round(G.possession.teal / poss * 100)}% · Shots ${G.shots.teal}–${G.shots.coral} · Swaps ${G.swaps} · Tackles ${G.tackles}`, W / 2, 352);
  ctx.fillText(G.score.teal > G.score.coral ? '🏆 Harbourlight lift the cup under the floodlights!' : G.score.teal < G.score.coral ? 'Embervale lift the cup. Swap earlier next time.' : 'A draw worthy of a replay.', W / 2, 392);
  ctx.fillStyle = '#12c2a0'; roundRect(490, 438, 300, 58, 29); ctx.fill();
  ctx.fillStyle = '#04231c'; ctx.font = '900 24px system-ui'; ctx.fillText('↻  PLAY AGAIN', W / 2, 476);
  ctx.restore();
}
function render() {
  ctx.save();
  if (G.shake > 0) { ctx.translate((rnd() - 0.5) * G.shake, (rnd() - 0.5) * G.shake); G.shake *= 0.86; if (G.shake < 0.4) G.shake = 0; }
  drawStadium(); drawPitch(); drawCoverZones();
  const sorted = G.players.slice().sort((a, b) => a.y - b.y);
  for (const p of sorted) drawPlayer(p);
  drawBall();
  for (const pt of G.particles) {
    ctx.globalAlpha = clamp(pt.life / 0.55, 0, 1); ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const c of G.confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot); ctx.fillStyle = c.color; ctx.fillRect(-5, -3, 10, 6); ctx.restore();
  }
  if (G.goalFlash > 0) { ctx.fillStyle = `rgba(255,224,102,${G.goalFlash * 0.18})`; ctx.fillRect(0, 0, W, H); G.goalFlash -= 0.02; }
  drawHUD();
  if (G.mode === 'menu') drawMenu();
  else if (G.mode === 'end') drawEnd();
  else drawBanner();
  if (G.mode === 'paused') {
    ctx.fillStyle = 'rgba(3,16,24,0.6)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.font = '900 54px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, 360);
    ctx.font = '20px system-ui'; ctx.fillText('Press P to resume', W / 2, 398);
  }
  ctx.restore();
}

// ---------- input ----------
function canvasPos(event) {
  const r = canvas.getBoundingClientRect();
  return { x: (event.clientX - r.left) / r.width * W, y: (event.clientY - r.top) / r.height * H };
}
canvas.addEventListener('mousemove', e => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; });
canvas.addEventListener('mousedown', e => {
  const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; mouse.down = true;
  if (G.mode === 'menu' || G.mode === 'end') { startMatch(); return; }
  if (G.mode !== 'play') return;
  const mate = G.players.filter(q => q.team === 'teal' && q.role !== 'GK')
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  if (mate && Math.hypot(mate.x - p.x, mate.y - p.y) < 44 && mate !== G.controlled) trySwap(mate);
  else if (G.owner === G.controlled) shootBall(G.controlled);
});
window.addEventListener('mouseup', () => { mouse.down = false; });
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === 'enter' && (G.mode === 'menu' || G.mode === 'end')) startMatch();
  if (k === 'r' && G.mode !== 'menu') startMatch();
  if (k === 'p' && (G.mode === 'play' || G.mode === 'paused')) G.mode = G.mode === 'play' ? 'paused' : 'play';
  if (['1', '2', '3'].includes(k)) { G.difficulty = Number(k); say(`Difficulty set to ${['', 'Amateur', 'Pro', 'Legend'][G.difficulty]}.`); }
  if (G.mode !== 'play') return;
  if (k === 'q' || k === ' ') trySwap();
  if (k === 'j' && G.owner === G.controlled) passBall(G.controlled);
  if (k === 'k' && G.owner === G.controlled) shootBall(G.controlled);
  if (k === 'l') tackle(G.controlled);
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

// ---------- deterministic screenshot scenes (real game states) ----------
function setupShot(kind) {
  startMatch();
  G.bannerUntil = 0;
  const teal = Object.fromEntries(G.players.filter(p => p.team === 'teal').map(p => [p.role, p]));
  const coral = Object.fromEntries(G.players.filter(p => p.team === 'coral').map(p => [p.role, p]));
  const place = (p, x, y) => { p.x = x; p.y = y; p.vx = 40; p.vy = 0; };
  if (kind === 'cover') {
    G.clock = 62; G.score = { teal: 1, coral: 1 }; G.swaps = 7; G.tackles = 4;
    G.shots = { teal: 6, coral: 5 }; G.possession = { teal: 34, coral: 28 }; G.swapEnergy = 0.82;
    place(teal.GK, 132, 374); place(teal.LB, 330, 238); place(teal.CB, 420, 452);
    place(teal.RB, 610, 528); place(teal.MID, 742, 336); place(teal.FWD, 918, 428);
    place(coral.GK, 1146, 360); place(coral.LB, 1010, 520); place(coral.CB, 958, 300);
    place(coral.RB, 1044, 214); place(coral.MID, 822, 470); place(coral.FWD, 560, 282);
    G.owner = teal.MID; G.controlled = teal.MID;
    teal.CB.coverUntil = G.t + 99;
    G.ball.x = 766; G.ball.y = 348;
    say('Sable drives at the box — Q swaps Rook into the far-post lane, Tarn covers behind.');
  } else if (kind === 'swap') {
    G.clock = 96; G.score = { teal: 2, coral: 1 }; G.swaps = 11; G.tackles = 6;
    G.shots = { teal: 9, coral: 7 }; G.possession = { teal: 52, coral: 44 }; G.swapEnergy = 0.48;
    place(teal.GK, 138, 386); place(teal.LB, 452, 226); place(teal.CB, 386, 470);
    place(teal.RB, 688, 540); place(teal.MID, 806, 300); place(teal.FWD, 986, 402);
    place(coral.GK, 1150, 344); place(coral.LB, 1036, 512); place(coral.CB, 972, 252);
    place(coral.RB, 1082, 438); place(coral.MID, 704, 442); place(coral.FWD, 528, 330);
    G.owner = coral.FWD; G.controlled = teal.LB;
    G.ball.x = 552; G.ball.y = 340;
    G.trails.push({ x1: 452, y1: 226, x2: 386, y2: 470, until: G.t + 99, hue: '#2ee6c8' });
    G.trails.push({ x1: 386, y1: 470, x2: 452, y2: 226, until: G.t + 99, hue: '#ffe066' });
    burst(452, 226, '#ffe066', 18); burst(386, 470, '#2ee6c8', 18);
    for (const pt of G.particles) pt.life = 99;
    say('SWAP! Pell trades places with Tarn — the cover shadow cuts Embervale’s lane.');
  } else if (kind === 'goal') {
    G.clock = 121; G.score = { teal: 2, coral: 1 }; G.swaps = 13; G.tackles = 7;
    G.shots = { teal: 11, coral: 8 }; G.possession = { teal: 66, coral: 55 }; G.swapEnergy = 0.66;
    place(teal.GK, 140, 374); place(teal.LB, 420, 250); place(teal.CB, 520, 480);
    place(teal.RB, 730, 536); place(teal.MID, 858, 330); place(teal.FWD, 1028, 410);
    place(coral.GK, 1128, 438); place(coral.LB, 1018, 528); place(coral.CB, 966, 286);
    place(coral.RB, 1066, 214); place(coral.MID, 790, 470); place(coral.FWD, 590, 300);
    G.owner = null; G.controlled = teal.FWD;
    G.ball.x = 1176; G.ball.y = 356; G.ball.vx = 300; G.ball.vy = -40;
    G.mode = 'goal'; G.goalFlash = 0.7;
    banner('GOAL — HARBOURLIGHT!', 'Rook finishes the swap move · HAR 2–1 EMB', 99);
    for (let i = 0; i < 110; i++) G.confetti.push({ x: rnd() * W, y: rnd() * 330, vy: 60, phase: rnd() * 9, rot: rnd() * 9, color: ['#2ee6c8', '#ffe066', '#ff5a4e', '#ffffff'][i % 4] });
    say('The harbour end erupts! Swap, cover, strike — textbook.');
  } else if (kind === 'end') {
    G.clock = MATCH_SECONDS; G.score = { teal: 3, coral: 2 }; G.swaps = 16; G.tackles = 9;
    G.shots = { teal: 13, coral: 10 }; G.possession = { teal: 82, coral: 68 };
    place(teal.GK, 150, 374); place(teal.LB, 430, 244); place(teal.CB, 520, 486);
    place(teal.RB, 720, 530); place(teal.MID, 820, 326); place(teal.FWD, 980, 424);
    place(coral.GK, 1140, 360); place(coral.LB, 1020, 520); place(coral.CB, 960, 290);
    place(coral.RB, 1050, 220); place(coral.MID, 760, 472); place(coral.FWD, 580, 306);
    G.owner = teal.MID; G.controlled = teal.MID; G.ball.x = 844; G.ball.y = 338;
    G.mode = 'end';
    for (let i = 0; i < 90; i++) G.confetti.push({ x: rnd() * W, y: rnd() * 300, vy: 55, phase: rnd() * 9, rot: rnd() * 9, color: ['#2ee6c8', '#ffe066', '#ffffff'][i % 3] });
    say('Full time at Harbourlight Park — the swap-and-cover side lift the cup.');
  }
  pickCoverMate();
  if (kind === 'cover') G.coverMate = teal.FWD;
  if (kind === 'swap') G.coverMate = teal.CB;
}

// ---------- boot + loop ----------
resetPositions('teal');
if (SHOT) setupShot(SHOT);
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  else { G.t += dt; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
