// Tumble Yard physics — a small verlet engine, written for this game.
//
// A particle only remembers where it is and where it was: velocity is the
// difference, so gravity is just a downward nudge each step and a bounce is
// a rewrite of "where it was". Bodies are particles tied together by
// distance constraints (a crate is four corners plus diagonals, a plank is
// two ends, a wheel is a hub and a rim, a rope is a chain). Solid edges —
// the sides of a crate, the length of a plank — collide with particles too,
// which is what makes a crate a box you can fill instead of a frame things
// fall through.
//
// Sign conventions, because these are where verlet engines go wrong:
//  * y grows downward; the floor's outward normal is (0, -1).
//  * A contact's normal always points from the surface toward the particle.
//  * "Approaching" means the normal component of velocity is negative.
//  * To change a particle's velocity by dv, shift its previous position by
//    -dv (velocity is position minus previous position).
//  * Friction only ever shrinks the tangential velocity, never reverses it.

import {
  AIR_DRAG,
  BOMB,
  FIELD,
  GRAVITY,
  MATERIALS,
  MAX_BODIES,
  MAX_PARTICLES,
  SOLVER_PASSES,
  STEP,
  SUBSTEPS,
} from './config.js';
import { makeRandom } from './random.js';

let nextParticleId = 1;
let nextBodyId = 1;
let nextConstraintId = 1;

export function createWorld(seed = 1) {
  return {
    seed,
    random: makeRandom(seed),
    time: 0,
    gravity: GRAVITY,
    paused: false,
    particles: [],
    constraints: [],
    bodies: [],
    bombs: [],
    grab: null, // { particle, x, y } while the player holds something
    stats: { steps: 0, collisions: 0 },
  };
}

export function particleCount(world) {
  return world.particles.length;
}

export function canSpawn(world, n) {
  return world.particles.length + n <= MAX_PARTICLES
    && world.bodies.length < MAX_BODIES;
}

// -- construction -----------------------------------------------------------

export function addParticle(world, x, y, material, opts = {}) {
  const m = MATERIALS[material] ?? MATERIALS.ball;
  const p = {
    id: nextParticleId++,
    x,
    y,
    px: x - (opts.vx ?? 0) * STEP,
    py: y - (opts.vy ?? 0) * STEP,
    r: opts.radius ?? m.radius,
    invMass: opts.fixed ? 0 : 1 / (opts.density ?? m.density),
    bounce: opts.bounce ?? m.bounce,
    grip: opts.grip ?? m.grip,
    roll: opts.roll ?? m.roll ?? 1,
    material,
    color: opts.color ?? m.color,
    bodyId: 0,
    dead: false,
    life: opts.life ?? 0, // >0: seconds left before the particle pops
    fixed: !!opts.fixed,
  };
  world.particles.push(p);
  return p;
}

export function addConstraint(world, a, b, opts = {}) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = {
    id: nextConstraintId++,
    a,
    b,
    rest: opts.rest ?? Math.hypot(dx, dy),
    stiff: opts.stiff ?? 1,
    solid: !!opts.solid, // a solid edge also collides with particles
    dead: false,
  };
  world.constraints.push(c);
  return c;
}

// Register a group of particles + constraints as one named body, so the
// renderer and the erase tool can treat it as a single thing.
export function addBody(world, kind, parts, links, meta = {}) {
  const body = {
    id: nextBodyId++,
    kind,
    parts,
    links,
    label: meta.label ?? kind,
    color: meta.color ?? parts[0]?.color ?? '#ffffff',
    meta,
  };
  for (const p of parts) p.bodyId = body.id;
  world.bodies.push(body);
  return body;
}

export function removeBody(world, body) {
  for (const p of body.parts) p.dead = true;
  for (const c of body.links) c.dead = true;
  world.bodies = world.bodies.filter((b) => b !== body);
  if (world.grab && body.parts.includes(world.grab.particle)) world.grab = null;
}

export function bodyAt(world, x, y) {
  let best = null;
  let bestD = 48;
  for (const body of world.bodies) {
    for (const p of body.parts) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < p.r + bestD) {
        best = body;
        bestD = d - p.r;
      }
    }
  }
  return best;
}

