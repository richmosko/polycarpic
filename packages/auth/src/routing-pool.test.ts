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
    'select case when true then 1 else 2 end', "insert into t (v) values ('commit')", 'select "end" from t', 'select 1 /* a; b */',
    // no `;` before the end, so nothing can follow another statement: a comment directly before END is not a hidden command
    'select case when true then 1 /* c */ end', 'select 1 -- c\n end_at from t',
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

// POLY-294: inside a transaction of ours no SET and no RESET reaches Postgres, whatever it sets: the role, the transaction's own mode, a
// value that outlives the transaction, or a transaction-local one. BetterAuth sends none. Pure: the request client is a mock. The texts are joined from words because
// the lint that refuses a session-level SET reads every source, tests included; these tests are the proof that the pool refuses them.
describe('a SET or RESET is refused, whatever it sets (POLY-294)', () => {
  const inRequest = () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    m.current.mockReturnValue({ kind: 'withSession', client: { query } });
    return { query, pool: createRoutingPool() };
  };
  const j = (...w: string[]) => w.join(' ');
  const S = 'SET';
  const L = j(S, 'LOCAL');

  const refusedNow = async (sql: string) => {
    const { query, pool } = inRequest();
    await expect(pool.query(sql)).rejects.toBeInstanceOf(UnsupportedTransactionControl);
    expect(query).not.toHaveBeenCalled();
  };

  // Each list below is one family of what a SET can do. Mutant for all of them: SET dropped from the refused first words.
  it.each([j(S, 'ROLE', 'poly_app'), j(S, 'SESSION', 'ROLE', 'poly_app'), j(L, 'ROLE', 'poly_app'), j(L, 'role', '=', "'poly_app'"), j(L, 'role', 'TO', 'poly_app'), j('set', 'local', 'Role', 'none')])(
    'a role change is refused: %j  [red if: the role forms are not in the grammar]', refusedNow);

  // Mutant: the session-authorization arm dropped, in its two-word or its one-word spelling.
  it.each([j(S, 'SESSION', 'AUTHORIZATION', 'poly_app'), j(L, 'SESSION', 'AUTHORIZATION', 'poly_app'), j(L, 'session_authorization', '=', "'poly_app'"), j(L, 'SESSION', 'AUTHORIZATION', 'DEFAULT')])(
    'a session-authorization change is refused: %j  [red if: the session-authorization forms are not in the grammar]', refusedNow);

  // Mutant: the transaction-setting arm dropped.
  it.each([j(L, 'transaction_read_only', '=', 'on'), j(L, 'transaction_isolation', 'TO', "'serializable'"), j(L, 'transaction_deferrable', '=', 'on'), j(L, 'default_transaction_read_only', '=', 'on'), j(L, 'DEFAULT_TRANSACTION_ISOLATION', '=', "'serializable'"),
    // the command forms after LOCAL, and a name spelled as a Unicode-escaped identifier
    j(L, 'TRANSACTION', 'READ', 'ONLY'), j(L, 'TRANSACTION', 'ISOLATION', 'LEVEL', 'SERIALIZABLE'), j(L, 'SESSION', 'CHARACTERISTICS', 'AS', 'TRANSACTION', 'READ', 'ONLY'), j(L, 'U&"transaction_read_only"', '=', 'on'), j(L, 'U&"\\0072ole"', '=', "'poly_app'")])(
    'the setting form of transaction control is refused: %j  [red if: the transaction settings are not in the grammar]', refusedNow);

  // Mutant: a SET without LOCAL let through.
  it.each([j(S, 'search_path', '=', 'pg_temp'), j(S, 'statement_timeout', '=', '5'), j(S, 'SESSION', 'statement_timeout', '=', '5'), j(S, 'TIME', 'ZONE', "'UTC'"), j('set', 'search_path', 'to', 'pg_temp')])(
    'a SET that would outlive the transaction is refused: %j  [red if: a session-level SET passes]', refusedNow);

  // Postgres needs no space between the keyword and a quoted name. Mutant: the check asking for whitespace after the word.
  it.each([`${S}"search_path" = pg_temp`, `${L}"role" = 'poly_app'`, `${S}"statement_timeout"=5`, 'RESET"search_path"', `select 1;${S}"search_path" = pg_temp`, `${S}/**/"search_path" = pg_temp`])(
    'written directly against a quoted name it is refused: %j  [red if: the check needs a space after the word]', refusedNow);

  // Mutant: RESET let through.
  it.each([j('RESET', 'ROLE'), j('RESET', 'SESSION', 'AUTHORIZATION'), j('RESET', 'ALL'), j('reset', 'statement_timeout')])(
    'a RESET is refused: %j  [red if: RESET is not in the grammar]', refusedNow);

  // Mutant: the name read with its quotes on, so a quoted name is not recognised.
  it.each([j(L, '"role"', '=', "'poly_app'"), j(L, '"ROLE"', 'TO', 'poly_app'), j(L, '"session_authorization"', '=', "'poly_app'"), j(L, '"transaction_read_only"', '=', 'on')])(
    'a quoted setting name is read as the name it is: %j  [red if: quotes hide the name]', refusedNow);

  // Mutant: the check run on the raw text, so a comment before or inside the command hides it.
  it.each([`/* x */ ${j(S, 'ROLE', 'poly_app')}`, `-- x\n${j(L, 'ROLE', 'poly_app')}`, j(S, '/* x */', 'ROLE', 'poly_app'), j(L, '/* x */', 'ROLE', 'poly_app'), `${L} -- x\n role = 'poly_app'`, j(S, '/**/', 'search_path', '=', 'pg_temp'), `/* x */ ${j('RESET', 'ROLE')}`, j(L, '/* a /* b */ c */', 'transaction_read_only', '=', 'on')])(
    'behind a comment or split by one it is still refused: %j  [red if: the SET check reads the text with its comments in]', refusedNow);

  // Mutant: RESET missing from the later-statement words.
  it.each([`select 1; ${j('RESET', 'ROLE')}`, `select 1; ${j(S, 'ROLE', 'poly_app')}`, `select 1; /* x */ ${j('RESET', 'ALL')}`])(
    'after another statement it is refused: %j  [red if: RESET is not a later-statement word]', refusedNow);

  // Mutant: only the string form checked.
  it.each([j(S, 'ROLE', 'poly_app'), j(L, 'transaction_read_only', '=', 'on'), j('RESET', 'ROLE'), j(S, 'search_path', '=', 'pg_temp'), `/* x */ ${j(L, 'ROLE', 'poly_app')}`])(
    'a query-config object with the text %j is refused  [red if: the object form skips the SET check]', async (text) => {
      const { query, pool } = inRequest();
      await expect(pool.query({ text, values: [] })).rejects.toBeInstanceOf(UnsupportedTransactionControl);
      expect(query).not.toHaveBeenCalled();
    });

  // Mutant: SET LOCAL let through.
  it.each([j(L, 'statement_timeout', '=', '5'), j(L, 'lock_timeout', 'TO', '100'), j('set', 'local', 'search_path', '=', 'pg_temp'), j(L, 'app.actor', '=', "'x'"), `/* note */ ${j('set', 'local', 'statement_timeout', '=', '5')}`, `-- note\n${j(L, 'statement_timeout', '=', '5')}`])(
    'a transaction-local SET is refused too: %j  [red if: SET LOCAL passes]', refusedNow);

  // Mutant: a check so wide it refuses a statement that only holds the words, or reads past the first word.
  it.each(["update t set role = $1 where k = $2", 'select role, reset_at from t', "insert into t (v) values ('reset role')", 'select transaction_read_only from t', 'select settings from t', 'select 1 from resets',
    'setval_report', 'select 1; select 2 /* c */ reset_at from t', '/* c */ update t set v = 1', 'select 1 -- c\n reset_at from t'])(
    'an ordinary statement goes through unchanged: %j  [red if: the SET check refuses what it need not]', async (sql) => {
      const { query, pool } = inRequest();
      await pool.query(sql, []);
      expect(query.mock.calls).toEqual([[sql, []]]);
    });

  // Mutant: the plain pool held to the grammar too. Outside a transaction of ours the text goes to the plain pool as it is.
  it('outside a transaction of ours the text is not read  [red if: the check runs on the plain pool]', async () => {
    m.current.mockReturnValue(null);
    m.plain.mockResolvedValue({ rows: [] });
    await createRoutingPool().query(j('RESET', 'ROLE'));
    expect(m.plain).toHaveBeenCalledTimes(1);
  });
});

