// NEON DRIFT GP — pure race logic (no DOM).
// Track building, kart physics, drift tiers, items, AI pacing and
// standings live here so tests can drive a whole Grand Prix headlessly.

export const SEG_LEN = 200;          // world units per road segment
export const RUMBLE = 3;             // segments per rumble-strip colour
export const LANES = 3;
export const ROAD_W = 2100;          // half-width of the tarmac
export const MAX_SPEED = SEG_LEN * 62;
export const ACCEL = MAX_SPEED / 4.2;
export const BRAKE = -MAX_SPEED * 0.85;
export const DECEL = -MAX_SPEED / 6;
export const OFFROAD_DECEL = -MAX_SPEED * 0.75;
export const OFFROAD_LIMIT = MAX_SPEED / 4;
export const CENTRIFUGAL = 0.31;
export const TOTAL_LAPS = 3;
export const RACERS = 8;

export const ITEMS = ['turbo', 'missile', 'shield', 'oil', 'star'];
export const ITEM_ICON = { turbo: '🔥', missile: '🚀', shield: '🛡️', oil: '🛢️', star: '⭐' };
export const ITEM_NAME = {
  turbo: 'Turbo Flame', missile: 'Homing Missile', shield: 'Bubble Shield',
  oil: 'Oil Slick', star: 'Super Star',
};

export const RACER_DEFS = [
  { name: 'YOU', color: '#ff2e88', suit: '#ffd166', skill: 1.0 },
  { name: 'VEX', color: '#00e5ff', suit: '#0b2a4a', skill: 0.985 },
  { name: 'MOMO', color: '#ffe600', suit: '#ff6b35', skill: 0.972 },
  { name: 'PIXL', color: '#7c4dff', suit: '#00e676', skill: 0.961 },
  { name: 'ROOK', color: '#00e676', suit: '#263238', skill: 0.95 },
  { name: 'SABLE', color: '#ff6b35', suit: '#311b92', skill: 0.94 },
  { name: 'JUNO', color: '#40c4ff', suit: '#ff2e88', skill: 0.928 },
  { name: 'BISCUIT', color: '#ffab40', suit: '#4e342e', skill: 0.915 },
];

// Each track is a recipe of [enter, hold, leave, curve, hill] pieces,
// plus a palette and roadside dressing the renderer reads.
export const TRACKS = [
  {
    id: 'skyway', name: 'Sunset Skyway', icon: '🌇',
    blurb: 'A neon causeway over a dusk ocean. Long sweepers, honest speed.',
    sky: ['#2b1055', '#7597de', '#ff9a8b'], sun: '#ffd166',
    fog: 'rgba(255,154,139,0.55)', groundA: '#1d3557', groundB: '#17304f',
    roadA: '#3a3f5c', roadB: '#343956', rumbleA: '#ff2e88', rumbleB: '#f5f5f5',
    lane: '#ffe9a8', dress: ['palm', 'lamp', 'sign', 'palm', 'billboard'],
    pieces: [
      [25, 25, 25, 0, 0], [30, 30, 30, 2, 12], [30, 30, 30, -3, -8],
      [25, 25, 25, 0, 22], [35, 35, 35, 4, 0], [25, 25, 25, -2, -18],
      [30, 30, 30, 0, 0], [30, 30, 30, -4, 10], [25, 25, 25, 3, -12],
      [30, 30, 30, 0, 0],
    ],
  },
  {
    id: 'temple', name: 'Temple of Boost', icon: '🛕',
    blurb: 'Jungle ruins, hairpins between the pillars, boost pads in the stone.',
    sky: ['#06281e', '#0e6b4f', '#b8e986'], sun: '#fff9c4',
    fog: 'rgba(120,200,150,0.45)', groundA: '#14532d', groundB: '#0f4426',
    roadA: '#57534e', roadB: '#4f4a44', rumbleA: '#f59e0b', rumbleB: '#fef3c7',
    lane: '#fde68a', dress: ['pillar', 'tree', 'torch', 'statue', 'tree'],
    pieces: [
      [20, 20, 20, 0, 0], [25, 25, 25, 5, 6], [20, 20, 20, -5, 0],
      [30, 30, 30, 0, -20], [25, 25, 25, -4, 14], [25, 25, 25, 4, -6],
      [20, 20, 20, 0, 26], [30, 30, 30, 6, 0], [25, 25, 25, -3, -14],
      [25, 25, 25, 0, 0],
    ],
  },
  {
    id: 'magma', name: 'Magma Meltdown', icon: '🌋',
    blurb: 'A caldera rim at midnight. Lava glow, blind crests, no mercy.',
    sky: ['#0d0221', '#3a0ca3', '#f72585'], sun: '#ffea00',
    fog: 'rgba(247,37,133,0.35)', groundA: '#2d1b2e', groundB: '#241524',
    roadA: '#2b2d42', roadB: '#262838', rumbleA: '#ffea00', rumbleB: '#1a1a2e',
    lane: '#ff9e00', dress: ['rock', 'crystal', 'lamp', 'rock', 'billboard'],
    pieces: [
      [25, 25, 25, 0, 8], [30, 30, 30, -4, -16], [25, 25, 25, 4, 20],
      [25, 25, 25, 0, -26], [35, 35, 35, 5, 0], [20, 20, 20, -6, 12],
      [30, 30, 30, 0, 0], [25, 25, 25, 3, -18], [30, 30, 30, -4, 6],
      [25, 25, 25, 0, 0],
    ],
  },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
export { clamp, lerp, easeIn, easeInOut };

export function lastY(segments) {
  return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y;
}

function addSegment(segments, curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(segments), z: n * SEG_LEN }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
    sprites: [], cars: [], items: [],
    color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light',
    fog: 0, clip: 0, looped: false,
  });
}

