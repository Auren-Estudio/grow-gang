/**
 * `npm run sync-runtime`: brings Vandal's animation player into vendor/vandal.
 *
 * The game ships its own copy of the player, so a build never reaches outside
 * this folder and an old game keeps the player it was made with. Run this to
 * take a newer one; `VANDAL=/path/to/auren-animator` says where Vandal is when
 * it is not next to this folder.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const vandal = resolve(process.env.VANDAL ?? join(root, '..', 'auren-animator'));
const from = join(vandal, 'packages', 'runtime', 'src');
const to = join(root, 'vendor', 'vandal');
if (!existsSync(from)) {
  console.error(`Vandal's runtime was not found in ${from}.\nSet VANDAL=/path/to/auren-animator and run this again.`);
  process.exit(1);
}
mkdirSync(to, { recursive: true });
const files = readdirSync(from).filter((name) => name.endsWith('.ts'));
// Checked where it is written, in Vandal, under its own rules; here it is only used.
for (const name of files) writeFileSync(join(to, name), `// @ts-nocheck\n${readFileSync(join(from, name), 'utf8')}`);
let commit = 'unknown';
try {
  commit = execFileSync('git', ['-C', vandal, 'log', '-1', '--format=%h %cs', '--', 'packages/runtime'], { encoding: 'utf8' }).trim();
} catch {}
writeFileSync(join(to, 'VERSION'), `Copied from Vandal (packages/runtime/src) by tools/sync-runtime.mjs.\nLast commit of the runtime there: ${commit}\nDo not edit these files here: change them in Vandal and run "npm run sync-runtime".\n`);
console.log(`${files.length} files copied to vendor/vandal (runtime at ${commit}).`);
