// Tumble Yard — game loop, tools, presets and the HUD.
//
// The loop owns exactly one input object (from input.js) and one world.
// Tools are dispatched from the pointer state each frame: a press starts
// something, a hold continues it, a release finishes it. Keyboard shortcuts
// are matched on the lower-cased key, so Shift and Caps Lock change nothing.
//
// ?shot=cover|build|play&seed=N renders one staged frame instead of the
// live game: the screenshot scenes. In shot mode the world is built by
// shots.js and the loop draws a single frame and stops.

import { FIELD, PRESETS, STEP, TOOLS } from './config.js';
import { createInput } from './input.js';
import {
  bodyAt,
  createWorld,
  explodeBomb,
  nearestParticle,
  removeBody,
  stepWorld,
} from './physics.js';
import { drawWorld } from './render.js';
import { stageShot } from './shots.js';
import {
  buildBridge,
  buildDomino,
  buildOpeningScene,
  buildPyramid,
  buildTower,
  makeBall,
  makeBomb,
  makeCrate,
  makePlank,
  makeRope,
  makeSand,
  makeWater,
  makeWheel,
  makeWrecker,
} from './world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const toolNameEl = document.getElementById('tool-name');
const targetsEl = document.getElementById('hud-targets');
const partsEl = document.getElementById('hud-parts');
const fpsEl = document.getElementById('hud-fps');
const pauseBtn = document.getElementById('btn-pause');
const gravityBtn = document.getElementById('btn-gravity');

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const shotSeed = Number(params.get('seed') ?? 1) || 1;

let world = createWorld(1);
if (shotName) {
  world = stageShot(shotName, shotSeed);
} else {
  buildOpeningScene(world);
}

const input = createInput(canvas);
let tool = 'grab';
let fps = 60;
let lastFrame = performance.now();

// -- view fit ---------------------------------------------------------------

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function applyView() {
  const scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
  const ox = (canvas.width - FIELD.width * scale) / 2;
  const oy = (canvas.height - FIELD.height * scale) / 2;
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
}

// -- tools ------------------------------------------------------------------

function setTool(next) {
  tool = next;
  for (const btn of document.querySelectorAll('[data-tool]')) {
    btn.classList.toggle('active', btn.dataset.tool === next);
    btn.setAttribute('aria-pressed', btn.dataset.tool === next ? 'true' : 'false');
  }
  const found = TOOLS.find((t) => t.id === next);
  toolNameEl.textContent = found ? found.label : next;
  statusEl.textContent = `Tool: ${found ? found.label : next}. Click or drag in the yard to build.`;
}

for (const btn of document.querySelectorAll('[data-tool]')) {
  btn.addEventListener('click', () => setTool(btn.dataset.tool));
}

function runPreset(id) {
  if (id === 'tower') buildTower(world);
  else if (id === 'bridge') buildBridge(world);
  else if (id === 'pyramid') buildPyramid(world);
  else if (id === 'domino') buildDomino(world);
  statusEl.textContent = `Built: ${id}.`;
}
for (const btn of document.querySelectorAll('[data-preset]')) {
  btn.addEventListener('click', () => runPreset(btn.dataset.preset));
}

function clearYard() {
  const seed = world.seed;
  world = createWorld(seed);
  buildOpeningScene(world);
  statusEl.textContent = 'Yard cleared. Fresh tower, bridge and wrecker.';
}

function togglePause() {
  world.paused = !world.paused;
  pauseBtn.textContent = world.paused ? '▶ Resume' : '⏸ Pause';
  pauseBtn.setAttribute('aria-pressed', world.paused ? 'true' : 'false');
}

function flipGravity() {
  world.gravity = -world.gravity;
  gravityBtn.textContent = world.gravity < 0 ? '⬆ Gravity: up' : '⬇ Gravity: down';
}

pauseBtn.addEventListener('click', togglePause);
gravityBtn.addEventListener('click', flipGravity);
document.getElementById('btn-clear').addEventListener('click', clearYard);
document.getElementById('btn-reset').addEventListener('click', () => {
  clearYard();
  statusEl.textContent = 'Scene reset to the opening yard.';
});

// -- pointer tools ----------------------------------------------------------

