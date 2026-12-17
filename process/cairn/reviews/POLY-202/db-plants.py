import subprocess, re
T='tests/db/import-couple-staging.test.ts'
plants=[
 ('D1 2h not registered', 'packages/import/src/personas/index.ts', "'fake-persona-2h': persona2h,", "", 'two Persons, a Household'),
 ('D2 ingest drops a row', 'packages/import/src/ingest.ts', "for (const t of txns) {", "for (const t of txns.slice(1)) {", 'two Persons, a Household'),
 ('D3 a Person leaks', T, "    expect(await listed(ann)).toEqual([personA, household].sort());", "    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${personB}', '${ann.id}', 'viewer')`, H.db);\n    expect(await listed(ann)).toEqual([personA, household].sort());", 'neither person sees'),
 ('D4 no further Person', 'packages/tenancy/src/entities.ts', "['person', 'trust', 'business', 'household', 'holding']", "['trust', 'business', 'household', 'holding']", 'route A'),
]
for name,f,old,new,pat in plants:
    src=open(f).read(); assert old in src, name
    open(f,'w').write(src.replace(old,new,1))
    try:
        r=subprocess.run(['pnpm','exec','vitest','run','-c','tests/db/vitest.config.ts',T],capture_output=True,text=True,timeout=300)
        out=r.stdout+r.stderr
        fails=[l.strip()[:110] for l in out.splitlines() if l.strip().startswith('×') or 'FAIL ' in l]
        print(name,'| exit',r.returncode,'|',re.findall(r'Tests .*',out)[-1:] , '|', [x for x in fails if pat in x][:1])
    finally:
        open(f,'w').write(src)