export function nearestParticle(world, x, y, maxDist = 60) {
  let best = null;
  let bestD = maxDist;
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

// -- the step ---------------------------------------------------------------

// Rewrite a particle's previous position so its velocity becomes `nv`.
// Used by every bounce / friction response: velocity is (pos - prev).
function setVelocity(p, nvx, nvy) {
  p.px = p.x - nvx;
  p.py = p.y - nvy;
}

// Surface response: normal `n` points out of the surface toward the
// particle. If the particle moves into the surface (normal velocity < 0),
// reflect the normal part by `bounce`. Friction is Coulomb: the tangential
// impulse can be at most `grip` times the normal impulse, so a resting ball
// loses almost nothing to rolling (its normal impulse each step is just
// gravity's nudge) while a hard sliding impact is gripped firmly. Damping a
// fixed fraction of tangential velocity every step instead would stop any
// rolling ball dead within a few frames.
function surfaceResponse(p, nx, ny, bounce, grip) {
  const vx = p.x - p.px;
  const vy = p.y - p.py;
  const vn = vx * nx + vy * ny;
  if (vn >= 0) return;
  const jn = -(1 + bounce) * vn;
  const tx = -ny;
  const ty = nx;
  const vt = vx * tx + vy * ty;
  const jt = Math.max(-grip * jn, Math.min(grip * jn, -vt));
  setVelocity(p, vx + jn * nx + jt * tx, vy + jn * ny + jt * ty);
}

function integrate(world, h) {
  const g = world.gravity * h * h;
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    const vx = (p.x - p.px) * AIR_DRAG;
    const vy = (p.y - p.py) * AIR_DRAG;
    p.px = p.x;
    p.py = p.y;
    p.x += vx;
    p.y += vy + g;
  }
}

function solveConstraints(world) {
  for (let pass = 0; pass < SOLVER_PASSES; pass++) {
    for (const c of world.constraints) {
      if (c.dead) continue;
      const { a, b } = c;
      if (a.dead || b.dead) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist === 0) continue;
      const diff = ((dist - c.rest) / dist) * c.stiff;
      const total = a.invMass + b.invMass;
      if (total === 0) continue;
      const wa = a.invMass / total;
      const wb = b.invMass / total;
      a.x += dx * diff * wa;
      a.y += dy * diff * wa;
      b.x -= dx * diff * wb;
      b.y -= dy * diff * wb;
    }
    // The grabbed particle is pulled toward the pointer like a stiff spring.
    const grab = world.grab;
    if (grab && !grab.particle.dead) {
      const p = grab.particle;
      p.x += (grab.x - p.x) * 0.45;
      p.y += (grab.y - p.y) * 0.45;
    }
  }
}

// Uniform-grid broad phase: each particle only tests neighbours in its own
// and the eight surrounding cells. Keys are "cx,cy" strings so negative
// cell coordinates (a particle briefly past a wall mid-step) still decode.
function buildGrid(particles, cell) {
  const grid = new Map();
  for (const p of particles) {
    if (p.dead) continue;
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(p);
  }
  return grid;
}

function collideParticles(world, grid, cell) {
  const seen = new Set();
  for (const [key, bucket] of grid) {
    const [cx, cy] = key.split(',').map(Number);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const other = grid.get(`${cx + ox},${cy + oy}`);
        if (!other) continue;
        for (const a of bucket) {
          for (const b of other) {
            if (a === b) continue;
            const pair = a.id < b.id ? a.id * 1000003 + b.id : b.id * 1000003 + a.id;
            if (seen.has(pair)) continue;
            seen.add(pair);
            collidePair(world, a, b);
          }
        }
      }
    }
  }
}

