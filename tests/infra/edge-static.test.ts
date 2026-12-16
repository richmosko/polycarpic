// POLY-138 (ruling d5ead294), the static tests: R6 (Postgres hold and pin), R7 (no Go checksum bypass), R8 (renovate.json),
// R9 (.dockerignore test names). No Docker, no network. Each test names the mutation that turns it red.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const lines = (rel: string) => read(rel).split('\n');

describe('R6: the Postgres image runs the minor its tag names', () => {
  const FROM_17_12 = 'FROM postgres:17.12@sha256:b60e90042aa6b8dbecd58e224b3e36114dbf8ad754465264c2476ad58a86e45c';
  const hold = /apt-mark hold "?postgresql-\$PG_MAJOR"? "?postgresql-client-\$PG_MAJOR"?/;
  it('infra/postgres/Dockerfile FROM is 17.12 at the ruled index digest', () => {
    expect(lines('infra/postgres/Dockerfile').find((l) => l.startsWith('FROM '))).toBe(FROM_17_12); // red: still 17.10 or another digest
  });
  it('infra/postgres/Dockerfile: the hold comes before apt-get upgrade, in the same RUN', () => {
    const run = read('infra/postgres/Dockerfile').split(/\n(?=[A-Z]+ )/).find((i) => /apt-get upgrade/.test(i)) ?? '';
    expect(run.startsWith('RUN '), 'the upgrade is in a RUN').toBe(true);
    const h = run.search(hold), u = run.indexOf('apt-get upgrade');
    expect(h, 'a hold on postgresql-$PG_MAJOR and postgresql-client-$PG_MAJOR').toBeGreaterThanOrEqual(0); // red: no hold
    expect(h).toBeLessThan(u); // red: the hold sits after the upgrade
  });
  it('infra/postgres/Dockerfile still upgrades (OS fixes land on the weekly rebuild), and installs age pinned', () => {
    expect(read('infra/postgres/Dockerfile')).toMatch(/apt-get upgrade -y/); // red: the upgrade dropped
    expect(read('infra/postgres/Dockerfile')).toMatch(/age=1\.2\.1-1\+b5/);
  });
  it('tests/db/docker/Dockerfile: the same hold comes before the pgtap install', () => {
    const run = read('tests/db/docker/Dockerfile').split(/\n(?=[A-Z]+ )/).find((i) => /postgresql-17-pgtap/.test(i)) ?? '';
    const h = run.search(hold), i = run.indexOf('apt-get install');
    expect(h, 'a hold in the pgtap RUN').toBeGreaterThanOrEqual(0); // red: no hold (pgtap would move the server to the newest minor)
    expect(h).toBeLessThan(i);
  });
  it('the pgtap image is built from the same FROM line (one owner of the pin)', () => {
    expect(read('tests/db/docker/Dockerfile')).toMatch(/^ARG PG_BASE\nFROM \$\{PG_BASE\}$/m);
  });
});

describe('R7: nothing in the Caddy build disables Go checksum verification', () => {
  it.each(['GOSUMDB', 'GONOSUMDB', 'GONOSUMCHECK', 'GONOVERIFY', 'GOPRIVATE', 'GOINSECURE', 'GOFLAGS', '-insecure'])(
    'infra/caddy/Dockerfile does not contain %s', (tok) => {
      const code = lines('infra/caddy/Dockerfile').filter((l) => !l.trim().startsWith('#')).join('\n');
      expect(code.includes(tok), tok).toBe(false); // red: any of these added to the Dockerfile (mutation run: GOFLAGS=-mod=mod)
    });
  it('the build still stages xcaddy with the x/net replacement (the mechanism the property test lets us remove later)', () => {
    expect(read('infra/caddy/Dockerfile')).toMatch(/xcaddy build v2\.11\.9 --replace golang\.org\/x\/net=golang\.org\/x\/net@v0\.64\.0 /); // red: a lower x/net (CVE-2026-97044, CVE-2026-97047)
  });
  it('the build also replaces klauspost/compress with v1.20.2 (CVE-2026-116591)', () => {
    const code = lines('infra/caddy/Dockerfile').filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(code).toMatch(/xcaddy build v2\.11\.9 .*--replace github\.com\/klauspost\/compress=github\.com\/klauspost\/compress@v1\.20\.2 /); // red: the replace taken out
  });
});

