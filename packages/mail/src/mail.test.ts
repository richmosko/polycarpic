// POLY-137 R1 (ruling @ a5e9ce4f): @poly/mail, the Resend adapter, the fake, and the per-recipient cap. Pure: no database, no network.
// Today the package does not exist, so every test here is red with "Failed to resolve import ./index.ts" (the module is loaded inside each
// test so that each case reports on its own). Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';

const mod = () => import('./index.ts') as Promise<any>;
const fake = () => import('./fake.ts') as Promise<any>;
const MAIL = { to: 'a@qa.test', subject: 'S', text: 'T' };
type Call = { url: string; init: any };
const recorder = (answer: () => Response | Promise<Response> = () => new Response('{"id":"x"}', { status: 200 })) => {
  const calls: Call[] = [];
  const f = async (url: any, init: any) => { calls.push({ url: String(url), init }); return answer(); };
  return { calls, f: f as unknown as typeof fetch };
};

describe('R1.2 the Resend adapter', () => {
  it('POSTs https://api.resend.com/emails with Bearer key, JSON, and body {from, to:[to], subject, text}, and nothing else [red if: a different URL, header or body field (an html part) is sent]', async () => {
    const { resendMailer } = await mod();
    const r = recorder();
    await resendMailer({ apiKey: 'k-123', from: 'polycarpic <no-reply@qa.test>', fetch: r.f }).send(MAIL);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]!.url).toBe('https://api.resend.com/emails');
    expect(r.calls[0]!.init.method).toBe('POST');
    const h = new Headers(r.calls[0]!.init.headers);
    expect(h.get('authorization')).toBe('Bearer k-123');
    expect(h.get('content-type')).toBe('application/json');
    expect(h.get('idempotency-key')).toBeNull();
    expect(JSON.parse(r.calls[0]!.init.body)).toEqual({ from: 'polycarpic <no-reply@qa.test>', to: ['a@qa.test'], subject: 'S', text: 'T' });
  });
  it('sends Idempotency-Key when the caller gives one [red if: the key is dropped]', async () => {
    const { resendMailer } = await mod();
    const r = recorder();
    await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: r.f }).send({ ...MAIL, idempotencyKey: 'mail-1-1' });
    expect(new Headers(r.calls[0]!.init.headers).get('idempotency-key')).toBe('mail-1-1');
  });
  it('a non-2xx answer throws MailError carrying the status and never the response body [red if: the body or the key reaches the error]', async () => {
    const { resendMailer, MailError } = await mod();
    const r = recorder(() => new Response('{"message":"SECRET-BODY a@qa.test k-123"}', { status: 422 }));
    const x: any = await resendMailer({ apiKey: 'k-123', from: 'a@qa.test', fetch: r.f }).send(MAIL).catch((e: unknown) => e);
    expect(x).toBeInstanceOf(MailError);
    expect(x.status).toBe(422);
    expect(String(x.message) + JSON.stringify(x)).not.toMatch(/SECRET-BODY|k-123|a@qa\.test/);
  });
  it('a network fault throws MailError with status null [red if: the raw fetch error escapes]', async () => {
    const { resendMailer, MailError } = await mod();
    const f = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    const x: any = await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: f }).send(MAIL).catch((e: unknown) => e);
    expect(x).toBeInstanceOf(MailError);
    expect(x.status).toBeNull();
  });
  it('a send that outlives timeoutMs aborts and throws MailError(null); the default is 5 s [red if: no timeout, so a slow provider holds the request transaction]', async () => {
    const { resendMailer, MailError } = await mod();
    const hang = (async (_u: any, init: any) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'TimeoutError'))))) as unknown as typeof fetch;
    const t0 = Date.now();
    const x: any = await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: hang, timeoutMs: 50 }).send(MAIL).catch((e: unknown) => e);
    expect(x).toBeInstanceOf(MailError);
    expect(x.status).toBeNull();
    expect(Date.now() - t0).toBeLessThan(2000);
    const seen: AbortSignal[] = [];
    const spy = (async (_u: any, init: any) => { seen.push(init.signal); return new Response('{}', { status: 200 }); }) as unknown as typeof fetch;
    await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: spy }).send(MAIL);
    expect(seen[0], 'a default timeout signal is always passed').toBeInstanceOf(AbortSignal);
  });
  it('logs nothing itself (no console output on success or failure) [red if: the adapter logs an address or a key]', async () => {
    const { resendMailer } = await mod();
    const out: unknown[] = [];
    const real = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const k of Object.keys(real)) (console as any)[k] = (...a: unknown[]) => out.push(a);
    try {
      await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: recorder().f }).send(MAIL);
      await resendMailer({ apiKey: 'k', from: 'a@qa.test', fetch: recorder(() => new Response('x', { status: 500 })).f }).send(MAIL).catch(() => {});
    } finally { Object.assign(console, real); }
    expect(out).toEqual([]);
  });
});

