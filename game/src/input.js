// Pointer and keyboard input, kept in one plain object the game loop owns.
//
// The canvas gives client pixels; this module converts them into world
// coordinates using the same fit transform the renderer uses, so a click
// lands where the player sees it. Keyboard shortcuts are matched on the
// lower-cased key, so Shift+letter and Caps Lock behave the same as the
// plain key. There is exactly one input object, created by main.js and
// passed everywhere it is needed — no second copy to drift out of sync.

import { FIELD } from './config.js';

export function createInput(canvas) {
  const input = {
    // World coordinates of the pointer, updated on every move.
    x: FIELD.width / 2,
    y: FIELD.height / 2,
    // True while the primary button is held.
    down: false,
    // World coordinates where the current press started (null when up).
    downX: 0,
    downY: 0,
    // How far the pointer has moved since the press started, in world units.
    dragX: 0,
    dragY: 0,
    // True on the frame the button went down; main.js clears it each tick.
    pressed: false,
    // True on the frame the button went up.
    released: false,
    // Keys currently held, by lower-cased key.
    keys: new Set(),
    // Lower-cased keys pressed since the last tick; main.js clears it.
    pressedKeys: new Set(),
  };

  function toWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / FIELD.width, rect.height / FIELD.height);
    const ox = (rect.width - FIELD.width * scale) / 2;
    const oy = (rect.height - FIELD.height * scale) / 2;
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    };
  }

  canvas.addEventListener('pointerdown', (event) => {
    const p = toWorld(event.clientX, event.clientY);
    input.x = p.x;
    input.y = p.y;
    input.down = true;
    input.downX = p.x;
    input.downY = p.y;
    input.dragX = 0;
    input.dragY = 0;
    input.pressed = true;
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    const p = toWorld(event.clientX, event.clientY);
    input.x = p.x;
    input.y = p.y;
    if (input.down) {
      input.dragX = p.x - input.downX;
      input.dragY = p.y - input.downY;
    }
  });

  function release(event) {
    if (!input.down) return;
    const p = toWorld(event.clientX, event.clientY);
    input.x = p.x;
    input.y = p.y;
    input.down = false;
    input.released = true;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === ' ' || key.startsWith('arrow')) event.preventDefault();
    if (!event.repeat) input.pressedKeys.add(key);
    input.keys.add(key);
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.key.toLowerCase());
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
    input.down = false;
  });

  // Called once per frame by the game loop: edge flags live for one tick.
  input.endFrame = () => {
    input.pressed = false;
    input.released = false;
    input.pressedKeys.clear();
  };

  return input;
}
