// POLY-313: cleanAccountName refuses the characters that draw nothing, and keeps the emoji presentation mark where it draws something.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NAME_BARE_MARK, NAME_CONTROLS, cleanAccountName } from './chart';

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

// The rule is written out in five places, because a CHECK cannot import: twice in 0072 (the CHECK and the count), here in chart.ts, in the
// custodial create body and in the import strip. Each copy is read as text and compared code point by code point.
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const text = (rel: string) => readFileSync(ROOT + rel, 'utf8');
/** A character class body, in the JavaScript or the PostgreSQL spelling, as its sorted code points. */
function points(body: string): number[] {
  const out: number[] = [];
  const tok = [...body.matchAll(/\\x([0-9a-fA-F]{2})|\\u\{([0-9a-fA-F]+)\}|\\U([0-9A-Fa-f]{8})|\\u([0-9a-fA-F]{4})|(-)|([0-9#*])/g)];
  for (let i = 0; i < tok.length; i++) {
    const v = (t: RegExpMatchArray) => (t[6] !== undefined ? t[6].codePointAt(0)! : parseInt(t[1] ?? t[2] ?? t[3] ?? t[4]!, 16));
    if (tok[i]![5] !== undefined) continue;
    if (tok[i + 1]?.[5] !== undefined) { for (let c = v(tok[i]!); c <= v(tok[i + 2]!); c++) out.push(c); i += 2; } else out.push(v(tok[i]!));
  }
  return out.sort((a, b) => a - b);
}
const all = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[1]!);
const SQL = text('packages/db/migrations/0072_account_name_invisibles.sql');
const WEB = text('apps/web/src/lib/api/schemas.ts');
const LINK = text('packages/import/src/link.ts');

describe('the copies of the rule are one rule', () => {
  const bases = [
    ...all(SQL, /\(\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
    ...all(NAME_BARE_MARK.source, /\(\?:\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
    ...all(WEB, /\(\?:\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
    ...all(LINK, /\(\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
  ].map(points);
  it('the symbols the mark may follow: five copies, equal, 207 code points and the twelve keycap bases', () => {
    expect(bases.length).toBe(5);
    expect(bases[0]!.length).toBe(207 + 12);
    for (const b of bases.slice(1)) expect(b).toEqual(bases[0]);
  });
  it('each of them is a symbol whose default drawing is the plain one, and no emoji that draws as an emoji is among them', () => {
    for (const c of bases[0]!.filter((n) => n > 0x7f)) {
      const ch = String.fromCodePoint(c);
      expect(/\p{Emoji}/u.test(ch) && !/\p{Emoji_Presentation}/u.test(ch), c.toString(16)).toBe(true);
    }
  });
  it('the refused class: the CHECK, the package, the custodial body and the import strip hold the same characters above the controls', () => {
    const above = (b: string) => points(b).filter((n) => n > 0x9f);
    const sql = all(SQL, /CHECK \(name !~ '\[([^\]]+)\]'/g);
    const web = all(WEB, /\.regex\(\/\^\[\^([^\]]+)\]\*\$\/u\)\n  \/\/ POLY-313/g);
    const link = all(LINK, /INSTITUTION_REFUSED = \/\[([^\]]+)\]/g);
    expect([sql.length, web.length, link.length]).toEqual([1, 1, 1]);
    const mine = above(NAME_CONTROLS.source.slice(1, -1));
    expect(mine.length).toBe(437);
    for (const other of [sql[0]!, web[0]!, link[0]!]) expect(above(other)).toEqual(mine);
  });
  it('the count in 0072 looks for every character 0072 adds to the class', () => {
    const count = points(all(SQL, /WHERE a\.name ~ '\[([^\]]+)\]'/g)[0]!);
    const old = points(String.raw`\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff`);
    const now = points(all(SQL, /CHECK \(name !~ '\[([^\]]+)\]'/g)[0]!).filter((n) => n > 0x9f);
    for (const c of now.filter((n) => !old.includes(n))) expect(count.includes(c), c.toString(16)).toBe(true);
  });
});
