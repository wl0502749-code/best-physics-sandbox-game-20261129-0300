// Tumble Yard's hand-in program (Node 22, standard library only).
//
// What it does: copy this repository's game/ and screenshots/ into the
// output directory (/output in the grader, or MAKEFUN_OUTPUT_DIR anywhere
// else) and write /output/dossier.json with buildDossier from the kit's
// vendored library — the summary the judge reads. Run it locally first:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// If the entry breaks a cap the scorer would refuse (too many files, a
// screenshot too big, a missing index.html), it says so on stderr, lists
// every problem it found, and exits 1 without writing a dossier.

import { closeSync, copyFileSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// The scorer's caps, from the competition's rules: the dossier text budget,
// at most 4 screenshots of 256 KiB, at most 993 entries / 48 MiB under
// game/, and no path under game/ over 1000 bytes.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// -- copying ---------------------------------------------------------------

// Copy a tree of plain files and directories, refusing anything else: the
// scorer only accepts plain files, so a symlink or special file fails
// loudly here instead of silently in the grader.
function copyTree(from: string, to: string, label: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      copyTree(src, dst, label);
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
    } else {
      throw new Error(`${label}/${entry.name} is not a plain file or directory`);
    }
  }
}

// -- pre-flight checks ------------------------------------------------------
// buildDossier stops at the first problem it meets; these checks walk the
// same trees first and collect every problem, so one run names them all.

type Problem = string;

function checkGameTree(dir: string): Problem[] {
  const problems: Problem[] = [];
  const root = join(dir, 'game');
  let entries = 0;
  let bytes = 0;
  let indexBytes = -1;
  const walk = (path: string, rel: string): void => {
    let items;
    try {
      items = readdirSync(path, { withFileTypes: true });
    } catch {
      problems.push(`game/${rel} cannot be read`);
      return;
    }
    for (const entry of items) {
      const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
      entries++;
      if (Buffer.byteLength(childRel) > (CAPS.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
        problems.push(`game/${childRel} is a path of ${Buffer.byteLength(childRel)} bytes (max ${CAPS.game_path_max_bytes})`);
      }
      const child = join(path, entry.name);
      if (entry.isDirectory()) {
        walk(child, childRel);
      } else if (entry.isFile()) {
        const size = lstatSync(child).size;
        bytes += size;
        if (childRel === 'index.html') indexBytes = size;
      } else {
        problems.push(`game/${childRel} is a link or special file, not a plain file`);
      }
    }
  };
  try {
    if (!lstatSync(root).isDirectory()) throw new Error('not a directory');
  } catch {
    problems.push('game/ is missing or not a directory');
    return problems;
  }
  walk(root, '');
  if (entries > (CAPS.game_max_files ?? Infinity)) {
    problems.push(`game/ holds ${entries} files and directories (max ${CAPS.game_max_files})`);
  }
  if (bytes > (CAPS.game_max_bytes ?? Infinity)) {
    problems.push(`game/ comes to ${bytes} bytes (max ${CAPS.game_max_bytes})`);
  }
  if (indexBytes === -1) problems.push('game/index.html is missing');
  else if (indexBytes > INDEX_HTML_MAX_BYTES) {
    problems.push(`game/index.html is ${indexBytes} bytes (max ${INDEX_HTML_MAX_BYTES})`);
  }
  return problems;
}

function checkShots(dir: string): Problem[] {
  const problems: Problem[] = [];
  const shots = join(dir, 'screenshots');
  let names: string[] = [];
  try {
    if (!lstatSync(shots).isDirectory()) throw new Error('not a directory');
    names = readdirSync(shots, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
  } catch {
    problems.push('screenshots/ is missing or not a directory');
    return problems;
  }
  const maxShots = Math.min(CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxBytes = Math.min(CAPS.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (names.length === 0) problems.push('screenshots/ holds no image');
  if (names.length > maxShots) {
    problems.push(`screenshots/ holds ${names.length} images (max ${maxShots})`);
  }
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const name of names) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      problems.push(`screenshots/${name}: names are letters, digits and . _ -, 1 to 128 characters`);
      continue;
    }
    const path = join(shots, name);
    const size = lstatSync(path).size;
    if (size > maxBytes) {
      problems.push(`screenshots/${name} is ${size} bytes (max ${maxBytes})`);
    }
    const head = Buffer.alloc(8);
    try {
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
    } catch {
      // A file that vanished mid-check: buildDossier reports it below.
    }
    const isPng = head.equals(pngMagic);
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) {
      problems.push(`screenshots/${name} is neither a PNG nor a JPEG`);
    }
  }
  return problems;
}

// -- hand-in ----------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
copyTree(join(repoRoot, 'game'), join(outDir, 'game'), 'game');
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
copyTree(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), 'screenshots');

const problems = [...checkGameTree(outDir), ...checkShots(outDir)];
if (problems.length > 0) {
  console.error(`main.ts: no dossier.json written (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exitCode = 1;
} else {
  try {
    writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, CAPS));
    console.log(`main.ts: wrote ${join(outDir, 'dossier.json')}`);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  }
}
