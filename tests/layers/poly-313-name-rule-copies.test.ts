// POLY-313: the account-name rule is written out in five places, and this file reads each as text and compares them.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The rule is written out in five places, because a CHECK cannot import: twice in 0072 (the CHECK and the count), in the package's chart.ts, in the
// custodial create body and in the import strip. Each copy is read as text and compared code point by code point.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const text = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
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
const CHART = text('packages/ledger/src/chart.ts');
const CHART_CLASS = all(CHART, /NAME_CONTROLS = \/\[([^\]]+)\]\/u;/g);

describe('the copies of the rule are one rule', () => {
  const bases = [
    ...all(SQL, /\(\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
    ...all(CHART, /\(\?:\^\|\[\^(0-9#\*[^\]]+)\]\)\\ufe0f/g),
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
    expect(CHART_CLASS.length).toBe(1);
    const mine = above(CHART_CLASS[0]!);
    expect(mine.length).toBe(437);
    for (const other of [sql[0]!, web[0]!, link[0]!]) expect(above(other)).toEqual(mine);
  });
  it('the count in 0072 looks for every character 0072 adds to the class', () => {
    const count = points(all(SQL, /WHERE a\.name ~ '\[([^\]]+)\]'/g)[0]!);
    const old = points(String.raw`\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff`);
    const now = points(all(SQL, /CHECK \(name !~ '\[([^\]]+)\]'/g)[0]!).filter((n) => n > 0x9f);
    for (const c of now.filter((n) => !old.includes(n))) expect(count.includes(c), c.toString(16)).toBe(true);
  });
  it('the keycap arm: the CHECK, the count, the package and the custodial body spell it alike, and the import strip drops the same mark', () => {
    const arm = String.raw`[0-9#*]\ufe0f($|[^\u20e3])`;
    const armJs = String.raw`[0-9#*]\ufe0f(?:$|[^\u20e3])`;
    expect(SQL.split(arm).length - 1).toBe(2);
    expect(CHART.split(armJs).length - 1).toBe(1);
    expect(WEB.split(armJs).length - 1).toBe(1);
    expect(LINK.split(String.raw`([0-9#*])\ufe0f(?!\u20e3)`).length - 1).toBe(1);
  });
});