// POLY-171 R2.4 (seceng M1 to M3): the notice of an operator's second-step reset. Fixed text; the time is the only thing that varies.
describe("POLY-171 secondStepResetMail: the owner's notice of an operator reset", () => {
  // POLY-169 (mfa-inventory B, passed by seceng): M2's fixed text renamed.
  const body = (at: string) => `The person who runs this Polycarpic reset multi-factor authentication on this account at ${at}. Every passkey, authenticator app and backup code on it was removed, and every device was signed out.\n\nIf you asked for this, sign in and set up multi-factor authentication again.\n\nIf you did not ask for it, contact the person who runs Polycarpic at once, by a phone number or in person, not by replying to this email.`;
  it('M1, M2: the subject and the exact body, with the time in UTC [red if: a word of the notice changes, or the time is not the reset\'s in UTC]', async () => {
    const { secondStepResetMail } = await mod();
    expect(secondStepResetMail({ at: '2026-11-30T11:04:09.123456-07:00' })).toEqual({ subject: 'Your multi-factor authentication was reset', text: body('2026-11-30 18:04 UTC') });
    expect(secondStepResetMail({ at: new Date('2027-01-02T03:04:05Z') })).toEqual({ subject: 'Your multi-factor authentication was reset',text: body('2027-01-02 03:04 UTC') });
  });
  it('M3: no link, placeholder or address, and nothing but the time comes from the caller [red if: a link is added, or a payload field or an address reaches the mail]', async () => {
    const { secondStepResetMail } = await mod();
    const at = '2026-11-30T18:04:00Z';
    const extra = { at, methods: ['passkey'], origin: 'https://app.qa.test', email: 'typed@qa.test', operator: 'Op Name' };
    const m = secondStepResetMail(extra);
    expect(m).toEqual(secondStepResetMail({ at }));
    expect(`${m.subject}\n${m.text}`).not.toMatch(/http|\{|@|www\./i);
    expect(Object.keys(m).sort()).toEqual(['subject', 'text']);
  });
});

describe('R1.6 the fake', () => {
  it('records each Mail in sent; { fail: true } throws MailError(502) and records nothing [red if: the fake swallows or mis-codes a failure]', async () => {
    const { fakeMailer } = await fake();
    const { MailError } = await mod();
    const m = fakeMailer();
    await m.send(MAIL);
    expect(m.sent).toEqual([MAIL]);
    const bad = fakeMailer({ fail: true });
    const x: any = await bad.send(MAIL).catch((e: unknown) => e);
    expect(x).toBeInstanceOf(MailError);
    expect(x.status).toBe(502);
  });
});

describe('R1.6 no production file imports @poly/mail/fake', () => {
  it('no non-test file under any src/ tree names the fake [red if: a service imports the fake]', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(import.meta.dirname, '..', '..', '..');
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === 'node_modules' || n === '.claude' || n === 'dist' || n === '.svelte-kit') continue;
        const p = join(d, n);
        if (statSync(p).isDirectory()) { if (n === 'tests') continue; walk(p); continue; }
        if (/\.(ts|js|mjs|svelte)$/.test(n) && !/\.test\.ts$/.test(n) && /\/src\//.test(p) && /@poly\/mail\/fake|mail\/src\/fake|\.\/fake\.ts/.test(readFileSync(p, 'utf8'))) hits.push(p.slice(root.length));
      }
    };
    for (const top of ['packages', 'apps']) walk(join(root, top));
    // The fake's own module and the package's index may name it; nothing else may.
    expect(hits.filter((h) => !/^\/packages\/mail\/src\/(fake|index)\.ts$/.test(h))).toEqual([]);
    expect((await fake()).fakeMailer, 'the fake exists').toBeTypeOf('function');
  });
});

