// POLY-64 addendum 1 item 7: a capture for the lines web's own logger prints inside the in-process harness. The test files install it with
// vi.mock('@poly/config/log') around the REAL createLogger, so the allowlist and the {type, code} reduction under test still run.
import { Writable } from 'node:stream';

type G = { __polyWebLog?: string[]; __polyRandom?: Buffer[] };
const g = globalThis as G;

export const logStream = (): Writable => new Writable({ write(chunk, _enc, cb) { (g.__polyWebLog ??= []).push(String(chunk)); cb(); } });
export const logLines = (): Record<string, any>[] => (g.__polyWebLog ??= []).join('').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l));
export const rawLog = (): string => (g.__polyWebLog ??= []).join('');
export const clearLog = (): void => { g.__polyWebLog = []; g.__polyRandom = []; };
export const webErrors = (): Record<string, any>[] => logLines().filter((l) => l.event === 'web.error');
/** Every 32-byte value node:crypto.randomBytes returned since clearLog (the install is in the test file). */
export const noteRandom = (b: Buffer): void => { if (b.length === 32) (g.__polyRandom ??= []).push(Buffer.from(b)); };
export const grantsMinted = (): Buffer[] => g.__polyRandom ?? [];
