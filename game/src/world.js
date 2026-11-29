// Everything the player can build, and the one-click scenes.
//
// Each factory makes particles plus the constraints that hold them, then
// registers the group as one body so the renderer and the erase tool can
// treat it as a thing. Two stability rules run through all of it, learned
// the hard way:
//  * A crate is a solid box, not a frame: its four sides are solid edges,
//    so sand and balls rest on top of it instead of leaking through.
//  * Anything meant to stay put is pinned: bridge piers are anchored at
//    their base and the deck is tied to the pier tops at both ends, so the
//    deck cannot slide off or the piers tip over.

import { FIELD } from './config.js';
import {
  addBody,
  addConstraint,
  addParticle,
  armBomb,
  canSpawn,
} from './physics.js';

const BALL_COLORS = ['#ff5d5d', '#ffb84d', '#7ddb6a', '#4aa8ff', '#c77dff', '#ff7ab8'];

// -- single parts -----------------------------------------------------------

export function makeBall(world, x, y, opts = {}) {
  if (!canSpawn(world, 1)) return null;
  const color = opts.color ?? world.random.pick(BALL_COLORS);
  const p = addParticle(world, x, y, opts.heavy ? 'heavyBall' : 'ball', {
    color,
    vx: opts.vx ?? 0,
    vy: opts.vy ?? 0,
    radius: opts.radius,
  });
  return addBody(world, opts.heavy ? 'heavy-ball' : 'ball', [p], [], { color });
}

export function makeCrate(world, x, y, size = 64, opts = {}) {
  if (!canSpawn(world, 4)) return null;
  const h = size / 2;
  const pinBase = !!opts.pinBase;
  // Corner particles are joints, not the box: a small radius (3) keeps them
  // from overlapping the crate below at spawn, which would launch the stack.
  // The box itself is its four solid edges, not the corner spheres.
  const corners = [
    addParticle(world, x - h, y - h, 'crate', { fixed: pinBase, radius: 3 }),
    addParticle(world, x + h, y - h, 'crate', { fixed: pinBase, radius: 3 }),
    addParticle(world, x + h, y + h, 'crate', { fixed: pinBase, radius: 3 }),
    addParticle(world, x - h, y + h, 'crate', { fixed: pinBase, radius: 3 }),
  ];
  const [a, b, c, d] = corners;
  const links = [
    addConstraint(world, a, b, { solid: true }),
    addConstraint(world, b, c, { solid: true }),
    addConstraint(world, c, d, { solid: true }),
    addConstraint(world, d, a, { solid: true }),
    addConstraint(world, a, c),
    addConstraint(world, b, d),
  ];
  return addBody(world, 'crate', corners, links, {
    color: opts.color ?? '#c98f4e',
    size,
  });
}

export function makePlank(world, x, y, len = 120, angle = 0, opts = {}) {
  if (!canSpawn(world, 2)) return null;
  const dx = (Math.cos(angle) * len) / 2;
  const dy = (Math.sin(angle) * len) / 2;
  const ends = [
    addParticle(world, x - dx, y - dy, 'plank', { fixed: !!opts.pinStart, radius: 3 }),
    addParticle(world, x + dx, y + dy, 'plank', { fixed: !!opts.pinEnd, radius: 3 }),
  ];
  const links = [addConstraint(world, ends[0], ends[1], { solid: true })];
  return addBody(world, 'plank', ends, links, { color: '#a9743f', len });
}

export function makeWheel(world, x, y, radius = 34) {
  const rim = 8;
  if (!canSpawn(world, rim + 1)) return null;
  const hub = addParticle(world, x, y, 'wheel', { radius: 9, color: '#2e323c' });
  const rimParts = [];
  const links = [];
  for (let i = 0; i < rim; i++) {
    const a = (i / rim) * Math.PI * 2;
    const p = addParticle(world, x + Math.cos(a) * radius, y + Math.sin(a) * radius, 'wheel');
    rimParts.push(p);
    links.push(addConstraint(world, hub, p));
  }
  for (let i = 0; i < rim; i++) {
    links.push(addConstraint(world, rimParts[i], rimParts[(i + 1) % rim], { solid: true }));
  }
  return addBody(world, 'wheel', [hub, ...rimParts], links, { color: '#4a4f5a', radius });
}

