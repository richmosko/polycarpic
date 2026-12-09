// POLY-194 ruling §4: what the Connections page reads from GET /api/v1/entities/{id}/connections. Anything beyond these keys is dropped on parse,
// so nothing the server adds can reach the page by accident.
import { z } from 'zod';

const account = z.object({
  id: z.uuid(),
  name: z.string(),
  numberMask: z.string().nullable(),
  tracked: z.boolean(),
  custodialAccountId: z.uuid().nullable(),
});
const batch = z.object({
  status: z.enum(['running', 'done', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  inserted: z.number(),
  duplicate: z.number(),
});
const connection = z.object({
  id: z.uuid(),
  provider: z.string(),
  providerName: z.string(),
  sourceType: z.string(),
  linkHealth: z.string(),
  state: z.enum(['linked', 'unlinking', 'unlinked']),
  linkedAt: z.string(),
  unlinkedAt: z.string().nullable(),
  linkedByMe: z.boolean(),
  canUnlink: z.boolean(),
  accounts: account.array(),
  running: z.boolean(),
  lastBatch: batch.nullable(),
  forReview: z.number(),
});
const provider = z.object({ id: z.string(), name: z.string(), description: z.string().optional(), group: z.string().optional() });
export const connectionsReply = z.object({ canLink: z.boolean(), canMap: z.boolean(), providers: provider.array(), connections: connection.array() });

export type MappedAccount = z.infer<typeof account>;
export type Batch = z.infer<typeof batch>;
export type Connection = z.infer<typeof connection>;
export type Provider = z.infer<typeof provider>;
export type ConnectionsView = z.infer<typeof connectionsReply>;

/** A custodial account the mapping selects offer: the page's own list, never a typed one. */
export type Target = { id: string; name: string; mask: string | null };