describe('R1.8 the per-recipient cap: class RecipientCap { take(address, now?) }', () => {
  const MIN = 60_000;
  it('10 per rolling 60 minutes: the 11th take is refused, and a refused take does not extend the window [red if: the cap is 11, or a clock hour instead of a sliding log]', async () => {
    const { RecipientCap } = await mod();
    const c = new RecipientCap();
    const t0 = Date.UTC(2026, 10, 21, 10, 59);
    for (let i = 0; i < 10; i++) expect(c.take('a@qa.test', t0 + i * 1000), `take ${i + 1}`).toBe(true);
    expect(c.take('a@qa.test', t0 + 11_000)).toBe(false);
    // crossing a clock-hour boundary (11:00) does not reset it: a fixed hour would allow 20
    expect(c.take('a@qa.test', t0 + 2 * MIN)).toBe(false);
  });
  it('at 61 minutes the address can be mailed again; the sliding log frees old entries one by one [red if: the window never slides, or frees all at once late]', async () => {
    const { RecipientCap } = await mod();
    const c = new RecipientCap();
    const t0 = 1_000_000_000_000;
    for (let i = 0; i < 10; i++) c.take('a@qa.test', t0 + i * MIN); // takes at minute 0..9
    expect(c.take('a@qa.test', t0 + 59 * MIN)).toBe(false);
    expect(c.take('a@qa.test', t0 + 61 * MIN), 'the minute-0 take has aged out').toBe(true);
    const d = new RecipientCap();
    for (let i = 0; i < 10; i++) d.take('b@qa.test', t0);
    expect(d.take('b@qa.test', t0 + 61 * MIN)).toBe(true);
  });
  it('the key is the address trimmed and lower-cased: A@QA.test, " a@qa.test " and a@qa.test share one counter; other addresses are independent [red if: the key is case- or space-sensitive]', async () => {
    const { RecipientCap } = await mod();
    const c = new RecipientCap();
    const t = 1_000_000_000_000;
    for (let i = 0; i < 5; i++) expect(c.take('A@QA.test', t)).toBe(true);
    for (let i = 0; i < 5; i++) expect(c.take(' a@qa.test ', t)).toBe(true);
    expect(c.take('a@qa.test', t)).toBe(false);
    expect(c.take('other@qa.test', t)).toBe(true);
  });
  it('take() with no clock argument uses the real clock [red if: now is required]', async () => {
    const { RecipientCap } = await mod();
    const c = new RecipientCap();
    for (let i = 0; i < 10; i++) expect(c.take('c@qa.test')).toBe(true);
    expect(c.take('c@qa.test')).toBe(false);
  });
});

describe('POLY-174: the invitation and role-offer templates (wording.md section 6)', () => {
  const link = 'https://app.qa.test/invitation?token=abc';
  const base = { inviterName: 'Rich Mosko', entityName: 'Family Trust', link };

  it('the invitation to a viewer, word for word  [red if: any wording differs]', async () => {
    const { invitationMail } = await mod();
    const m = invitationMail({ ...base, role: 'viewer' });
    expect(m.subject).toBe('Rich Mosko invited you to Family Trust on Polycarpic');
    expect(m.text).toBe(`Rich Mosko invited you to see Family Trust on Polycarpic as a viewer. Viewers see balances, activity and reports, and cannot change anything.\n\nOpen this link to accept. If you don’t have an account yet, you’ll create one.\n\nOpen the invitation:\n${link}\n\nBefore you can open what’s shared with you, Polycarpic asks you to set up multi-factor authentication: a quick check each time you sign in that it’s really you, usually Face ID or your fingerprint on your phone. It takes about two minutes.\n\nThe invitation expires after 7 days. If you weren’t expecting this, you can ignore this email.`);
  });

  it('the manager offer to a viewer, word for word  [red if: any wording differs]', async () => {
    const { roleOfferMail } = await mod();
    const m = roleOfferMail({ ...base, role: 'manager', currentRole: 'viewer' });
    expect(m.subject).toBe('Rich Mosko offered you the manager role on Family Trust');
    expect(m.text).toBe(`Rich Mosko offered you the manager role on Family Trust, where you’re a viewer now. Managers record and edit transactions and accounts, and cannot change who has access.\n\nOpen this link to see the offer and accept or decline it. You’ll also find it in Polycarpic, under Notifications.\n\nOpen the offer:\n${link}\n\nAccepting asks you to confirm it’s you: your password and code, or a passkey.\n\nThe offer expires after 7 days. If you weren’t expecting this, you can ignore this email; you stay a viewer.`);
  });

  it('a name loses line breaks and bidirectional controls and stops at 80, in the subject and the body  [red if: a name can add a line, reorder the text, or run on]', async () => {
    const { invitationMail } = await mod();
    const m = invitationMail({ ...base, inviterName: 'A\r\nBcc: x\u202Ey\u2066z\u2028w', entityName: 'E'.repeat(200), role: 'owner' });
    expect(m.subject).toBe(`ABcc: xyzw invited you to ${'E'.repeat(80)} on Polycarpic`);
    expect(m.text).not.toMatch(/[\r\u2028\u202E\u2066]|E{81}/);
  });
});

