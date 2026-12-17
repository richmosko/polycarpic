// Persona 1's book as the product builds it (POLY-63 criterion 10; POLY-238): the generator's rows for all four accounts over `months`
// ending today (UTC), inserted as bank rows with payloads, each posted as its own entry through @poly/ledger as the manager with its draft
// linked. No ANALYZE: the tables stay as a new instance has them until autovacuum runs, and callers that want statistics run it themselves.
import { generatePersonaRows, persona1 } from '../../../packages/import/src/personas/index.ts';
import { postEntry } from '../../../packages/ledger/src/index.ts';
import { fedWorld, plantRange } from './feeds';
import { must } from './sql';
import { asUser, custodialOf, providerAccountOf, type World } from './posting';

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** A fed world holding Persona 1's last `months` months, every bank row posted. Returns the world and the number of bank rows. */
export async function personaBook(db: string, months = 12): Promise<{ w: World; rows: number }> {
  const w = await fedWorld(db);
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months, today.getUTCDate() + 1));
  const range = { from: iso(from), to: iso(today) };
  // the world's checking is Persona 1's checking; the other three are made through the product route and given a feed range
  const bankLeg: Record<string, string> = { 'p1-chk': w.cash };
  const providerAcct: Record<string, string> = { 'p1-chk': w.providerAccount };
  for (const [ref, type] of [['p1-sav', 'savings'], ['p1-crd', 'credit_card'], ['p1-brk', 'brokerage']] as const) {
    const c = await custodialOf(db, w.e, w.owner.handle, type, `Persona ${type}`);
    bankLeg[ref] = c.account!;
    providerAcct[ref] = providerAccountOf(db, w.e, w.connection, c.custodial, `qa-${ref}`);
    // POLY-226: the range carries its connection, as the map route writes it, so lastFed reads a real feed for these three
    plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null, provider: { connection: w.connection, providerAccount: providerAcct[ref]! } });
  }
  for (const a of persona1.accounts) {
    const txns = generatePersonaRows(persona1, a.ref, range);
    if (txns.length === 0) continue;
    // one statement per account: the bank rows and their payloads
    const values = txns.map((t) => `('${w.e}', '${w.connection}', '${w.batch}', '${providerAcct[a.ref]}', DATE '${t.postedDate}', ${t.amount}, 'USD', ${q(t.payee)}, ${t.memo ? q(t.memo) : 'NULL'}, sha256(convert_to(gen_random_uuid()::text, 'UTF8')))`).join(',\n');
    must(`WITH ins AS (INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash) VALUES ${values} RETURNING id, entity_id)
      INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) SELECT id, entity_id, '{"source":"qa-persona-1"}'::jsonb FROM ins`, db);
  }
  const legByProvider = Object.fromEntries(Object.entries(providerAcct).map(([ref, id]) => [id, bankLeg[ref]!]));
  const bank = must(`SELECT r.id, r.posted_date::text, r.amount::text, r.provider_account_id FROM public.raw_transaction r JOIN public.provider_account p ON p.id = r.provider_account_id
    WHERE r.entity_id = '${w.e}' ORDER BY r.posted_date, r.id`, db).rows;
  // posted in chunks, one transaction each: the draft, the entry (bank leg + income or expense), the draft linked
  for (let i = 0; i < bank.length; i += 100) {
    await asUser(w.manager, async (qq, tx) => {
      for (const [id, date, amount, pa] of bank.slice(i, i + 100)) {
        await qq(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2)`, [w.e, id]);
        const neg = amount!.startsWith('-');
        const e = await postEntry(tx, {
          entityId: w.e, postingDate: date!, description: 'persona', sourceRef: 'import',
          lines: [
            { accountId: legByProvider[pa!]!, currency: 'USD', nativeAmount: amount!, baseAmount: amount! },
            { accountId: neg ? w.expenses : w.income, currency: 'USD', nativeAmount: neg ? amount!.slice(1) : `-${amount}`, baseAmount: neg ? amount!.slice(1) : `-${amount}` },
          ],
        });
        await qq(`UPDATE public.draft SET entry_id = $1 WHERE raw_transaction_id = $2`, [e.id, id]);
      }
    });
  }
  return { w, rows: bank.length };
}
