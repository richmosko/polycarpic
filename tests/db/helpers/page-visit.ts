// POLY-244: one page visit the way a request makes it: the real root layout load, then the page's load with every streamed promise settled.
// Each page's own module is imported by its caller (page-reads.ts visitPage for all five; visitDashboard here), so a test that visits only
// the Dashboard imports no other page (tests/ci/db-filter-imports.test.ts).
import type { User } from './posting';

async function settle(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return settle(await v);
  if (Array.isArray(v)) return Promise.all(v.map(settle));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x)])));
  return v;
}

export type Target = { entity: string; account: string; postedRaw: string };

/** One visit of the page whose module is `mod`, at `path` (query added here), as `u`. Returns the page data as sent. */
export async function visitLoad(u: User, mod: any, path: string, t: Target, o: { query?: string; params?: Record<string, string> } = {}): Promise<unknown> {
  const { load: layoutLoad } = (await import('../../../apps/web/src/routes/+layout.server.ts')) as any;
  const { ENTITY_HINT } = await import('../../../apps/web/src/lib/shell/shell-data.ts');
  const url = new URL(`https://app.qa.test${path}?entity=${t.entity}${o.query ?? ''}`);
  const event = {
    locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
    url, cookies: { get: (name: string) => (name === ENTITY_HINT ? t.entity : undefined) },
    params: o.params ?? {}, depends: () => {}, setHeaders: () => {},
  };
  const layout = await layoutLoad(event);
  return settle(await mod.load({ ...event, parent: async () => layout }));
}

/** The Dashboard alone. */
export const visitDashboard = async (u: User, t: Target): Promise<unknown> =>
  visitLoad(u, await import('../../../apps/web/src/routes/dashboard/+page.server.ts'), '/dashboard', t);
