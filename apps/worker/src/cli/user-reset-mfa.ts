// `polycarpic cli user reset-mfa <email>` (POLY-89 R6). The only file that imports the reset wrapper. Clears a user's second steps and
// sessions; the user must re-enrol. Exit codes: 0 reset, 2 no such user, 1 anything else. The one secret printed is the read-out code
// (POLY-169 R8): to stdout alone, once, after the reset has committed. It never reaches stderr or a log line.
import { Writable } from 'node:stream';
import { createLogger } from '@poly/config/log';
import { withOperatorTx } from '@poly/db/operator';
import { validOperatorEmail } from '@poly/tenancy';
import { NoSuchUser, resetSecondStep } from '@poly/tenancy/operator-reset';
import type { InviteIo } from './user-invite.ts';

export async function runUserResetMfa(args: { email: string }, io: InviteIo): Promise<0 | 1 | 2> {
  const log = createLogger({ service: 'operator', stream: new Writable({ write: (c, _e, cb) => (io.stderr.write(String(c)), cb()) }) });
  if (!validOperatorEmail(args.email)) {
    io.stderr.write('refused: not an email address\n');
    return 1;
  }
  try {
    const code = await withOperatorTx((tx) => resetSecondStep(tx, args));
    io.stdout.write("multi-factor authentication reset; a notice is queued to the account's address; the user must enrol again\n");
    io.stdout.write(`read this code to them on the call: ${code.slice(0, 4)} ${code.slice(4)} (works for 30 minutes and 5 tries; if it runs out, reset again)\n`);
    log.info('second_step.reset', { outcome: 'ok' });
    return 0;
  } catch (e) {
    if (e instanceof NoSuchUser) {
      io.stderr.write('refused: no such user\n');
      log.warn('second_step.reset_refused', { outcome: 'refused' });
      return 2;
    }
    io.stderr.write('failed: nothing was reset\n');
    log.error('second_step.reset_failed', { outcome: 'error', err: e });
    return 1;
  }
}
