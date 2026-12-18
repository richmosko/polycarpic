import { error } from '@sveltejs/kit';
import { readSchedule } from '../../../lib/connections/api';
import type { PageServerLoad } from './$types';

// POLY-204: Settings › Imports (the Import schedule card), for the selected entity. Every member reads the value (D11); only a manager or owner gets the select, and the
// PUT refuses anyone else regardless. An entity the caller is not a member of is the shell's Page not found.
export const load: PageServerLoad = async ({ locals, parent, fetch }) => {
  if (!locals.handle) error(401);
  const { current, switcher } = await parent();
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  if (!current || !entry) error(404);
  const importSchedule = await readSchedule(current, fetch);
  if (!importSchedule) error(404);
  return { entity: { id: current, name: entry.name }, importSchedule, canSchedule: entry.role === 'owner' || entry.role === 'manager' };
};