function addRoad(segments, enter, hold, leave, curve, hill) {
  const startY = lastY(segments);
  const endY = startY + hill * SEG_LEN;
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n++)
    addSegment(segments, easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
  for (let n = 0; n < hold; n++)
    addSegment(segments, curve, easeInOut(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++)
    addSegment(segments, easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
}

// Deterministic pseudo-random from a seed, so tracks dress identically
// on every machine and tests can assert exact layouts.
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildTrack(trackIdx) {
  const def = TRACKS[trackIdx];
  const segments = [];
  for (const [enter, hold, leave, curve, hill] of def.pieces)
    addRoad(segments, enter * 2, hold * 2, leave * 2, curve, hill);
  // Flatten the run back to the start line so the loop joins cleanly.
  const tailY = lastY(segments);
  for (let n = 0; n < 25; n++)
    addSegment(segments, 0, easeInOut(tailY, 0, n / 25));

  const rnd = seeded(1234 + trackIdx * 777);
  for (let n = 10; n < segments.length; n += 2) {
    const kind = def.dress[Math.floor(rnd() * def.dress.length)];
    const side = rnd() < 0.5 ? -1 : 1;
    segments[n].sprites.push({ kind, offset: side * (1.65 + rnd() * 1.9), scale: 0.8 + rnd() * 0.7 });
    if (rnd() < 0.35)
      segments[n].sprites.push({ kind: def.dress[Math.floor(rnd() * def.dress.length)], offset: -side * (1.8 + rnd() * 1.8), scale: 0.8 + rnd() * 0.6 });
  }
  // Item boxes: a row of three every ~90 segments, never on the grid.
  for (let n = 60; n < segments.length - 10; n += 90)
    for (const off of [-0.55, 0, 0.55]) segments[n].items.push({ offset: off, taken: 0 });
  // Boost pads on the straights after the nastiest corners.
  for (let n = 40; n < segments.length - 10; n += 140)
    segments[n].boost = (n % 280 === 40) ? -0.5 : 0.5;

  const trackLength = segments.length * SEG_LEN;
  return { def, segments, trackLength };
}

export function findSegment(segments, z) {
  return segments[Math.floor(z / SEG_LEN) % segments.length];
}

// Drift: hold steer + drift button at speed to charge; release for boost.
// Tier thresholds in seconds of held drift.
export function driftTier(heldSeconds) {
  if (heldSeconds >= 1.6) return 3;
  if (heldSeconds >= 1.0) return 2;
  if (heldSeconds >= 0.45) return 1;
  return 0;
}
export const DRIFT_BOOST = [0, 0.9, 1.5, 2.2]; // seconds of boost per tier

// Item odds by race position: leaders get defence, tail-enders get hope.
export function rollItem(position, rnd = Math.random) {
  const table = position <= 2
    ? [['oil', 0.35], ['shield', 0.35], ['turbo', 0.3]]
    : position <= 5
      ? [['turbo', 0.3], ['missile', 0.3], ['shield', 0.2], ['oil', 0.2]]
      : [['star', 0.3], ['missile', 0.35], ['turbo', 0.35]];
  let r = rnd();
  for (const [item, p] of table) { if ((r -= p) <= 0) return item; }
  return table[table.length - 1][0];
}

export function makeRacers() {
  return RACER_DEFS.map((d, i) => ({
    ...d, idx: i, isPlayer: i === 0,
    z: -Math.floor(i / 2) * SEG_LEN * 3, x: (i % 2 ? 0.45 : -0.45),
    speed: 0, lap: 1, finished: false, finishTime: 0,
    boostT: 0, spinT: 0, shieldT: 0, starT: 0, item: null,
    wobble: i * 1.7, progress: 0,
  }));
}

// One physics tick for any kart. input: {steer:-1..1, gas, brake, drift}
export function stepKart(kart, input, dt, track) {
  const seg = findSegment(track.segments, Math.max(0, kart.z));
  const speedPct = kart.speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;
  const boosting = kart.boostT > 0 || kart.starT > 0;
  const topSpeed = MAX_SPEED * (boosting ? 1.32 : 1) * (kart.isPlayer ? 1 : kart.skill);

  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.speed = Math.max(0, kart.speed + BRAKE * 0.7 * dt);
  } else {
    if (input.steer) kart.x += dx * input.steer * (input.drift ? 1.55 : 1);
    kart.x -= dx * speedPct * seg.curve * CENTRIFUGAL;
    if (input.gas) kart.speed += ACCEL * dt * (boosting ? 1.6 : 1);
    else if (input.brake) kart.speed += BRAKE * dt;
    else kart.speed += DECEL * dt;
    if (Math.abs(kart.x) > 1 && kart.speed > OFFROAD_LIMIT)
      kart.speed += OFFROAD_DECEL * dt;
  }
  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.starT = Math.max(0, kart.starT - dt);
  kart.speed = clamp(kart.speed, 0, topSpeed);
  kart.x = clamp(kart.x, -2.4, 2.4);
  kart.z += kart.speed * dt;
  kart.progress = (kart.lap - 1) * track.trackLength + kart.z;
  return seg;
}

// AI: chase a racing line, ease off for sharp curves, rubber-band gently.
export function aiInput(kart, track, playerProgress, time) {
  const ahead = findSegment(track.segments, Math.max(0, kart.z + SEG_LEN * 14));
  const lineX = clamp(-ahead.curve * 0.16 + Math.sin(time * 0.7 + kart.wobble) * 0.35, -0.8, 0.8);
  const gap = playerProgress - kart.progress;
  const rubber = clamp(1 + gap / (SEG_LEN * 900), 0.94, 1.07);
  const cornerCap = MAX_SPEED * kart.skill * rubber * (1 - Math.min(0.34, Math.abs(ahead.curve) * 0.055));
  return {
    steer: clamp((lineX - kart.x) * 2.4, -1, 1),
    gas: kart.speed < cornerCap,
    brake: kart.speed > cornerCap * 1.12,
    drift: Math.abs(ahead.curve) >= 4 && kart.speed > MAX_SPEED * 0.55,
    rubber,
  };
}

// Standings: finished first by time, then by total progress.
export function standings(racers) {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}
export function positionOf(racers, kart) {
  return standings(racers).indexOf(kart) + 1;
}

export const POINTS = [15, 12, 10, 8, 6, 4, 2, 1];
export function cupPoints(position) { return POINTS[position - 1] ?? 0; }

export function formatTime(s) {
  if (!isFinite(s) || s < 0) return '--:--.--';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec.toFixed(2).padStart(5, '0')}`;
}
export function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4)] ?? 'th');
}