function collidePair(world, a, b) {
  // Joints of a solid-edged body (crate corners, plank ends, wheel rim,
  // rope links) do not collide particle-to-particle with each other: the
  // body they belong to is its solid edges, and the edge contacts
  // (corner-on-edge, edge-on-edge) are the real interaction. Treating two
  // box corners as spheres gives a radial normal for what is really a
  // flat face-to-face contact — a corner resting a hair off-centre on the
  // crate below gets a sideways shove every substep, and a five-high stack
  // walks itself off its own base. Free particles (balls, sand, water,
  // bombs) still collide with everything: they *are* their shape.
  if (isJoint(a) && isJoint(b)) return;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min || d2 === 0) return;
  const dist = Math.sqrt(d2);
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = min - dist;
  const total = a.invMass + b.invMass;
  if (total === 0) return;
  world.stats.collisions++;
  // Positional split, weighted by inverse mass, at most 3 px per substep:
  // a deep overlap resolves over a few substeps instead of one hard shove.
  const clamped = Math.min(overlap, 3);
  // previous position too: in verlet, moving a particle without moving its
  // "where it was" invents velocity, and a 6 px de-penetration would launch
  // a crate upward at hundreds of px/s. The velocity change lives in the
  // impulse below, never in the positional fix.
  const pushA = clamped * (a.invMass / total);
  const pushB = clamped * (b.invMass / total);
  a.x += nx * pushA;
  a.y += ny * pushA;
  a.px += nx * pushA;
  a.py += ny * pushA;
  b.x -= nx * pushB;
  b.y -= ny * pushB;
  b.px -= nx * pushB;
  b.py -= ny * pushB;
  // Restitution + friction on the relative velocity along the normal.
  const rvx = (a.x - a.px) - (b.x - b.px);
  const rvy = (a.y - a.py) - (b.y - b.py);
  const rvn = rvx * nx + rvy * ny;
  const tx = -ny;
  const ty = nx;
  const rvt = rvx * tx + rvy * ty;
  if (rvn < 0) {
    const e = Math.min(a.bounce, b.bounce);
    // The pair's friction is limited by the slipperier side (a ball rolls on
    // a crate; two crates grip each other).
    const grip = Math.min(a.grip * a.roll, b.grip * b.roll);
    const jn = (-(1 + e) * rvn) / total;
    // Tangential (friction) impulse, Coulomb-clamped so it can only slow the slide.
    const jt = Math.max(-grip * jn, Math.min(grip * jn, -rvt / total));
    const jx = jn * nx + jt * tx;
    const jy = jn * ny + jt * ty;
    a.px -= jx * a.invMass;
    a.py -= jy * a.invMass;
    b.px += jx * b.invMass;
    b.py += jy * b.invMass;
    return;
  }
  // Separating or resting contact: no normal impulse to clamp friction by,
  // but a grain sitting on a pile still needs its slide damped — between
  // contacts gravity re-accelerates it, so Coulomb friction alone (which
  // only fires on approach) never catches up and the pile flows flat.
  // Damp a slice of the tangential relative velocity per substep of contact.
  // Round things (roll << 1) barely feel it, so balls keep rolling.
  const grip = Math.min(a.grip * a.roll, b.grip * b.roll);
  const jt = -rvt * Math.min(0.9, grip * 0.3) / total;
  a.px -= jt * tx * a.invMass;
  a.py -= jt * ty * a.invMass;
  b.px += jt * tx * b.invMass;
  b.py += jt * ty * b.invMass;
}

const JOINT_MATERIALS = new Set(['crate', 'plank', 'wheel', 'rope']);
function isJoint(p) {
  return JOINT_MATERIALS.has(p.material);
}

