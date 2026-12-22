// NEON DRIFT GP — renderer + game shell.
// Pseudo-3D segment racer on one canvas: three themed tracks, eight
// karts, drift-to-boost, item chaos, a 3-race Grand Prix cup.
// Pure rules live in logic.js; sound is synthesized in audio.js.
import {
  SEG_LEN, ROAD_W, MAX_SPEED, TOTAL_LAPS, TRACKS, ITEM_ICON, ITEM_NAME,
  buildTrack, findSegment, makeRacers, stepKart, aiInput, standings,
  positionOf, rollItem, driftTier, DRIFT_BOOST, cupPoints, formatTime,
  ordinal, clamp, lerp,
} from './logic.js';
import { initAudio, toggleMute, engine, sfx } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = W; canvas.height = H;

const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW_DIST = 110, PLAYER_Z = CAM_H * CAM_DEPTH;
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');

const G = {
  state: 'menu', trackIdx: clamp(+params.get('track') || 0, 0, 2),
  mode: 'gp', cupRace: 0, cupScore: {}, track: null, racers: [],
  position: 0, skyOff: 0, hillOff: 0, time: 0, raceTime: 0,
  countdown: 0, countShown: 4, shake: 0, banner: '', bannerT: 0,
  driftHeld: 0, drifting: false, particles: [], missiles: [], oils: [],
  lastPos: 8, lapStart: 0, bestLap: Infinity, lastLap: 0, finishedAt: 0,
  paused: false, results: null, demoT: 0, itemRoulette: 0,
};
const player = () => G.racers[0];
const keys = {};
let touch = { steer: 0, gas: false, brake: false, drift: false, item: false };

function banner(text, secs = 2.2) { G.banner = text; G.bannerT = secs; }
function burst(x, y, color, n = 18, spread = 260) {
  for (let i = 0; i < n; i++)
    G.particles.push({
      x, y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * spread * 0.9,
      life: 0.5 + Math.random() * 0.6, color, size: 2 + Math.random() * 4,
    });
}

// ---------- race setup ----------
function startRace(trackIdx) {
  G.trackIdx = trackIdx;
  G.track = buildTrack(trackIdx);
  G.racers = makeRacers();
  G.position = 0; G.raceTime = 0; G.lapStart = 0;
  G.bestLap = Infinity; G.lastLap = 0; G.lastPos = 8;
  G.missiles = []; G.oils = []; G.particles = [];
  G.driftHeld = 0; G.drifting = false; G.results = null;
  G.state = 'countdown'; G.countdown = 3.6; G.countShown = 4;
  buildMinimap();
  banner(`${G.track.def.icon} ${G.track.def.name} — ${TOTAL_LAPS} laps`, 3);
}
function startCup() {
  G.mode = 'gp'; G.cupRace = 0; G.cupScore = {};
  for (const r of makeRacers()) G.cupScore[r.name] = 0;
  startRace(0);
}
function buildMinimap() {
  // Integrate heading from segment curves for a recognisable outline.
  let x = 0, y = 0, heading = -Math.PI / 2;
  const pts = [];
  for (const seg of G.track.segments) {
    heading += seg.curve * 0.0042;
    x += Math.cos(heading) * 2; y += Math.sin(heading) * 2;
    if (seg.index % 6 === 0) pts.push([x, y]);
  }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  G.minimap = pts.map(([px, py]) => [1052 + (px - minX) / Math.max(1, maxX - minX) * 186, 34 + (py - minY) / Math.max(1, maxY - minY) * 132]);
}

// ---------- items ----------
function useItem(kart) {
  if (!kart.item || kart.spinT > 0) return;
  const item = kart.item; kart.item = null;
  if (kart.isPlayer) banner(`${ITEM_ICON[item]} ${ITEM_NAME[item]}!`, 1.4);
  if (item === 'turbo') { kart.boostT = Math.max(kart.boostT, 1.6); if (kart.isPlayer) sfx.boost(2); }
  else if (item === 'shield') { kart.shieldT = 8; if (kart.isPlayer) sfx.shield(); }
  else if (item === 'star') { kart.starT = 6; kart.boostT = Math.max(kart.boostT, 6); if (kart.isPlayer) sfx.fanfare(); }
  else if (item === 'oil') {
    G.oils.push({ z: kart.z - SEG_LEN * 2, x: kart.x, lap: kart.lap, owner: kart.name, life: 25 });
    if (kart.isPlayer) sfx.slip();
  } else if (item === 'missile') {
    const ahead = standings(G.racers).filter(r => r.progress > kart.progress && !r.finished);
    const target = ahead[ahead.length - 1] ?? null;
    G.missiles.push({ z: kart.z + SEG_LEN, x: kart.x, owner: kart.name, target, life: 6 });
    if (kart.isPlayer) sfx.missile();
  }
}
function hitKart(kart, byWhat) {
  if (kart.starT > 0 || kart.finished) return false;
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    if (kart.isPlayer) { banner('🛡️ Shield blocked it!', 1.6); sfx.shield(); }
    return false;
  }
  kart.spinT = 1.5; kart.speed *= 0.25;
  if (kart.isPlayer) { G.shake = 14; banner(byWhat === 'oil' ? '🛢️ Oil slick! You spun out!' : '💥 Missile hit! You spun out!', 2); sfx.boom(); }
  return true;
}

// ---------- per-frame update ----------
function playerInput() {
  if (DEMO) {
    const p = player();
    const ai = aiInput(p, G.track, p.progress, G.time);
    return { steer: ai.steer, gas: true, brake: ai.brake, drift: ai.drift && Math.abs(ai.steer) > 0.4 };
  }
  return {
    steer: (keys.ArrowLeft || keys.KeyA ? -1 : 0) + (keys.ArrowRight || keys.KeyD ? 1 : 0) + touch.steer,
    gas: !!(keys.ArrowUp || keys.KeyW || touch.gas),
    brake: !!(keys.ArrowDown || keys.KeyS || touch.brake),
    drift: !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyK || touch.drift),
  };
}

