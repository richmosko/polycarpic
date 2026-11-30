// POLY-172: experiment code is never committed (process/WORKFLOW.md). Refuses any tracked path under a top-level
// experiment directory. It reads the git index, not the disk, so a local untracked copy passes.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REFUSED = ['spikes/', 'prototype/'];

export const experimentPaths = (paths) => paths.filter((p) => REFUSED.some((dir) => p.startsWith(dir)));

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // A failing git throws and exits non-zero: it never reads as "no offenders".
  const listing = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const offenders = experimentPaths(listing.split('\0'));
  if (offenders.length) {
    // JSON quoting: a file name holding a newline cannot start a log line of its own (a workflow command).
    for (const p of offenders) console.error(`tracked experiment file: ${JSON.stringify(p)}`);
    console.error('Experiment code is never committed: see "Experiment code is never committed" in process/WORKFLOW.md.');
    process.exit(1);
  }
}