// Particle vs a solid edge (crate side, plank length, wheel rim segment).
// The edge's mass is shared between its two endpoints by where along it the
// hit lands, so a plank hit at its tip swings and a crate side holds firm.
function collideEdges(world, grid, cell) {
  for (const c of world.constraints) {
    if (c.dead || !c.solid) continue;
    const { a, b } = c;
    if (a.dead || b.dead) continue;
    const minX = Math.min(a.x, b.x) - 40;
    const maxX = Math.max(a.x, b.x) + 40;
    const minY = Math.min(a.y, b.y) - 40;
    const maxY = Math.max(a.y, b.y) + 40;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len2 = ex * ex + ey * ey;
    if (len2 === 0) continue;
    for (let gx = Math.floor(minX / cell); gx <= Math.floor(maxX / cell); gx++) {
      for (let gy = Math.floor(minY / cell); gy <= Math.floor(maxY / cell); gy++) {
        const bucket = grid.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (const p of bucket) {
          if (p.dead || p === a || p === b) continue;
          let t = ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2;
          t = Math.max(0, Math.min(1, t));
          const cx = a.x + ex * t;
          const cy = a.y + ey * t;
          let dx = p.x - cx;
          let dy = p.y - cy;
          let dist = Math.hypot(dx, dy);
          if (dist >= p.r) continue;
          // The normal must point from the edge toward the side the particle
          // came from. A zero-thickness edge has no side of its own, so a
          // particle that crossed the line in one step would be pushed
          // deeper inside instead of back out: if its previous position was
          // on the other side of the line, flip the normal to that side.
          const perpX = -ey / Math.sqrt(len2);
          const perpY = ex / Math.sqrt(len2);
          const sideNow = ex * (p.y - a.y) - ey * (p.x - a.x);
          const sidePrev = ex * (p.py - a.y) - ey * (p.px - a.x);
          let nx;
          let ny;
          if (dist < 1e-6) {
            if (sidePrev === 0) continue; // exactly on the line: nothing to push
            nx = sidePrev > 0 ? perpX : -perpX;
            ny = sidePrev > 0 ? perpY : -perpY;
            dist = 0;
          } else {
            nx = dx / dist;
            ny = dy / dist;
            if (sidePrev !== 0 && sideNow !== 0 && Math.sign(sideNow) !== Math.sign(sidePrev)) {
              nx = -nx;
              ny = -ny;
            }
          }
          const overlap = p.r - dist;
          const wEdge = (1 - t) * a.invMass + t * b.invMass;
          const total = p.invMass + wEdge;
          if (total === 0) continue;
          world.stats.collisions++;
          // Positional split (previous positions move with the shift, so no
          // velocity is invented — see collidePair), at most 3 px a substep.
          const clamped = Math.min(overlap, 3);
          const pushP = clamped * (p.invMass / total);
          const pushA = clamped * ((1 - t) * a.invMass / total);
          const pushB = clamped * (t * b.invMass / total);
          p.x += nx * pushP;
          p.y += ny * pushP;
          p.px += nx * pushP;
          p.py += ny * pushP;
          a.x -= nx * pushA;
          a.y -= ny * pushA;
          a.px -= nx * pushA;
          a.py -= ny * pushA;
          b.x -= nx * pushB;
          b.y -= ny * pushB;
          b.px -= nx * pushB;
          b.py -= ny * pushB;
          // Bounce the particle off the edge; the edge endpoints share the kick.
          const pvx = p.x - p.px;
          const pvy = p.y - p.py;
          const evx = (1 - t) * (a.x - a.px) + t * (b.x - b.px);
          const evy = (1 - t) * (a.y - a.py) + t * (b.y - b.py);
          const rvn = (pvx - evx) * nx + (pvy - evy) * ny;
          if (rvn < 0) {
            const e = p.bounce;
            const jn = (-(1 + e) * rvn) / total;
            p.px -= jn * nx * p.invMass;
            p.py -= jn * ny * p.invMass;
            a.px += jn * nx * (1 - t) * a.invMass;
            a.py += jn * ny * (1 - t) * a.invMass;
            b.px += jn * nx * t * b.invMass;
            b.py += jn * ny * t * b.invMass;
            // Friction along the edge, Coulomb-clamped by the normal impulse
            // and the slipperier side (a ball rolls along a plank; a crate
            // corner grips it).
            const tx = -ny;
            const ty = nx;
            const rvt = (pvx - evx) * tx + (pvy - evy) * ty;
            const grip = Math.min(p.grip * p.roll, Math.max(a.grip, b.grip));
            const jt = Math.max(-grip * jn, Math.min(grip * jn, -rvt / total));
            p.px -= jt * tx * p.invMass;
            p.py -= jt * ty * p.invMass;
            a.px += jt * tx * (1 - t) * a.invMass;
            a.py += jt * ty * (1 - t) * a.invMass;
            b.px += jt * tx * t * b.invMass;
            b.py += jt * ty * t * b.invMass;
          }
        }
      }
    }
  }
}

