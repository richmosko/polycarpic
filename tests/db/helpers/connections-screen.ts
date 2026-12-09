// POLY-194f: one entity for the Connections page, in every state it draws (frontend-194's screenshot run and the e2e). Superuser seeding on top of the
// POLY-191 posting world: owner, manager (M1), viewer and outsider with live session handles, plus a second manager (M2). The world's own connection stays.
//   mine      persona 1, linked by M1, linked, three accounts, a done batch and two For review rows
//   theirs    persona 1, linked by M2 (M1 has no Unlink on it)
//   gone      persona 1, unlinked (tombstone), its accounts and rows kept
//   expired   persona 1, linked, link_health token_expired
import { PERSONAS, personaAccounts } from '../../../packages/import/src/personas/index.ts';
import { seedAccount, seedBatch, seedConnection, seedRaw } from './import';
import { seedGrant } from './job';
import { must } from './sql';
import { world, type User, type World } from './posting';
import { signedIn } from './web-api';

export type ConnectionsScreen = { w: World; manager2: User; mine: string; theirs: string; gone: string; expired: string };
const PERSONA = Object.keys(PERSONAS)[0]!;
let hn = 150; // dedup_hash is 32 bytes of one byte value

export async function connectionsScreen(db: string): Promise<ConnectionsScreen> {
  const w = await world(db);
  const manager2 = signedIn(db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${manager2.id}', 'manager')`, db);
  const make = (linker: string, health = 'ok') => {
    const c = seedConnection(db, w.e, linker, { provider: PERSONA, health });
    seedGrant(db, w.e, c);
    const accts = personaAccounts(PERSONAS[PERSONA]!).map((a) => seedAccount(db, w.e, c, a.ref, a.name, a.numberMask));
    return { c, accts };
  };
  const rows = (x: { c: string; accts: string[] }) => {
    const b = seedBatch(db, w.e, x.c, 'done');
    seedRaw(db, w.e, x.c, b, x.accts[0]!, ++hn);
    seedRaw(db, w.e, x.c, b, x.accts[0]!, ++hn);
  };
  const mine = make(w.manager.id); rows(mine);
  const theirs = make(manager2.id);
  const gone = make(w.manager.id); rows(gone);
  must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${gone.c}'`, db);
  must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${gone.c}'`, db);
  must(`DELETE FROM app.job_grant WHERE connection_id = '${gone.c}'`, db);
  const expired = make(w.manager.id, 'token_expired');
  return { w, manager2, mine: mine.c, theirs: theirs.c, gone: gone.c, expired: expired.c };
}
