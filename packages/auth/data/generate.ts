// Builds data/common-passwords.txt (POLY-168 ruling R3.1; seceng P1-P5). Run by hand, with network, never at image build time:
//   node packages/auth/data/generate.ts
// It refuses unless the download is the pinned file, then prints the output's count and SHA-256, which are pinned in
// src/common-password.ts and recorded in README.md.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MIN_CODE_POINTS, normalise } from '../src/common-password.ts';

const COMMIT = 'c205c36a445bff37f8e58a9ec829105cd4975c58';
const SOURCE = `https://raw.githubusercontent.com/danielmiessler/SecLists/${COMMIT}/Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt`;
const SOURCE_SHA256 = '424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51';
const MAX_LENGTH = 128;
/** NIST 800-63B-4 3.1.1.2: words of this service (P4). */
const CONTEXT_WORDS = [
  'polycarpic', 'polycarpic!', 'polycarpic1', 'polycarpic1!', 'polycarpic12', 'polycarpic123', 'polycarpic123!', 'polycarpic1234',
  'polycarpic@123', 'polycarpic2025', 'polycarpic2026', 'polycarpic2026!', 'polycarpic2027',
];

const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

const res = await fetch(SOURCE);
if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
const source = Buffer.from(await res.arrayBuffer());
if (sha256(source) !== SOURCE_SHA256) throw new Error(`the download is not the pinned file: sha256 ${sha256(source)}`);

const kept = new Set<string>();
for (const line of [...source.toString('utf8').split('\n'), ...CONTEXT_WORDS]) {
  const entry = normalise(line);
  const length = [...entry].length;
  if (length >= MIN_CODE_POINTS && length <= MAX_LENGTH) kept.add(entry);
}
const output = [...kept].sort().join('\n') + '\n';
const unstable = [...kept].filter((e) => normalise(e) !== e).length;
if (unstable > 0) throw new Error(`${unstable} entries change when normalised twice`);
writeFileSync(fileURLToPath(new URL('./common-passwords.txt', import.meta.url)), output);
console.log(`count ${kept.size}`);
console.log(`sha256 ${sha256(output)}`);
console.log(`bytes ${Buffer.byteLength(output)}`);
