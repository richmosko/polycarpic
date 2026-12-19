// How the posting routes answer a refusal (POLY-191 ruling §5, D25): a code, the failed gate on `gate_failed`, and no database text. The
// refusal itself comes from @poly/posting, which only server files import (D56): this reads its two fields.
import type { Gate } from '@poly/posting/checks';
import { reply } from './respond.ts';
import type { ErrorCode } from './schemas.ts';

const STATUS = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  already_posted: 409,
  stale: 409,
  changed: 409,
  needs_review: 409,
  rule_exists: 409,
  gate_failed: 422,
  before_opening: 409,
  in_hand_range: 409,
  invalid_account: 422,
  rule_not_possible: 422,
  rule_limit_reached: 422,
} as const satisfies Partial<Record<ErrorCode, number>>;

export function answerRefusal(refusal: { code: keyof typeof STATUS; gate?: Gate | undefined; held?: { feedStart: string } | { feedEnd: string } | { noRange: true } | undefined }): Response {
  // POLY-221 C7: an account with no range is refused with neither date.
  if (refusal.code === 'in_hand_range') return reply(409, { code: refusal.code, ...(refusal.held && !('noRange' in refusal.held) ? refusal.held : {}) });
  return reply(STATUS[refusal.code], refusal.code === 'gate_failed' ? { code: refusal.code, gate: refusal.gate } : { code: refusal.code });
}
