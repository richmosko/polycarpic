import { describe, expect, it } from 'vitest';
import { afterOffer, dismissOffer, enrolledHere, forgetEnrolled, markEnrolled, offerDismissed, offerPath, pastOffer, rememberSetup, takeSetup } from './passkey-offer';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const refusing = {
  getItem: (): string => {
    throw new Error('refused');
  },
  setItem: (): void => {
    throw new Error('refused');
  },
};

describe('the offer path', () => {
  it('carries next through, same-origin only [red if: next is dropped or a foreign address is kept]', () => {
    expect(offerPath('/dashboard?entity=a')).toBe('/passkey-offer?next=%2Fdashboard%3Fentity%3Da');
    expect(offerPath('//evil.example')).toBe('/passkey-offer?next=%2F');
    expect(offerPath(null)).toBe('/passkey-offer?next=%2F');
  });
  it('never sends the offer back to itself [red if: Not now loops]', () => {
    for (const p of ['/passkey-offer', '/passkey-offer?next=%2Fdashboard', '/passkey-offer/__data.json']) expect(afterOffer(p), p).toBe('/');
  });
});

describe('after a set-up', () => {
  it('Done passes over the offer to where it would have gone [red if: the offer is shown right after an enrolment]', () => {
    expect(pastOffer('/passkey-offer?next=%2Fentities')).toBe('/entities');
    expect(pastOffer('/passkey-offer')).toBe('/');
    expect(pastOffer('/passkey-offer?next=%2Fpasskey-offer')).toBe('/');
    expect(pastOffer('/passkey-offer?next=%2F%2Fevil.example')).toBe('/');
    expect(pastOffer('/dashboard?entity=a')).toBe('/dashboard?entity=a');
    expect(pastOffer('//evil.example')).toBe('/');
  });
  it('the tab remembers it until the next sign-in, as a bare flag [red if: Back reopens the offer, or a later sign-in never offers]', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(enrolledHere(s)).toBe(false);
    markEnrolled(s);
    expect([enrolledHere(s), enrolledHere(s), [...m.values()]]).toEqual([true, true, ['1']]);
    forgetEnrolled(s);
    expect(enrolledHere(s)).toBe(false);
  });
});

describe('a set-up that had to sign in again', () => {
  it('is taken once [red if: the dialog reopens on every later visit]', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(takeSetup(s)).toBe(false);
    rememberSetup(s);
    expect([takeSetup(s), takeSetup(s)]).toEqual([true, false]);
  });
});

describe('Not now on this device', () => {
  it('is remembered once chosen [red if: the offer ignores the choice]', () => {
    const s = store();
    expect(offerDismissed(s)).toBe(false);
    dismissOffer(s);
    expect(offerDismissed(s)).toBe(true);
  });
  it('a store that refuses, or none, is not a dismissal and never throws [red if: sign-in breaks in a private window]', () => {
    expect(() => dismissOffer(refusing)).not.toThrow();
    expect(offerDismissed(refusing)).toBe(false);
    expect(offerDismissed(null)).toBe(false);
  });
});
