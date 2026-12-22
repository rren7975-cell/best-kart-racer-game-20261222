// Headless checks for NEON DRIFT GP race logic: node tests/logic.test.mjs
import assert from 'node:assert';
import {
  TRACKS, SEG_LEN, MAX_SPEED, TOTAL_LAPS, buildTrack, findSegment,
  makeRacers, stepKart, aiInput, standings, positionOf, rollItem,
  driftTier, DRIFT_BOOST, cupPoints, formatTime, ordinal, seeded,
} from '../game/src/logic.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// Tracks: three distinct, closed loops with dressing, boxes and pads.
assert.equal(TRACKS.length, 3); n++;
for (let i = 0; i < 3; i++) {
  const t = buildTrack(i);
  ok(t.segments.length > 500, `track ${i} long enough`);
  ok(Math.abs(t.segments[t.segments.length - 1].p2.world.y) < SEG_LEN, `track ${i} loop closes flat`);
  ok(t.segments.some(s => s.items.length === 3), `track ${i} has item rows`);
  ok(t.segments.some(s => s.boost !== undefined), `track ${i} has boost pads`);
  ok(t.segments.some(s => s.sprites.length > 0), `track ${i} dressed`);
  ok(t.segments.some(s => Math.abs(s.curve) >= 4), `track ${i} has real corners`);
  ok(findSegment(t.segments, 0).index === 0, 'segment lookup');
  // Deterministic dressing.
  const again = buildTrack(i);
  ok(JSON.stringify(again.segments[50].sprites) === JSON.stringify(t.segments[50].sprites), 'seeded dressing stable');
}

// Drift tiers and boosts.
ok(driftTier(0.2) === 0 && driftTier(0.5) === 1 && driftTier(1.2) === 2 && driftTier(2) === 3, 'drift tiers');
ok(DRIFT_BOOST[3] > DRIFT_BOOST[2] && DRIFT_BOOST[2] > DRIFT_BOOST[1], 'boost grows with tier');

// Item odds: leaders never roll star/missile, tail never rolls oil/shield.
const rnd = seeded(42);
for (let i = 0; i < 300; i++) {
  ok(['oil', 'shield', 'turbo'].includes(rollItem(1, rnd)), 'leader items defensive');
  ok(['star', 'missile', 'turbo'].includes(rollItem(8, rnd)), 'tail items are comeback tools');
}

// Physics: gas accelerates, offroad caps, boost raises the ceiling.
{
  const track = buildTrack(0);
  const [kart] = makeRacers();
  kart.z = SEG_LEN * 10;
  for (let t = 0; t < 600; t++) stepKart(kart, { steer: Math.max(-1, Math.min(1, -kart.x * 6)), gas: true }, 1 / 60, track);
  ok(kart.speed > MAX_SPEED * 0.9, 'reaches near top speed');
  kart.x = 1.8;
  for (let t = 0; t < 600; t++) stepKart(kart, { steer: 0, gas: true }, 1 / 60, track);
  ok(kart.speed <= MAX_SPEED * 0.45, 'offroad slows you hard');
  kart.x = 0; kart.z = SEG_LEN * 10; kart.boostT = 5;
  for (let t = 0; t < 600; t++) { kart.boostT = 5; stepKart(kart, { steer: Math.max(-1, Math.min(1, -kart.x * 6)), gas: true }, 1 / 60, track); }
  ok(kart.speed > MAX_SPEED * 1.08, 'boost breaks the ceiling');
  kart.spinT = 1; const before = kart.speed;
  stepKart(kart, { steer: 0, gas: true }, 1 / 60, track);
  ok(kart.speed < before, 'spin-out bleeds speed');
}

// Full simulated Grand Prix race: 8 AI karts, 3 laps, someone wins,
// standings are total and points sum correctly.
for (let ti = 0; ti < 3; ti++) {
  const track = buildTrack(ti);
  const racers = makeRacers();
  let time = 0;
  while (!racers.every(r => r.finished) && time < 900) {
    time += 1 / 30;
    for (const kart of racers) {
      if (kart.finished) continue;
      stepKart(kart, aiInput(kart, track, racers[0].progress, time), 1 / 30, track);
      if (kart.z >= track.trackLength) {
        kart.z -= track.trackLength; kart.lap++;
        if (kart.lap > TOTAL_LAPS) { kart.finished = true; kart.finishTime = time; }
      }
    }
  }
  ok(racers.every(r => r.finished), `track ${ti}: whole field finishes`);
  ok(time > 60 && time < 600, `track ${ti}: sane race length ${time.toFixed(0)}s`);
  const order = standings(racers);
  ok(order.length === 8 && new Set(order).size === 8, 'standings complete');
  ok(positionOf(racers, order[0]) === 1 && positionOf(racers, order[7]) === 8, 'positions 1..8');
  let pts = 0; for (let p = 1; p <= 8; p++) pts += cupPoints(p);
  ok(pts === 58, 'cup points sum to 58');
  console.log(`track ${ti} ${track.def.name}: winner ${order[0].name} in ${formatTime(order[0].finishTime)}, field home by ${formatTime(time)}`);
}

ok(formatTime(83.456) === '1:23.46', 'time format');
ok(ordinal(1) === '1st' && ordinal(2) === '2nd' && ordinal(3) === '3rd' && ordinal(8) === '8th', 'ordinals');
console.log(`ALL ${n} ASSERTIONS PASSED`);
