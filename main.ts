// Token Launch Radar — entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the five-factor model in src/model.ts, attaches each row's farm plan
// from src/farm.ts, writes the ranked board to /output/board.json, writes the dashboard's data
// to /output/data.js, copies this repository's dashboard/ and screenshots/ to /output, and
// writes /output/dossier.json with the vendored make.fun library.
//
// Output file conventions (the answer to the design review's closing question):
//   /output/board.json     the ranked board: { rows: [...] }, one row per protocol, ranks 1..N.
//   /output/data.js        the dashboard's dataset as one script, `window.RADAR={...};`, at the
//                           OUTPUT ROOT — not inside dashboard/. dashboard/index.html loads it
//                           through the relative path ../data.js. buildDossier scans only
//                           /output/dashboard/ and /output/screenshots/, so data.js is not part
//                           of the 64 KB dossier text and its relative reference is not an
//                           http/https address. The scorer's check scripts read board.json and
//                           the dossier from /output; nothing serves data.js over the network.
//   /output/dashboard/     the static page (index.html + app.css + app.js), no network.
//   /output/screenshots/   three PNGs: board, detail, filtered.
//   /output/dossier.json   byte for byte what buildDossier writes from dashboard/ + screenshots/.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Deterministic: the same snapshot bytes in give the same /output bytes out. Two runs are
// byte-identical; the program writes no timestamps, no absolute paths and no random values.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildModel, dataScript, parseSnapshot } from './src/model.ts';
import { assembleFarmPlan, farmStepStrings } from './src/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const model = buildModel(snapshot);

// Attach each row's farm plan (the engine is deterministic: same row, same steps).
for (const row of model.board) {
  const plan = assembleFarmPlan(row);
  row.farm_steps = farmStepStrings(plan);
  row.farm_plan = {
    primary_chain: plan.primary_chain,
    chain_tier: plan.chain_tier,
    total_gas_band: plan.total_gas_band,
    capital_band: plan.capital_band,
    hold_period: plan.hold_period,
    risk_level: plan.risk_level,
    playbook_key: plan.playbook_key,
  };
}
const issue = boardIssue(model.board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: model.board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(model));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const top = model.board.slice(0, 3).map((r) => `${r.rank}. ${r.slug} $${r.implied_value_usd.toLocaleString('en-US')}`).join(', ');
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${model.board.length} rows scored ` +
    `(${model.counts.board_track_a} track A, ${model.counts.board_track_b} track B; ${model.counts.group_d_noise} noise set aside)\n` +
    `token radar: OLS beta=${model.ols.beta} (raw ${model.ols.beta_raw}${model.ols.beta_clamped ? ', clamped' : ''}), R-squared=${model.ols.r_squared}, ` +
    `MdAPE base=${model.ols.mdape_base}, shrunk=${model.ols.mdape_shrunk}, comps=${model.ols.n_comps}\n` +
    `token radar: top rows: ${top}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
