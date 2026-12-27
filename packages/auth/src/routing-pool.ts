// The routing pool (ARCH §3.1c, SECURITY A-31; POLY-86 ruling R2, seceng S3-S5). BetterAuth is handed this pg-Pool-shaped
// object. Inside a transaction of ours (withAuthSession, withSignInTx or withContextFreeTx) its statements run on that request's client, with
// BEGIN / COMMIT / ROLLBACK turned into savepoints; outside one, they go to the plain poly_app pool, which carries no identity marker.
import { authPool, currentClient, type AuthClient } from '@poly/db/auth';

export class RoutingPoolContention extends Error {
  constructor() {
    super('RoutingPoolContention: waited over 5 s for the request client');
    this.name = 'RoutingPoolContention';
  }
}
export class AuthUnderSystemJob extends Error {
  constructor() {
    super('AuthUnderSystemJob: BetterAuth never runs as a job principal');
    this.name = 'AuthUnderSystemJob';
  }
}
export class UnsupportedTransactionControl extends Error {
  // The message never holds any part of the refused text: a text can hold a value, and more texts are refused than transaction commands.
  constructor() {
    super('routing pool: transaction control is a closed grammar; the text was refused');
    this.name = 'UnsupportedTransactionControl';
  }
}

const WAIT_MS = 5000;
const PASS = /^(SAVEPOINT|RELEASE|ROLLBACK\s+TO)\b/i;
const CONTROL = /^(BEGIN|START|COMMIT|END|ROLLBACK|ABORT|PREPARE\s+TRANSACTION|SET\s+TRANSACTION|SET\s+SESSION\s+CHARACTERISTICS)\b/i;
// POLY-251. A command the first word does not show. LATER is read on the raw text: a transaction or savepoint word at a place that looks
// like the start of a later statement, which is after a `;`, after the end of a block comment, or on the line after a `--` comment. It names
// SET and PREPARE alone, since a comment can split the two-word forms.
const LATER = /(?:;|\*\/|--[^\n\r]*[\n\r])\s*(?:BEGIN|START|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE|PREPARE|SET|RESET)\b/i;
// POLY-294. A SET or RESET as the first statement, read with its comments out. Refused: every RESET; every SET that is not SET LOCAL, since
// its value would outlive the transaction on a pooled backend; and SET LOCAL of the role, the session authorization or a transaction
// setting, which would change who the transaction runs as or its own mode. A name may be written in double quotes. SET LOCAL of any other
// setting ends with the transaction and passes.
const RESET_ANY = /^RESET\b/i;
const SET_NOT_LOCAL = /^SET\s+(?!LOCAL\b)/i;
const SET_LOCAL_REFUSED = /^SET\s+LOCAL\s+"?(?:ROLE|SESSION\s+AUTHORIZATION|SESSION_AUTHORIZATION|(?:DEFAULT_)?TRANSACTION_\w*)"?(?![\w.$])/i;

/**
 * The text with each comment replaced by a space: `--` to the end of its line, and block comments, which nest. Exact up to the first quote
 * in the text, and that is all the caller needs: no quote comes before the keywords of a transaction command.
 */