describe('POLY-174 M1: a link-shaped name never reaches the mail (R8.20)', () => {
  const ORIGIN = 'app.qa.test';
  const link = `https://${ORIGIN}/invitation?token=abc`;
  // scheme, www., address, bare domain, and each again once the control strip has joined it up
  const SHAPED = [
    'http://evil.example', 'HTTPS://EVIL.EXAMPLE/x', 'ftp://files', 'javascript://x', 'www.evil', 'WWW.EVIL.EXAMPLE', 'pay@evil', 'a@b.co',
    'evil.example', 'a.b.co', 'Go to evil.com now', 'bank.xn--p1ai', 'пример.рф', 'evil\u3002com', 'evil\uFF0Ecom', 'evil\uFF61com',
    'ht\u0000tp://evil', 'ht\ntp://evil', 'www\u202E.evil', 'evil.\u2066com', 'evil\r.com', 'a\u200B@b',
    // B7 (POLY-134): a bare dotted quad, in the plain dot and the ideographic full stop
    '1.2.3.4', '10.0.0.1', '1\u30022\u30023\u30024', 'Host 192.168.0.1 now',
  ];
  const PLAIN = [
    'Rich Mosko', 'Family Trust', 'St. John Holdings', 'J. R. Smith', 'Acme, Inc.', 'Plan 2.0', 'Smith & Co.',
    // B7: version-like and number-like names stay
    'Fund 2.0', 'v1.2.3', 'Trust 2024.1',
  ];

  /** What a mail client could turn into a link, once our own one link is set aside. */
  const check = (m: { subject: string; text: string }, why: string) => {
    const all = `${m.subject}\n${m.text}`;
    expect(all.match(/http/gi), why).toHaveLength(1);
    expect(m.text, why).toContain(link);
    const rest = all.replace(link, '');
    expect(rest, why).not.toMatch(/:\/\/|www\.|@/i);
    expect(rest, why).not.toMatch(/[\p{L}\p{N}][.\u3002\uFF0E\uFF61]\p{L}{2,}/u);
    expect(rest, why).not.toMatch(/\d{1,3}([.\u3002\uFF0E\uFF61]\d{1,3}){3}/u);
  };

  it.each(SHAPED)('neither mail carries %j, as the inviter or the entity  [red if: a link-shaped name is mailed]', async (shaped) => {
    const { invitationMail, roleOfferMail } = await mod();
    for (const names of [{ inviterName: shaped, entityName: 'Family Trust' }, { inviterName: 'Rich Mosko', entityName: shaped }, { inviterName: shaped, entityName: shaped }]) {
      check(invitationMail({ ...names, role: 'viewer', link }), `invitation ${JSON.stringify(names)}`);
      check(roleOfferMail({ ...names, role: 'manager', currentRole: 'viewer', link }), `offer ${JSON.stringify(names)}`);
    }
  });

  it('each name falls back on its own, with the one added line under the first (wording.md section 6)  [red if: the other name is dropped too, or the line is missing]', async () => {
    const { invitationMail, roleOfferMail } = await mod();
    const inv = invitationMail({ inviterName: 'evil.example', entityName: 'Family Trust', role: 'viewer', link });
    expect(inv.subject).toBe('Someone invited you to Family Trust on Polycarpic');
    expect(inv.text.split('\n\n').slice(0, 2)).toEqual([
      'Someone invited you to see Family Trust on Polycarpic as a viewer. Viewers see balances, activity and reports, and cannot change anything.',
      'A name was left out of this email to keep it safe. You’ll see the full invitation after you sign in.',
    ]);
    const offer = roleOfferMail({ inviterName: 'Rich Mosko', entityName: 'www.evil', role: 'manager', currentRole: 'viewer', link });
    expect(offer.subject).toBe('Rich Mosko offered you the manager role on an entity');
    expect(offer.text.split('\n\n').slice(0, 2)).toEqual([
      'Rich Mosko offered you the manager role on an entity, where you’re a viewer now. Managers record and edit transactions and accounts, and cannot change who has access.',
      'A name was left out of this email to keep it safe. You’ll see the full offer after you sign in.',
    ]);
  });

  it.each(PLAIN)('an ordinary name %j stays, with no added line  [red if: every name is replaced]', async (name) => {
    const { invitationMail } = await mod();
    const m = invitationMail({ inviterName: name, entityName: name, role: 'viewer', link });
    expect(m.subject).toBe(`${name} invited you to ${name} on Polycarpic`);
    expect(m.text).not.toContain('left out');
  });
});

