// POLY-220 Addendum 2 §1: the map lives in @poly/ledger. The two feed definers have one caller each, and @poly/import does not reach @poly/ledger.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const layers = JSON.parse(readFileSync(join(root, 'layers.json'), 'utf8'));
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('POLY-220: the map is Books work (Addendum 2)', () => {
  it('reservedLiterals pins map_provider_account and move_feed_start to packages/ledger/src/feeds.ts alone  [red if: a second file may name a definer]', () => {
    expect(layers.reservedLiterals.map_provider_account).toEqual(['packages/ledger/src/feeds.ts']);
    expect(layers.reservedLiterals.move_feed_start).toEqual(['packages/ledger/src/feeds.ts']);
  });
  it("@poly/import's allow list is [db, secrets, parse] (POLY-196 added parse): no import -> ledger policy  [red if: the map was left in @poly/import and a dependency added]", () => {
    expect([...layers.packages.import.allow].sort()).toEqual(['db', 'parse', 'secrets']);
    const pkg = JSON.parse(read('packages/import/package.json'));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain('@poly/ledger');
  });
  it('mapAccount and its two errors are gone from @poly/import (source and index)  [red if: the old map survives beside the new one]', () => {
    for (const f of ['packages/import/src/index.ts', 'packages/import/src/link.ts']) {
      const src = read(f);
      expect(src, f).not.toMatch(/\bmapAccount\b/);
      expect(src, f).not.toMatch(/ProviderAccountNotFound|MappingTargetNotFound/);
    }
  });
  it("the route calls @poly/ledger's mapProviderAccount and never updates provider_account itself", () => {
    const src = read('apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts');
    expect(src).toContain('mapProviderAccount');
    expect(src).not.toMatch(/\bmapAccount\b/);
    expect(src).not.toMatch(/UPDATE\s+public\.provider_account/i);
  });
  it('packages/ledger/src/feeds.ts is the one file that names the two definers; only it', () => {
    const feeds = read('packages/ledger/src/feeds.ts');
    expect(feeds).toContain('map_provider_account');
    expect(feeds).toContain('move_feed_start');
    expect(read('packages/ledger/src/index.ts')).toMatch(/mapProviderAccount/);
    expect(read('packages/ledger/src/index.ts')).toMatch(/moveFeedStart/);
  });
});
