import { describe, expect, it } from 'vitest';
import { extractInvitationCode } from './invitation-code.ts';

const CODE = 'kq3V0x9dLm2Tz8pYwR4uNc7aHf1sJbE6oGiXyQ5-_tA';

describe('extractInvitationCode', () => {
  it('takes the bare code, trimmed', () => {
    expect(extractInvitationCode(`  ${CODE}\n`)).toBe(CODE);
  });
  it('takes the code out of a pasted link, with or without a scheme or more parameters', () => {
    expect(extractInvitationCode(`https://box.example.com/sign-up?invitation=${CODE}`)).toBe(CODE);
    expect(extractInvitationCode(`box.example.com/sign-up?x=1&invitation=${CODE}&y=2#top `)).toBe(CODE);
  });
  it('refuses the wrong length, other characters, and a link without the parameter', () => {
    for (const v of ['', CODE.slice(1), `${CODE}a`, `${CODE.slice(1)}!`, 'https://box.example.com/sign-up', `https://box.example.com/sign-up?token=${CODE}`, 'https://box.example.com/sign-up?invitation=']) {
      expect(extractInvitationCode(v), v).toBeNull();
    }
  });
});