function update(dt) {
  G.time += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  G.shake = Math.max(0, G.shake - dt * 40);
  for (const pt of G.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 520 * dt; pt.life -= dt; }
  G.particles = G.particles.filter(p => p.life > 0);
  if (G.state === 'menu' || G.state === 'finish' || G.paused) { engine(0, false); return; }

  const p = player();
  if (G.state === 'countdown') {
    G.countdown -= dt;
    const shown = Math.ceil(G.countdown - 0.6);
    if (shown !== G.countShown && shown >= 0) {
      G.countShown = shown;
      if (shown > 0) sfx.count(); else { sfx.go(); banner('🏁 GO!', 1.2); }
    }
    if (G.countdown <= 0.6) { G.state = 'race'; G.raceTime = 0; G.lapStart = 0; }
    return;
  }

  G.raceTime += dt;
  const input = playerInput();
  const startSeg = findSegment(G.track.segments, Math.max(0, p.z));
  const speedPct = p.speed / MAX_SPEED;

  // Drift charge / release.
  const wantDrift = input.drift && Math.abs(input.steer) > 0.1 && speedPct > 0.42 && p.spinT <= 0;
  if (wantDrift) {
    if (!G.drifting) { G.drifting = true; G.driftHeld = 0; }
    G.driftHeld += dt;
    if (Math.random() < 0.6) sfx.drift();
    burst(W / 2 + (input.steer > 0 ? -70 : 70), H - 88,
      ['#ffffff', '#00e5ff', '#ffea00', '#ff2e88'][driftTier(G.driftHeld)], 2, 150);
  } else if (G.drifting) {
    const tier = driftTier(G.driftHeld);
    if (tier > 0) {
      p.boostT = Math.max(p.boostT, DRIFT_BOOST[tier]);
      banner(['', '💨 Mini-Turbo!', '🔥 Super Mini-Turbo!', '🌈 ULTRA MINI-TURBO!'][tier], 1.3);
      sfx.boost(tier); burst(W / 2, H - 70, '#ffea00', 26, 340);
    }
    G.drifting = false; G.driftHeld = 0;
  }
  if ((keys.Space || keys.KeyJ || touch.item) && !G.itemKeyHeld) { useItem(p); }
  G.itemKeyHeld = !!(keys.Space || keys.KeyJ || touch.item);
  if (DEMO && p.item && Math.random() < dt * 0.5) useItem(p);

  const oldZ = p.z;
  stepKart(p, input, dt, G.track);
  G.position = p.z - PLAYER_Z;
  G.skyOff += startSeg.curve * speedPct * dt * 0.9;
  G.hillOff += startSeg.curve * speedPct * dt * 1.7;

  // Lap crossing (z wraps past track length).
  if (p.z >= G.track.trackLength) {
    p.z -= G.track.trackLength; p.lap++;
    const lapTime = G.raceTime - G.lapStart; G.lapStart = G.raceTime;
    G.lastLap = lapTime; G.bestLap = Math.min(G.bestLap, lapTime);
    if (p.lap > TOTAL_LAPS && !p.finished) finishKart(p);
    else if (p.lap === TOTAL_LAPS) { banner('🔔 FINAL LAP!', 2.4); sfx.lap(); }
    else { banner(`Lap ${p.lap}/${TOTAL_LAPS} — ${formatTime(lapTime)}`, 2.2); sfx.lap(); }
  }

  // Item boxes + boost pads under the player.
  const seg = findSegment(G.track.segments, Math.max(0, p.z));
  for (const box of seg.items) {
    if (Math.abs(p.x - box.offset) < 0.38 && G.raceTime - box.taken > 6) {
      box.taken = G.raceTime;
      if (!p.item) {
        p.item = rollItem(positionOf(G.racers, p));
        G.itemRoulette = 0.7; sfx.pickup();
        banner(`${ITEM_ICON[p.item]} ${ITEM_NAME[p.item]} — SPACE to use`, 1.8);
        burst(W / 2, H - 150, '#ffe600', 20, 260);
      }
    }
  }
  if (seg.boost !== undefined && Math.abs(p.x - seg.boost) < 0.42 && p.boostT < 0.4) {
    p.boostT = 1.1; sfx.boost(1); banner('⚡ Boost pad!', 1);
  }
  G.itemRoulette = Math.max(0, G.itemRoulette - dt);

  // AI racers.
  for (const kart of G.racers) {
    if (kart.isPlayer) continue;
    const ai = aiInput(kart, G.track, p.progress, G.time);
    stepKart(kart, ai, dt, G.track);
    if (kart.z >= G.track.trackLength) {
      kart.z -= G.track.trackLength; kart.lap++;
      if (kart.lap > TOTAL_LAPS && !kart.finished) finishKart(kart);
    }
    // AI picks up and uses items on a loose timer.
    const kseg = findSegment(G.track.segments, Math.max(0, kart.z));
    for (const box of kseg.items)
      if (!kart.item && Math.abs(kart.x - box.offset) < 0.4 && G.raceTime - box.taken > 6) {
        box.taken = G.raceTime; kart.item = rollItem(positionOf(G.racers, kart));
        kart.itemAt = G.raceTime + 2 + Math.random() * 5;
      }
    if (kart.item && G.raceTime > (kart.itemAt ?? 0)) useItem(kart);
    // Kart-to-kart contact with the player.
    const dz = (kart.lap - p.lap) * G.track.trackLength + (kart.z - p.z);
    if (Math.abs(dz) < SEG_LEN * 0.9 && Math.abs(kart.x - p.x) < 0.42) {
      if (p.starT > 0) { hitKart(kart, 'star'); banner(`⭐ You flattened ${kart.name}!`, 1.6); }
      else if (kart.starT > 0) hitKart(p, 'star');
      else {
        const push = p.x < kart.x ? -1 : 1;
        p.x += push * dt * 1.6; kart.x -= push * dt * 1.6;
        if (p.speed > kart.speed) p.speed = Math.max(kart.speed * 0.96, p.speed - MAX_SPEED * dt * 0.5);
        if (Math.random() < dt * 4) sfx.bump();
        G.shake = Math.max(G.shake, 4);
      }
    }
  }

  // Missiles chase their target; oil waits for a victim.
  for (const m of G.missiles) {
    m.life -= dt; m.z += MAX_SPEED * 1.45 * dt;
    if (m.z >= G.track.trackLength) m.z -= G.track.trackLength;
    if (m.target && !m.target.finished) {
      m.x += clamp(m.target.x - m.x, -dt * 2.2, dt * 2.2);
      const dz = Math.abs(m.z - m.target.z);
      if (dz < SEG_LEN && Math.abs(m.x - m.target.x) < 0.5) {
        if (hitKart(m.target, 'missile') && m.owner === 'YOU') banner(`🚀 Direct hit on ${m.target.name}!`, 1.8);
        m.life = 0;
      }
    }
  }
  G.missiles = G.missiles.filter(m => m.life > 0);
  for (const oil of G.oils) {
    oil.life -= dt;
    for (const kart of G.racers) {
      if (kart.name === oil.owner || kart.spinT > 0) continue;
      if (Math.abs(kart.z - oil.z) < SEG_LEN * 0.7 && Math.abs(kart.x - oil.x) < 0.4) {
        if (hitKart(kart, 'oil') && oil.owner === 'YOU') banner(`🛢️ ${kart.name} slipped on your oil!`, 1.8);
        oil.life = 0;
      }
    }
  }
  G.oils = G.oils.filter(o => o.life > 0);

  // Overtake callouts.
  const pos = positionOf(G.racers, p);
  if (pos < G.lastPos && G.raceTime > 3) { banner(`⬆️ ${ordinal(pos)} place!`, 1.4); sfx.overtake(); }
  G.lastPos = pos;

  engine(speedPct, p.boostT > 0);
  if (p.finished && G.state === 'race') endRace();
  void oldZ;
}

