// POLY-212d: the people and books move.spec.ts drives. Its own owner and viewer (no other spec signs in as them) and one Business, `Move Co`
// (template 'bare'), no other spec reads. Accounts go through @poly/ledger in the owner's session, as the app writes them. Names are letters only:
// a digit run in a name trips the name warning. Each case of the spec has its own accounts, so the cases do not lean on each other's moves.
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
export type MoveUsers = Record<'owner' | 'viewer', string>;
const PEOPLE: [key: keyof MoveUsers, name: string][] = [['owner', 'Mona Mover'], ['viewer', 'Milo Moveview']];

export function seedMoveUsers(o: { db: string; hash: string; must: Must }): MoveUsers {
  return Object.fromEntries(PEOPLE.map(([key, name]) => {
    const id = o.must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name}', 'move-${key}@e2e.test', true) RETURNING id`, o.db).rows[0]![0]!;
    o.must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${o.hash}')`, o.db);
    return [key, id];
  })) as MoveUsers;
}

export type Acct = { id: string; name: string; number: string };
export type SeededMove = {
  entity: string; db: string;
  /** Leaf case: Kayak moves under Boats (Boats has no account under it, so Kayak takes Boats' first number). */
  kayak: Acct; boats: Acct;
  /** Group case: Trailers with Flatbed and Utility under it moves under Yard. */
  trailers: Acct; flatbed: Acct; utility: Acct; yard: Acct;
  /** Picker case: Canoe's left-out places (an inactive Old dock, a contra Hull wear, Suspense) and its offered Boathouse. */
  canoe: Acct; oldDock: Acct; hullWear: Acct; boathouse: Acct;
  /** Allocation case: Painting, a plain asset, toward Alternative investment assets. */
  painting: Acct; alternative: Acct;
  /** preview_stale case: Rowboat and Sculler, each previewed under Docks (empty); a second session moves Sculler first. */
  rowboat: Acct; sculler: Acct; docks: Acct;
  /** Hostile name case: an account whose name is markup. */
  hostile: Acct;
};
export const HOSTILE = '<img src=x onerror=alert(document.domain)><b>Raft</b> & "co"';

export async function seedMove(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: MoveUsers; tenant: Tenant; L: Ledger }): Promise<SeededMove> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Move Co', 'business_c_corp', 'bare');\nCOMMIT;`, db);
  const entity = one(`SELECT id FROM public.entity WHERE name = 'Move Co'`);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${u.viewer}', 'viewer')`, db);
  const key = (k: string): Acct => {
    const r = must(`SELECT id, name, number FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${k}'`, db).rows[0]!;
    return { id: r[0]!, name: r[1]!, number: r[2]! };
  };
  const make = async (parentId: string, name: string, o2: { contra?: boolean } = {}): Promise<Acct> => {
    const r = await tenant(u.owner, (tx) => L.createAccount(tx, entity, { parentId, name, ...(o2.contra !== undefined ? { contra: o2.contra } : {}) } as never));
    return { id: r.id, name, number: r.number };
  };
  const assets = key('assets').id;
  const kayak = await make(assets, 'Kayak');
  const boats = await make(assets, 'Boats');
  const trailers = await make(assets, 'Trailers');
  const flatbed = await make(trailers.id, 'Flatbed');
  const utility = await make(trailers.id, 'Utility');
  const yard = await make(assets, 'Yard');
  const canoe = await make(assets, 'Canoe');
  const oldDock = await make(assets, 'Old dock');
  must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${oldDock.id}'`, db);
  const hullWear = await make(assets, 'Hull wear', { contra: true });
  const boathouse = await make(assets, 'Boathouse');
  const painting = await make(assets, 'Painting');
  const rowboat = await make(assets, 'Rowboat');
  const sculler = await make(assets, 'Sculler');
  const docks = await make(assets, 'Docks');
  const hostile = await make(assets, HOSTILE);
  return { entity, db, kayak, boats, trailers, flatbed, utility, yard, canoe, oldDock, hullWear, boathouse, painting, alternative: key('alternative'), rowboat, sculler, docks, hostile };
}
