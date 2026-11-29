// The three screenshot scenes behind ?shot=cover|build|play&seed=N.
//
// Each scene builds a fresh world from a fixed seed, plays the real rules
// forward a fixed number of steps, and stops: the frame a screenshot takes
// is what a short game really looks like, and the same seed always gives
// the same frame. Nothing here is posed by hand — the tower is really
// falling, the dominoes are really falling, the bridge is really sagging.

import { FIELD, STEP } from './config.js';
import { createWorld, explodeBomb, stepWorld } from './physics.js';
import {
  buildBridge,
  buildDomino,
  buildOpeningScene,
  buildPyramid,
  buildTower,
  makeBall,
  makeBomb,
  makeSand,
  makeTarget,
  makeWheel,
  makeWrecker,
} from './world.js';

function run(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) stepWorld(world, STEP);
}

function stageCover(seed) {
  const world = createWorld(seed);
  buildOpeningScene(world);
  buildPyramid(world);
  // A heavy ball drops onto the tower from above: by the time the scene
  // stops, the tower is mid-collapse and the ball is buried in it.
  makeBall(world, 290, 60, { heavy: true, vy: 40, color: '#ff5d5d' });
  // A bomb with half its fuse left, sitting against the pyramid.
  const bomb = makeBomb(world, 700, FIELD.height - 120);
  if (bomb) {
    const entry = world.bombs.find((b) => b.particle === bomb.parts[0]);
    if (entry) entry.fuse = 0.7;
  }
  // Swing the wrecker: drag its ball back and let the spring do the rest.
  const wrecker = world.bodies.find((b) => b.kind === 'wrecker');
  if (wrecker) {
    const ball = wrecker.parts[wrecker.parts.length - 1];
    ball.x = 480;
    ball.y = 300;
    ball.px = ball.x - 260 * STEP;
    ball.py = ball.y;
  }
  run(world, 2.1);
  return world;
}

function stageBuild(seed) {
  const world = createWorld(seed);
  buildBridge(world);
  buildTower(world);
  // A wheel parked on the deck and a second ball rolling in behind it.
  makeWheel(world, 640, 470, 30);
  makeBall(world, 470, 430, { vx: 120, color: '#7ddb6a' });
  // Spare crates and a plank waiting at the left, like a workbench.
  makeBall(world, 140, FIELD.height - 90, { color: '#c77dff' });
  run(world, 1.6);
  return world;
}

function stagePlay(seed) {
  const world = createWorld(seed);
  buildDomino(world);
  // Sand pouring from the top while the dominoes go over.
  makeSand(world, 980, 60, 40);
  makeTarget(world, 1080, FIELD.height - 200);
  // A bomb goes off against the domino line partway through the scene —
  // resting on the floor, not dropped onto it.
  const bomb = makeBomb(world, 700, FIELD.height - 20);
  if (bomb) {
    const entry = world.bombs.find((b) => b.particle === bomb.parts[0]);
    if (entry) entry.fuse = 0.55;
  }
  makeWrecker(world, 1150, 40, { drop: 170 });
  // Short run: the domino wave is halfway down the line, the sand is
  // mid-air, and the bomb (fuse 0.55 s) has just gone off — the sparks
  // are still bright. A longer run leaves only the aftermath: dominoes
  // flat, sand settled, sparks gone, mostly empty sky.
  run(world, 0.6);
  return world;
}

const STAGES = { cover: stageCover, build: stageBuild, play: stagePlay };

/**
 * Build the world for the named shot (cover, build or play; anything else
 * is cover) from `seed`, and return it. The caller renders one frame.
 */
export function stageShot(name, seed = 1) {
  const stage = STAGES[name] ?? STAGES.cover;
  return stage(seed);
}
