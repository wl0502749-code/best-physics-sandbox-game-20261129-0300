// Tumble Yard — world constants and material table.
//
// Everything is in world units: the yard is 1280 wide and 720 tall, gravity
// pulls down at 1500 units/s^2, and the simulation advances in fixed 1/60 s
// steps (two substeps per rendered frame). Materials are looked up by name
// everywhere else, so tuning how something feels means editing this file.

export const FIELD = { width: 1280, height: 720 };

// Fixed step and how many constraint-relaxation passes each substep runs.
// More passes make stacks stand straighter; more substeps make fast balls
// tunnel less. Both cost CPU, and these values hold 60 fps with ~1000
// particles on a desktop browser.
export const STEP = 1 / 60;
export const SUBSTEPS = 2;
export const SOLVER_PASSES = 6;

// Gravity in world units per second squared. Negative flips the yard.
export const GRAVITY = 1500;

// How much velocity survives each step in open air (1 = no drag).
export const AIR_DRAG = 0.999;

// Hard caps so a wild click-drag can never freeze the tab.
export const MAX_PARTICLES = 1400;
export const MAX_BODIES = 400;

// Bomb behaviour.
export const BOMB = { fuseSeconds: 1.4, blastRadius: 240, blastPower: 2600 };

// A material describes one particle's look and feel. density is mass per
// particle (a crate corner is heavier than a sand grain); bounce is the
// fraction of normal speed that survives a hit; grip is how much a contact
// can hold (0 = ice, 1 = velcro). roll scales the grip down for round
// things: a single-particle ball has no spin state, so without it floor
// friction would stop a rolling ball dead — the factor fakes rolling
// resistance (small) instead of sliding friction (large). Wheels do not
// need it: their rim particles really do roll.
export const MATERIALS = {
  ball:      { radius: 16, density: 1.0, bounce: 0.55, grip: 0.25, roll: 0.1,  color: '#ff5d5d' },
  heavyBall: { radius: 26, density: 3.2, bounce: 0.25, grip: 0.35, roll: 0.1,  color: '#3a3f4a' },
  crate:     { radius: 7,  density: 1.4, bounce: 0.12, grip: 0.55, roll: 1,    color: '#c98f4e' },
  plank:     { radius: 6,  density: 1.1, bounce: 0.15, grip: 0.5,  roll: 1,    color: '#a9743f' },
  wheel:     { radius: 7,  density: 1.2, bounce: 0.3,  grip: 0.45, roll: 1,    color: '#4a4f5a' },
  rope:      { radius: 4,  density: 0.35, bounce: 0.05, grip: 0.2, color: '#e8dcc0' },
  sand:      { radius: 4,  density: 0.9, bounce: 0.02, grip: 0.85, roll: 1,    color: '#e0b96a' },
  water:     { radius: 5,  density: 0.8, bounce: 0.05, grip: 0.05, roll: 1,    color: '#4aa8ff' },
  bomb:      { radius: 13, density: 1.6, bounce: 0.2,  grip: 0.4,  roll: 0.3,  color: '#22242c' },
  gold:      { radius: 15, density: 1.3, bounce: 0.35, grip: 0.3,  roll: 0.15, color: '#ffd94d' },
  anchor:    { radius: 6,  density: 1.0, bounce: 0.0,  grip: 0.0,  roll: 1,    color: '#8a8f9a' },
};

// Tool ids in toolbar order. The keyboard shortcut is the digit shown on
// the button; shortcuts are matched case-insensitively on event.key.
export const TOOLS = [
  { id: 'grab',    label: 'Grab',    key: '1' },
  { id: 'ball',    label: 'Ball',    key: '2' },
  { id: 'crate',   label: 'Crate',   key: '3' },
  { id: 'plank',   label: 'Plank',   key: '4' },
  { id: 'wheel',   label: 'Wheel',   key: '5' },
  { id: 'rope',    label: 'Rope',    key: '6' },
  { id: 'sand',    label: 'Sand',    key: '7' },
  { id: 'water',   label: 'Water',   key: '8' },
  { id: 'bomb',    label: 'Bomb',    key: '9' },
  { id: 'wrecker', label: 'Wrecker', key: '0' },
  { id: 'erase',   label: 'Erase',   key: 'e' },
];

// One-click scenes. Keys are matched lower-cased, so Shift makes no
// difference to the shortcut.
export const PRESETS = [
  { id: 'tower',   label: 'Tower',   key: 't' },
  { id: 'bridge',  label: 'Bridge',  key: 'b' },
  { id: 'pyramid', label: 'Pyramid', key: 'p' },
  { id: 'domino',  label: 'Domino',  key: 'd' },
];
