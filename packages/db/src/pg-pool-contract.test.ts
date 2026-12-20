// POLY-188 L-2 pin (seceng ruling process/cairn/reviews/POLY-188/ruling.md §3 @ ec820ce56; POLY-131 L2-3). No database.
// A real pg.Pool over a stub Client (the production `Client:` seam in pool.ts) shows that release(err) removes and ends the client,
// and the required control shows that release() with no error keeps it: a stub or pool that removes every client (no _queryable,
// an ending pool, maxUses: 1) would pass the err test alone. Red proof: patch `err ||` out of pg-pool's _release condition locally.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pg from 'pg';

// Ruling addendum 2: pg-pool as pg itself required it (pg.Pool is pg's BoundPool, a subclass of that class); a mock is refused by the
// source scan below. createRequire is refused in packages/ by the layer lint (POLY-140).
const PgPool = Object.getPrototypeOf(pg.Pool) as new (...a: unknown[]) => unknown;

class Stub extends EventEmitter {
  static constructed = 0;
  static ends = 0;
  _queryable = false;
  constructor() {
    super();
    Stub.constructed += 1;
  }
  connect(cb: (err?: Error) => void) {
    this._queryable = true;
    process.nextTick(() => cb());
  }
  end(cb?: () => void) {
    Stub.ends += 1;
    this._queryable = false;
    if (cb) process.nextTick(cb);
  }
}

function makePool() {
  Stub.constructed = 0;
  Stub.ends = 0;
  // idleTimeoutMillis 0: no idle timer, so nothing but release() can remove the client. No maxUses.
  const pool = new pg.Pool({ Client: Stub as unknown as typeof pg.Client, idleTimeoutMillis: 0 });
  const removed: unknown[] = [];
  const errors: unknown[] = [];
  pool.on('remove', (c) => removed.push(c));
  pool.on('error', (e) => errors.push(e));
  return { pool, removed, errors };
}
const tick = () => new Promise((r) => setImmediate(r));

describe('pg-pool contract: release(err) drops the client (L-2 pin)', () => {
  it('the pool is the real pg-pool resolved from pg, not a mock or a hoisted copy', () => {
    const { pool } = makePool();
    expect(PgPool.name).toBe('Pool');
    expect(typeof (PgPool.prototype as { _release?: unknown })._release).toBe('function');
    expect(pool).toBeInstanceOf(PgPool);
  });

  it('the file mocks neither pg nor pg-pool (no vi.mock, vi.doMock or vi.hoisted)', () => {
    const src = readFileSync(new URL(import.meta.url), 'utf8');
    expect(src).not.toMatch(new RegExp('vi\\.(mock|doMock|hoisted)' + '\\('));
  });

  it('release(err) drops totalCount at once, ends the client once, emits remove and no error; the next connect is a new client', async () => {
    const { pool, removed, errors } = makePool();
    const first = await pool.connect();
    expect(Stub.constructed).toBe(1);
    expect(pool.totalCount).toBe(1);

    first.release(new Error('rollback failed'));
    expect(pool.totalCount).toBe(0);
    expect(Stub.ends).toBe(1);
    await tick();
    expect(removed).toEqual([first]);
    expect(errors).toEqual([]);
    expect(Stub.ends).toBe(1);

    const second = await pool.connect();
    expect(Stub.constructed).toBe(2);
    expect(second).not.toBe(first);
    second.release();
    await pool.end();
  });

  it('control: release() with no error keeps the client idle and returns it to the next connect', async () => {
    const { pool, removed, errors } = makePool();
    const first = await pool.connect();
    expect(pool.totalCount).toBe(1);

    first.release();
    await tick();
    expect(pool.totalCount).toBe(1);
    expect(pool.idleCount).toBe(1);
    expect(Stub.ends).toBe(0);
    expect(removed).toEqual([]);
    expect(errors).toEqual([]);

    const again = await pool.connect();
    expect(again).toBe(first);
    expect(Stub.constructed).toBe(1);
    again.release();
    await pool.end();
  });
});