function finishKart(kart) {
  kart.finished = true; kart.finishTime = G.raceTime;
  if (kart.isPlayer) G.finishedAt = G.raceTime;
}
function endRace() {
  // Remaining AI get projected finish times so the table is complete.
  for (const kart of G.racers)
    if (!kart.finished) {
      const left = TOTAL_LAPS * G.track.trackLength - kart.progress;
      kart.finishTime = G.raceTime + left / (MAX_SPEED * 0.72 * kart.skill);
      kart.finished = true; kart.projected = true;
    }
  G.results = standings(G.racers);
  if (G.mode === 'gp')
    G.results.forEach((r, i) => { G.cupScore[r.name] += cupPoints(i + 1); });
  const pPos = G.results.indexOf(player()) + 1;
  try {
    const key = `neon-drift-best-${G.track.def.id}`;
    const prev = +localStorage.getItem(key) || Infinity;
    if (G.bestLap < prev) localStorage.setItem(key, String(G.bestLap));
    G.storedBest = Math.min(prev, G.bestLap);
  } catch { G.storedBest = G.bestLap; }
  G.state = 'finish';
  if (pPos <= 3) { sfx.fanfare(); for (let i = 0; i < 5; i++) burst(240 + i * 200, 220, ['#ff2e88', '#00e5ff', '#ffe600', '#00e676', '#ff6b35'][i], 34, 380); }
}

// ---------- rendering ----------
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rr(x, y, w, h, r, color) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
}
function text(str, x, y, size, color = '#fff', align = 'center', weight = 800) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,6,32,0.55)'; ctx.fillText(str, x + 2, y + 3);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawSky(def) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  grad.addColorStop(0, def.sky[0]); grad.addColorStop(0.55, def.sky[1]); grad.addColorStop(1, def.sky[2]);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // Sun with retro scanline cuts.
  const sunX = W * 0.72 - (G.skyOff * 60 % 400), sunY = 190, sunR = 86;
  const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sg.addColorStop(0, def.sun); sg.addColorStop(1, '#ff2e88');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = def.sky[1];
  for (let i = 0; i < 4; i++) ctx.fillRect(sunX - sunR, sunY + 18 + i * 18, sunR * 2, 3 + i * 2);
  // Stars / sparkles.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 70; i++) {
    const sx = ((i * 173.3 - G.skyOff * 22) % W + W) % W, sy = (i * 97.7) % 240;
    ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(G.time * 1.4 + i));
    ctx.fillRect(sx, sy, 2.4, 2.4);
  }
  ctx.globalAlpha = 1;
  // Two parallax ridge lines.
  for (const [off, base, amp, color] of [[G.skyOff * 90, 352, 66, 'rgba(20,12,52,0.55)'], [G.hillOff * 130, 392, 48, 'rgba(12,8,38,0.8)']]) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, H * 0.62);
    for (let x = 0; x <= W; x += 32) {
      const y = base - Math.abs(Math.sin((x + off) * 0.006)) * amp - Math.sin((x + off) * 0.017) * 14;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H * 0.62); ctx.closePath(); ctx.fill();
  }
}

function drawSegment(def, x1, y1, w1, x2, y2, w2, color) {
  const r1 = w1 / 7, r2 = w2 / 7, l1 = w1 / 28, l2 = w2 / 28;
  ctx.fillStyle = color === 'light' ? def.groundA : def.groundB;
  ctx.fillRect(0, y2, W, y1 - y2);
  poly(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, color === 'light' ? def.rumbleA : def.rumbleB);
  poly(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, color === 'light' ? def.rumbleA : def.rumbleB);
  poly(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, color === 'light' ? def.roadA : def.roadB);
  if (color === 'light')
    for (const laneX of [-1 / 3, 1 / 3])
      poly(x1 + w1 * laneX - l1 / 2, y1, x1 + w1 * laneX + l1 / 2, y1,
           x2 + w2 * laneX + l2 / 2, y2, x2 + w2 * laneX - l2 / 2, y2, def.lane);
}

