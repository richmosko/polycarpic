#!/usr/bin/env node
// POLY-143 §2, the leg guard: an e2e leg whose e2e step ran past 80% of its cap fails, so a leg two minutes from the hard kill is
// seen before it is one slow runner away from a timeout that prints nothing. A deliberate exception to "a budget only warns": the cap kills.
// Env: E2E_STEP_START and E2E_STEP_END (epoch seconds, written to $GITHUB_ENV around the e2e command), BUDGETS_FILE (default
// infra/ci/budgets.json; key `e2eLeg: {cap, warn, fail}`, cap in seconds, warn and fail as shares of it).
//   elapsed > fail*cap -> exit 1;  elapsed > warn*cap -> exit 0 with a ::warning:: line;  otherwise exit 0, no output.
// E2E_STEP_SKIPPED=1 with no E2E_STEP_END is the one exception: the step skipped itself. Any other value of the marker excuses nothing.
// A missing, empty or non-numeric START or END, END < START, or a missing or invalid e2eLeg entry exits 1: it never reads as "fine".
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const die = (m) => { console.error(`leg-budget: ${m}`); process.exit(1); };
const epoch = (name) => {
  const v = process.env[name];
  if (v === undefined || !/^\d+$/.test(v.trim())) die(`${name} is ${JSON.stringify(v)}, not an epoch second (the clock line around the e2e command is missing)`);
  return Number(v.trim());
};

// The step writes E2E_STEP_SKIPPED=1 (and no end) on its early exit when no e2e test is affected: that exact marker, with no end clock, passes.
if (process.env.E2E_STEP_SKIPPED === '1' && process.env.E2E_STEP_END === undefined) process.exit(0);
const start = epoch('E2E_STEP_START');
const end = epoch('E2E_STEP_END');
if (end < start) die(`E2E_STEP_END (${end}) is before E2E_STEP_START (${start})`);

const file = process.env.BUDGETS_FILE || join(dirname(fileURLToPath(import.meta.url)), 'budgets.json');
let b;
try { b = JSON.parse(readFileSync(file, 'utf8')).e2eLeg; } catch (e) { die(`cannot read ${file}: ${e.message}`); }
const num = (x) => typeof x === 'number' && Number.isFinite(x);
if (!b || !num(b.cap) || b.cap <= 0 || !num(b.warn) || !num(b.fail) || b.warn < 0 || b.fail > 1 || b.warn > b.fail) {
  die(`${file} has no valid e2eLeg {cap > 0, warn, fail} with 0 <= warn <= fail <= 1`);
}

const elapsed = end - start;
const failAt = b.fail * b.cap;
const warnAt = b.warn * b.cap;
if (elapsed > failAt) die(`the e2e step took ${elapsed} s, over the leg budget of ${failAt} s (${b.fail * 100}% of the ${b.cap} s cap): add a shard or move tests before it is a timeout`);
if (elapsed > warnAt) console.log(`::warning::the e2e step took ${elapsed} s, over ${warnAt} s (${b.warn * 100}% of the ${b.cap} s cap); the leg fails above ${failAt} s`);
