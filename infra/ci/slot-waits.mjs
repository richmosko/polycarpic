#!/usr/bin/env node
// POLY-143 S2, the slot-wait leg check: `node infra/ci/slot-waits.mjs <slot-waits.jsonl> <expected-waits.json>`.
// Each jsonl line is {title, address, path, waitedMs}: a test waited on a sign-in limiter slot. The wait is allowed only for a test whose exact title is a
// key of the list ({ "<full title>": "<reason>" }, apps/web/tests/e2e/expected-waits.json). Exit 0 with no output when every line is listed, or the file is
// absent or empty (zero waits). Exit 1, naming each offending line and title, on a title that is missing, null, empty, not a string or not a key;
// and on a list that is unreadable or not a JSON object, or a jsonl line that is not JSON: a broken input never passes.
import { existsSync, readFileSync } from 'node:fs';

const [jsonl, listFile] = process.argv.slice(2);
const die = (m) => { console.error(`slot-waits: ${m}`); process.exit(1); };
if (!jsonl || !listFile) die('usage: slot-waits.mjs <slot-waits.jsonl> <expected-waits.json>');

let list;
try { list = JSON.parse(readFileSync(listFile, 'utf8')); } catch (e) { die(`cannot read the list ${listFile}: ${e.message}`); }
if (list === null || typeof list !== 'object' || Array.isArray(list)) die(`${listFile} is not a JSON object of title -> reason`);
const listed = new Set(Object.keys(list)); // own keys only: 'toString' and '__proto__' are not admitted through the prototype

const lines = existsSync(jsonl) ? readFileSync(jsonl, 'utf8').split('\n') : [];
const bad = [];
lines.forEach((raw, i) => {
  if (!raw.trim()) return;
  let rec;
  try { rec = JSON.parse(raw); } catch { die(`${jsonl} line ${i + 1} is not JSON`); }
  const t = rec?.title;
  if (typeof t !== 'string' || !t.trim()) bad.push(`line ${i + 1}: a sign-in wait with no test title (${JSON.stringify(t)}), path ${rec?.path}`);
  else if (!listed.has(t)) bad.push(`line ${i + 1}: "${t}" waited ${rec.waitedMs} ms on ${rec.path} and is not in ${listFile}`);
});
if (bad.length) die(`unexpected slot waits:\n${bad.join('\n')}`);
