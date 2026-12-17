import subprocess, sys, json
P='packages/import/src/personas/'
C=P+'couple.test.ts'
ONLY=sys.argv[1:]
plants=[
 ('P1 pin', P+'persona-1.ts', "amountCents: -185_000", "amountCents: -185_001", P+'persona-1-pin.test.ts', 'hash to the value'),
 ('P2 registration', P+'index.ts', None, None, C, 'PERSONAS registers'),
 ('P3 person card', P+'persona-2b.ts', "accountRef: CRD, payees", "accountRef: CHK, payees", C, 'each Person has their own salary'),
 ('P4 household groceries', P+'persona-2h.ts', "'FOOD_AND_DRINK_GROCERIES'", "'FOOD_AND_DRINK_OTHER'", C, 'the Household has a joint'),
 ('P5 contribution one side', P+'cross.ts', "t.arrives !== false && !isWeekend(date)", "t.arrives !== false && t.id !== 'a-to-household' && !isWeekend(date)", C, "each person's contribution"),
 ('P6a rows amount', P+'cross.ts', "side: 'in', payee: t.to.payee, amountCents: t.amountCents", "side: 'in', payee: t.to.payee, amountCents: t.amountCents + 1", C, 'has a row on each side'),
 ('P6b fixture amount', P+'couple.ts', "in: leg(t.to, arrival, t.amountCents)", "in: leg(t.to, arrival, t.amountCents + 1)", C, 'both sides of every pair agree'),
 ('P7a lag unbounded', P+'cross.ts', "export const MAX_LAG_BUSINESS_DAYS = 3;\nconst LOOKBACK_CALENDAR_DAYS = 5;", "export const MAX_LAG_BUSINESS_DAYS = 5;\nconst LOOKBACK_CALENDAR_DAYS = 9;", C, 'the lag is 1 to 3'),
 ('P7b lag fixed', P+'cross.ts', "export const MIN_LAG_BUSINESS_DAYS = 1;", "export const MIN_LAG_BUSINESS_DAYS = 3;", C, 'the lag is 1 to 3'),
 ('P7c weekend send', P+'cross.ts', "if (isWeekend(date)) return [];\n  const out: string[] = [];\n  for (let k = 2; k >= 0; k--) {\n    const origin = addDays(date, -k);\n    if ((k === 0 || isWeekend(origin)) && rollToBusinessDay(origin) === date", "const out: string[] = [];\n  for (let k = 0; k >= 0; k--) {\n    const origin = addDays(date, -k);\n    if (origin === date", C, 'the lag is 1 to 3'),
 ('P7d weekend arrival', P+'cross.ts', "if (!isWeekend(d)) left -= 1;", "left -= 1;", C, 'the lag is 1 to 3'),
 ('P8 leg outside fixture', P+'cross.ts', "  return out;\n}\n", "  if (persona === 'fake-persona-2b' && ref === 'p2b-chk' && date === '2026-03-11') out.push({ key: 'x', transferId: 'x', side: 'in', payee: 'x', amountCents: 999 });\n  return out;\n}\n", C, 'every transfer-category row'),
 ('P9 same amount', P+'couple-book.ts', "amountCents: 25_000,\n      schedule: { every: 'month', day: 13 }", "amountCents: 25_001,\n      schedule: { every: 'month', day: 13 }", C, 'sameAmountOneWeek'),
 ('P10a lost arrives in rows', P+'cross.ts', "t.arrives !== false && !isWeekend(date)", "!isWeekend(date)", C, 'neverArrives'),
 ('P10b window gap', P+'couple-book.ts', "every('2020-01-08', 28,", "every('2020-01-08', 35,", C, 'neverArrives'),
 ('P10c amount shared', P+'couple-book.ts', "amountCents: 3_750,", "amountCents: 21_500,", C, 'neverArrives'),
 ('P11 between people', P+'couple-book.ts', "to: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'Transfer from Partner - Car' }", "to: { persona: PERSONA_2H, accountRef: R.hChk, payee: 'Transfer from Partner - Car' }", C, 'betweenPeople'),
 ('P12 both same week', P+'couple-book.ts', "amountCents: 220_000,\n      schedule: { every: 'month', day: 1 },\n    },\n    // One person", "amountCents: 220_000,\n      schedule: { every: 'month', day: 12 },\n    },\n    // One person", C, 'bothToHousehold'),
 ('P13 arrival-only range', P+'generate.ts', "for (let t = from; t <= to; t += DAY) out.push(...rowsOn(profile, ref, iso(t)));", "for (let t = from; t <= to; t += DAY) out.push(...rowsOn(profile, ref, iso(t)).filter((r) => from !== to || !String((r.payload as any).key).startsWith('x-')));", C, 'holds only the arrival'),
 ('P14 range-dependent', P+'generate.ts', "for (let t = from; t <= to; t += DAY) out.push", "for (let t = from + DAY; t <= to; t += DAY) out.push", C, 'overlapping ranges'),
 ('P15a seed ignored', P+'calendar.ts', "update([seed, ...labels]", "update(['x', ...labels]", C, 'the same seed gives identical'),
 ('P15b random', P+'calendar.ts', "return d.readUIntBE(0, 6) / 2 ** 48;", "return Math.random();", C, 'the same seed gives identical'),
 ('N1 same day lags', P+'couple-book.ts', "lagBusinessDays: 0,", "lagBusinessDays: 1,", C, 'sameDay:'),
 ('N2 month end inside month', P+'couple-book.ts', "String(daysInMonth(y, m)).padStart(2, '0')", "'20'", C, 'monthEnd:'),
 ('N3a groups missing', P+'couple.ts', "groups: Object.freeze(groupsOf(pairs, payeeOf))", "groups: Object.freeze([])", C, 'interchangeable groups'),
 ('N3b group of strangers', P+'couple.ts', "  return out.sort((a, b) =>", "  out.push([pairs[Math.floor(pairs.length / 2)]!, pairs[Math.floor(pairs.length / 2) + 100]!]);\n  return out.sort((a, b) =>", C, 'interchangeable groups'),
 ('N3c amount ignored', P+'couple.ts', "const k = `${p.in.provider}|${p.in.accountRef}|${p.in.amountCents}|${payeeOf.get(p)}`;", "const k = `${p.in.provider}|${p.in.accountRef}|${payeeOf.get(p)}`;", C, 'interchangeable groups'),
 ('N4a shared key', P+'cross.ts', "update([book.seed, side, t.id, origin].join('|'))", "update([book.seed, t.id, origin].join('|'))", C, 'stored payload names'),
 ('N4b id in key', P+'cross.ts', "`x-${createHash('sha256').update([book.seed, side, t.id, origin].join('|')).digest('hex').slice(0, 12)}`", "`x-${side}-${t.id}@${origin}`", C, 'stored payload names'),
 ('P16 drift', P+'persona-2h.ts', "amountCents: -265_000", "amountCents: -565_000", C, 'no account drifts'),
]
res=[]
for name,f,old,new,test,pat in plants:
    if ONLY and name.split()[0] not in ONLY: continue
    src=open(f).read()
    if name.startswith('P2'):
        import re
        m=re.search(r"'fake-persona-2h': persona2h,?\s*", src)
        assert m, name
        planted=src[:m.start()]+src[m.end():]
    else:
        assert src.count(old)>=1, (name, old)
        planted=src.replace(old,new,-1 if name.startswith('P3') else 1)
    open(f,'w').write(planted)
    try:
        r=subprocess.run(['npx','vitest','run','--root','packages/import',test.replace('packages/import/',''),'-t',pat],capture_output=True,text=True,timeout=120)
        out=r.stdout+r.stderr
        failed=' failed' in out and r.returncode!=0
        ran=('passed' in out or 'failed' in out)
        res.append((name, 'RED' if failed else ('GREEN (plant survived)' if ran else 'NO RUN'), pat))
    finally:
        open(f,'w').write(src)
for x in res: print(*x, sep=' | ')