// Edge vs edge: two solid sides (crate on crate, plank on crate) meet along
// a line, not at a particle, so particle-vs-edge alone lets them cross and
// interleave. Closest points on the two segments, pushed apart along their
// normal, with the push shared between the four endpoints by where along
// each edge the contact lands. Pairs sharing an endpoint are skipped: they
// are the two sides of one corner, already held by their constraints.
function closestOnSegments(a1, a2, b1, b2) {
  const d1x = a2.x - a1.x;
  const d1y = a2.y - a1.y;
  const d2x = b2.x - b1.x;
  const d2y = b2.y - b1.y;
  const rx = a1.x - b1.x;
  const ry = a1.y - b1.y;
  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;
  let s;
  let t;
  if (a <= 1e-9 && e <= 1e-9) {
    s = 0;
    t = 0;
  } else if (a <= 1e-9) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-9) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;
      if (denom > 1e-9) {
        s = Math.max(0, Math.min(1, (b * f - c * e) / denom));
      } else {
        // Parallel segments: the closest points are degenerate — any pair
        // across the overlap is equally close, and the old code fell back
        // to s = 0, t = 0, which pinned every contact to the left end of
        // both edges. That one-sided push torques a resting stack: the
        // upper crate's left side is lifted every substep, the stack creeps
        // and leans until it falls. Take the middle of the overlap instead,
        // so the push is symmetric and carries no torque.
        const len1 = Math.sqrt(a);
        const ux = d1x / len1;
        const uy = d1y / len1;
        const bStart = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
        const bDir = (d2x * ux + d2y * uy) / Math.sqrt(e);
        const bEnd = bStart + bDir * Math.sqrt(e);
        const lo = Math.max(0, Math.min(bStart, bEnd));
        const hi = Math.min(len1, Math.max(bStart, bEnd));
        const mid = (lo + hi) / 2;
        s = Math.max(0, Math.min(1, mid / len1));
        t = Math.max(0, Math.min(1, (mid - bStart) / (bDir * Math.sqrt(e) || 1)));
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  return {
    s,
    t,
    px: a1.x + d1x * s,
    py: a1.y + d1y * s,
    qx: b1.x + d2x * t,
    qy: b1.y + d2y * t,
  };
}

const EDGE_SLOP = 2; // solid sides may touch this closely, never closer