// POLY-177 criterion 6 (ruling §5 row 177-6): the product's name is "Polycarpic" in every template; the sentence-initial and mid-sentence
// uses alike. Case-sensitive, so a "/Polycarpic/i" check would pass a wrong build.
describe('POLY-177 the name in every template', () => {
  it('no template kind carries the lowercase name in its subject or text, and each still names the product [red if: any of the 21 lowercase uses stays]', async () => {
    const t = (await import('./templates.ts')) as unknown as Record<string, (o: any) => { subject: string; text: string }>;
    const at = '2026-11-21T18:04:00Z';
    const link = 'https://app.qa.test/invitation/x';
    const all = [
      t.magicLinkMail!({ url: 'https://app.qa.test/m/x' }),
      t.secondStepCodeMail!({ code: '123456' }),
      t.resetPasswordMail!({ origin: 'https://app.qa.test', token: 't' }),
      t.methodAddedHeldMail!({ methods: ['passkey'], at, until: '2026-11-22T18:04:00Z', origin: 'https://app.qa.test', cancelToken: 'c' }),
      t.methodAddedFirstMail!({ methods: ['totp'], at }),
      t.methodRemovedMail!({ methods: ['totp'], at }),
      t.secondStepResetMail!({ at }),
      t.backupCodesReplacedMail!({ at }),
      t.backupCodeUsedMail!({ at }),
      t.passwordChangedMail!({ at, origin: 'https://app.qa.test' }),
      t.providerLinkedMail!({ providers: ['google'], at }),
      t.providerUnlinkedMail!({ providers: ['github'], at }),
      t.invitationMail!({ inviterName: 'Ada', entityName: 'Books', role: 'viewer', link }),
      t.roleOfferMail!({ inviterName: 'Ada', entityName: 'Books', role: 'owner', currentRole: 'viewer', link }),
    ];
    expect(all).toHaveLength(14);
    for (const m of all) {
      const s = `${m.subject}\n${m.text}`;
      expect(s, m.subject).not.toMatch(/polycarpic/);
      expect(s, m.subject).toContain('Polycarpic');
    }
  });
  it('the exact subjects of the older emails [red if: a subject keeps the lowercase name]', async () => {
    const t = (await import('./templates.ts')) as unknown as Record<string, (o: any) => { subject: string; text: string }>;
    const at = '2026-11-21T18:04:00Z';
    expect(t.magicLinkMail!({ url: 'u' }).subject).toBe('Your Polycarpic sign-in link');
    expect(t.secondStepCodeMail!({ code: '1' }).subject).toBe('Your Polycarpic confirmation code');
    expect(t.resetPasswordMail!({ origin: 'o', token: 't' }).subject).toBe('Reset your Polycarpic password');
    expect(t.passwordChangedMail!({ at, origin: 'o' }).subject).toBe('Your Polycarpic password was changed');
    expect(t.providerLinkedMail!({ providers: ['google'], at }).subject).toBe('A way to sign in was added to your Polycarpic account');
    expect(t.providerUnlinkedMail!({ providers: ['google'], at }).subject).toBe('A way to sign in was removed from your Polycarpic account');
  });
});
