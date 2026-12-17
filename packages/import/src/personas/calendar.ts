// The persona generator's date arithmetic and seeded draws. Pure: no clock, no Math.random. Every draw is a hash of (seed, labels).
import { createHash } from 'node:crypto';
import type { Schedule } from './profile.ts';

export const DAY = 86_400_000;
export const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const ms = (d: string): number => Date.parse(`${d}T00:00:00Z`);
export const addDays = (date: string, n: number): string => iso(ms(date) + n * DAY);
export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const ymd = (date: string): [number, number, number] => [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
/** Signed integer cents as a decimal string. */
export const cents = (n: number): string => `${n < 0 ? '-' : ''}${Math.trunc(Math.abs(n) / 100)}.${String(Math.abs(n) % 100).padStart(2, '0')}`;
export const isWeekend = (date: string): boolean => {
  const wd = new Date(ms(date)).getUTCDay();
  return wd === 0 || wd === 6;
};

/** A uniform draw in [0, 1) from the hash of its labels. */
export function draw(seed: string, ...labels: string[]): number {
  const d = createHash('sha256').update([seed, ...labels].join('|')).digest();
  return d.readUIntBE(0, 6) / 2 ** 48;
}
export const pick = (n: number, u: number): number => Math.min(n - 1, Math.floor(u * n));
/** An integer in [lo, hi], inclusive. */
export const between = (lo: number, hi: number, u: number): number => lo + pick(hi - lo + 1, u);

/** Whether a schedule lands on `date`. A monthly schedule's day moves by up to `jitterDays`, drawn from `seed` per month. */
export function lands(seed: string, key: string, s: Schedule, jitterDays: number, date: string): boolean {
  const [y, m, d] = ymd(date);
  const dim = daysInMonth(y, m);
  switch (s.every) {
    case 'month': {
      const jit = jitterDays ? between(-jitterDays, jitterDays, draw(seed, 'day', key, date.slice(0, 7))) : 0;
      return d === Math.min(dim, Math.max(1, s.day + jit));
    }
    case 'semimonthly':
      return s.days.some((x) => d === Math.min(dim, x));
    case 'biweekly':
      return ((((ms(date) - ms(s.anchor)) / DAY) % 14) + 14) % 14 === 0;
    case 'week':
      return new Date(ms(date)).getUTCDay() === s.weekday;
  }
}
