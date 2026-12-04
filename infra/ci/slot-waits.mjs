#!/usr/bin/env node
// POLY-143 S2, the slot-wait leg check: `node infra/ci/slot-waits.mjs <slot-waits.jsonl> <expected-waits.json> [<slot-calls.jsonl>]`.
// Each jsonl line is {title, address, path, waitedMs}: a test waited on a sign-in limiter slot. The list is
//   { "byTitle": { "<full title>": "<reason>" },
//     "byPrefix": [ { "pathPrefix": "B/", "address": "shared", "specs": ["x.spec.ts"], "reason": "<reason>" } ] }
// A line passes only with a non-empty string title AND (the title is an own key of byTitle, OR its address is exactly `shared`, its path starts with a
// byPrefix entry's pathPrefix, and its title starts with "<spec> › " for a spec of that entry). Anything else fails, naming the line.
// A byPrefix entry is valid only with address exactly `shared`, a pathPrefix that is non-empty and ends in `/`, a non-empty specs list of non-empty
// strings, and a non-empty reason; one invalid entry refuses the whole list even when there are no waits. A missing or empty jsonl is zero waits.
// The third argument, slot-calls.jsonl ({path, at} per slot() call), is the record's control (see below). An unreadable list, a list that is not a JSON object, or a jsonl line that is not JSON fails closed.
import { existsSync, readFileSync } from 'node:fs';

const [jsonl, listFile, callsFile] = process.argv.slice(2);
const die = (m) => { console.error(`slot-waits: ${m}`); process.exit(1); };
if (!jsonl || !listFile) die('usage: slot-waits.mjs <slot-waits.jsonl> <expected-waits.json> [<slot-calls.jsonl>]');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const nonEmpty = (x) => typeof x === 'string' && x.trim() !== '';

let list;
try { list = JSON.parse(readFileSync(listFile, 'utf8')); } catch (e) { die(`cannot read the list ${listFile}: ${e.message}`); }
if (!isObj(list)) die(`${listFile} is not a JSON object with byTitle and byPrefix`);
const byTitle = list.byTitle ?? {};
if (!isObj(byTitle)) die(`${listFile}: byTitle is not an object of title -> reason`);
const byPrefix = list.byPrefix ?? [];
if (!Array.isArray(byPrefix)) die(`${listFile}: byPrefix is not an array`);
byPrefix.forEach((e, i) => {
  const why = !isObj(e) ? 'is not an object'
    : e.address !== 'shared' ? 'must have address exactly "shared"'
    : !nonEmpty(e.pathPrefix) || !e.pathPrefix.endsWith('/') ? 'needs a non-empty pathPrefix ending in "/"'
    : !Array.isArray(e.specs) || e.specs.length === 0 || !e.specs.every((s) => nonEmpty(s) && /\.spec\.ts$/.test(s)) ? 'needs a non-empty specs list of spec file names'
    : !nonEmpty(e.reason) ? 'needs a non-empty reason'
    : '';
  if (why) die(`${listFile}: byPrefix[${i}] ${why}`);
});
for (const [k, v] of Object.entries(byTitle)) {
  if (!k.trim()) die(`${listFile}: byTitle has a blank key`);
  if (!nonEmpty(v)) die(`${listFile}: byTitle["${k}"] needs a non-empty string reason`);
}
const titles = new Set(Object.keys(byTitle)); // own keys only: 'toString' and '__proto__' are not admitted through the prototype

const allowedByPrefix = (rec) =>
  rec.address === 'shared' && typeof rec.path === 'string'
  && byPrefix.some((e) => rec.path.startsWith(e.pathPrefix) && e.specs.some((s) => rec.title.startsWith(`${s} › `)));

// The record's own control: every slot() call is written to slot-calls.jsonl. Unless the e2e step skipped itself (E2E_STEP_SKIPPED exactly "1"), that file must
// hold at least one JSON line with a non-empty path, and no line of it may be unparsable; only then is a missing waits file zero waits.
if (process.env.E2E_STEP_SKIPPED !== '1') {
  const calls = callsFile && existsSync(callsFile) ? readFileSync(callsFile, 'utf8').split('\n') : [];
  let n = 0;
  calls.forEach((raw, i) => {
    if (!raw.trim()) return;
    let rec;
    try { rec = JSON.parse(raw); } catch { die(`${callsFile} line ${i + 1} is not JSON`); }
    if (nonEmpty(rec?.path)) n += 1;
  });
  if (n === 0) die(`no slot calls recorded: the wait record is not being written (${callsFile || "no calls file given"} holds no slot call with a path), so an empty waits file proves nothing`);
}

const lines = existsSync(jsonl) ? readFileSync(jsonl, 'utf8').split('\n') : [];
const bad = [];
lines.forEach((raw, i) => {
  if (!raw.trim()) return;
  let rec;
  try { rec = JSON.parse(raw); } catch { die(`${jsonl} line ${i + 1} is not JSON`); }
  const t = rec?.title;
  if (!nonEmpty(t)) bad.push(`line ${i + 1}: a sign-in wait with no test title (${JSON.stringify(t)}), path ${rec?.path}`);
  else if (!titles.has(t) && !allowedByPrefix(rec)) bad.push(`line ${i + 1}: "${t}" waited ${rec.waitedMs} ms on ${rec.path} at ${rec.address} and is not in ${listFile}`);
});
if (bad.length) die(`unexpected slot waits:\n${bad.join('\n')}`);
