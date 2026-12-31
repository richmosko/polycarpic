// POLY-313: cleanAccountName refuses the characters that draw nothing, and keeps the emoji presentation mark where it draws something.
import { describe, expect, it } from 'vitest';
import { cleanAccountName } from './chart';

const cp = (n: number) => String.fromCodePoint(n);
const FE0F = cp(0xfe0f);
const MSG = 'name takes no control, bidirectional or invisible characters';
const refusedWith = (name: string) => { try { cleanAccountName(name); return null; } catch (e: any) { return { code: e.code, message: e.message }; } };

describe('cleanAccountName, the wider class', () => {
  it.each([0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2061, 0x2062, 0x2063, 0x2064, 0x3164, 0xffa0, 0xfe00, 0xfe07, 0xfe0e, 0xe0000, 0xe0041, 0xe007f, 0x180b, 0x180c, 0x180d, 0x180f, 0x206a, 0x206f, 0x2800, 0xfff9, 0xfffb, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a, 0xe0100, 0xe01ef])('U+%s inside a name is bad_name', (n) => {
    expect(refusedWith(`Boat${cp(n)}Loan`)).toEqual({ code: 'bad_name', message: MSG });
  });
  it.each([`Cash${FE0F}`, `${FE0F}Cash`, `Cash ${FE0F}x`, `${cp(0x2708)}${FE0F}${FE0F} Trip`, `${cp(0x1f3e6)}${FE0F} Bank`, `${cp(0x2701)}${FE0F} Cut`, `${cp(0x1f44d)}${cp(0x1f3fd)}${FE0F}`, `Caf${cp(0xe9)}${FE0F}`, `${cp(0x9280)}${FE0F}`, `Plan 1${FE0F} x`, `Plan 1${FE0F}`, `#${FE0F}x`, `*${FE0F}`])('the mark where it draws nothing is bad_name: %j', (name) => {
    expect(refusedWith(name)).toEqual({ code: 'bad_name', message: MSG });
  });
  it.each([`${cp(0x2708)}${FE0F} Travel`, `${cp(0x2764)}${FE0F} Gifts`, `Travel ${cp(0x2708)}${FE0F}`, `${cp(0x1f3d6)}${FE0F} Beach`, `${cp(0xa9)}${FE0F} Rights`, `1${FE0F}${cp(0x20e3)} Checking`, `#${FE0F}${cp(0x20e3)} Tagged`, `*${FE0F}${cp(0x20e3)}`, `Zo${cp(0x200d)}e`, `${cp(0x1f3e6)} Bank`, 'Plain name'])('a name that draws every character is kept: %j', (name) => {
    expect(cleanAccountName(name)).toBe(name);
  });
});