// Roadside dressing, drawn as chunky vector shapes scaled by perspective.
function drawSprite(kind, x, y, scale, def) {
  const s = scale * 5200;
  if (s < 0.02 || y < 0 || y > H + 200) return;
  ctx.save(); ctx.translate(x, y);
  if (kind === 'palm' || kind === 'tree') {
    ctx.fillStyle = '#5d4037'; ctx.fillRect(-4 * s, -120 * s, 8 * s, 120 * s);
    ctx.fillStyle = kind === 'palm' ? '#00bfa5' : '#2e7d32';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI - Math.PI * 0.08;
      ctx.save(); ctx.translate(0, -122 * s); ctx.rotate(-a + 0.4);
      ctx.beginPath(); ctx.ellipse(52 * s, 0, 56 * s, 11 * s, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  } else if (kind === 'lamp' || kind === 'torch') {
    ctx.fillStyle = '#263238'; ctx.fillRect(-3 * s, -150 * s, 6 * s, 150 * s);
    const glow = ctx.createRadialGradient(0, -158 * s, 2, 0, -158 * s, 46 * s);
    glow.addColorStop(0, 'rgba(255,234,0,0.95)'); glow.addColorStop(1, 'rgba(255,234,0,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -158 * s, 46 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff9c4'; ctx.beginPath(); ctx.arc(0, -158 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'sign' || kind === 'billboard') {
    ctx.fillStyle = '#37474f'; ctx.fillRect(-4 * s, -110 * s, 8 * s, 110 * s);
    rr(-58 * s, -196 * s, 116 * s, 88 * s, 10 * s, '#12082e');
    ctx.strokeStyle = def.rumbleA; ctx.lineWidth = 4 * s;
    ctx.beginPath(); ctx.roundRect(-58 * s, -196 * s, 116 * s, 88 * s, 10 * s); ctx.stroke();
    text(kind === 'sign' ? 'DRIFT!' : 'NEON GP', 0, -162 * s, Math.max(6, 30 * s), '#ffe600');
    text(kind === 'sign' ? '↩ boost' : '★ ★ ★', 0, -128 * s, Math.max(5, 22 * s), '#00e5ff');
  } else if (kind === 'pillar' || kind === 'statue') {
    ctx.fillStyle = '#8d6e63'; ctx.fillRect(-22 * s, -190 * s, 44 * s, 190 * s);
    ctx.fillStyle = '#a1887f'; ctx.fillRect(-30 * s, -208 * s, 60 * s, 22 * s);
    ctx.fillRect(-30 * s, -26 * s, 60 * s, 26 * s);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = -1; i <= 1; i++) ctx.fillRect(i * 14 * s - 2 * s, -186 * s, 4 * s, 158 * s);
    if (kind === 'statue') { ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(0, -232 * s, 20 * s, 0, Math.PI * 2); ctx.fill(); }
  } else if (kind === 'rock' || kind === 'crystal') {
    ctx.fillStyle = kind === 'rock' ? '#4a3b52' : '#7c4dff';
    ctx.beginPath();
    ctx.moveTo(-46 * s, 0); ctx.lineTo(-18 * s, -96 * s); ctx.lineTo(8 * s, -140 * s);
    ctx.lineTo(38 * s, -70 * s); ctx.lineTo(50 * s, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = kind === 'rock' ? '#5d4a66' : '#b388ff';
    ctx.beginPath(); ctx.moveTo(-18 * s, -96 * s); ctx.lineTo(8 * s, -140 * s); ctx.lineTo(16 * s, 0); ctx.lineTo(-6 * s, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// A kart seen from behind: body, seat, driver helmet, fat rear tyres.
function drawKart(x, y, scale, kart, steerVis = 0, isPlayerKart = false) {
  const s = scale;
  if (s <= 0) return;
  ctx.save(); ctx.translate(x, y);
  if (kart.spinT > 0) ctx.rotate(Math.sin(G.time * 22) * 0.5);
  else ctx.rotate(steerVis * 0.06);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 4 * s, 92 * s, 16 * s, 0, 0, Math.PI * 2); ctx.fill();
  // rear tyres
  for (const side of [-1, 1]) {
    rr(side * 78 * s - 24 * s, -52 * s, 48 * s, 56 * s, 14 * s, '#15151f');
    rr(side * 78 * s - 13 * s, -38 * s, 26 * s, 28 * s, 8 * s, '#455a64');
    ctx.fillStyle = '#eceff1'; ctx.beginPath(); ctx.arc(side * 78 * s, -24 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
  }
  // body + nose
  rr(-72 * s, -78 * s, 144 * s, 52 * s, 20 * s, kart.color);
  rr(-72 * s, -78 * s, 144 * s, 16 * s, 8 * s, 'rgba(255,255,255,0.35)');
  rr(-30 * s, -104 * s, 60 * s, 34 * s, 12 * s, kart.color);
  // exhausts + boost flames
  for (const side of [-1, 1]) {
    rr(side * 34 * s - 9 * s, -34 * s, 18 * s, 16 * s, 5 * s, '#90a4ae');
    if (kart.boostT > 0 || kart.starT > 0) {
      const fl = (34 + Math.random() * 30) * s;
      const fg = ctx.createLinearGradient(0, -20 * s, 0, -20 * s + fl);
      fg.addColorStop(0, '#fff9c4'); fg.addColorStop(0.4, '#ff9100'); fg.addColorStop(1, 'rgba(255,46,136,0)');
      ctx.fillStyle = fg; ctx.beginPath();
      ctx.moveTo(side * 34 * s - 11 * s, -20 * s); ctx.lineTo(side * 34 * s + 11 * s, -20 * s);
      ctx.lineTo(side * 34 * s, -20 * s + fl); ctx.closePath(); ctx.fill();
    }
  }
  // seat + driver
  rr(-38 * s, -128 * s, 76 * s, 58 * s, 16 * s, '#1a1a2e');
  rr(-30 * s, -150 * s, 60 * s, 44 * s, 18 * s, kart.suit);
  for (const side of [-1, 1]) { // arms to the wheel
    ctx.strokeStyle = kart.suit; ctx.lineWidth = 15 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(side * 28 * s, -138 * s); ctx.lineTo(side * 42 * s, -112 * s); ctx.stroke();
  }
  // helmet
  ctx.fillStyle = kart.color; ctx.beginPath(); ctx.arc(0, -168 * s, 34 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(0, -182 * s, 30 * s, 12 * s, 0, Math.PI, Math.PI * 2); ctx.fill();
  rr(-34 * s, -176 * s, 68 * s, 10 * s, 5 * s, '#12082e');
  if (kart.shieldT > 0) {
    ctx.strokeStyle = 'rgba(64,196,255,0.9)'; ctx.lineWidth = 4 * s;
    ctx.fillStyle = 'rgba(64,196,255,0.16)';
    ctx.beginPath(); ctx.arc(0, -96 * s, 112 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (kart.starT > 0) {
    ctx.fillStyle = `hsl(${(G.time * 360) % 360} 100% 65%)`;
    for (let i = 0; i < 5; i++) {
      const a = G.time * 5 + i * 1.256;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 96 * s, -96 * s + Math.sin(a) * 70 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
  if (!isPlayerKart && s > 0.28) text(kart.name, x, y - 222 * s, Math.max(11, 26 * s), '#fff');
}

function renderRace() {
  const def = G.track.def, segments = G.track.segments;
  const p = player();
  drawSky(def);
  const baseSeg = findSegment(segments, Math.max(0, G.position));
  const basePct = ((Math.max(0, G.position) % SEG_LEN) / SEG_LEN);
  const playerSeg = findSegment(segments, Math.max(0, p.z));
  const playerPct = (Math.max(0, p.z) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H, x = 0, dx = -(baseSeg.curve * basePct);

  const shakeX = G.shake ? (Math.random() - 0.5) * G.shake : 0;
  const shakeY = G.shake ? (Math.random() - 0.5) * G.shake * 0.6 : 0;
  ctx.save(); ctx.translate(shakeX, shakeY);

  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2);
    seg.clip = maxY;
    const camZ = G.position - (seg.looped ? G.track.trackLength : 0);
    project(seg.p1, p.x * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, p.x * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(def, seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w,
      seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w, seg.color);
    if (seg.index === 0) // start/finish checker band
      for (let i = 0; i < 8; i++)
        poly(seg.p1.screen.x - seg.p1.screen.w + i * seg.p1.screen.w / 4, seg.p1.screen.y,
             seg.p1.screen.x - seg.p1.screen.w + (i + 1) * seg.p1.screen.w / 4, seg.p1.screen.y,
             seg.p2.screen.x - seg.p2.screen.w + (i + 1) * seg.p2.screen.w / 4, seg.p2.screen.y,
             seg.p2.screen.x - seg.p2.screen.w + i * seg.p2.screen.w / 4, seg.p2.screen.y,
             i % 2 ? '#111' : '#fff');
    if (seg.boost !== undefined) {
      const bx1 = seg.p1.screen.x + seg.p1.screen.w * seg.boost;
      const bx2 = seg.p2.screen.x + seg.p2.screen.w * seg.boost;
      poly(bx1 - seg.p1.screen.w * 0.2, seg.p1.screen.y, bx1 + seg.p1.screen.w * 0.2, seg.p1.screen.y,
           bx2 + seg.p2.screen.w * 0.2, seg.p2.screen.y, bx2 - seg.p2.screen.w * 0.2, seg.p2.screen.y,
           'rgba(0,229,255,0.75)');
    }
    maxY = seg.p1.screen.y;
  }

  // Sprites, item boxes, oils, missiles, rival karts: far to near.
  for (let n = DRAW_DIST - 1; n > 0; n--) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    for (const spr of seg.sprites) {
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * spr.offset * ROAD_W * W / 2;
      const clipH = seg.clip;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, clipH); ctx.clip();
      drawSprite(spr.kind, sx, seg.p1.screen.y, scale * spr.scale * 1.7, def);
      ctx.restore();
    }
    for (const box of seg.items) {
      if (G.raceTime - box.taken <= 6) continue;
      const scale = seg.p1.screen.scale;
      const bx = seg.p1.screen.x + scale * box.offset * ROAD_W * W / 2;
      const by = seg.p1.screen.y - scale * 120000 * (0.5 + 0.08 * Math.sin(G.time * 4 + seg.index));
      const bs = Math.max(2, scale * 260000);
      ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.sin(G.time * 3 + seg.index) * 0.18);
      rr(-bs / 2, -bs / 2, bs, bs, bs * 0.18, 'rgba(0,229,255,0.35)');
      ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = Math.max(1, bs * 0.06);
      ctx.beginPath(); ctx.roundRect(-bs / 2, -bs / 2, bs, bs, bs * 0.18); ctx.stroke();
      text('?', 0, 0, bs * 0.72, '#ffe600');
      ctx.restore();
    }
    for (const oil of G.oils) {
      if (findSegment(segments, Math.max(0, oil.z)).index !== seg.index) continue;
      const scale = seg.p1.screen.scale;
      const ox = seg.p1.screen.x + scale * oil.x * ROAD_W * W / 2;
      ctx.fillStyle = 'rgba(10,10,20,0.85)';
      ctx.beginPath(); ctx.ellipse(ox, seg.p1.screen.y, Math.max(2, scale * 110000), Math.max(1, scale * 30000), 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(124,77,255,0.5)';
      ctx.beginPath(); ctx.ellipse(ox - scale * 34000, seg.p1.screen.y - 1, Math.max(1, scale * 38000), Math.max(1, scale * 11000), 0, 0, Math.PI * 2); ctx.fill();
    }
    for (const m of G.missiles) {
      if (findSegment(segments, Math.max(0, m.z)).index !== seg.index) continue;
      const scale = seg.p1.screen.scale;
      const mx = seg.p1.screen.x + scale * m.x * ROAD_W * W / 2;
      const my = seg.p1.screen.y - scale * 90000;
      const ms = Math.max(2, scale * 70000);
      ctx.save(); ctx.translate(mx, my);
      rr(-ms * 0.28, -ms * 0.9, ms * 0.56, ms * 1.5, ms * 0.28, '#eceff1');
      ctx.fillStyle = '#ff2e88'; ctx.beginPath();
      ctx.moveTo(-ms * 0.28, -ms * 0.7); ctx.lineTo(ms * 0.28, -ms * 0.7); ctx.lineTo(0, -ms * 1.25); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff9100'; ctx.beginPath();
      ctx.moveTo(-ms * 0.2, ms * 0.6); ctx.lineTo(ms * 0.2, ms * 0.6); ctx.lineTo(0, ms * (1.1 + Math.random() * 0.4)); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    for (const kart of G.racers) {
      if (kart.isPlayer) continue;
      if (findSegment(segments, Math.max(0, kart.z)).index !== seg.index) continue;
      const scale = seg.p1.screen.scale;
      const kx = seg.p1.screen.x + scale * kart.x * ROAD_W * W / 2;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, seg.clip); ctx.clip();
      drawKart(kx, seg.p1.screen.y, scale * 11500, kart, Math.sin(G.time * 2 + kart.wobble) * 0.4);
      ctx.restore();
    }
    if (seg.fog > 0.02) {
      ctx.fillStyle = def.fog.replace(/[\d.]+\)$/, `${seg.fog * 0.75})`);
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    }
  }

  // Player kart, big and centre-bottom, leaning with steering.
  const input = G.state === 'race' ? playerInput() : { steer: 0 };
  const bounce = Math.abs(p.x) > 1 && p.speed > MAX_SPEED * 0.2 ? Math.random() * 5 : Math.sin(G.time * 9) * 1.6 * (p.speed / MAX_SPEED);
  if (G.state !== 'finish') drawKart(W / 2 - (input.steer || 0) * 26, H - 26 + bounce, 1.06, p, input.steer || 0, true);
  if (p.boostT > 0) { // speed lines
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + G.time * 2;
      const r1 = 300 + Math.random() * 160;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * (r1 + 90), H / 2 + Math.sin(a) * (r1 + 90) * 0.62);
      ctx.stroke();
    }
  }
  ctx.restore();
  for (const pt of G.particles) {
    ctx.globalAlpha = clamp(pt.life, 0, 1); ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHUD() {
  const p = player();
  const pos = positionOf(G.racers, p);
  // Position + lap, top-left.
  rr(22, 20, 196, 104, 18, 'rgba(10,6,32,0.62)');
  text(ordinal(pos), 78, 58, 52, pos === 1 ? '#ffe600' : '#fff');
  text(`/ ${G.racers.length}`, 150, 66, 26, '#b3e5fc');
  text(`LAP ${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 120, 104, 24, '#80d8ff');
  // Race clock + laps, top-centre.
  rr(W / 2 - 150, 20, 300, 76, 18, 'rgba(10,6,32,0.55)');
  text(formatTime(G.raceTime), W / 2, 46, 34, '#fff');
  text(`best ${formatTime(G.bestLap)}   last ${formatTime(G.lastLap)}`, W / 2, 78, 19, '#b3e5fc', 'center', 600);
  // Minimap with live dots, top-right.
  rr(1032, 20, 226, 196, 18, 'rgba(10,6,32,0.55)');
  if (G.minimap) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath();
    G.minimap.forEach(([mx, my], i) => i ? ctx.lineTo(mx, my) : ctx.moveTo(mx, my));
    ctx.closePath(); ctx.stroke();
    for (const kart of G.racers) {
      const frac = ((kart.z % G.track.trackLength) + G.track.trackLength) % G.track.trackLength / G.track.trackLength;
      const pt = G.minimap[Math.floor(frac * G.minimap.length) % G.minimap.length];
      ctx.fillStyle = kart.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = kart.isPlayer ? 3 : 1.5;
      ctx.beginPath(); ctx.arc(pt[0], pt[1], kart.isPlayer ? 8 : 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  text(G.track.def.name, 1145, 196, 19, '#ffe9a8');
  // Item slot, bottom-left.
  rr(26, H - 132, 104, 104, 20, 'rgba(10,6,32,0.62)');
  ctx.strokeStyle = p.item ? '#ffe600' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(26, H - 132, 104, 104, 20); ctx.stroke();
  if (p.item) {
    const spin = G.itemRoulette > 0 ? Math.sin(G.time * 40) * 8 : Math.sin(G.time * 5) * 4;
    text(ITEM_ICON[p.item], 78, H - 86 + spin, 56);
    text(ITEM_NAME[p.item], 78, H - 40, 16, '#ffe9a8');
  } else text('ITEM', 78, H - 80, 20, 'rgba(255,255,255,0.5)');
  if (p.shieldT > 0) text(`🛡️ ${p.shieldT.toFixed(0)}s`, 78, H - 150, 20, '#80d8ff');
  if (p.starT > 0) text(`⭐ ${p.starT.toFixed(0)}s`, 78, H - 176, 20, '#ffe600');
  // Speedometer, bottom-right.
  const kmh = Math.round(p.speed / MAX_SPEED * 168);
  rr(W - 216, H - 132, 190, 104, 20, 'rgba(10,6,32,0.62)');
  text(String(kmh), W - 138, H - 88, 56, p.boostT > 0 ? '#ffe600' : '#fff');
  text('km/h', W - 62, H - 72, 20, '#b3e5fc');
  rr(W - 196, H - 46, 150, 12, 6, 'rgba(255,255,255,0.2)');
  rr(W - 196, H - 46, 150 * clamp(p.speed / (MAX_SPEED * 1.32), 0, 1), 12, 6, p.boostT > 0 ? '#ff2e88' : '#00e5ff');
  // Drift charge bar under the kart.
  if (G.drifting) {
    const tier = driftTier(G.driftHeld);
    rr(W / 2 - 130, H - 196, 260, 18, 9, 'rgba(10,6,32,0.6)');
    rr(W / 2 - 126, H - 192, 252 * clamp(G.driftHeld / 1.6, 0, 1), 10, 5,
      ['#ffffff', '#00e5ff', '#ffea00', '#ff2e88'][tier]);
    text(['DRIFT…', 'MINI-TURBO READY!', 'SUPER READY!', 'ULTRA READY!!'][tier], W / 2, H - 216, 22,
      ['#fff', '#00e5ff', '#ffea00', '#ff2e88'][tier]);
  }
  // Live standings ticker, left edge.
  const order = standings(G.racers);
  order.forEach((r, i) => {
    const y = 168 + i * 34;
    rr(22, y - 14, 132, 28, 9, r.isPlayer ? 'rgba(255,46,136,0.8)' : 'rgba(10,6,32,0.5)');
    ctx.fillStyle = r.color; ctx.beginPath(); ctx.arc(42, y, 8, 0, Math.PI * 2); ctx.fill();
    text(`${i + 1} ${r.name}`, 58, y, 18, '#fff', 'left');
  });
  if (G.bannerT > 0) {
    const a = clamp(G.bannerT, 0, 1);
    ctx.globalAlpha = a;
    rr(W / 2 - 330, 118, 660, 58, 29, 'rgba(10,6,32,0.66)');
    text(G.banner, W / 2, 148, 31, '#ffe600');
    ctx.globalAlpha = 1;
  }
  if (G.state === 'countdown') {
    const shown = Math.ceil(G.countdown - 0.6);
    const label = shown > 0 ? String(shown) : 'GO!';
    const scalePulse = 1 + 0.25 * Math.abs(Math.sin(G.time * 6));
    text(label, W / 2, 300, 150 * scalePulse, shown > 0 ? '#fff' : '#00e676');
    text('Hold ↑ to launch — drift with SHIFT, items with SPACE', W / 2, 420, 26, '#ffe9a8');
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(6,3,24,0.72)'; ctx.fillRect(0, 0, W, H);
    text('⏸ PAUSED', W / 2, 300, 64, '#fff');
    text('P / Esc to resume · R restart race · Q quit to menu', W / 2, 368, 26, '#b3e5fc');
  }
}

function drawMenu() {
  // Animated backdrop: the selected track, idling at the grid.
  if (!G.track || G.menuTrack !== G.trackIdx) {
    G.track = buildTrack(G.trackIdx); G.menuTrack = G.trackIdx;
    G.racers = makeRacers(); G.position = -PLAYER_Z * 0.4; buildMinimap();
  }
  G.position += 260 * (1 / 60);
  if (G.position > SEG_LEN * 60) G.position = -PLAYER_Z * 0.4;
  player().z = G.position + PLAYER_Z;
  renderRace();
  ctx.fillStyle = 'rgba(8,4,30,0.42)'; ctx.fillRect(0, 0, W, H);
  // Title block.
  text('🏎️ NEON DRIFT GP', W / 2, 104, 88, '#ffe600');
  text('K A R T   C H A O S', W / 2, 162, 34, '#00e5ff');
  text('8 karts · 3 tracks · drift-to-boost · item warfare · Grand Prix cup', W / 2, 204, 24, '#fff', 'center', 600);
  // Track cards.
  TRACKS.forEach((t, i) => {
    const x = 190 + i * 310, y = 252, sel = i === G.trackIdx;
    rr(x, y, 280, 196, 22, sel ? 'rgba(255,46,136,0.88)' : 'rgba(10,6,32,0.72)');
    ctx.strokeStyle = sel ? '#ffe600' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = sel ? 5 : 2;
    ctx.beginPath(); ctx.roundRect(x, y, 280, 196, 22); ctx.stroke();
    text(t.icon, x + 140, y + 52, 56);
    text(t.name, x + 140, y + 106, 29, '#fff');
    const words = t.blurb.split(' ');
    let line = '', ly = y + 140;
    for (const w of words) {
      if ((line + w).length > 27) { text(line, x + 140, ly, 17, '#e3f2fd', 'center', 600); ly += 22; line = ''; }
      line += w + ' ';
    }
    text(line, x + 140, ly, 17, '#e3f2fd', 'center', 600);
    text(`${i + 1}`, x + 28, y + 28, 24, '#ffe600');
  });
  // Buttons.
  const pulse = 1 + Math.sin(G.time * 4) * 0.02;
  ctx.save(); ctx.translate(W / 2, 540); ctx.scale(pulse, pulse);
  rr(-300, -44, 600, 88, 44, '#00e676');
  text('🏆 GRAND PRIX — ALL 3 TRACKS', 0, 2, 36, '#06281e');
  ctx.restore();
  rr(W / 2 - 300, 606, 600, 62, 31, 'rgba(10,6,32,0.75)');
  text(`▶ SINGLE RACE — ${TRACKS[G.trackIdx].name}`, W / 2, 638, 28, '#fff');
  text('←→/AD steer · ↑ gas · ↓ brake · SHIFT drift (release = boost!) · SPACE item · P pause · M mute · touch buttons on mobile',
    W / 2, 700, 19, '#e3f2fd', 'center', 600);
}

function drawFinish() {
  renderRace();
  ctx.fillStyle = 'rgba(8,4,30,0.55)'; ctx.fillRect(0, 0, W, H);
  const pPos = G.results.indexOf(player()) + 1;
  const cupDone = G.mode === 'gp' && G.cupRace >= 2;
  text(cupDone ? '🏆 GRAND PRIX CHAMPIONSHIP' : `🏁 ${ordinal(pPos)} PLACE!`, W / 2, 84, 58,
    pPos === 1 || cupDone ? '#ffe600' : '#fff');
  text(`${G.track.def.icon} ${G.track.def.name} · your time ${formatTime(G.finishedAt)} · best lap ${formatTime(G.bestLap)}` +
    (G.storedBest ? ` · track best ${formatTime(G.storedBest)}` : ''), W / 2, 132, 24, '#b3e5fc', 'center', 600);
  // Podium blocks for the top three.
  const heights = [150, 104, 76], xs = [W / 2 - 110, W / 2 - 330, W / 2 + 110];
  [0, 1, 2].forEach(rank => {
    const r = G.results[rank], x = xs[rank], h = heights[rank], base = 470;
    rr(x, base - h, 220, h, 14, ['#ffd700', '#cfd8dc', '#ffab91'][rank]);
    text(String(rank + 1), x + 110, base - h / 2, 64, 'rgba(10,6,32,0.75)');
    drawKart(x + 110, base - h - 6, 0.62, r, 0, r.isPlayer);
    text(r.name, x + 110, base - h - 150, 30, r.isPlayer ? '#ff2e88' : '#fff');
  });
  // Full table.
  G.results.forEach((r, i) => {
    const x = i < 4 ? 250 : 720, y = 500 + (i % 4) * 34;
    rr(x, y - 17, 330, 34, 10, r.isPlayer ? 'rgba(255,46,136,0.85)' : 'rgba(10,6,32,0.62)');
    ctx.fillStyle = r.color; ctx.beginPath(); ctx.arc(x + 26, y, 10, 0, Math.PI * 2); ctx.fill();
    text(`${i + 1}. ${r.name}`, x + 48, y, 22, '#fff', 'left');
    text(G.mode === 'gp' ? `${formatTime(r.finishTime)} +${cupPoints(i + 1)} · cup ${G.cupScore[r.name]}` : formatTime(r.finishTime),
      x + 318, y, 17, '#ffe9a8', 'right', 600);
  });
  if (cupDone) {
    const champ = Object.entries(G.cupScore).sort((a, b) => b[1] - a[1])[0];
    text(`👑 Cup winner: ${champ[0]} with ${champ[1]} points!`, W / 2, 688, 30, '#ffe600');
  }
  rr(W / 2 - 320, 640, 640, 0, 0, 'rgba(0,0,0,0)');
  text(G.mode === 'gp' && !cupDone ? 'ENTER — next race ▶' : 'ENTER — back to menu', W / 2, cupDone ? 640 : 688, 28, '#00e676');
}

// ---------- input ----------
addEventListener('keydown', e => {
  keys[e.code] = true; initAudio();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyM') banner(toggleMute() ? '🔇 Muted' : '🔊 Sound on', 1.2);
  if (G.state === 'menu') {
    if (e.code === 'Digit1') G.trackIdx = 0;
    if (e.code === 'Digit2') G.trackIdx = 1;
    if (e.code === 'Digit3') G.trackIdx = 2;
    if (e.code === 'ArrowLeft') G.trackIdx = (G.trackIdx + 2) % 3;
    if (e.code === 'ArrowRight') G.trackIdx = (G.trackIdx + 1) % 3;
    if (e.code === 'Enter') { sfx.click(); startCup(); }
    if (e.code === 'Space') { sfx.click(); G.mode = 'single'; startRace(G.trackIdx); }
  } else if (G.state === 'finish' && e.code === 'Enter') {
    sfx.click();
    if (G.mode === 'gp' && G.cupRace < 2) { G.cupRace++; startRace(G.cupRace); }
    else { G.state = 'menu'; G.track = null; }
  } else if ((G.state === 'race' || G.state === 'countdown')) {
    if (e.code === 'KeyP' || e.code === 'Escape') G.paused = !G.paused;
    if (e.code === 'KeyR' && G.paused) { G.paused = false; startRace(G.trackIdx); }
    if (e.code === 'KeyQ' && G.paused) { G.paused = false; G.state = 'menu'; G.track = null; }
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  const t = e.touches ? e.touches[0] : e;
  return [(t.clientX - r.left) / r.width * W, (t.clientY - r.top) / r.height * H];
}
canvas.addEventListener('pointerdown', e => {
  initAudio();
  const [x, y] = canvasPos(e);
  if (G.state === 'menu') {
    TRACKS.forEach((t, i) => { if (x > 190 + i * 310 && x < 470 + i * 310 && y > 252 && y < 448) G.trackIdx = i; });
    if (y > 496 && y < 584 && x > W / 2 - 300 && x < W / 2 + 300) { sfx.click(); startCup(); }
    else if (y > 606 && y < 668 && x > W / 2 - 300 && x < W / 2 + 300) { sfx.click(); G.mode = 'single'; startRace(G.trackIdx); }
  } else if (G.state === 'finish') {
    if (G.mode === 'gp' && G.cupRace < 2) { G.cupRace++; startRace(G.cupRace); }
    else { G.state = 'menu'; G.track = null; }
  }
});
// Touch driving pads (shown by CSS on coarse pointers).
for (const [id, on, off] of [
  ['t-left', () => touch.steer = -1, () => touch.steer = 0],
  ['t-right', () => touch.steer = 1, () => touch.steer = 0],
  ['t-gas', () => touch.gas = true, () => touch.gas = false],
  ['t-brake', () => touch.brake = true, () => touch.brake = false],
  ['t-drift', () => touch.drift = true, () => touch.drift = false],
  ['t-item', () => touch.item = true, () => touch.item = false],
]) {
  const el = document.getElementById(id);
  if (!el) continue;
  el.addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); on(); });
  el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off);
}

// ---------- demo / screenshot staging ----------
if (DEMO) {
  const scene = params.get('scene') || 'race';
  if (scene === 'menu') { G.state = 'menu'; }
  else {
    G.mode = 'gp'; G.cupRace = G.trackIdx; G.cupScore = {};
    for (const r of makeRacers()) G.cupScore[r.name] = 0;
    startRace(G.trackIdx);
    G.state = 'race'; G.countdown = 0;
    // Fast-forward the whole field so screenshots show a real battle.
    const warm = +params.get('warm') || 26;
    for (let t = 0; t < warm; t += 1 / 30) update(1 / 30);
    if (scene === 'drift') { player().boostT = 1.6; banner('🌈 ULTRA MINI-TURBO!', 9); }
    if (scene === 'finish') { player().lap = TOTAL_LAPS + 1; finishKart(player()); endRace(); }
    G.bannerT = Math.max(G.bannerT, 9);
  }
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 1 / 20);
  last = now;
  if (!G.paused) update(dt);
  if (G.state === 'menu') drawMenu();
  else if (G.state === 'finish') { drawFinish(); }
  else { renderRace(); drawHUD(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