// POLY-294: the refusal says that a text was refused, never what the text was. A refused text can hold a value.
describe('the refusal does not carry the refused text (POLY-294)', () => {
  const MESSAGE = 'routing pool: transaction control is a closed grammar; the text was refused';
  const refusal = async (q: unknown) => {
    m.current.mockReturnValue({ kind: 'withSession', client: { query: vi.fn() } });
    return (await createRoutingPool().query(q).catch((e: unknown) => e)) as Error;
  };
  // Mutant: the start of the text put back into the message.
  it.each(['COMMIT AND CHAIN', "/* marker-7f3a */ COMMIT", "ABORT -- marker-7f3a", "select 'marker-7f3a'; COMMIT"])(
    'a refused string %j gives the fixed message  [red if: the message quotes the text]', async (sql) => {
      const e = await refusal(sql);
      expect(e).toBeInstanceOf(UnsupportedTransactionControl);
      expect(e.message).toBe(MESSAGE);
    });
  it('a refused query-config object gives the fixed message, with or without a text  [red if: the object path quotes the text or names its shape]', async () => {
    expect((await refusal({ text: '/* marker-7f3a */ COMMIT' })).message).toBe(MESSAGE);
    expect((await refusal({ name: 'marker-7f3a' })).message).toBe(MESSAGE);
  });
});
