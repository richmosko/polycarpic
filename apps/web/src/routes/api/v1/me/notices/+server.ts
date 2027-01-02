// The caller's notices about the invitations and offers they sent (POLY-174 A1).
import { listMyNotices } from '@poly/auth/web';
import { LINKABLE_PROVIDERS } from '@poly/import';
import { reply, withHandle } from '../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

/** POLY-193: a link or import line's subject is the provider's id in the database; the page reads the provider's name. */
const LINK = new Set(['link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed']);
const named = (id: string | null): string | null => (id === null ? null : (LINKABLE_PROVIDERS.find((p) => p.id === id)?.name ?? id));

export const GET: RequestHandler = ({ locals }) =>
  withHandle(locals, async (handle) => reply(200, (await listMyNotices(handle)).map((n) => (LINK.has(n.kind) ? { ...n, subject: named(n.subject) } : n))));