// A rope is a chain of small particles. Both ends can be pinned, which is
// how the drag-to-hang rope tool and the wrecking ball's chain work.
export function makeRope(world, x1, y1, x2, y2, opts = {}) {
  const segs = opts.segments ?? Math.max(4, Math.round(Math.hypot(x2 - x1, y2 - y1) / 18));
  if (!canSpawn(world, segs + 1)) return null;
  const parts = [];
  const links = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const pinned = (i === 0 && opts.pinStart) || (i === segs && opts.pinEnd);
    parts.push(addParticle(world, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 'rope', {
      fixed: pinned,
    }));
    // A rope is a continuous line, not beads: its segments are solid, so a
    // ball rests on it instead of slipping between the links.
    if (i > 0) links.push(addConstraint(world, parts[i - 1], parts[i], { solid: true }));
  }
  return addBody(world, 'rope', parts, links, { color: '#e8dcc0' });
}

export function makeSand(world, x, y, n = 6, opts = {}) {
  if (!canSpawn(world, n)) return null;
  const grains = [];
  for (let i = 0; i < n; i++) {
    // Mixed grain sizes (3–5.5 px) pack and lock better than identical
    // circles, so the heap stands steeper instead of flowing flat.
    const p = addParticle(world, x + world.random.range(-8, 8), y + world.random.range(-8, 8), 'sand', {
      radius: world.random.range(3, 5.5),
      vx: world.random.range(-30, 30),
      vy: world.random.range(-20, 40),
      color: opts.color,
    });
    grains.push(p);
  }
  return addBody(world, 'sand', grains, [], { color: '#e0b96a' });
}

export function makeWater(world, x, y, n = 5) {
  if (!canSpawn(world, n)) return null;
  const drops = [];
  for (let i = 0; i < n; i++) {
    // A pour, not a spray: the drops leave the pointer close together and
    // already falling, so dragging the tool draws a stream that pools
    // instead of a scattered mist.
    drops.push(addParticle(world, x + world.random.range(-6, 6), y + world.random.range(-6, 6), 'water', {
      vx: world.random.range(-10, 10),
      vy: world.random.range(10, 40),
    }));
  }
  return addBody(world, 'water', drops, [], { color: '#4aa8ff' });
}

export function makeBomb(world, x, y) {
  if (!canSpawn(world, 1)) return null;
  const p = addParticle(world, x, y, 'bomb');
  const body = addBody(world, 'bomb', [p], [], { color: '#22242c' });
  armBomb(world, p);
  return body;
}

// A wrecking ball hangs from a fixed ceiling mount by a rope chain. Grab the
// ball, drag it back and let go: it swings through whatever is in its way.
export function makeWrecker(world, x, y, opts = {}) {
  const drop = opts.drop ?? 250;
  const anchor = addParticle(world, x, y, 'anchor', { fixed: true });
  const parts = [anchor];
  const links = [];
  const segs = Math.max(4, Math.round(drop / 18));
  let prev = anchor;
  for (let i = 1; i <= segs; i++) {
    const p = addParticle(world, x, y + (drop * i) / segs, 'rope');
    parts.push(p);
    links.push(addConstraint(world, prev, p));
    prev = p;
  }
  const ball = addParticle(world, x, y + drop, 'heavyBall', { radius: 30 });
  links.push(addConstraint(world, prev, ball));
  parts.push(ball);
  return addBody(world, 'wrecker', parts, links, { color: '#3a3f4a' });
}

// A gold target ball: the game's little goal. It starts up on a pedestal;
// when it reaches the ground the player has knocked something down.
export function makeTarget(world, x, y) {
  if (!canSpawn(world, 1)) return null;
  const p = addParticle(world, x, y, 'gold', { radius: 15 });
  return addBody(world, 'target', [p], [], { color: '#ffd94d', target: true });
}

// -- one-click scenes -------------------------------------------------------

function groundY() {
  return FIELD.height;
}

export function buildTower(world) {
  const cx = 290;
  const size = 66;
  let y = groundY() - size / 2;
  // A three-crate base with a single column on its middle crate. The
  // column is one crate wide, so it cannot shear; the base is one level
  // high, so it cannot lean. A straight two-wide tower, by contrast,
  // shears between its two columns and walks itself apart in a few
  // seconds — two independent columns with nothing bridging them.
  for (const x of [cx - size, cx, cx + size]) makeCrate(world, x, y, size);
  y -= size + 2; // 2 px settling gap: no corner starts on the edge below
  for (let level = 0; level < 3; level++) {
    makeCrate(world, cx, y, size);
    y -= size + 2;
  }
  makeTarget(world, cx, y + 68 - size / 2 - 15 - 2);
  // The target rests 2 px above the top crate: spawning it any higher
  // drops it onto the tower and the impact knocks crates off (the stack
  // reads as "collapsing" within a second, which is how this bug showed up).
}