function withoutComments(sql: string): string {
  let out = '';
  for (let i = 0; i < sql.length; ) {
    if (sql.startsWith('--', i)) {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
      out += ' ';
    } else if (sql.startsWith('/*', i)) {
      let depth = 1;
      for (i += 2; i < sql.length && depth > 0; ) {
        if (sql.startsWith('/*', i)) { depth++; i += 2; }
        else if (sql.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
      out += ' ';
    } else out += sql[i++];
  }
  return out;
}

/**
 * True when the text holds a transaction or savepoint command that its first word does not show: behind or split by a comment, or after
 * another statement. The check reads the raw text and refuses on doubt: it does not parse SQL, because a parser that disagrees with the
 * server about one quote can be led past a command. So a text with a `;` in it and then such a word at a statement-like start is refused
 * even when both sit inside a literal.
 */
function hidesControl(sql: string): boolean {
  const raw = sql.trim();
  // (1) the first statement: what it is once its comments are read differs from what its own first words say
  if (kindOf(withoutComments(sql).trim()) !== kindOf(raw)) return true;
  // (2) a later statement: only a text with a `;` before its end can hold one
  return raw.replace(/;\s*$/, '').includes(';') && LATER.test(raw);
}
/** True when the text's first statement, once its comments are read, is a SET or RESET the pool refuses (POLY-294). */
function refusedSetting(sql: string): boolean {
  const text = withoutComments(sql).trim();
  return RESET_ANY.test(text) || SET_NOT_LOCAL.test(text) || SET_LOCAL_REFUSED.test(text);
}
/** A savepoint command, a transaction command, or neither, by the first words. ROLLBACK TO is a savepoint command, so PASS is read first. */
function kindOf(text: string): 'savepoint' | 'transaction' | null {
  return PASS.test(text) ? 'savepoint' : CONTROL.test(text) ? 'transaction' : null;
}

interface Waiter {
  grant: () => void;
  cancelled: boolean;
}
/** What failed, as the database (or this pool) said it. For deciding an answer only: never logged or sent, since a message can quote a value. */
export interface QueryFault {
  code: string | undefined;
  message: string;
}

/** Per request: the savepoint depth, the one-lease-at-a-time queue and the first failed statement. */
class RequestState {
  depth = 0;
  held = false;
  waiters: Waiter[] = [];
  fault: QueryFault | null = null;

  /** The first failure is kept: after it an aborted transaction fails every later statement with its own code. */
  note(e: unknown): void {
    const x = e as { code?: unknown; message?: unknown } | null;
    this.fault ??= { code: typeof x?.code === 'string' ? x.code : undefined, message: typeof x?.message === 'string' ? x.message : '' };
  }

  acquire(): Promise<void> {
    if (!this.held) {
      this.held = true;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const w: Waiter = { cancelled: false, grant: () => { clearTimeout(timer); resolve(); } };
      const timer = setTimeout(() => {
        w.cancelled = true;
        this.waiters = this.waiters.filter((x) => x !== w);
        reject(new RoutingPoolContention());
      }, WAIT_MS);
      this.waiters.push(w);
    });
  }

  release(): void {
    const next = this.waiters.shift();
    if (next) next.grant();
    else this.held = false;
  }

  /** One statement in, the statements to send out. Throws on anything outside the closed grammar. */
  rewrite(sql: string): string[] {
    if (hidesControl(sql)) throw new UnsupportedTransactionControl();
    const bare = sql.trim().replace(/;\s*$/, '').trim();
    const word = bare.replace(/\s+/g, ' ').toUpperCase();
    if (PASS.test(bare)) return [sql];
    if (!CONTROL.test(bare)) {
      if (refusedSetting(sql)) throw new UnsupportedTransactionControl();
      return [sql];
    }
    if (word === 'BEGIN' || word === 'START TRANSACTION') return [`SAVEPOINT ba_${++this.depth}`];
    if (word === 'COMMIT' || word === 'END') {
      if (this.depth === 0) throw new UnsupportedTransactionControl();
      return [`RELEASE SAVEPOINT ba_${this.depth--}`];
    }
    if (word === 'ROLLBACK') {
      if (this.depth === 0) throw new UnsupportedTransactionControl();
      const n = this.depth--;
      return [`ROLLBACK TO SAVEPOINT ba_${n}`, `RELEASE SAVEPOINT ba_${n}`];
    }
    throw new UnsupportedTransactionControl();
  }
}

const states = new WeakMap<AuthClient, RequestState>();
const stateOf = (c: AuthClient): RequestState => {
  let s = states.get(c);
  if (!s) states.set(c, (s = new RequestState()));
  return s;
};

/**
 * POLY-169: the first statement of this request's transaction that failed through the pool, or null. The state is keyed on the
 * transaction's own handle, the one its async scope holds, so no request sees another's. The passkey plugin turns a failed write into
 * the same refusal as a bad assertion; this is how the answer tells them apart.
 */
export function requestQueryFault(): QueryFault | null {
  const cur = currentClient();
  return cur ? (states.get(cur.client)?.fault ?? null) : null;
}

/** R8: a query-config object is held to the same grammar as a string. Any control, savepoint or refused SET text, or a text that is not a string, is refused. */
function refuseObjectControl(q: unknown): void {
  const text = (q as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') throw new UnsupportedTransactionControl();
  const bare = text.trim();
  if (PASS.test(bare) || CONTROL.test(bare) || hidesControl(text) || refusedSetting(text)) throw new UnsupportedTransactionControl();
}

class Lease {
  #open = true;
  readonly client: AuthClient;
  readonly state: RequestState;
  constructor(client: AuthClient, state: RequestState) {
    this.client = client;
    this.state = state;
  }

  async query(q: unknown, values?: unknown): Promise<unknown> {
    try {
      return await this.#send(q, values);
    } catch (e) {
      this.state.note(e);
      throw e;
    }
  }

  async #send(q: unknown, values?: unknown): Promise<unknown> {
    if (!this.#open) throw new Error('TransactionClosed: the lease was released');
    const run = this.client.query as (...a: unknown[]) => Promise<unknown>;
    if (typeof q !== 'string') {
      refuseObjectControl(q);
      return run(q, values);
    }
    const out = this.state.rewrite(q);
    if (out[0] === q) return run(q, values);
    let last: unknown;
    for (const stmt of out) last = await run(stmt);
    return last;
  }

  release(): void {
    if (!this.#open) return;
    this.#open = false;
    this.state.release();
  }

  on(): this {
    return this;
  }
}

export interface RoutingPool {
  connect(): Promise<unknown>;
  query(q: unknown, values?: unknown): Promise<unknown>;
  end(): Promise<void>;
  on(): RoutingPool;
}

export function createRoutingPool(): RoutingPool {
  const pool: RoutingPool = {
    async connect() {
      const cur = currentClient();
      if (!cur) return authPool().connect();
      if (cur.kind === 'withSystem') throw new AuthUnderSystemJob();
      const state = stateOf(cur.client);
      await state.acquire().catch((e: unknown) => {
        state.note(e); // a statement that never got the client failed too
        throw e;
      });
      return new Lease(cur.client, state);
    },
    async query(q, values) {
      const cur = currentClient();
      if (!cur) return (authPool().query as (...a: unknown[]) => Promise<unknown>)(q, values);
      const lease = (await pool.connect()) as Lease;
      try {
        return await lease.query(q, values);
      } finally {
        lease.release();
      }
    },
    async end() {},
    on() {
      return pool;
    },
  };
  return pool;
}