function collideEdgePairs(world, edges) {
  const seen = new Set();
  for (const ea of edges) {
    for (const eb of edges) {
      if (ea === eb) continue;
      const key = ea.id < eb.id ? ea.id * 100000 + eb.id : eb.id * 100000 + ea.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const a1 = ea.a;
      const a2 = ea.b;
      const b1 = eb.a;
      const b2 = eb.b;
      if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) continue;
      // Broad phase: bounding boxes must overlap.
      if (Math.max(a1.x, a2.x) + EDGE_SLOP < Math.min(b1.x, b2.x)
        || Math.max(b1.x, b2.x) + EDGE_SLOP < Math.min(a1.x, a2.x)
        || Math.max(a1.y, a2.y) + EDGE_SLOP < Math.min(b1.y, b2.y)
        || Math.max(b1.y, b2.y) + EDGE_SLOP < Math.min(a1.y, a2.y)) continue;
      const hit = closestOnSegments(a1, a2, b1, b2);
      let dx = hit.px - hit.qx;
      let dy = hit.py - hit.qy;
      let dist = Math.hypot(dx, dy);
      if (dist >= EDGE_SLOP) continue;
      let nx;
      let ny;
      if (dist > 1e-6) {
        nx = dx / dist;
        ny = dy / dist;
      } else {
        // Coincident edges: the normal must point from edge B toward edge A.
        // Use the midpoint separation; if the midpoints coincide too (two
        // edges exactly on top of each other), use the approach direction:
        // the normal opposes the relative velocity, so resting bodies get
        // pushed apart instead of into each other. A wrong sign here injects
        // energy and launches the stack.
        const mx = (a1.x + a2.x) / 2 - (b1.x + b2.x) / 2;
        const my = (a1.y + a2.y) / 2 - (b1.y + b2.y) / 2;
        const ml = Math.hypot(mx, my);
        if (ml > 1e-6) {
          nx = mx / ml;
          ny = my / ml;
        } else {
          const rvx = ((a1.x - a1.px) + (a2.x - a2.px)) / 2 - ((b1.x - b1.px) + (b2.x - b2.px)) / 2;
          const rvy = ((a1.y - a1.py) + (a2.y - a2.py)) / 2 - ((b1.y - b1.py) + (b2.y - b2.py)) / 2;
          const rl = Math.hypot(rvx, rvy);
          if (rl > 1e-6) {
            nx = -rvx / rl;
            ny = -rvy / rl;
          } else {
            const ex = a2.x - a1.x;
            const ey = a2.y - a1.y;
            const len = Math.hypot(ex, ey) || 1;
            nx = -ey / len;
            ny = ex / len;
          }
        }
        dist = 0;
      }
      const { s, t } = hit;
      const wA = (1 - s) * a1.invMass + s * a2.invMass;
      const wB = (1 - t) * b1.invMass + t * b2.invMass;
      const total = wA + wB;
      if (total === 0) continue;
      world.stats.collisions++;
      const overlap = EDGE_SLOP - dist;
      a1.x += nx * overlap * ((1 - s) * a1.invMass / total);
      a1.y += ny * overlap * ((1 - s) * a1.invMass / total);
      a1.px += nx * overlap * ((1 - s) * a1.invMass / total);
      a1.py += ny * overlap * ((1 - s) * a1.invMass / total);
      a2.x += nx * overlap * (s * a2.invMass / total);
      a2.y += ny * overlap * (s * a2.invMass / total);
      a2.px += nx * overlap * (s * a2.invMass / total);
      a2.py += ny * overlap * (s * a2.invMass / total);
      b1.x -= nx * overlap * ((1 - t) * b1.invMass / total);
      b1.y -= ny * overlap * ((1 - t) * b1.invMass / total);
      b1.px -= nx * overlap * ((1 - t) * b1.invMass / total);
      b1.py -= ny * overlap * ((1 - t) * b1.invMass / total);
      b2.x -= nx * overlap * (t * b2.invMass / total);
      b2.y -= ny * overlap * (t * b2.invMass / total);
      b2.px -= nx * overlap * (t * b2.invMass / total);
      b2.py -= ny * overlap * (t * b2.invMass / total);
      // Kill the approach speed at the contact (wood on wood, no bounce).
      const vax = (1 - s) * (a1.x - a1.px) + s * (a2.x - a2.px);
      const vay = (1 - s) * (a1.y - a1.py) + s * (a2.y - a2.py);
      const vbx = (1 - t) * (b1.x - b1.px) + t * (b2.x - b2.px);
      const vby = (1 - t) * (b1.y - b1.py) + t * (b2.y - b2.py);
      const rvn = (vax - vbx) * nx + (vay - vby) * ny;
      if (rvn < 0) {
        const jn = -rvn / total;
        a1.px -= jn * nx * (1 - s) * a1.invMass;
        a1.py -= jn * ny * (1 - s) * a1.invMass;
        a2.px -= jn * nx * s * a2.invMass;
        a2.py -= jn * ny * s * a2.invMass;
        b1.px += jn * nx * (1 - t) * b1.invMass;
        b1.py += jn * ny * (1 - t) * b1.invMass;
        b2.px += jn * nx * t * b2.invMass;
        b2.py += jn * ny * t * b2.invMass;
        // Friction along the edges, Coulomb-clamped: without it a stack
        // slowly slides and rotates apart under its own weight.
        const tx = -ny;
        const ty = nx;
        const rvt = (vax - vbx) * tx + (vay - vby) * ty;
        const jt = Math.max(-0.5 * jn, Math.min(0.5 * jn, -rvt / total));
        a1.px -= jt * tx * (1 - s) * a1.invMass;
        a1.py -= jt * ty * (1 - s) * a1.invMass;
        a2.px -= jt * tx * s * a2.invMass;
        a2.py -= jt * ty * s * a2.invMass;
        b1.px += jt * tx * (1 - t) * b1.invMass;
        b1.py += jt * ty * (1 - t) * b1.invMass;
        b2.px += jt * tx * t * b2.invMass;
        b2.py += jt * ty * t * b2.invMass;
      }
    }
  }
}