export function buildBridge(world) {
  const left = 430;
  const right = 850;
  const pierTop = groundY() - 3 * 64;
  // Piers: three crates each, base pinned so they cannot tip. Crates are
  // stacked with a 2 px gap so no corner starts exactly on the edge below
  // (a degenerate contact); gravity closes the gap in the first frames.
  for (const px of [left, right]) {
    let y = groundY() - 32;
    for (let level = 0; level < 3; level++) {
      makeCrate(world, px, y, 64, { pinBase: level === 0 });
      y -= 66;
    }
  }
  // Deck: planks end to end, each end tied to the next, and both outer ends
  // tied to fixed anchors at the pier tops — the deck cannot slide off.
  // Each plank is exactly as long as its spacing, so the deck is taut: longer
  // planks would leave slack and the middle would sag to the floor.
  const deckY = pierTop - 8;
  const span = right - left;
  const planks = 5;
  const plankLen = span / planks;
  let prevEnd = null;
  const joints = []; // shared endpoints, left to right: s1, e1, e2, e3, e4, e5
  for (let i = 0; i < planks; i++) {
    const cx = left + (span * (i + 0.5)) / planks;
    const body = makePlank(world, cx, deckY, plankLen, 0);
    if (!body) break;
    const [start, end] = body.parts;
    if (i === 0) {
      const anchor = addParticle(world, left, deckY, 'anchor', { fixed: true });
      addConstraint(world, anchor, start);
      joints.push(start);
    }
    if (prevEnd) addConstraint(world, prevEnd, start);
    if (i === planks - 1) {
      const anchor = addParticle(world, right, deckY, 'anchor', { fixed: true });
      addConstraint(world, anchor, end);
    }
    joints.push(end);
    prevEnd = end;
  }
  // Truss: tie each joint to the one after next, so a joint cannot fold down
  // without stretching a 168 px diagonal — the deck is a stiff beam, not a
  // chain that folds under a rolling ball.
  for (let i = 0; i + 2 < joints.length; i++) {
    addConstraint(world, joints[i], joints[i + 2]);
  }
  // A ball waiting at the left end, ready to roll across — spawned just
  // above the deck so it lands softly instead of dropping onto it.
  makeBall(world, left + 40, deckY - 18, { color: '#4aa8ff' });
}

export function buildPyramid(world) {
  const cx = 640;
  const size = 62;
  let y = groundY() - size / 2;
  for (let row = 0; row < 4; row++) {
    const count = 4 - row;
    for (let i = 0; i < count; i++) {
      const x = cx + (i - (count - 1) / 2) * size;
      makeCrate(world, x, y, size);
    }
    y -= size + 2; // 2 px settling gap, as in the tower
  }
  // The target rests 2 px above the top crate, same as the tower.
  makeTarget(world, cx, y + 64 - size / 2 - 15 - 2);
}

export function buildDomino(world) {
  const startX = 220;
  const gap = 56;
  const w = 14;
  const h = 92;
  const y = groundY() - h / 2;
  for (let i = 0; i < 12; i++) {
    // A thin standing box: four corners with solid sides, so it stands on
    // its bottom edge until something pushes it — a single-point plank
    // would topple on its own from solver noise.
    const x = startX + i * gap;
    const hw = w / 2;
    const hh = h / 2;
    const a = addParticle(world, x - hw, y - hh, 'plank', { radius: 3 });
    const b = addParticle(world, x + hw, y - hh, 'plank', { radius: 3 });
    const c = addParticle(world, x + hw, y + hh, 'plank', { radius: 3 });
    const d = addParticle(world, x - hw, y + hh, 'plank', { radius: 3 });
    const links = [
      addConstraint(world, a, b, { solid: true }),
      addConstraint(world, b, c, { solid: true }),
      addConstraint(world, c, d, { solid: true }),
      addConstraint(world, d, a, { solid: true }),
      addConstraint(world, a, c),
      addConstraint(world, b, d),
    ];
    addBody(world, 'domino', [a, b, c, d], links, { color: '#a9743f' });
  }
  // The push: a heavy ball rolling in from the left, spawned resting on
  // the floor so it rolls into the line instead of dropping onto it.
  makeBall(world, 120, groundY() - 22, { heavy: true, vx: 260, color: '#ff5d5d' });
}

// The yard as it opens: a tower with a target, a bridge, and a wrecker
// hanging over the middle, so the first frame already is a game.
export function buildOpeningScene(world) {
  buildTower(world);
  buildBridge(world);
  makeWrecker(world, 640, 60, { drop: 210 });
  makeCrate(world, 1080, groundY() - 98, 64);
  makeCrate(world, 1080, groundY() - 32, 64);
  makeTarget(world, 1080, groundY() - 147);
}
