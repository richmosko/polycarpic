// POLY-99 suite design (architect, ruling Guards @ 2bf5a6ba): ONE stack, ONE fake-b2 and ONE real set shared by every file. The globalSetup builds the two
// images, brings the stack up, takes a real nightly set, a later (poisoned) nightly set and a premigration set with the real backup.sh, collects the WAL the real
// archive-wal.sh shipped, and writes them read-only into a fixture directory. Files attach (stack.ts `attach`, uploader.ts `attachFake`) and restore any state they
// change in their own afterEach. Only backup.test.ts and roundtrip.test.ts take their own backups.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collect } from './artifacts.ts';
import { chainFault, seedLedger } from './ledger-seed.ts';
import { PROJECT, sh, teardown, up, type Stack } from './stack.ts';
import { type Fake, startFake } from './uploader.ts';

let s: Stack | undefined;
let fake: Fake | undefined;

export default async function setup() {
  process.env.POLY99_PROJECT = PROJECT;
  // POLY-190 C15: the two costs a shard's time depends on, printed so a CI log can tell a slow runner from a slow fixture
  const began = Date.now();
  const secs = (from: number) => Math.round((Date.now() - from) / 1000);
  try {
    s = up({ uploader: true });
    console.log(`global-setup: stack up ${secs(began)} s`);
    fake = startFake(s);
    const fx = join(s.dir, 'fixtures');
    const put = (name: string, files: Record<string, Buffer>) => {
      const d = join(fx, name);
      mkdirSync(d, { recursive: true });
      for (const [n, b] of Object.entries(files)) { writeFileSync(join(d, n), b); chmodSync(join(d, n), 0o444); }
    };
    // A: the nightly set of the original canary, then WAL; B: a later nightly set whose dump carries a poisoned row; P: a premigration set of the original
    const nightly = () => { const r = s!.runBackup(['/usr/local/bin/backup.sh', 'nightly']); if (r.res.code !== 0) throw new Error(`nightly backup failed: ${r.res.err.slice(-300)}`); };
    seedLedger(s); // POLY-107e: the ledger the drill's DR9 checks, posted through the real stamp just before the first backup (its newest entry is inside L5's window)
    nightly();
    s.superSql('SELECT pg_switch_wal()');
    for (let i = 0; i < 60; i++) { if (s.ls('wal').some((n) => /^wal-\d+-\d+-[0-9A-F]{24}\.age$/.test(n))) { sh('sleep', ['3']); break; } sh('sleep', ['2']); }
    put('A', collect(s, 'dump')); put('WAL', collect(s, 'wal')); s.clearSpool();
    // POLY-190 C1 (drill-dr4.test.ts): WALH continues WAL with three segments, each closed by a switch after one heartbeat commit (the walbeat
    // unit's statement). The last commit's time is R; the last segment ends on a switch, so replay ends exactly on a segment boundary.
    let beat = '';
    const beats = Date.now();
    for (let k = 0; k < 3; k++) {
      beat = s.superSql(`SELECT pg_catalog.pg_current_xact_id(); SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`).trim().split('\n').pop()!;
      const before = s.ls('wal').length;
      s.superSql('SELECT pg_switch_wal()');
      for (let i = 0; i < 60; i++) { if (s.ls('wal').length > before) { sh('sleep', ['3']); break; } sh('sleep', ['2']); }
    }
    put('WALH', collect(s, 'wal')); s.clearSpool();
    console.log(`global-setup: heartbeat segments ${secs(beats)} s`);
    const poison = `POISONED-${Math.random().toString(36).slice(2, 10)}`;
    s.superSql(`UPDATE public.canary_t SET v = '${poison}'`);
    nightly();
    put('B', collect(s, 'dump')); s.clearSpool();
    s.superSql(`UPDATE public.canary_t SET v = '${s.canary}'`);
    const pr = s.runBackup(['/usr/local/bin/backup.sh', 'premigration']);
    if (pr.res.code !== 0) throw new Error(`premigration backup failed: ${pr.res.err.slice(-300)}`);
    put('P', collect(s, 'premigration')); s.clearSpool();
    // F: a nightly set taken with journal_entry_90_append_only DISABLED in the source (R15: the one source-side fault; its mode must travel through the dump's
    // post-data and the base backup). The trigger is put back to ENABLE ALWAYS before anything else touches the source.
    // and with a broken hash chain in each of the two live entities (POLY-109, H33): seed-A's entry 2 reworded (hash_mismatch), seed-B's stored head replaced
    // (head_mismatch). DR9 sees neither. Both edits are undone, and every trigger re-armed, before anything else touches the source.
    s.superSql(chainFault(`UPDATE public.journal_entry SET description = 'seed!' WHERE journal_number = 2 AND entity_id = (SELECT id FROM public.entity WHERE name = 'seed-A');
      UPDATE public.entity_journal_counter SET head_hash = sha256('x') WHERE entity_id = (SELECT id FROM public.entity WHERE name = 'seed-B')`));
    s.superSql('ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_90_append_only');
    try {
      nightly();
      s.superSql('SELECT pg_catalog.pg_current_xact_id()'); // POLY-190 C1: a heartbeat commit after the base, so DR4 has a restore point in WALF
      s.superSql('SELECT pg_switch_wal()');
      for (let i = 0; i < 60; i++) { if (s.ls('wal').some((n) => /^wal-\d+-\d+-[0-9A-F]{24}\.age$/.test(n))) { sh('sleep', ['3']); break; } sh('sleep', ['2']); }
      put('F', collect(s, 'dump')); put('WALF', collect(s, 'wal')); s.clearSpool();
    } finally {
      s.superSql('ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_90_append_only');
      s.superSql(chainFault(`UPDATE public.journal_entry SET description = 'seed' WHERE description = 'seed!';
        UPDATE public.entity_journal_counter c SET head_hash = (SELECT entry_hash FROM public.journal_chain k WHERE k.entity_id = c.entity_id AND k.journal_number = c.head_number)
         WHERE c.entity_id = (SELECT id FROM public.entity WHERE name = 'seed-B')`));
    }
    writeFileSync(join(fx, 'poison'), poison);
    writeFileSync(join(fx, 'beat'), beat);
    writeFileSync(join(s.dir, 'stack.json'), JSON.stringify(s.info));
    writeFileSync(join(s.dir, 'fake.json'), JSON.stringify({ name: fake.name, nativeUrl: fake.nativeUrl }));
    console.log(`global-setup: total ${secs(began)} s`);
    process.env.POLY99_INFO = join(s.dir, 'stack.json');
    process.env.POLY99_FAKE = join(s.dir, 'fake.json');
    process.env.POLY99_FIXTURES = fx;
  } catch (e) {
    teardown();
    throw e;
  }
  return () => { if (s) s.compose('unpause', 'postgres'); if (fake) fake.stop(); if (s) s.down(); }; // POLY-64 A2: a killed uploader file cannot leave the stack frozen
}
