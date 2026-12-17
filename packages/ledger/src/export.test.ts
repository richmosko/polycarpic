// POLY-190 (the lead's decision on export-caps, option a): `too_many` is begin_export's own refusal alone. Any other 55P03 (a lock wait past the
// role's lock_timeout in begin_export, a read or recheck_export) is not a refusal: it is rethrown and ends as the deadline does. Told apart by what
// the database raises, never by timing. No database. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { ExportRefused, refusal } from './export.ts';

const pg = (code: string, message: string) => Object.assign(new Error(message), { code });
const wrapped = (inner: Error) => Object.assign(new Error('Failed query'), { cause: inner });

describe('the export refusals read off the database error', () => {
  it('export_in_progress (55P03) is too_many, bare or under a driver wrapper  [red if: the one-running refusal is not too_many]', () => {
    for (const e of [pg('55P03', 'export_in_progress'), wrapped(pg('55P03', 'export_in_progress'))]) {
      const r = refusal(e);
      expect(r).toBeInstanceOf(ExportRefused);
      expect(r?.code).toBe('too_many');
    }
  });
  it('a lock wait past lock_timeout (55P03, another message) is no refusal: the caller rethrows it  [red if: every 55P03 is too_many]', () => {
    expect(refusal(pg('55P03', 'canceling statement due to lock timeout'))).toBeNull();
    expect(refusal(wrapped(pg('55P03', 'canceling statement due to lock timeout')))).toBeNull();
  });
  it('not_found and step_up_required keep their codes; anything else is null  [red if: a refusal is lost]', () => {
    expect(refusal(pg('P0001', 'not_found'))?.code).toBe('not_found');
    expect(refusal(pg('42501', 'step_up_required'))?.code).toBe('step_up_required');
    expect(refusal(pg('40P01', 'deadlock detected'))).toBeNull();
    expect(refusal(new Error('no code'))).toBeNull();
  });
});