function spawnAtPointer() {
  const { x, y } = input;
  if (tool === 'ball') makeBall(world, x, y);
  else if (tool === 'crate') makeCrate(world, x, y, 64);
  else if (tool === 'wheel') makeWheel(world, x, y, 34);
  else if (tool === 'wrecker') makeWrecker(world, x, y, { drop: 240 });
  else if (tool === 'bomb') {
    // Tapping a live bomb sets it off at once; otherwise plant a new one.
    const near = nearestParticle(world, x, y, 40);
    const live = near ? world.bombs.find((b) => b.particle === near) : null;
    if (live) explodeBomb(world, live);
    else makeBomb(world, x, y);
  }
}

function eraseAtPointer() {
  const body = bodyAt(world, input.x, input.y);
  if (body) removeBody(world, body);
}

// -- goals ------------------------------------------------------------------

// A gold target counts as knocked down the first time it reaches the floor.
function countTargets() {
  let knocked = 0;
  let total = 0;
  for (const body of world.bodies) {
    if (!body.meta.target) continue;
    total++;
    const p = body.parts[0];
    if (!body.meta.scored && p.y + p.r >= FIELD.height - 2) {
      body.meta.scored = true;
      statusEl.textContent = 'A gold target hit the floor! Nice demolition.';
    }
    if (body.meta.scored) knocked++;
  }
  return { knocked, total };
}

// -- frame ------------------------------------------------------------------

function handlePointer() {
  if (input.pressed) {
    if (tool === 'grab') {
      const p = nearestParticle(world, input.x, input.y, 70);
      if (p) world.grab = { particle: p, x: input.x, y: input.y };
    } else if (tool === 'erase') {
      eraseAtPointer();
    } else if (tool === 'plank' || tool === 'rope') {
      // These two wait for the release: the drag sets the span.
    } else {
      spawnAtPointer();
    }
  }
  if (input.down) {
    if (world.grab) {
      world.grab.x = input.x;
      world.grab.y = input.y;
    } else if (tool === 'erase') {
      eraseAtPointer();
    } else if (tool === 'sand') {
      // Eight grains per move event: five left a broken, puffy stream when
      // the pointer moved fast, and a heap needs volume to read as a heap.
      makeSand(world, input.x, input.y, 8);
    } else if (tool === 'water') {
      makeWater(world, input.x, input.y, 4);
    }
  }
  if (input.released) {
    if (world.grab) world.grab = null;
    if (tool === 'plank' && (Math.abs(input.dragX) > 20 || Math.abs(input.dragY) > 20)) {
      const len = Math.min(280, Math.max(50, Math.hypot(input.dragX, input.dragY)));
      const angle = Math.atan2(input.dragY, input.dragX);
      makePlank(world, (input.downX + input.x) / 2, (input.downY + input.y) / 2, len, angle);
    } else if (tool === 'plank') {
      makePlank(world, input.x, input.y, 120, 0);
    }
    if (tool === 'rope' && (Math.abs(input.dragX) > 20 || Math.abs(input.dragY) > 20)) {
      makeRope(world, input.downX, input.downY, input.x, input.y, {
        pinStart: true,
        pinEnd: true,
      });
    }
  }
}

function handleKeys() {
  for (const key of input.pressedKeys) {
    const toolMatch = TOOLS.find((t) => t.key === key);
    if (toolMatch) {
      setTool(toolMatch.id);
      continue;
    }
    const presetMatch = PRESETS.find((p) => p.key === key);
    if (presetMatch) {
      runPreset(presetMatch.id);
      continue;
    }
    if (key === ' ') togglePause();
    else if (key === 'c') clearYard();
    else if (key === 'g') flipGravity();
    else if (key === 'r') clearYard();
  }
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  applyView();
  drawWorld(ctx, world, input, tool);
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  fps = fps * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
  handleKeys();
  handlePointer();
  stepWorld(world, STEP);
  render();
  const { knocked, total } = countTargets();
  targetsEl.textContent = `★ ${knocked}/${total}`;
  partsEl.textContent = `${world.particles.length} parts`;
  fpsEl.textContent = `${Math.round(fps)} fps`;
  input.endFrame();
  requestAnimationFrame(frame);
}

setTool('grab');
if (shotName) {
  // One staged frame, then stop: the screenshot is the scene, not the loop.
  render();
  const { knocked, total } = countTargets();
  targetsEl.textContent = `★ ${knocked}/${total}`;
  partsEl.textContent = `${world.particles.length} parts`;
  fpsEl.textContent = '— fps';
} else {
  requestAnimationFrame(frame);
}
