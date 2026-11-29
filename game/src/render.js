// Canvas drawing for Tumble Yard. One function draws the whole yard from
// the world state: sky, ground, then every body by kind. Bodies are drawn
// from their particles, so a crate that has tipped over draws tipped over —
// nothing here caches a pose.
//
// The canvas is fitted to the window with letterboxing (the same transform
// input.js inverts), so the yard always reads the same at any window size.

import { BOMB, FIELD } from './config.js';

function sky(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  g.addColorStop(0, '#8ec9ee');
  g.addColorStop(0.55, '#cfe8f7');
  g.addColorStop(1, '#f7e8c8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Sun.
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(1120, 90, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 243, 196, 0.35)';
  ctx.beginPath();
  ctx.arc(1120, 90, 62, 0, Math.PI * 2);
  ctx.fill();
  // Soft clouds, fixed in the sky.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (const [x, y, w] of [[180, 110, 130], [520, 70, 160], [900, 150, 110]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, w / 2, 20, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 30, y - 12, w / 3, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant hills.
  ctx.fillStyle = '#a8c69f';
  ctx.beginPath();
  ctx.moveTo(0, FIELD.height);
  ctx.quadraticCurveTo(320, 520, 640, FIELD.height);
  ctx.quadraticCurveTo(960, 560, 1280, FIELD.height);
  ctx.closePath();
  ctx.fill();
}

function ground(ctx) {
  ctx.fillStyle = '#7a5a38';
  ctx.fillRect(0, FIELD.height - 26, FIELD.width, 26);
  ctx.fillStyle = '#8f6f45';
  ctx.fillRect(0, FIELD.height - 26, FIELD.width, 6);
  ctx.fillStyle = '#69a84f';
  ctx.fillRect(0, FIELD.height - 32, FIELD.width, 8);
  // Grass tufts.
  ctx.strokeStyle = '#4e7d3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 20; x < FIELD.width; x += 46) {
    ctx.moveTo(x, FIELD.height - 32);
    ctx.lineTo(x + 4, FIELD.height - 40);
    ctx.moveTo(x + 8, FIELD.height - 32);
    ctx.lineTo(x + 10, FIELD.height - 39);
  }
  ctx.stroke();
}

function poly(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
}

function drawCrate(ctx, body) {
  const [a, b, c, d] = body.parts;
  poly(ctx, [a, b, c, d]);
  ctx.fillStyle = body.color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#8a5a28';
  ctx.stroke();
  // Plank seams and a diagonal grain line, so a crate reads as wood.
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(138, 90, 40, 0.55)';
  ctx.beginPath();
  ctx.moveTo((a.x + d.x) / 2, (a.y + d.y) / 2);
  ctx.lineTo((b.x + c.x) / 2, (b.y + c.y) / 2);
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(c.x, c.y);
  ctx.stroke();
  // Corner bolts.
  ctx.fillStyle = '#5d3c17';
  for (const p of body.parts) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlank(ctx, body) {
  const [a, b] = body.parts;
  ctx.lineCap = 'round';
  ctx.lineWidth = 11;
  ctx.strokeStyle = body.color;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(90, 55, 20, 0.6)';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function drawWheel(ctx, body) {
  const [hub, ...rim] = body.parts;
  // The tyre's outer edge is the rim particles plus their radius.
  const radius = (body.meta.radius ?? 34) + 5;
  ctx.fillStyle = '#33373f';
  ctx.beginPath();
  ctx.arc(hub.x, hub.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#22252c';
  ctx.stroke();
  ctx.strokeStyle = '#c8ccd4';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const p of rim) {
    ctx.moveTo(hub.x, hub.y);
    ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.fillStyle = '#e8ecf2';
  ctx.beginPath();
  ctx.arc(hub.x, hub.y, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawBall(ctx, p) {
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.stroke();
  // Gloss dot, upper left: the ball reads round instead of flat.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(p.x - p.r * 0.35, p.y - p.r * 0.4, p.r * 0.28, 0, Math.PI * 2);
  ctx.fill();
}

function drawStar(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#b8860b';
  ctx.stroke();
}

function drawRope(ctx, body) {
  ctx.strokeStyle = body.color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(body.parts[0].x, body.parts[0].y);
  for (const p of body.parts) ctx.lineTo(p.x, p.y);
  ctx.stroke();
}

function drawBody(ctx, body, world) {
  switch (body.kind) {
    case 'crate':
    case 'domino':
      drawCrate(ctx, body);
      break;
    case 'plank':
      drawPlank(ctx, body);
      break;
    case 'wheel':
      drawWheel(ctx, body);
      break;
    case 'rope':
      drawRope(ctx, body);
      break;
    case 'wrecker': {
      // Chain as a rope, then the heavy ball with a hazard ring.
      drawRope(ctx, body);
      const ball = body.parts[body.parts.length - 1];
      drawBall(ctx, ball);
      ctx.strokeStyle = '#ffd94d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r + 4, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'bomb': {
      const p = body.parts[0];
      drawBall(ctx, p);
      // Fuse: a short line with a spark that grows as the fuse runs out.
      const bomb = world.bombs.find((b) => b.particle === p);
      const frac = bomb ? bomb.fuse / BOMB.fuseSeconds : 1;
      ctx.strokeStyle = '#8a6d3b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - p.r);
      ctx.lineTo(p.x + 6, p.y - p.r - 10);
      ctx.stroke();
      ctx.fillStyle = frac < 0.4 ? '#ff5d5d' : '#ffd94d';
      ctx.beginPath();
      ctx.arc(p.x + 6, p.y - p.r - 10, frac < 0.4 ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'target': {
      const p = body.parts[0];
      ctx.fillStyle = 'rgba(255, 217, 77, 0.25)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 8, 0, Math.PI * 2);
      ctx.fill();
      drawStar(ctx, p.x, p.y, p.r, '#ffd94d');
      break;
    }
    case 'ball':
    case 'heavy-ball':
      drawBall(ctx, body.parts[0]);
      break;
    case 'sand':
    case 'water': {
      // Grains are drawn as one path per body: hundreds of arcs, one fill.
      ctx.fillStyle = body.color;
      if (body.kind === 'water') ctx.globalAlpha = 0.8;
      ctx.beginPath();
      for (const p of body.parts) {
        if (p.dead) continue;
        ctx.moveTo(p.x + p.r, p.y);
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    default:
      break;
  }
}

// The grab spring and the rope-tool preview, drawn over the world.
function drawInteraction(ctx, world, input, tool) {
  if (world.grab && !world.grab.particle.dead) {
    const p = world.grab.particle;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(input.x, input.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (tool === 'rope' && input.down) {
    ctx.strokeStyle = 'rgba(232, 220, 192, 0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(input.downX, input.downY);
    ctx.lineTo(input.x, input.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function drawWorld(ctx, world, input, tool) {
  sky(ctx);
  ground(ctx);
  for (const body of world.bodies) drawBody(ctx, body, world);
  // Loose particles that belong to no body (sparks) are drawn as dots.
  for (const p of world.particles) {
    if (p.dead || p.bodyId !== 0) continue;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  drawInteraction(ctx, world, input, tool);
}
