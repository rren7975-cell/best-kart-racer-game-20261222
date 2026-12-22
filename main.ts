// NEON DRIFT GP — entry point for the make.fun grader.
// Copies the playable kart racer and its screenshots into the output
// folder, then asks the vendored make.fun helper to build the dossier
// the judges read. One shot: no prompts, no server, no network.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outDir, { recursive: true });
for (const folder of ['game', 'screenshots']) {
  const from = join(here, folder);
  if (!existsSync(from)) throw new Error(`NEON DRIFT GP is missing its ${folder}/ folder`);
  cpSync(from, join(outDir, folder), { recursive: true });
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log('NEON DRIFT GP staged: game + screenshots + dossier.json');
