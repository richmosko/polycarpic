# POLY-188 security review (seceng)

**Verdict at fff03b1a8: pass.** Code read at ac1a749e2 (`scripts/layers/plugin.mjs`, `scripts/layers/generate.mjs`, `layers.json`);
tests read at fff03b1a8, against the ruling at 61434834d.

| Axis | Result | Evidence |
|---|---|---|
| F8 dynamic EXECUTE, both modes | met | 12 anchors, 3 permitted forms and the exact text as ruled. A probe through the real rule refused 7 of 7 variants beyond the test rows: `EXECUTE(` after THEN, a variable after EXCEPTION…THEN, `IN/*c*/EXECUTE`, OPEN … NO SCROLL FOR, RETURN QUERY across a newline, lower case after CASE…THEN, and `'EXE' + 'CUTE'` folded. It passed GRANT EXECUTE ON, a plain literal and prose. |
| Existing sites | met | The tree probe over 726 files shows exactly the 5 ruled sites, all in the 2 exempt paths. |
| Exemption | met | The two exact paths, the EXECUTE check only, refusal texts per §1. Since ac1a749e2 the block follows every restrictions block; a packages/auth entry is tested. |
| F3 fold in mode `all` | met | The outermost `+` is folded, and each part is still read alone. The tree shows 0 new refusals. |
| F11 slot anchor | met | The §3 regex is word for word. 12 refused and 9 pass rows run in three shapes. qa showed 6 rows red with `(?!\s*=)` removed. W2's pass row stays. |
| L-2 pin | met | A real pg.Pool over a stub; identity via `Object.getPrototypeOf(pg.Pool)`; mocks refused by scan; the no-err control is present. |
| SECURITY 4.3 | updated | 215a45e09, read against 9338c3ea8. ac1a749e2 changes no stated rule. |

Not run by me: the test suites. Builder and qa report tests/layers plus the pg-pool file green at ac1a749e2 and fff03b1a8.