describe('Addendum 2: the Caddy FROM lines take the re-pushed 2.11.9 digests', () => {
  const froms = () => lines('infra/caddy/Dockerfile').filter((l) => l.startsWith('FROM '));
  it('builder FROM is caddy:2.11.9-builder@sha256:409a9e51… (the re-push carrying Go 1.27.5)', () => {
    expect(froms()[0]).toBe('FROM caddy:2.11.9-builder@sha256:409a9e515de42fb07fda78ac23b0c37f75d6a039858c399cad3de5c1c97eeeeb AS build'); // red: still f9beaa5d… (Go 1.27.4)
  });
  it('runtime FROM is caddy:2.11.9@sha256:4851e54a…', () => {
    expect(froms()[1]).toBe('FROM caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b'); // red: still 0c2243ef…
  });
});

describe('POLY-174i: the Caddy runtime stage raises OpenSSL and busybox to the fixed Alpine releases (CVE-2026-124709, CVE-2026-140044)', () => {
  // A floor, not an exact pin: Alpine's index keeps one version per branch, so `=` stops resolving at the next release.
  const WANT = "RUN apk add --no-cache 'libcrypto3>=3.5.9-r2' 'libssl3>=3.5.9-r2' 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'";
  const finalStage = (text: string) => {
    const code = text.split('\n').filter((l) => !l.trim().startsWith('#'));
    return code.slice(code.reduce((at, l, i) => (l.startsWith('FROM ') ? i : at), 0));
  };
  const apk = (text: string) => finalStage(text).filter((l) => /\bapk\b/.test(l));
  const real = () => read('infra/caddy/Dockerfile');
  it('the shipped stage has exactly that one apk line', () => {
    expect(apk(real())).toEqual([WANT]);
  });
  // The floor was added for this base. A new base goes red here, so whoever bumps it decides whether the line stays.
  const FLOOR_BASE = 'FROM caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b';
  const AGAIN = 'new base: drop the floor if it has OpenSSL >=3.5.9-r2 and busybox >=1.37.0-r32';
  const floorBase = (text: string) => expect(finalStage(text)[0], AGAIN).toBe(FLOOR_BASE);
  it('the floor is tied to the runtime base it was added for', () => {
    floorBase(real());
  });
  it('red: another runtime base digest, with the message', () => {
    const out = real().replace('@sha256:4851e54a', '@sha256:00000000');
    expect(out, 'the mutation changed nothing').not.toEqual(real());
    expect(() => floorBase(out)).toThrow(AGAIN);
  });
  it.each<[string, (t: string) => string]>([
    ['the line removed', (t) => t.replace(`${WANT}\n`, '')],
    ['the line moved to the build stage, which does not ship', (t) => t.replace(`${WANT}\n`, '').replace(' AS build\n', ` AS build\n${WANT}\n`)],
    ['a lower floor', (t) => t.replace('libssl3>=3.5.9-r2', 'libssl3>=3.5.9-r0')],
    ['a lower busybox floor', (t) => t.replace('ssl_client>=1.37.0-r32', 'ssl_client>=1.37.0-r31')],
    ['an unauthenticated install', (t) => t.replace('--no-cache', '--no-cache --allow-untrusted')],
    ['an added repository', (t) => t.replace('--no-cache', '--no-cache -X https://example.invalid/alpine/edge/main')],
    ['a swallowed failure', (t) => t.replace(WANT, `${WANT} || true`)],
  ])('red: %s', (_name, edit) => {
    const out = edit(real());
    expect(out, 'the mutation changed nothing').not.toEqual(real());
    expect(apk(out)).not.toEqual([WANT]);
  });
});