function collideBounds(world) {
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    // Round things roll on the floor (grip scaled by roll); boxes slide.
    const grip = p.grip * p.roll;
    // Floor.
    if (p.y + p.r > FIELD.height) {
      const shift = FIELD.height - p.r - p.y;
      p.y += shift;
      p.py += shift; // positional only: the bounce is surfaceResponse's job
      surfaceResponse(p, 0, -1, p.bounce, grip);
    }
    // Ceiling.
    if (p.y - p.r < 0) {
      const shift = p.r - p.y;
      p.y += shift;
      p.py += shift;
      surfaceResponse(p, 0, 1, p.bounce * 0.5, 0);
    }
    // Left wall.
    if (p.x - p.r < 0) {
      const shift = p.r - p.x;
      p.x += shift;
      p.px += shift;
      surfaceResponse(p, 1, 0, p.bounce, grip);
    }
    // Right wall.
    if (p.x + p.r > FIELD.width) {
      const shift = FIELD.width - p.r - p.x;
      p.x += shift;
      p.px += shift;
      surfaceResponse(p, -1, 0, p.bounce, grip);
    }
  }
}

function sweepDead(world) {
  if (world.particles.some((p) => p.dead)) {
    world.particles = world.particles.filter((p) => !p.dead);
  }
  if (world.constraints.some((c) => c.dead)) {
    world.constraints = world.constraints.filter((c) => !c.dead);
  }
}

// -- bombs ------------------------------------------------------------------

export function armBomb(world, particle) {
  world.bombs.push({ particle, fuse: BOMB.fuseSeconds });
}

export function explodeBomb(world, bomb) {
  const bp = bomb.particle;
  if (bp.dead) return;
  bp.dead = true;
  world.bombs = world.bombs.filter((b) => b !== bomb);
  // Radial shove: every particle inside the blast gets an outward velocity
  // that falls off with distance; the bomb's own body is already dead.
  for (const p of world.particles) {
    if (p.dead || p.fixed) continue;
    const dx = p.x - bp.x;
    const dy = p.y - bp.y;
    const d = Math.hypot(dx, dy);
    if (d > BOMB.blastRadius || d === 0) continue;
    const strength = BOMB.blastPower * (1 - d / BOMB.blastRadius) * STEP;
    const nx = dx / d;
    const ny = dy / d;
    p.px -= nx * strength * Math.min(1, p.invMass * 2);
    p.py -= ny * strength * Math.min(1, p.invMass * 2) + strength * 0.35;
  }
  // Sparks: short-lived bright grains that sell the blast.
  for (let i = 0; i < 26; i++) {
    const a = world.random.range(0, Math.PI * 2);
    const speed = world.random.range(120, 620);
    const s = addParticle(world, bp.x, bp.y, 'sand', {
      radius: 3,
      color: world.random.pick(['#ffd94d', '#ff9a3d', '#fff3c4']),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 120,
      life: world.random.range(0.3, 0.8),
      density: 0.2,
    });
    if (s) s.invMass = 4; // sparks are light: they fly, they don't shove
  }
  // Any body the blast touched loses its grip for a blink: crates fly apart
  // instead of sliding as one glued lump. (Implemented by the impulse above;
  // the extra shake below only affects loose grains.)
}

// -- main step ---------------------------------------------------------------

export function stepWorld(world, dt = STEP) {
  if (world.paused) return;
  const h = dt / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    integrate(world, h);
    solveConstraints(world);
    const cell = 32;
    const grid = buildGrid(world.particles, cell);
    collideParticles(world, grid, cell);
    collideEdges(world, grid, cell);
    collideEdgePairs(world, world.constraints.filter((c) => !c.dead && c.solid));
    collideBounds(world);
  }
  world.time += dt;
  world.stats.steps++;
  // Bomb fuses tick on whole steps, not substeps.
  for (const bomb of [...world.bombs]) {
    bomb.fuse -= dt;
    if (bomb.fuse <= 0) explodeBomb(world, bomb);
  }
  // Short-lived particles (sparks) pop when their time is up.
  for (const p of world.particles) {
    if (p.life > 0) {
      p.life -= dt;
      if (p.life <= 0) p.dead = true;
    }
  }
  sweepDead(world);
}
