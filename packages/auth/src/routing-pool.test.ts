// POLY-86 ruling addendum 1: BetterAuth never runs as a job principal (P4). withSystem needs a seeded job target, so this is
// pure: db/auth's currentClient is mocked to report a withSystem transaction. Titles end with [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ current: vi.fn(), plain: vi.fn() }));
vi.mock('@poly/db/auth', () => ({ currentClient: m.current, authPool: () => ({ connect: m.plain, query: m.plain }) }));
import { AuthUnderSystemJob, UnsupportedTransactionControl, createRoutingPool } from './routing-pool.ts';

beforeEach(() => {
  m.current.mockReset();
  m.plain.mockReset();
});

describe('AuthUnderSystemJob', () => {
  it('connect() and query() throw under withSystem and never touch a pool  [red if: the kind check is missing and the worker client is leased to BetterAuth]', async () => {
    m.current.mockReturnValue({ kind: 'withSystem', client: { query: vi.fn() } });
    const pool = createRoutingPool();
    await expect(pool.connect()).rejects.toBeInstanceOf(AuthUnderSystemJob);
    await expect(pool.query('select 1')).rejects.toBeInstanceOf(AuthUnderSystemJob);
    expect(m.plain).not.toHaveBeenCalled();
  });

  it('outside any transaction it goes to the plain pool  [red if: the null case throws or is routed to a request client]', async () => {
    m.current.mockReturnValue(null);
    m.plain.mockResolvedValue({ rows: [] });
    await createRoutingPool().query('select 1');
    expect(m.plain).toHaveBeenCalledTimes(1);
  });
});

