// POLY-234: parsers for `go version -m <binary>`, shared by the image tests that read a Go binary we ship.

/** The effective version of `mod` (a `=>` replacement wins), or null. */
export const effectiveMod = (out: string, mod: string): string | null => {
  const ls = out.split('\n');
  const q = mod.replace(/[.\/]/g, '\\$&');
  const i = ls.findIndex((l) => new RegExp(`^\\s*dep\\s+${q}\\s`).test(l));
  if (i < 0) return null;
  const rep = new RegExp(`^\\s*=>\\s+${q}\\s+(v\\S+)`).exec(ls[i + 1] ?? '');
  return rep ? rep[1]! : (new RegExp(`${q}\\s+(v\\S+)`).exec(ls[i]!)?.[1] ?? null);
};
/** The Go release the binary was compiled with (the first line, `<path>: go1.27.5`), or null. */
export const goVersion = (out: string): string | null => /^\S.*: go(\d+\.\d+(?:\.\d+)?)/.exec(out)?.[1] ?? null;
export const atLeast = (v: string, min: string) => {
  const a = v.replace(/^v/, '').split('.').map(Number), b = min.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};