describe('POLY-234: rclone is built from pinned inputs (no release carries x/net 0.64.0 yet)', () => {
  const code = () => lines('infra/backup/tools.Dockerfile').filter((l) => !l.trim().startsWith('#')).join('\n');
  it.each([
    ['the Go toolchain by version and digest', 'FROM golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f AS build'],
    ['the rclone source release by version', 'ARG RCLONE_VERSION=v1.76.0'],
    ['the rclone source archive by SHA-256', 'ARG RCLONE_SHA256=fa2b2e4ae56c4f1b91102285b736596e2a028be77cb2aaa5a0df53f3a7fc5902'],
    ['the archive check', 'echo "$RCLONE_SHA256  /rclone.tgz" | sha256sum -c -'],
    ['x/net raised by version', 'go get golang.org/x/net@v0.64.0'],
    ['x/net by its module hash', 'grep -qxF "golang.org/x/net v0.64.0 h1:53ifrhEzp+ONK30skBCpjs0ucZyn/eIpWUhqQQjrFNM=" go.sum'],
  ])('pins %s', (_name, want) => {
    expect(code()).toContain(want); // red: the pin taken out or changed
  });
  it.each(['GOSUMDB', 'GONOSUMDB', 'GONOSUMCHECK', 'GONOVERIFY', 'GOPRIVATE', 'GOINSECURE', 'GOFLAGS', 'GOPROXY', 'GOTOOLCHAIN', '-insecure'])(
    'does not contain %s', (tok) => {
      expect(code().includes(tok), tok).toBe(false); // red: Go checksum verification or the toolchain pin weakened
    });
});

describe('R8: renovate.json', () => {
  const WANT = {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    enabledManagers: ['dockerfile', 'custom.regex'],
    includePaths: ['infra/postgres/Dockerfile', 'infra/caddy/Dockerfile'],
    minimumReleaseAge: '3 days',
    automerge: false,
    customManagers: [
      {
        customType: 'regex',
        managerFilePatterns: ['/^infra/postgres/Dockerfile$/'],
        matchStrings: ['\\bage=(?<currentValue>\\S+)'],
        depNameTemplate: 'age',
        datasourceTemplate: 'deb',
        versioningTemplate: 'deb',
        registryUrlTemplate: 'https://deb.debian.org/debian?suite=trixie&components=main&binaryArch=amd64',
      },
      {
        customType: 'regex',
        managerFilePatterns: ['/^infra/caddy/Dockerfile$/'],
        matchStrings: ['xcaddy build v(?<currentValue>\\d+\\.\\d+\\.\\d+)'],
        depNameTemplate: 'caddy',
        datasourceTemplate: 'docker',
      },
    ],
    packageRules: [
      { matchDatasources: ['docker'], matchDepNames: ['postgres'], allowedVersions: '<18', minimumReleaseAgeBehaviour: 'timestamp-optional' },
      { matchDepNames: ['caddy'], groupName: 'caddy' },
    ],
  };
  it('exists at the repo root and equals the ruled keys exactly', () => {
    expect(existsSync(join(ROOT, 'renovate.json'))).toBe(true); // red: no file
    expect(JSON.parse(read('renovate.json'))).toEqual(WANT); // red: any key drifts (a wider includePaths, automerge true, a shorter age)
  });
  it('there is one config, not two (.github/renovate.json would shadow it)', () => {
    expect(existsSync(join(ROOT, '.github', 'renovate.json'))).toBe(false);
  });
  it("the Postgres allowedVersions major is one below infra/postgres-major's", () => {
    const major = Number(read('infra/postgres-major').trim());
    const rule = JSON.parse(read('renovate.json')).packageRules.find((r: any) => r.matchDepNames?.includes('postgres'));
    expect(rule.allowedVersions).toBe(`<${major + 1}`); // red: the major moves in one file and not the other
  });
});

describe('R9: .dockerignore excludes every test name the lint counts', () => {
  const ign = () => lines('.dockerignore').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  it.each(['**/*.test.*', '**/*.spec.*', 'packages/secrets/**/*.test.*', 'packages/secrets/**/*.spec.*'])('has %s', (want) => {
    expect(ign()).toContain(want); // red: the line is missing
  });
  it.each(['**/*.test.ts', 'packages/secrets/**/*.test.ts'])('the narrower %s is replaced, not kept beside', (old) => {
    expect(ign()).not.toContain(old);
  });
  it('both packages/secrets/** lines come after the !packages/secrets negation', () => {
    const l = ign(), neg = l.indexOf('!packages/secrets');
    expect(neg, 'the negation exists').toBeGreaterThanOrEqual(0);
    for (const want of ['packages/secrets/**/*.test.*', 'packages/secrets/**/*.spec.*']) {
      expect(l.indexOf(want), want).toBeGreaterThan(neg); // red: before the negation (the later rule wins), or missing (-1)
    }
  });
});