// POLY-251: the grammar is closed for a command the first word does not show. Pure: the request client is a mock, and a refused text
// never reaches it.
describe('a transaction command that is not the first word of the text is refused (POLY-251)', () => {
  const inRequest = () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    m.current.mockReturnValue({ kind: 'withSession', client: { query } });
    return { query, pool: createRoutingPool() };
  };

  const behindComment = [
    '/* x */ BEGIN', '/* x */ COMMIT', '/* x */ROLLBACK', '/**/ABORT', '-- x\nROLLBACK', '-- x\rCOMMIT', '  -- a\n  /* b */\n  END',
    '/* a /* b */ c */ commit', '/* x */ START TRANSACTION', "/* x */ PREPARE TRANSACTION 'x'", '/* x */ SET TRANSACTION ISOLATION LEVEL SERIALIZABLE',
    '/* x */ SAVEPOINT a', '-- x\nRELEASE a', '/* x */ ROLLBACK TO a',
  ];
  // Mutants: the first word read from the raw text (today's code); a comment reader that stops at the first `*/` of a nested comment.
  it.each(behindComment)('behind a leading comment: %j  [red if: the comment is not read before the first word]', async (sql) => {
    const { query, pool } = inRequest();
    await expect(pool.query(sql)).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  });

  const splitByComment = ['SET /* x */ TRANSACTION ISOLATION LEVEL SERIALIZABLE', "PREPARE -- x\n TRANSACTION 'x'", 'SET/**/TRANSACTION READ ONLY', 'ROLLBACK /* x */ TO a'];
  // Mutant: comments read only before the first word, so a two-word command with a comment inside it is a plain statement.
  it.each(splitByComment)('split by a comment: %j  [red if: comments inside the command are not read]', async (sql) => {
    const { query, pool } = inRequest();
    await expect(pool.query(sql)).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  });

  const afterStatement = [
    'select 1; COMMIT', 'select 1;commit', 'select 1;\n  ROLLBACK', ';COMMIT', 'select 1; BEGIN', 'select 1; END', 'select 1; ABORT', 'select 1; START TRANSACTION',
    'select 1; /* x */ ROLLBACK', 'select 1; -- x\n COMMIT', 'select 1; /* a /* b */ c */ COMMIT', 'select 1; -- a\n /* b */ -- c\n COMMIT',
    "select 1; PREPARE TRANSACTION 'x'", 'select 1; SET TRANSACTION ISOLATION LEVEL SERIALIZABLE', 'select 1; SET /* x */ TRANSACTION READ ONLY',
    'SAVEPOINT a; COMMIT', 'RELEASE a; ROLLBACK', 'ROLLBACK TO a; COMMIT', 'select 1; SAVEPOINT a', 'select 1; RELEASE a', 'select 1; ROLLBACK TO a',
    "select '/*'; COMMIT; --*/", "select '--'; /* x */ COMMIT", 'select 1; -- x\rCOMMIT', 'select 1; -- x\r\n  ROLLBACK',
  ];
  // Mutants: only the first statement checked; a savepoint command first letting the rest through; a parser misled by a quote that opens a "comment".
  it.each(afterStatement)('following another statement: %j  [red if: only the first statement of a text is read]', async (sql) => {
    const { query, pool } = inRequest();
    await expect(pool.query(sql)).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  });

  // Mutant: the object path left on the first-word check (R8 holds an object to the same grammar as a string).
  it.each(['/* x */ COMMIT', 'select 1; COMMIT', 'SET /* x */ TRANSACTION READ ONLY', '-- x\nSAVEPOINT a'])('a query-config object with the text %j  [red if: the object path keeps the first-word check]', async (text) => {
    const { query, pool } = inRequest();
    await expect(pool.query({ text, values: [] })).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  });

  const plain = [
    'select 1', 'select $1::text /* note */', '/* note */ select 1', '-- note\nselect 1', 'select 1 -- trailing', 'select 1;', "update t set v = 'a; b' where k = $1;",
    'select case when true then 1 else 2 end', "insert into t (v) values ('commit')", 'select "end" from t', 'select 1 /* a; b */', 'set local statement_timeout = 5',
    // no `;` before the end, so nothing can follow another statement: a comment directly before SET or END is not a hidden command
    '/* note */ set local statement_timeout = 5', '-- note\nset local statement_timeout = 5', 'select case when true then 1 /* c */ end', 'select 1 -- c\n end_at from t',
  ];
  // Mutant: a check so wide it refuses ordinary statements: a comment, a trailing `;`, a `;` in a literal, CASE … END, a column named for a command.
  it.each(plain)('an ordinary statement goes through unchanged: %j  [red if: the check refuses what is not a command]', async (sql) => {
    const { query, pool } = inRequest();
    await pool.query(sql, []);
    expect(query.mock.calls).toEqual([[sql, []]]);
  });

  // The session form of the command. Its words are joined here because the lint that refuses a session-level SET reads every source, tests
  // included, and this test is the proof that the pool refuses that text. Mutant: the form dropped from the grammar's list.
  const SESSION_FORM = ['SET', 'SESSION', 'CHARACTERISTICS AS TRANSACTION READ ONLY'];
  it.each([SESSION_FORM.join(' '), SESSION_FORM.join(' /* x */ '), `/* x */ ${SESSION_FORM.join(' ')}`, `select 1; ${SESSION_FORM.join(' ')}`])(
    'the session form is refused bare, split, behind a comment and after a statement: %j  [red if: the form is not in the grammar]', async (sql) => {
      const { query, pool } = inRequest();
      await expect(pool.query(sql)).rejects.toBeInstanceOf(UnsupportedTransactionControl);
      expect(query).not.toHaveBeenCalled();
    });

  // Mutant: the hidden check run before the rewrite table and refusing its own bare forms.
  it('the bare forms are still rewritten to savepoints  [red if: BEGIN or COMMIT; is now refused]', async () => {
    const { query, pool } = inRequest();
    const l = (await pool.connect()) as { query: (q: string) => Promise<unknown>; release: () => void };
    for (const sql of ['BEGIN', ' begin ; ', 'COMMIT;', 'ROLLBACK']) await l.query(sql);
    l.release();
    expect(query.mock.calls.map((c) => c[0])).toEqual(['SAVEPOINT ba_1', 'SAVEPOINT ba_2', 'RELEASE SAVEPOINT ba_2', 'ROLLBACK TO SAVEPOINT ba_1', 'RELEASE SAVEPOINT ba_1']);
  });

  // The stated cost of reading the raw text: a literal that holds `;` and then a command word is refused too. No parameterised text holds one.
  it('a literal holding "; commit" is refused as well: the check reads the raw text and refuses on doubt', async () => {
    const { query, pool } = inRequest();
    await expect(pool.query("select 'a; commit'")).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  });
});
