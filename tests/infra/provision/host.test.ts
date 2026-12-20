// POLY-97 R4, R5 (host stage), R6 H1–H15, R10: infra/provision.sh --stage host and infra/provision-check.sh in the dry-run box.
// Real: users, ownership, modes, ACLs, file generation, `sshd -T`. Faked: volume, packages, services, Docker, Backblaze (tests/infra/provision/fakes).
// Every planted-fault test names the check id, the found value and the `— fix:` clause (R4's output contract).
// Database checks (D1–D6) and the summary lines that need a running Postgres are in provision-db.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CAPS, BUCKET, COMPLETE, FX, HOST, HOST_ARGS, ROOT, CHECK, b2Fixture, build, check, failLine, find, last, lines, makeComplete, makeHost, run } from './box.ts';

const ENTER = `ssh-keygen -q -t ed25519 -N '' -f /root/k; sed "s|__SSH_PUBLIC_KEY__|$(cat /root/k.pub)|" /repo/infra/hetzner/cloud-init.yaml > /tmp/ci.yaml; python3 /harness/apply-cloud-init.py /tmp/ci.yaml;`;
const HOSTRUN = `bash /repo/infra/provision.sh ${HOST_ARGS}`;
const rc = '; echo "rc=$?"';

// A failed setup fails every test with its own message (not "skipped"), so the red run counts each test.
let setupError: string | null = null;
beforeAll(() => {
  try {
    build();
    const h = makeHost();
    if (h.code !== 0) throw new Error(`the host stage did not complete on the fake box (rc ${h.code}): ${h.all.slice(-900)}`);
    const c = makeComplete();
    if (c.code !== 0) throw new Error(`planting the complete box failed: ${c.all.slice(-600)}`);
  } catch (e) { setupError = String((e as Error).message); }
}, 600_000);
// The F3 tests do not use the shared snapshots: they run even when that setup fails, so each names its own reason.
beforeEach(({ task }) => { if (setupError && !task.name.startsWith('F3')) throw new Error(setupError); });

describe('provision.sh host stage (R5)', () => {
  it('a second run changes nothing and says so per stage; files, modes and mtimes are identical and no volume verb is called', () => {
    const snap = `find /etc/polycarpic /etc/docker /etc/crypttab /etc/fstab /srv /var/lib/polycarpic -printf '%p %m %u:%g %s %T@\\n' | sort | sha256sum`;
    const r = run(`${ENTER} ${HOSTRUN} >/dev/null 2>&1; ${snap}; : > /var/fake-state/calls.log; ${HOSTRUN} > /tmp/second.out 2>&1; echo "rc=$?"; cat /tmp/second.out; ${snap}; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^(cryptsetup luksFormat|mkfs)'`);
    const [pre, , ...rest] = r.out.trim().split('\n');
    const post = rest[rest.length - 2];
    expect(r.out).toMatch(/rc=0/);
    expect(r.out).toMatch(/no changes/i);
    expect(r.out).not.toMatch(/^change: /m);
    expect(post).toBe(pre);
    expect(rest[rest.length - 1]).toBe('0');
  });

  // POLY-104 F3 (first real box): `apt-cache ... | awk '{...; exit}'` under pipefail. awk leaves at the first match, apt-cache keeps writing and dies of SIGPIPE.
  it('F3: the host stage completes when apt-cache is still writing after the wanted version (exit 141 = apt-cache killed by SIGPIPE)', () => {
    const want = readFileSync(join(ROOT, 'infra', 'deploy', 'compose-version'), 'utf8').trim();
    const r = run(`${ENTER} ${HOSTRUN} > /tmp/o 2>&1${rc}; tail -n 5 /tmp/o; grep -E '^apt-get .*install.*docker-compose-plugin=' /var/fake-state/calls.log`);
    expect(r.out.split('\n')[0], `provision.sh must exit 0; 141 means a pipe reader left early and apt-cache died of SIGPIPE under pipefail:\n${r.out}`).toBe('rc=0');
    expect(r.out).toContain(`docker-compose-plugin=${want}-`);
  });

  it('F3 harness: awk is gawk as on the box, and the fake apt-cache dies of SIGPIPE (141) when awk or another reader leaves early', () => {
    const r = run(`awk --version | head -n 1 | grep -o '^GNU Awk'; apt-cache madison docker-compose-plugin | wc -l; apt-cache madison docker-compose-plugin | awk '{ exit }'; echo "awk \${PIPESTATUS[0]}"; for v in madison policy; do apt-cache $v docker-compose-plugin | head -n 1 > /dev/null; echo "$v \${PIPESTATUS[0]}"; done`);
    expect(r.out.trim().split('\n')).toEqual(['GNU Awk', '50', 'awk 141', 'madison 141', 'policy 141']);
  });

  // The complete box needs a finished host stage, so while F3 stands this one cannot reach H25; once madison is fixed it tests H25 itself.
  it('F3 same shape: provision-check H25 passes a complete box when apt-cache policy is still writing after the first download.docker.com line', () => {
    if (setupError) throw new Error(setupError);
    const r = run(`${b2Fixture({})}\n${CHECK}`, { image: COMPLETE });
    expect(find(r.out, 'FAIL', 'H25')?.text, 'a false FAIL: grep -q left early and pipefail reported the SIGPIPE of apt-cache').toBeUndefined();
    expect(find(r.out, 'PASS', 'H25'), r.out.slice(-800)).toBeDefined();
  });

  it('installs Docker Engine and the compose plugin from Docker\'s apt repository, only after the key fingerprint matches the pinned one', () => {
    const src = readFileSync(join(ROOT, 'infra', 'provision.sh'), 'utf8');
    expect(src).toContain('9DC858229FC7DD38854AE2D88D81803C0EBFCD88'); // Docker's published release-key fingerprint, pinned in the script
    const r = run(`${ENTER} ${HOSTRUN}; grep -E '^apt-get .*install' /var/fake-state/calls.log`);
    expect(r.out).toMatch(/docker-ce/);
    expect(r.out).toMatch(/docker-compose-plugin/);
  });

  // ---- G10 / S40 (ruling f5a62e3c, f887180d): exactly one Compose, the version in infra/deploy/compose-version, held alone ----
  const WANT = readFileSync(join(ROOT, 'infra', 'deploy', 'compose-version'), 'utf8').trim();
  const composeCalls = `grep -E '^(apt-get|apt-mark) ' /var/fake-state/calls.log`;

  it('G10 provision: installs docker-compose-plugin at exactly the file\'s version and holds that one package alone (never docker-ce, containerd or runc)', () => {
    const r = run(`${ENTER} ${HOSTRUN} > /dev/null 2>&1; ${composeCalls}`);
    expect(r.out, 'an exact-version install').toMatch(new RegExp(`^apt-get .*install.* docker-compose-plugin=${WANT.replace(/\./g, '\\.')}-`, 'm'));
    const holds = r.out.split('\n').filter((l) => l.startsWith('apt-mark hold'));
    expect(holds.length, 'one hold').toBe(1);
    expect(holds[0]).toMatch(/^apt-mark hold docker-compose-plugin$/);
    expect(r.out, 'no other package is held').not.toMatch(/apt-mark hold .*(docker-ce|containerd|runc|docker-ce-cli)/);
  });

  it('G10 provision: a newer plugin already installed (and held) is brought down to the version with the downgrade flags, then held; a rerun changes nothing', () => {
    const r = run(`${ENTER} echo 5.8.0-1~ubuntu.24.04~noble > /var/fake-state/compose-installed; echo docker-compose-plugin > /var/fake-state/holds; ${HOSTRUN} > /dev/null 2>&1; ${composeCalls}`);
    expect(r.out).toMatch(/apt-mark unhold docker-compose-plugin/);
    expect(r.out).toMatch(/--allow-downgrades/);
    expect(r.out).toMatch(/--allow-change-held-packages/);
    expect(r.out).toMatch(new RegExp(`docker-compose-plugin=${WANT.replace(/\./g, '\\.')}-`));
    const again = run(`${ENTER} ${HOSTRUN} > /dev/null 2>&1; : > /var/fake-state/calls.log; ${HOSTRUN} > /dev/null 2>&1; grep -c 'docker-compose-plugin=' /var/fake-state/calls.log || true`);
    expect(again.out.trim().split('\n').pop(), 'a second run installs nothing').toBe('0');
  });

  it('G10 provision: a version Docker\'s repository does not list stops provision (never a newer one)', () => {
    const r = run(`${ENTER} echo "5.8.0 2.40.3" > /var/fake-state/compose-madison; ${HOSTRUN} 2>&1${rc}; grep -c 'docker-compose-plugin=' /var/fake-state/calls.log || true`);
    expect(r.out).not.toMatch(/rc=0/);
    expect(r.out.trim().split('\n').pop(), 'no other version was installed').toBe('0');
  });

  it('G10 provision-check: a complete box passes the Compose check; another major, another patch, an unheld package, Ubuntu\'s package, a plugin under /root/.docker/cli-plugins and the two users answering differently each FAIL it', () => {
    const fail = (setup: string) => {
      const r = run(`${b2Fixture({})}\n${setup}; ${CHECK}${rc}`, { image: COMPLETE });
      return lines(r.out).filter((l) => l.kind === 'FAIL' && /compose/i.test(l.text));
    };
    expect(fail(':'), 'the complete box fails the compose check').toEqual([]);
    for (const [label, setup] of [
      ['another major', 'echo 2.40.3 > /var/fake-state/compose-version'],
      ['another patch', 'echo 5.7.0 > /var/fake-state/compose-version'],
      ['an unheld package', ': > /var/fake-state/holds'],
      ['Ubuntu\'s package', 'echo http://archive.ubuntu.com/ubuntu > /var/fake-state/compose-origin'],
      ['a plugin under /root/.docker/cli-plugins', 'mkdir -p /root/.docker/cli-plugins && : > /root/.docker/cli-plugins/docker-compose'],
      ['the render user answering differently', 'echo 5.8.0 > /var/fake-state/compose-version-render; chmod 0644 /var/fake-state/compose-version-render'],
      ['a failing compose', ': > /var/fake-state/compose-fails'],
    ] as const) expect(fail(setup).length, label).toBeGreaterThan(0);
  });

  // POLY-104 F9 (first real box): H25 made the render user's HOME as root (mktemp -d, 0700), so uid 10020 could not read it and the check read 'none'.
  it('F9 harness: the fake compose, like the real one, fails for uid 10020 with a HOME it cannot search and answers with one it owns or that is not there', () => {
    const ask = 'setpriv --reuid 10020 --regid 10020 --clear-groups --no-new-privs -- docker compose version --short';
    const r = run(`d=$(mktemp -d); HOME="$d" ${ask} 2>&1${rc}; chown 10020:10020 "$d"; HOME="$d" ${ask}; HOME=/nonexistent ${ask}`);
    const want = readFileSync(join(ROOT, 'infra', 'deploy', 'compose-version'), 'utf8').trim();
    expect(r.out.trim().split('\n').slice(-4), r.out + r.err).toEqual(['unknown flag: --short', 'rc=125', want, want]);
    expect(r.out).toContain('/.docker/config.json: permission denied');
  });

  it('F9: provision-check H25 on a complete box asks the render user with a HOME that user can read, and passes', () => {
    const r = run(`${b2Fixture({})}\n${CHECK}`, { image: COMPLETE });
    expect(find(r.out, 'FAIL', 'H25')?.text, 'the render user answered nothing: its HOME is not readable by uid 10020').toBeUndefined();
    expect(find(r.out, 'PASS', 'H25'), r.out.slice(-800)).toBeDefined();
  });

  it('refuses a Docker key whose fingerprint differs: exit non-zero, says fingerprint, installs no docker package', () => {
    const r = run(`${ENTER} echo 0000000000000000000000000000000000000000 > /var/fake-state/docker-key-fpr; ${HOSTRUN} 2>&1${rc}; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^apt-get .*install.*docker-ce' || true`);
    expect(r.out).not.toMatch(/rc=0/);
    expect(r.out).toMatch(/fingerprint/i);
    expect(r.out.trim().split('\n').pop()).toBe('0');
  });

  it('writes /etc/docker/daemon.json with the R5 values', () => {
    const r = run('cat /etc/docker/daemon.json', { image: HOST });
    expect(JSON.parse(r.out)).toMatchObject({
      'live-restore': true, 'log-driver': 'json-file', 'log-opts': { 'max-size': '10m', 'max-file': '5' },
      'default-address-pools': [{ base: '10.200.0.0/16', size: 24 }], 'userland-proxy': false,
    });
  });

  it('turns on unattended upgrades with automatic reboot, and swap is off and absent from fstab', () => {
    const r = run(`apt-config dump | grep -E 'Unattended-Upgrade|Periodic'; echo ====; grep -c swap /etc/fstab || true`, { image: HOST });
    expect(r.out).toMatch(/APT::Periodic::Unattended-Upgrade "1"/);
    expect(r.out).toMatch(/Unattended-Upgrade::Automatic-Reboot "true"/);
    expect(r.out.split('====')[1]!.trim()).toBe('0');
  });

  it('formats the data volume LUKS2 with a random root-0400 key file, opens it as polycarpic-data, mounts /srv/polycarpic via crypttab and fstab', () => {
    const r = run(`stat -c '%a %U:%G %s' /etc/polycarpic/luks.key; grep -E 'luksFormat|luksOpen|open' /var/fake-state/calls.log; cat /etc/crypttab; cat /etc/fstab; cat /var/fake-state/mounted-src; cat /var/fake-state/volume`, { image: HOST });
    expect(r.out).toMatch(/^400 root:root \d+/m);
    expect(Number(r.out.match(/^400 root:root (\d+)/m)![1])).toBeGreaterThanOrEqual(32); // a random key, not an empty file
    expect(r.out).toMatch(/cryptsetup luksFormat .*(--type luks2|--type=luks2)/);
    expect(r.out).toMatch(/cryptsetup (luksOpen|open) .*polycarpic-data/);
    expect(r.out).toMatch(/^polycarpic-data\s+\S+\s+\/etc\/polycarpic\/luks\.key/m);
    expect(r.out).toMatch(/\/dev\/mapper\/polycarpic-data\s+\/srv\/polycarpic\s+ext4/);
    expect(r.out).toMatch(/\/dev\/mapper\/polycarpic-data\n/);
  });

  it('an existing LUKS header is opened, never reformatted', () => {
    const r = run(`${ENTER} echo luks > /var/fake-state/volume; ${HOSTRUN}${rc}; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^cryptsetup luksFormat' || true; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^cryptsetup (luksOpen|open)'`);
    expect(r.out).toMatch(/rc=0/);
    const [fmt, open] = r.out.trim().split('\n').slice(-2);
    expect(fmt).toBe('0');
    expect(Number(open)).toBeGreaterThanOrEqual(1);
  });

  it('a non-empty volume without a LUKS header stops the script (exit 1) and writes nothing', () => {
    const r = run(`${ENTER} echo foreign > /var/fake-state/volume; ${HOSTRUN} 2>&1${rc}; ls /etc/polycarpic/luks.key /srv/polycarpic/pg-prod 2>&1 | grep -c 'No such'; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^cryptsetup luksFormat' || true`);
    expect(r.out).toMatch(/rc=1/);
    expect(r.out).toMatch(/LUKS|volume/i);
    const [nosuch, fmt] = r.out.trim().split('\n').slice(-2);
    expect(nosuch).toBe('2');
    expect(fmt).toBe('0');
  });

  it('5a: a second device matching the volume glob stops the stage (exit 1), names both matches, writes nothing', () => {
    const r = run(`${ENTER} : > /dev/disk/by-id/scsi-0HC_Volume_100000002; ${HOSTRUN} 2>&1${rc}; ls /etc/polycarpic/luks.key 2>&1 | grep -c 'No such'`);
    expect(r.out).toMatch(/rc=1/);
    expect(r.out).toContain('scsi-0HC_Volume_100000001');
    expect(r.out).toContain('scsi-0HC_Volume_100000002');
    expect(r.out.trim().split('\n').pop()).toBe('1');
  });

  it('5a: no device matching the glob stops the stage too (exit 1, nothing written)', () => {
    const r = run(`${ENTER} rm -f /dev/disk/by-id/scsi-0HC_Volume_*; ${HOSTRUN} 2>&1${rc}; ls /etc/polycarpic/luks.key 2>&1 | grep -c 'No such'`);
    expect(r.out).toMatch(/rc=1/);
    expect(r.out.trim().split('\n').pop()).toBe('1');
  });

  it('5b: wipefs is only ever called with --no-act (the fake refuses any other call), on an empty, a LUKS and a foreign volume', () => {
    for (const vol of ['empty', 'luks', 'foreign']) {
      const r = run(`${ENTER} echo ${vol} > /var/fake-state/volume; ${HOSTRUN} >/dev/null 2>&1; cat /var/fake-state/calls.log | grep '^wipefs' | grep -vcE -- '--no-act| -n( |$)' || true`);
      expect(r.out.trim().split('\n').pop(), vol).toBe('0');
    }
  });

  it('5b: the fake refuses luksFormat on a volume that is already LUKS, so "never reformatted" is tested (stage still exits 0 by opening it)', () => {
    const r = run(`echo luks > /var/fake-state/volume; cryptsetup luksFormat /dev/x; echo "rc=$?"`);
    expect(r.out).toMatch(/rc=5/);
  });

  it('data dirs and the spool have the R5 owners and modes, and the exact ACL entries', () => {
    const r = run(`for d in pg-prod pg-staging parser-prod parser-staging spool/wal spool/dump spool/premigration; do stat -c "$d %a %u:%g" /srv/polycarpic/$d; done; for d in spool/wal spool/dump spool/premigration; do echo "== $d"; getfacl -cp /srv/polycarpic/$d | grep -v '^$'; done`, { image: HOST });
    expect(r.out).toMatch(/^pg-prod 700 999:999$/m);
    expect(r.out).toMatch(/^pg-staging 700 999:999$/m);
    // POLY-196 SC4: the parser's socket directories, setgid, the parser's uid and the worker's gid
    expect(r.out).toMatch(/^parser-prod 2750 10008:10002$/m);
    expect(r.out).toMatch(/^parser-staging 2750 10108:10102$/m);
    // `stat %a` shows the ACL mask in the group position (setfacl -m u:10005:r-x makes it r-x), so the 0700 of R5 is the base entries below.
    expect(r.out).toMatch(/^spool\/wal \d+ 999:999$/m);
    expect(r.out).toMatch(/^spool\/dump \d+ 10004:10004$/m);
    expect(r.out).toMatch(/^spool\/premigration \d+ 10004:10004$/m);
    for (const sec of r.out.split('== ').slice(1)) {
      expect(sec).toMatch(/^user::rwx$/m);
      expect(sec).toMatch(/^group::---$/m);
      expect(sec).toMatch(/^other::---$/m);
      expect(sec).toMatch(/^user:10005:r-x$/m); // POLY-99 R10: the uploader reads and lists, root deletes
      expect(sec).toMatch(/^default:user::rwx$/m);
      expect(sec).toMatch(/^default:group::---$/m);
      expect(sec).toMatch(/^default:other::---$/m);
      expect(sec).toMatch(/^default:user:10005:r-x$/m);
      expect(sec).not.toMatch(/^group:\d+:/m); // never a shared gid
    }
  });

  // POLY-104 F6: edge.yml bind-mounts both into Caddy, which runs as 10010; nothing created them, so Docker would make them root-owned.
  const CADDY_STAT = `stat -c '%n %a %u:%g %F' /srv/polycarpic/caddy /srv/polycarpic/caddy-config`;
  const CADDY_WANT = ['/srv/polycarpic/caddy 700 10010:10010 directory', '/srv/polycarpic/caddy-config 700 10010:10010 directory'];

  it('F6: creates Caddy\'s two data directories, 10010:10010 mode 0700, and Caddy\'s user can write in both', () => {
    const r = run(`${CADDY_STAT}; for d in caddy caddy-config; do setpriv --reuid=10010 --regid=10010 --clear-groups touch /srv/polycarpic/$d/probe && echo "wrote $d"; done`, { image: HOST });
    expect(r.out.trim().split('\n'), r.err).toEqual([...CADDY_WANT, 'wrote caddy', 'wrote caddy-config']);
  });

  it('F6: Caddy directories that exist root-owned and open (as Docker makes a missing bind source) are repaired by a rerun, with their contents kept', () => {
    const r = run(`mkdir -p /srv/polycarpic/caddy /srv/polycarpic/caddy-config; chown 0:0 /srv/polycarpic/caddy /srv/polycarpic/caddy-config; chmod 0755 /srv/polycarpic/caddy /srv/polycarpic/caddy-config; echo kept > /srv/polycarpic/caddy/cert; ${HOSTRUN} > /tmp/o 2>&1${rc}; ${CADDY_STAT}; cat /srv/polycarpic/caddy/cert; grep -c '^change: .*caddy' /tmp/o`, { image: HOST });
    const out = r.out.trim().split('\n');
    expect(out.slice(0, 4), r.out + r.err).toEqual(['rc=0', ...CADDY_WANT, 'kept']);
    expect(Number(out[4]), 'the repair is reported as a change').toBeGreaterThan(0);
  });

  it('M1 (POLY-99 R10): files written by 999 (WAL) and 10004 (dump) under umask 077 stay READABLE by 10005, who can neither add a sibling nor delete (root deletes); a chmod 0600 removes the read', () => {
    const as = (uid: number, cmd: string) => `setpriv --reuid=${uid} --regid=${uid} --clear-groups bash -c '${cmd}'`;
    const r = run([
      as(999, 'umask 077; echo wal > /srv/polycarpic/spool/wal/0001.age'),
      as(10004, 'umask 077; echo dump > /srv/polycarpic/spool/dump/a.age'),
      as(10004, 'umask 077; echo dump > /srv/polycarpic/spool/dump/b.age; chmod 0600 /srv/polycarpic/spool/dump/b.age'),
      as(10005, 'cat /srv/polycarpic/spool/wal/0001.age && echo WALREAD'),
      as(10005, 'cat /srv/polycarpic/spool/dump/a.age && echo DUMPREAD'),
      as(10005, 'echo h > /srv/polycarpic/spool/wal/0001.age.sha256 2>&1 && echo SIBLING || echo NOSIBLING'),
      as(10005, 'rm /srv/polycarpic/spool/wal/0001.age 2>&1 && echo WALRM || echo NORM'),
      'test -e /srv/polycarpic/spool/wal/0001.age && echo STILLTHERE',
      as(10005, 'cat /srv/polycarpic/spool/dump/b.age 2>&1 | grep -c "Permission denied" || true'),
    ].join('\n'), { image: HOST });
    for (const t of ['WALREAD', 'DUMPREAD', 'NOSIBLING', 'NORM', 'STILLTHERE']) expect(r.out, t).toContain(t);
    for (const t of ['\nSIBLING', '\nWALRM']) expect(r.out, t).not.toContain(t);
    expect(r.out.trim().split('\n').pop()).toBe('1');
  });

  // ---- POLY-104 F11: a file secret keeps its host owner and no service has group_add, so a service reads its secrets only if the host group is its own
  // gid. staging.yml runs web, worker, migrate, operator and auth as 101xx; provision gave staging-secrets the prod gids. The expected gids come from
  // the compose files' `user:`, never from a table written here.
  const usersOf = (...files: string[]): Record<string, number> => Object.fromEntries(files.flatMap((f) => {
    const services = parse(readFileSync(join(ROOT, 'infra', 'compose', f), 'utf8'), { merge: true }).services as Record<string, { user?: string }>;
    return Object.entries(services).filter(([, s]) => s.user).map(([n, s]) => [n, Number(s.user!.split(':')[1])]);
  }));
  const PROD_USERS = usersOf('prod.yml', 'edge.yml');
  const STAGING_USERS = usersOf('staging.yml');
  const STAGING_DIRS = ['auth', 'migrate', 'operator', 'postgres', 'web', 'worker'];
  /** files set-secret (or a hand step) writes, which provision does not generate */
  const LATER = ['web/plaid_secret', 'auth/resend_api_key', 'worker/resend_api_key', 'worker/credential_keyring'];
  const SECRET_STAT = `cd /etc/polycarpic; stat -c '%n %a %u:%g' staging-secrets/* staging-secrets/*/* secrets/* secrets/*/*`;
  /** every directory root:<its service's gid> 0750 and every file in it 0440 with the same group; -> the paths that are not, as `<path> <mode> <owner> (want …)` */
  const wrongOwners = (stat: string): string[] => stat.split('\n').flatMap((l) => {
    const m = /^(staging-secrets|secrets)\/([a-z]+)(\/[a-z0-9_]+)? (\d+) (\d+):(\d+)$/.exec(l);
    if (!m || m[2] === 'host') return [];
    const gid = (m[1] === 'secrets' ? PROD_USERS : STAGING_USERS)[m[2]!];
    const want = `${m[3] ? '440' : '750'} 0:${gid}`;
    return `${m[4]} ${m[5]}:${m[6]}` === want ? [] : [`${l} (want ${want})`];
  });
  /** the layout the old script left: the staging dirs and files in the PROD service gids, with the files set-secret adds */
  const oldStaging = ['web', 'worker', 'migrate', 'operator', 'auth'].map((s) => `chgrp -R ${PROD_USERS[s]} /etc/polycarpic/staging-secrets/${s}`).join('; ');
  const addLater = `for p in ${LATER.join(' ')}; do f=/etc/polycarpic/staging-secrets/$p; echo "typed-$p" > $f; chmod 0440 $f; chgrp "$(stat -c %g "$(dirname $f)")" $f; done`;
  /** the right layout, planted by hand from the compose gids, so provision-check is judged apart from provision */
  const rightStaging = STAGING_DIRS.map((s) => `chgrp -R ${STAGING_USERS[s]} /etc/polycarpic/staging-secrets/${s}`).join('; ');

  it('F11 control: the compose files give staging web, worker, migrate, operator and auth gids that differ from prod, and postgres 999 in both', () => {
    for (const s of ['web', 'worker', 'migrate', 'operator', 'auth']) expect(STAGING_USERS[s], s).not.toBe(PROD_USERS[s]);
    expect([STAGING_USERS.postgres, PROD_USERS.postgres]).toEqual([999, 999]);
  });

  it('F11: every secret directory and generated file, prod and staging, has the group of its service\'s `user:` in that project\'s compose file', () => {
    const r = run(SECRET_STAT, { image: HOST });
    expect(r.out.split('\n').filter((l) => /^staging-secrets\/[a-z]+\/[a-z0-9_]+ /.test(l)).length, r.out + r.err).toBeGreaterThanOrEqual(STAGING_GEN.length);
    expect(wrongOwners(r.out)).toEqual([]);
  });

  it('F11: a rerun repairs the old layout, the files set-secret wrote included, keeps every value, reports the change, and the next run changes nothing', () => {
    const SUM = `(cd /etc/polycarpic; sha256sum staging-secrets/*/* secrets/*/* | sha256sum)`;
    const r = run(`${oldStaging}; ${addLater}; ${SUM}; ${HOSTRUN} > /tmp/o 2>&1${rc}; ${SUM}; grep -c '^change: ' /tmp/o; ${HOSTRUN} > /tmp/o2 2>&1; grep -c '^change: ' /tmp/o2; echo ==; ${SECRET_STAT}`, { image: HOST });
    const [head, stat] = r.out.split('==\n') as [string, string];
    const [before, code, after, changes, again] = head.trim().split('\n');
    expect(code, r.out + r.err).toBe('rc=0');
    for (const p of LATER) expect(stat, p).toContain(`staging-secrets/${p} `);
    expect(wrongOwners(stat)).toEqual([]);
    expect(after, 'no secret value changed').toBe(before);
    expect(Number(changes), 'the repair is reported').toBeGreaterThan(0);
    expect(again, 'a second run changes nothing').toBe('0');
  });

  it('F11: set-secret --staging, on the box as the host stage left it, writes each file 0440 root:<the staging gid> (prod: the prod gid)', () => {
    // the real command module and context on the real files; only the terminal is stood in (a hidden prompt needs a tty)
    const py = [
      'import argparse, sys', 'sys.path.insert(0, "/repo/infra/ops")',
      'from commands import set_secret', 'from lib.ctx import Ctx',
      'ctx = Ctx(trusted_uid=0, getpass=lambda p="": "fxvalue-" + sys.argv[1], isatty=lambda: True, confirm=lambda p="": "yes")',
      'sys.exit(set_secret.run(argparse.Namespace(staging=sys.argv[2] == "staging", name=sys.argv[1]), ctx))',
    ].join('\n');
    const r = run(`mkdir -p /opt/polycarpic/ops && ln -sfn /repo /opt/polycarpic/ops/current
cat > /tmp/set.py <<'PY'
${py}
PY
for a in "plaid_secret staging" "resend_api_key staging" "plaid_secret prod" "resend_api_key prod"; do python3 -B /tmp/set.py $a > /dev/null || echo "FAILED $a"; done
cd /etc/polycarpic; stat -c '%n %a %u:%g' staging-secrets/*/plaid_secret staging-secrets/*/resend_api_key secrets/*/plaid_secret secrets/*/resend_api_key`, { image: HOST });
    expect(r.out.split('\n').filter(Boolean).length, r.out + r.err).toBe(6); // web, auth and worker, in both projects
    expect(r.out).not.toContain('FAILED');
    expect(wrongOwners(r.out)).toEqual([]);
  });

  // ---- POLY-104 S1 (seceng's F11 review): a link at a secrets root or service directory was followed, and its TARGET re-owned, with every file in it
  // (staging-secrets/web -> ../secrets/web hands prod's web secrets to the staging gid). Refused like deploy_dirs does: stop, name it, leave it.
  const OWNERS = (d: string) => `find ${d} -printf '%p %y %m %U:%G\\n' | sort`;
  const S1: [string, string, string, string][] = [
    // label, the link, what it points at (what must not change), how it is planted
    ['a staging service directory linked to prod\'s', '/etc/polycarpic/staging-secrets/web', '/etc/polycarpic/secrets/web', 'rm -rf $L; ln -s ../secrets/web $L'],
    ['the staging root linked to the prod root', '/etc/polycarpic/staging-secrets', '/etc/polycarpic/secrets', 'rm -rf $L; ln -s secrets $L'],
    ['a prod service directory linked outside the tree', '/etc/polycarpic/secrets/auth', '/root/elsewhere', 'mv $L /root/elsewhere; ln -s /root/elsewhere $L; chgrp -R 12345 /root/elsewhere'],
    ['the prod root linked outside the tree', '/etc/polycarpic/secrets', '/root/prod-moved', 'mv $L /root/prod-moved; ln -s /root/prod-moved $L; chgrp -R 12345 /root/prod-moved'],
  ];
  for (const [label, link, target, plant] of S1) {
    it(`S1: provision refuses ${label}: exit 1 naming the link, the target's owners and modes untouched, the link left as found`, () => {
      const r = run(`L=${link}; printf typed > /etc/polycarpic/secrets/web/plaid_secret; chmod 0440 /etc/polycarpic/secrets/web/plaid_secret; chgrp ${PROD_USERS.web} /etc/polycarpic/secrets/web/plaid_secret
${plant}
${OWNERS(`${target}/`)} > /tmp/before; ${HOSTRUN} > /tmp/o 2>&1${rc}; ${OWNERS(`${target}/`)} > /tmp/after; diff /tmp/before /tmp/after && echo TARGET-UNTOUCHED; [ -L $L ] && echo STILL-A-LINK; echo ==; tail -n 3 /tmp/o`, { image: HOST });
      const [head, tail] = r.out.split('==\n') as [string, string];
      expect(head.trim().split('\n'), r.out + r.err).toEqual(['rc=1', 'TARGET-UNTOUCHED', 'STILL-A-LINK']);
      expect(tail).toContain(link);
      expect(tail).toMatch(/is a link/);
    });
  }

  it('S1 same shape: a generated secret file that is a link is never followed: its target keeps owner, mode and content', () => {
    const link = '/etc/polycarpic/staging-secrets/web/db_password_app';
    const target = '/etc/polycarpic/secrets/web/db_password_app';
    const look = `stat -c '%a %u:%g' ${target}; sha256sum < ${target}`;
    const r = run(`rm ${link}; ln -s ${target} ${link}; ${look}; ${HOSTRUN} > /tmp/o 2>&1; ${look}`, { image: HOST });
    const out = r.out.trim().split('\n');
    expect(out.slice(2), r.out + r.err).toEqual(out.slice(0, 2));
    expect(out[0]).toBe(`440 0:${PROD_USERS.web}`);
  });

  it('F11: provision-check passes H6 on the right staging layout, set-secret files included', () => {
    const r = check(`${rightStaging}; ${addLater}`);
    expect(find(r.out, 'FAIL', 'H6')?.text).toBeUndefined();
    expect(find(r.out, 'PASS', 'H6'), r.out.slice(-800)).toBeDefined();
  });

  it('F11: provision-check FAILs H6 on the old layout (staging secrets in the prod gids), naming a directory and the gid it should have', () => {
    failLine(check(`${oldStaging}; ${addLater}`), 'H6', ['/etc/polycarpic/staging-secrets/web', `0:${STAGING_USERS.web}`]);
  });

  it('F11: provision-check FAILs H6 on one staging file left in the prod gid, and on one prod directory in the staging gid', () => {
    failLine(check(`${rightStaging}; ${addLater}; chgrp ${PROD_USERS.worker} /etc/polycarpic/staging-secrets/worker/credential_keyring`), 'H6', ['staging-secrets/worker/credential_keyring', `0:${STAGING_USERS.worker}`]);
    failLine(check(`${rightStaging}; chgrp ${STAGING_USERS.web} /etc/polycarpic/secrets/web`), 'H6', ['/etc/polycarpic/secrets/web', `0:${PROD_USERS.web}`]);
  });

  // no host account other than root may hold a service gid: now both ranges
  const RESERVED = [999, 10001, 10010, 10101, 10107, 10110];
  const FREE = [998, 10100, 10111];
  // the box already has a group at some of these gids (999 is systemd-journal): join whatever group holds the gid, and stop loudly if the plant did not take
  const holder = (gid: number, how: 'primary' | 'member') => {
    const group = `getent group ${gid} > /dev/null || groupadd -g ${gid} g${gid}`;
    return how === 'primary'
      ? `${group}; useradd -M -g ${gid} -s /usr/sbin/nologin held${gid}; [ "$(id -g held${gid})" = ${gid} ] || { echo "PLANT FAILED ${gid}"; exit 90; }`
      : `${group}; useradd -M -s /usr/sbin/nologin held${gid}; usermod -aG "$(getent group ${gid} | cut -d: -f1)" held${gid}; id -G held${gid} | grep -qw ${gid} || { echo "PLANT FAILED ${gid}"; exit 90; }`;
  };

  it('F11 H9: provision-check FAILs an account whose primary group or membership is any of 999, 10001-10010, 10101-10110, and passes just outside them', () => {
    for (const gid of RESERVED) for (const how of ['primary', 'member'] as const) {
      const r = check(holder(gid, how));
      expect(find(r.out, 'FAIL', 'H9')?.text, `${gid} ${how}: ${r.out.slice(-300)}${r.err.slice(-300)}`).toBeDefined();
      failLine(r, 'H9', [`held${gid}`, String(gid)]);
    }
    const r = check(FREE.map((g) => `${holder(g, 'primary')}; usermod -aG "$(getent group ${g} | cut -d: -f1)" polyops`).join('; '));
    expect(find(r.out, 'PASS', 'H9'), r.out.slice(-800)).toBeDefined();
  });

  it('F11: provision refuses a box where an account holds a reserved gid, naming it, and runs with accounts just outside the ranges', () => {
    for (const gid of [10101, 10110]) for (const how of ['primary', 'member'] as const) {
      const r = run(`${holder(gid, how)}; ${HOSTRUN} 2>&1${rc}`, { image: HOST });
      expect(r.out.trim().split('\n').pop(), `${gid} ${how}: ${r.out.slice(-400)}`).toBe('rc=1');
      expect(r.out).toMatch(new RegExp(`held${gid}\\(.*${gid}`));
    }
    const ok = run(`${FREE.map((g) => holder(g, 'primary')).join('; ')}; ${HOSTRUN} 2>&1${rc}`, { image: HOST });
    expect(ok.out.trim().split('\n').pop(), ok.out.slice(-400)).toBe('rc=0');
  });

  it('state (POLY-99 R9): /var/lib/polycarpic/state root 0755; last-upload, jobs.log and spool.sha256 are root-written (0:0 0644, created empty); last-dump is gone', () => {
    const r = run(`stat -c '%n %a %u:%g %s' /var/lib/polycarpic/state /var/lib/polycarpic/state/*`, { image: HOST });
    expect(r.out).toMatch(/^\/var\/lib\/polycarpic\/state 755 0:0/m);
    expect(r.out).toMatch(/last-upload 644 0:0 0$/m);
    expect(r.out).toMatch(/jobs\.log 644 0:0 0$/m);
    expect(r.out).toMatch(/spool\.sha256 644 0:0 0$/m);
    expect(r.out).not.toMatch(/last-dump/);
  });

  const GIDS: Record<string, number> = { postgres: 999, web: 10001, worker: 10002, migrate: 10003, backup: 10004, uploader: 10005, operator: 10006, auth: 10007, caddy: 10010 };
  const PROD_GEN = ['postgres/db_superuser_password', 'web/db_password_app', 'auth/db_password_auth', 'auth/auth_secret', 'worker/db_password_worker', 'migrate/db_password_migrator', 'operator/db_password_operator', 'backup/db_password_backup'];
  const STAGING_GEN = ['postgres/db_superuser_password', 'web/db_password_app', 'auth/db_password_auth', 'auth/auth_secret', 'worker/db_password_worker', 'migrate/db_password_migrator', 'operator/db_password_operator'];

  // POLY-88 R9, POLY-205: the provider files and the two halves of the key pair, which provision writes as `none` (off), in both roots. They are not generated secrets: four bytes each, alike.
  const NONE_FILES = ['auth/oauth_google_client_id', 'auth/oauth_google_secret', 'auth/oauth_github_client_id', 'auth/oauth_github_secret', 'web/oauth_google_client_id', 'web/oauth_github_client_id', 'web/credential_public_key', 'worker/credential_keyring'];
  const BOTH_NONE = ['secrets', 'staging-secrets'].flatMap((root) => NONE_FILES.map((p) => `${root}/${p}`));

  it('POLY-88 R9: every provider file is written as exactly `none`, 0440 root:<its service gid>, in both roots  [red if: a file is missing (the next deploy is quarantined), or holds anything else]', () => {
    const r = run(`cd /etc/polycarpic; for f in ${BOTH_NONE.join(' ')}; do printf '%s %s %s\n' "$f" "$(stat -c '%a %u:%g' $f)" "$(tr '\n' '|' < $f)"; done`, { image: HOST });
    for (const f of BOTH_NONE) {
      const [root, svc] = f.split('/');
      const gid = (root === 'secrets' ? GIDS : STAGING_USERS)[svc!];
      expect(r.out, f).toMatch(new RegExp(`^${f} 440 0:${gid} none\\|?$`, 'm'));
    }
  });

  it('POLY-88 R9: a rerun never overwrites a provider file that holds a value, and writes back one that is absent  [red if: provision resets a configured provider to none]', () => {
    const r = run(`cd /etc/polycarpic; f=staging-secrets/auth/oauth_google_secret; chmod 0640 $f; echo fx-typed-by-operator > $f; chmod 0440 $f; rm secrets/web/oauth_github_client_id; ${HOSTRUN} >/dev/null 2>&1; echo "rc=$?"; cat $f; cat secrets/web/oauth_github_client_id`, { image: HOST });
    expect(r.out.trim().split('\n')).toEqual(['rc=0', 'fx-typed-by-operator', 'none']);
  });

  it('secrets: both roots 0700; one dir per service root:<gid> 0750; the generated files 0440 root:<gid>; staging has six services and no backup or uploader dir', () => {
    const r = run(`stat -c '%n %a %U:%g' /etc/polycarpic/secrets /etc/polycarpic/staging-secrets /etc/polycarpic/secrets/* /etc/polycarpic/staging-secrets/*`, { image: HOST });
    expect(r.out).toMatch(/^\/etc\/polycarpic\/secrets 700 root:0$/m);
    expect(r.out).toMatch(/^\/etc\/polycarpic\/staging-secrets 700 root:0$/m);
    for (const [svc, gid] of Object.entries(GIDS)) expect(r.out, `prod ${svc}`).toContain(`/etc/polycarpic/secrets/${svc} 750 root:${gid}`);
    const staging = r.out.split('\n').filter((l) => /^\/etc\/polycarpic\/staging-secrets\/\w+ /.test(l));
    expect(staging.map((l) => l.split(' ')[0]!.split('/').pop()).sort()).toEqual(['auth', 'migrate', 'operator', 'postgres', 'web', 'worker']);
    for (const l of staging) expect(l).toMatch(/ 750 root:\d+$/);
    for (const [root, set] of [['secrets', PROD_GEN], ['staging-secrets', STAGING_GEN]] as const) {
      const f = run(`cd /etc/polycarpic/${root}; stat -c '%n %a %U:%g' */*; find . -type f | wc -l`, { image: HOST });
      for (const p of [...set, ...NONE_FILES]) expect(f.out, `${root}/${p}`).toContain(`${p} 440 root:${(root === 'secrets' ? GIDS : STAGING_USERS)[p.split('/')[0]!]}`);
      expect(Number(f.out.trim().split('\n').pop())).toBe(set.length + NONE_FILES.length);
    }
  });

  it('generated secrets are 32 random bytes in base64, all distinct (prod and staging), never overwritten, and a planted file is kept', () => {
    const GEN = [...PROD_GEN.map((p) => `secrets/${p}`), ...STAGING_GEN.map((p) => `staging-secrets/${p}`)].join(' '); // the generated ones, by name
    const r = run(`cd /etc/polycarpic; for f in ${GEN}; do printf '%s %s\\n' "$f" "$(tr -d '\\n' < $f | wc -c)"; done; cat ${GEN} | sort | uniq -d | wc -l; cat secrets/*/* staging-secrets/*/* | sha256sum`, { image: HOST });
    for (const l of r.out.split('\n').filter((x) => /^(secrets|staging-secrets)\//.test(x))) expect(l, l).toMatch(/ 44$/);
    const tail = r.out.trim().split('\n');
    expect(tail[tail.length - 2]).toBe('0'); // no two files hold equal content
    const again = run(`cd /etc/polycarpic; echo KEEPME > secrets/web/db_password_app; ${HOSTRUN} >/dev/null 2>&1; cat secrets/web/db_password_app; cat secrets/*/* staging-secrets/*/* | sha256sum`, { image: HOST });
    expect(again.out.split('\n')[0]).toBe('KEEPME');
    const same = run(`cd /etc/polycarpic; cat secrets/*/* staging-secrets/*/* | sha256sum; ${HOSTRUN} >/dev/null 2>&1; cat secrets/*/* staging-secrets/*/* | sha256sum`, { image: HOST });
    const [a, b] = same.out.trim().split('\n');
    expect(b).toBe(a);
  });

  it('the generated set equals the compose `file:` paths minus the ones set later (compose stays the single source)', () => {
    const files = (f: string) => Object.values((parse(readFileSync(join(ROOT, 'infra', 'compose', f), 'utf8')) as any).secrets ?? {}).map((s: any) => s.file as string);
    const compose = [...files('prod.yml'), ...files('staging.yml'), ...files('edge.yml')].map((p) => p.replace('/etc/polycarpic/', ''));
    const generated = [...PROD_GEN.map((p) => `secrets/${p}`), ...STAGING_GEN.map((p) => `staging-secrets/${p}`), ...BOTH_NONE];
    for (const g of generated) expect(compose, `generated ${g} is not a compose file: path`).toContain(g);
    const later = ['web/plaid_secret', 'auth/resend_api_key', 'worker/resend_api_key', 'worker/credential_keyring', 'web/credential_public_key', 'uploader/backup_store_credential', 'host/heartbeat_url', 'caddy/staging_basic_auth'];
    const rest = compose.filter((p) => !generated.includes(p));
    expect(rest.map((p) => p.replace(/^(staging-)?secrets\//, '')).filter((p) => !later.includes(p))).toEqual([]); // a new compose secret must be generated or named here
    const r = run(`ls /etc/polycarpic/secrets/*/ /etc/polycarpic/staging-secrets/*/ | grep -c .`, { image: HOST });
    expect(Number(r.out.trim())).toBeGreaterThan(0);
  });

  it('host.env and staging-host.env: root 0644, TLS_MODE, PUBLIC_ORIGIN per project, POLY_INSTANCE, nothing else; MAIL_FROM lives alone in mail.env and staging-mail.env (S27)', () => {
    const r = run(`stat -c '%n %a %U' /etc/polycarpic/host.env /etc/polycarpic/staging-host.env /etc/polycarpic/mail.env /etc/polycarpic/staging-mail.env; echo ==; cat /etc/polycarpic/host.env; echo ==; cat /etc/polycarpic/staging-host.env; echo ==; cat /etc/polycarpic/mail.env; echo ==; cat /etc/polycarpic/staging-mail.env`, { image: HOST });
    const [st, prod, stg, mail, smail] = r.out.split('==').map((x) => x.trim());
    expect(st).toMatch(/host\.env 644 root/);
    expect(st!.split('\n').every((l) => /^\S+ 644 root$/.test(l)), st).toBe(true);
    const kv = (t: string) => Object.fromEntries(t.split('\n').filter(Boolean).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]));
    const p = kv(prod!), s = kv(stg!);
    expect(Object.keys(p).sort()).toEqual(['POLY_INSTANCE', 'PUBLIC_ORIGIN', 'TLS_MODE']);
    expect(Object.keys(s).sort()).toEqual(['POLY_INSTANCE', 'PUBLIC_ORIGIN', 'TLS_MODE']);
    expect(Object.keys(kv(mail!))).toEqual(['MAIL_FROM']);
    expect(Object.keys(kv(smail!))).toEqual(['MAIL_FROM']);
    expect(p.TLS_MODE).toBe('real-domain');
    expect(p.PUBLIC_ORIGIN).toBe('https://app.polycarpic.com');
    expect(s.PUBLIC_ORIGIN).toBe('https://staging.polycarpic.com');
    expect(kv(mail!).MAIL_FROM).toBe('Polycarpic <no-reply@mail.polycarpic.com>');
    expect(kv(smail!).MAIL_FROM).toBe('Polycarpic <no-reply@mail.polycarpic.com>');
    expect(p.POLY_INSTANCE).toBeTruthy();
    expect(s.POLY_INSTANCE).not.toBe(p.POLY_INSTANCE);
  });

  it('--mail-from under mail.<domain> is accepted; one elsewhere is refused (exit non-zero, names mail.<domain>) and nothing is written', () => {
    const ok = run(`${ENTER} ${HOSTRUN} --mail-from "Polycarpic <hello@mail.polycarpic.com>" >/dev/null 2>&1; grep MAIL_FROM /etc/polycarpic/mail.env`);
    expect(ok.out).toContain('hello@mail.polycarpic.com');
    const bad = run(`${ENTER} ${HOSTRUN} --mail-from "evil@polycarpic.com" 2>&1${rc}; ls /etc/polycarpic/mail.env 2>&1 | grep -c 'No such'; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^cryptsetup luksFormat' || true`);
    expect(bad.out).not.toMatch(/rc=0/);
    expect(bad.out).toMatch(/mail\.polycarpic\.com/);
    const [nosuch, fmt] = bad.out.trim().split('\n').slice(-2);
    expect(nosuch).toBe('1');
    expect(fmt).toBe('0'); // refused before anything is changed
  });

  it('POLY-109: --alert-email writes prod-alert.env and staging-alert.env, root 0644, that one key; a run without the flag leaves them; a new address rewrites both', () => {
    const files = '/etc/polycarpic/prod-alert.env /etc/polycarpic/staging-alert.env';
    const bare = HOSTRUN.replace(' --alert-email alerts@polycarpic.com', '');
    expect(bare).not.toContain('--alert-email');
    const r = run(`stat -c '%a %u:%g' ${files}; cat ${files}; ${bare} >/dev/null 2>&1; echo "rc=$?"; cat ${files}; ${bare} --alert-email new@example.com >/dev/null 2>&1; cat ${files}`, { image: HOST });
    const one = 'OPERATOR_ALERT_EMAIL="alerts@polycarpic.com"';
    const two = 'OPERATOR_ALERT_EMAIL="new@example.com"';
    expect(r.out.trim().split('\n')).toEqual(['644 0:0', '644 0:0', one, one, 'rc=0', one, one, two, two]);
  });

  it('POLY-109: a first run without --alert-email invents no file; a value that is not one address is refused before anything changes', () => {
    const bare = HOSTRUN.replace(' --alert-email alerts@polycarpic.com', '');
    const none = run(`${ENTER} ${bare} >/dev/null 2>&1; echo "rc=$?"; ls /etc/polycarpic/ | grep -c alert || true`);
    expect(none.out.trim().split('\n')).toEqual(['rc=0', '0']);
    for (const bad of ['a@b.example,c@d.example', 'Name <a@b.example>', '']) {
      const r = run(`${ENTER} ${bare} --alert-email '${bad}' 2>&1; echo "rc=$?"; ls /etc/polycarpic/ 2>/dev/null | grep -c alert || true; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^cryptsetup luksFormat' || true`);
      const tail = r.out.trim().split('\n').slice(-4);
      expect(tail, bad).toEqual([expect.stringContaining('--alert-email must be one email address'), 'rc=2', '0', '0']);
    }
  });

  it('POLY-109: a run with only --target, --domain and --alert-email leaves edge.env, the host env files and the mail files byte for byte', () => {
    const only = HOSTRUN.replace(/ --bind-addr \S+ --staging-allow \S+ --acme-email \S+ --alert-email \S+/, ' --alert-email new@example.com');
    expect(only).toMatch(/--domain \S+ --alert-email new@example\.com$/);
    const sums = 'sha256sum /etc/polycarpic/{edge,host,staging-host,mail,staging-mail}.env';
    const r = run(`${sums}; echo ==; ${only} >/dev/null 2>&1; echo "rc=$?"; echo ==; ${sums}; echo ==; cat /etc/polycarpic/staging-alert.env`, { image: HOST });
    const [before, rc, after, alert] = r.out.split('==').map((x) => x.trim());
    expect(rc).toBe('rc=0');
    expect(before!.split('\n')).toHaveLength(5);
    expect(after).toBe(before);
    expect(alert).toBe('OPERATOR_ALERT_EMAIL="new@example.com"'); // the run did write: unchanged sums are not a run that did nothing
  });

  it('host.env is rewritten only when a value differs', () => {
    const r = run(`cd /etc/polycarpic; stat -c %Y staging-host.env > /tmp/m1; sed -i 's/^TLS_MODE=.*/TLS_MODE=wrong/' host.env; sleep 1.1; ${HOSTRUN} >/dev/null 2>&1; grep ^TLS_MODE host.env; stat -c %Y staging-host.env | diff - /tmp/m1 && echo UNTOUCHED`, { image: HOST });
    expect(r.out).toMatch(/TLS_MODE=real-domain/);
    expect(r.out).toContain('UNTOUCHED');
  });

  it('no host account other than root has a service gid; polyops is not in the docker group', () => {
    const r = run(`getent passwd | awk -F: '$1!="root"{print $1, $4}' | awk '{ if ($2==999 || $2>=10001 && $2<=10010) print "BAD", $0 }'; id -nG polyops`, { image: HOST });
    expect(r.out).not.toMatch(/BAD/);
    expect(r.out).not.toMatch(/\bdocker\b/);
  });

  it('R10: no generated secret appears in the stage output, the fakes\' argv log, /var/log or any file outside its own path', () => {
    const r = run(`${ENTER} ${HOSTRUN} > /tmp/o 2>&1; find /etc/polycarpic/secrets /etc/polycarpic/staging-secrets -type f -exec cat {} + | grep -vxe none -e "" > /dev/shm/values; grep -rlF -f /dev/shm/values /etc /var /srv /home /root /tmp /opt --exclude-dir=secrets --exclude-dir=staging-secrets 2>/dev/null; echo done`);
    expect(r.out.trim()).toBe('done');
  });
});

describe('provision-check: positive case and the R4 output contract', () => {
  it('a complete host box: PASS for every H check, INFO H12b (never a pass), WAIT for D1–D6 and for the two things only the operator can supply (H18 allowed_signers, H22 staging-auth), the HOST CHECKS PASSED summary, exit 3', () => {
    const rr = run(`${b2Fixture({})}\n bash /repo/infra/provision-check.sh --b2-capabilities ${CAPS} --b2-bucket ${BUCKET}; echo "rc=$?"`, { image: COMPLETE });
    expect(rr.out).toMatch(/rc=3/);
    for (const id of ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10', 'H11', 'H12', 'H13', 'H14', 'H15', 'H23']) expect(find(rr.out, 'PASS', id), `PASS ${id}`).toBeDefined();
    expect(find(rr.out, 'INFO', 'H12b')?.text).toMatch(/bucket lock: checked off-box by b2-setup\.py/);
    expect(lines(rr.out).some((l) => l.kind === 'PASS' && l.id === 'H12b')).toBe(false);
    const waits = lines(rr.out).filter((l) => l.kind === 'WAIT').map((l) => l.id).sort();
    expect(waits).toEqual(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'H18', 'H22']);
    expect(lines(rr.out).some((l) => l.kind === 'FAIL')).toBe(false);
    expect(rr.out.split('\n').filter((l) => /rc=/.test(l) === false && l.trim()).pop()).toBe('HOST CHECKS PASSED; 8 checks wait for the first deploy');
  });

  it('H23 (A18): the render user missing, with a shell, a home or another group is a FAIL naming what it found; the exact user passes', () => {
    for (const [label, cmd] of [
      ['missing', 'userdel polycarpic-render'],
      ['a shell', 'usermod -s /bin/bash polycarpic-render'],
      ['a home', 'usermod -d /home/render polycarpic-render'],
      ['another group', 'groupadd -f extra23 && usermod -aG extra23 polycarpic-render'],
      ['another uid', 'usermod -u 10021 polycarpic-render'],
    ] as const) {
      const r = run(`${b2Fixture({})}\n${cmd}; ${CHECK}${rc}`, { image: COMPLETE });
      const h23 = lines(r.out).find((l) => l.id === 'H23');
      expect(h23?.kind, `${label}: ${r.out.slice(-400)}`).toBe('FAIL');
      expect(h23?.text, label).toMatch(/polycarpic-render|groups/);
      expect(r.out, label).toMatch(/rc=1/);
    }
  });

  const g8 = (exe: string, how: string) => `${b2Fixture({})}\ncp /usr/bin/tail /tmp/${exe}; ( setpriv --reuid 10020 --regid 10020 --clear-groups ${how} & ) ; sleep 1; ${CHECK}${rc}`;
  const h23 = (out: string) => lines(out).find((l) => l.id === 'H23')?.kind;

  it('G1 (8635f525) in provision and provision-check: 0750 is repaired; 0777, 0775, 1755, 2755, a link and a foreign owner stop provision.sh, name the path and leave it as found; H24 names it', () => {
    const dirs = ['/opt/polycarpic', '/opt/polycarpic/releases', '/var/lib/polycarpic/state/deploy'];
    for (const d of dirs) {
      const fix = run(`${b2Fixture({})}\nchmod 0750 ${d}; ${HOSTRUN} > /tmp/p.out 2>&1; echo "rc=$?"; stat -c %a ${d}`, { image: COMPLETE });
      expect(fix.out.trim().split('\n').slice(-2), `${d} 0750`).toEqual(['rc=0', '755']);
      for (const bad of ['0777', '0775', '1755', '2755']) {
        const r = run(`${b2Fixture({})}\nchmod ${bad} ${d}; ${HOSTRUN} > /tmp/p.out 2>&1; echo "rc=$?"; cat /tmp/p.out | tail -3; stat -c %a ${d}; ${CHECK}${rc}`, { image: COMPLETE });
        expect(r.out, `${d} ${bad}: provision stops`).toMatch(/rc=[1-9]/);
        expect(r.out, `${d} ${bad}: the path is named`).toContain(d);
        expect(r.out, `${d} ${bad}: left as found`).toContain(bad.replace(/^0/, ''));
        const h24 = lines(r.out).find((l) => l.id === 'H24');
        expect(h24?.kind, `${d} ${bad}: provision-check`).toBe('FAIL');
        expect(h24?.text, `${d} ${bad}: provision-check names the path`).toContain(d);
      }
      const link = run(`${b2Fixture({})}\nmv ${d} ${d}.real && ln -s ${d}.real ${d}; ${HOSTRUN} > /tmp/p.out 2>&1; echo "rc=$?"; ${CHECK}${rc}`, { image: COMPLETE });
      expect(link.out, `${d} as a link`).toMatch(/rc=[1-9]/);
      expect(lines(link.out).find((l) => l.id === 'H24')?.kind, `${d} as a link`).toBe('FAIL');
      const foreign = run(`${b2Fixture({})}\nchown 1234:1234 ${d}; ${HOSTRUN} > /tmp/p.out 2>&1; echo "rc=$?"; stat -c %u ${d}; ${CHECK}${rc}`, { image: COMPLETE });
      expect(foreign.out, `${d} with a foreign owner: provision stops`).toMatch(/rc=[1-9]/);
      expect(foreign.out, `${d} with a foreign owner: left as found`).toMatch(/^1234$/m);
      expect(lines(foreign.out).find((l) => l.id === 'H24')?.kind, `${d} with a foreign owner`).toBe('FAIL');
    }
  });

  it('H23 (G8): a real render, executable docker with compose and config among its arguments, passes', () => {
    // tail stands in for docker (it follows /dev/null and complains about the two names, which is all this needs)
    const real = run(g8('docker', '/tmp/docker -f /dev/null compose -p polycarpic-staging config'), { image: COMPLETE });
    expect(h23(real.out), JSON.stringify(lines(real.out).find((l) => l.id === 'H23'))).toBe('PASS');
  });

  it('H23 (G8): a script of any name whose argument vector only carries the words is a FAIL', () => {
    const faked = run(g8('looks-ish', `bash -c 'exec -a "docker compose -p polycarpic-staging config" /tmp/looks-ish -f /dev/null'`), { image: COMPLETE });
    expect(h23(faked.out), faked.out.slice(-600)).toBe('FAIL');
  });

  it('H23 (G8): the right executable with other arguments is not a render either', () => {
    const other = run(g8('docker', '/tmp/docker -f /dev/null'), { image: COMPLETE });
    expect(h23(other.out), other.out.slice(-600)).toBe('FAIL');
  });

  it('is read-only: no file under /etc, /srv or /var/lib/polycarpic changes, and no mutating fake verb is called', () => {
    const snap = `find /etc /srv /var/lib/polycarpic -printf '%p %m %u:%g %s %T@\\n' | sort | sha256sum`;
    const r = run(`${b2Fixture({})}\n${snap}; : > /var/fake-state/calls.log; ${CHECK} >/dev/null 2>&1; ${snap}; cat /var/fake-state/calls.log 2>/dev/null | grep -cE '^(apt-get|mkfs|swapoff|umount|mount|cryptsetup (luksFormat|open|luksOpen|close))' || true`, { image: COMPLETE });
    const [a, b, n] = r.out.trim().split('\n');
    expect(b).toBe(a);
    expect(n).toBe('0');
  });

  it('every FAIL line is "FAIL <id> <what>: <found> — fix: <step>"; the failing summary counts the FAILs and exits 1', () => {
    const r = run(`${b2Fixture({})}\necho no > /var/fake-state/ntp; touch /var/fake-state/swap-active; ${CHECK}${rc}`, { image: COMPLETE });
    const fails = lines(r.out).filter((l) => l.kind === 'FAIL');
    expect(fails.map((l) => l.id).sort()).toEqual(['H14', 'H5']);
    for (const f of fails) expect(f.text).toMatch(/: .+ — fix: \S/);
    expect(r.out).toMatch(/rc=1/);
    expect(r.out).toMatch(/^2 CHECKS FAILED$/m);
    expect(r.out).not.toMatch(/ALL CHECKS PASSED|HOST CHECKS PASSED/);
  });

  it('the first summary-rule case: a FAIL beats a WAIT (never "HOST CHECKS PASSED" with a FAIL)', () => {
    const r = run(`${b2Fixture({})}\necho no > /var/fake-state/ntp; ${CHECK}`, { image: COMPLETE });
    expect(last(r.out)).toMatch(/^1 CHECKS FAILED$/);
  });
});

const plantAppend = (file: string, text: string) => `printf '%s\\n' '${text}' >> ${file}`;

describe('provision-check: one planted fault per check, with id, found value and fix (R6)', () => {
  it('H1: the running sshd config allows passwords (a drop-in sorted first wins)', () => {
    const r = check(`${plantAppend('/etc/ssh/sshd_config.d/00-evil.conf', 'PasswordAuthentication yes')}`);
    failLine(r, 'H1', ['passwordauthentication']);
  });
  it('H1: forwarding left on is caught from the running config', () => {
    const r = check(`${plantAppend('/etc/ssh/sshd_config.d/00-evil.conf', 'AllowTcpForwarding yes')}`);
    failLine(r, 'H1', ['allowtcpforwarding']);
  });
  it('H2: unattended upgrades disabled', () => {
    const r = check(`sed -i 's/"1"/"0"/' /etc/apt/apt.conf.d/20auto-upgrades; grep -rl Unattended /etc/apt/apt.conf.d | xargs sed -i 's/Unattended-Upgrade "1"/Unattended-Upgrade "0"/'`);
    failLine(r, 'H2', ['unattended']);
  });
  it('H3: Docker\'s effective live-restore is off', () => {
    const r = check(`echo '{"LiveRestoreEnabled":false,"LoggingDriver":"json-file","DefaultAddressPools":[{"Base":"10.200.0.0/16","Size":24}]}' > /var/fake-state/docker-info.json`);
    failLine(r, 'H3', ['live']);
  });
  it('H3: an address pool overlapping 10.201.0.0/16 is refused', () => {
    const r = check(`echo '{"LiveRestoreEnabled":true,"LoggingDriver":"json-file","DefaultAddressPools":[{"Base":"10.201.0.0/16","Size":24}]}' > /var/fake-state/docker-info.json`);
    failLine(r, 'H3', ['10.201']);
  });
  it('H4: /srv/polycarpic mounted from a plain device', () => {
    const r = check('echo /dev/sdb > /var/fake-state/mounted-src');
    failLine(r, 'H4', ['/dev/sdb']);
  });
  it('H4: a LUKS1 header and a group-readable key file each fail', () => {
    failLine(check('echo 1 > /var/fake-state/luks-version'), 'H4', ['luks']);
    failLine(check('chmod 0440 /etc/polycarpic/luks.key'), 'H4', ['key']);
  });
  it('H5: active swap, and a swap line in fstab', () => {
    failLine(check('touch /var/fake-state/swap-active'), 'H5', ['swap']);
    failLine(check(plantAppend('/etc/fstab', '/swapfile none swap sw 0 0')), 'H5', ['fstab']);
  });
  it('H6: a world-readable secret; a secret in a dir compose does not mount it from; two files with equal content', () => {
    failLine(check('chmod 0444 /etc/polycarpic/secrets/web/db_password_app'), 'H6', ['db_password_app']);
    failLine(check('cp -p /etc/polycarpic/secrets/web/db_password_app /etc/polycarpic/secrets/worker/db_password_app'), 'H6', ['db_password_app']);
    failLine(check('cp -p /etc/polycarpic/secrets/web/db_password_app /etc/polycarpic/staging-secrets/web/db_password_app'), 'H6', ['same']);
    failLine(check('chmod 0644 /etc/polycarpic/luks.key'), 'H6', ['luks.key']);
  });
  it('H7: a spool file whose mask hides 10005 (the M1 chmod 0600) fails, naming the file', () => {
    const r = check(`setpriv --reuid=10004 --regid=10004 --clear-groups bash -c 'umask 077; echo x > /srv/polycarpic/spool/dump/d.age; chmod 0600 /srv/polycarpic/spool/dump/d.age'`);
    failLine(r, 'H7', ['d.age']);
  });
  it('H7: a wrong owner on a data dir, and a stripped default ACL, each fail', () => {
    failLine(check('chown 1234:1234 /srv/polycarpic/pg-prod'), 'H7', ['pg-prod']);
    failLine(check('setfacl -k /srv/polycarpic/spool/wal'), 'H7', ['spool/wal']);
  });
  it('H8: a stray file in the spool, and an inflight file older than 10 minutes', () => {
    failLine(check('echo x > /srv/polycarpic/spool/dump/notes.txt'), 'H8', ['notes.txt']);
    failLine(check('mkdir -p /srv/polycarpic/spool/wal/.inflight; touch -d "30 minutes ago" /srv/polycarpic/spool/wal/.inflight/seg1'), 'H8', ['inflight']);
  });
  it('H8 positive: a fresh inflight file is allowed', () => {
    const r = check('mkdir -p /srv/polycarpic/spool/wal/.inflight; touch /srv/polycarpic/spool/wal/.inflight/seg1');
    expect(find(r.out, 'PASS', 'H8')).toBeDefined();
  });
  it('POLY-88 R9 H6: one client id in auth and web passes; one value as two names, a client secret in web, and two alike files holding anything but exactly `none` fail  [red if: the `none` exemption widens, or files_for lacks a provider file]', () => {
    const put = (f: string, v: string) => `f=/etc/polycarpic/${f}; mkdir -p $(dirname $f); rm -f $f; printf '${v}\\n' > $f; chmod 0440 $f; chgrp "$(stat -c %g $(dirname $f))" $f`;
    const ok = check([put('secrets/auth/oauth_google_client_id', 'fx-google-client-id-1'), put('secrets/web/oauth_google_client_id', 'fx-google-client-id-1'), put('secrets/auth/oauth_google_secret', 'fx-google-value-2')].join('; '));
    expect(find(ok.out, 'PASS', 'H6'), ok.out.slice(-800)).toBeDefined();
    failLine(check([put('secrets/auth/oauth_google_secret', 'fx-same-value'), put('secrets/auth/oauth_github_secret', 'fx-same-value')].join('; ')), 'H6', ['same content']);
    failLine(check([put('secrets/auth/oauth_google_secret', 'nonex'), put('secrets/auth/oauth_github_secret', 'nonex')].join('; ')), 'H6', ['same content']);
    failLine(check(put('secrets/web/oauth_google_secret', 'fx-web-must-not')), 'H6', ['oauth_google_secret']);
  });
  // seceng V3 (delta read @ cbda18b9): INFRA 8.14 starts the deploy timer only after provision-check passes, and a release that mounts a missing
  // file is quarantined for good, so one absent provider file must fail H6.
  for (const f of ['staging-secrets/auth/oauth_google_secret', 'secrets/web/oauth_github_client_id'])
    it(`POLY-88 V3 H6: with ${f} absent, provision-check prints FAIL H6 naming it and exits 1  [red if: H6 checks only the files that are there]`, () => {
      const r = check(`rm /etc/polycarpic/${f}; [ ! -e /etc/polycarpic/${f} ] || echo STILL-THERE`, { args: '; echo "rc=$?"' });
      expect(r.out).not.toContain('STILL-THERE');
      failLine(r, 'H6', [f, 'missing']);
      expect(r.out).toMatch(/^rc=1$/m);
    });
  it('H9: a host account gaining a service gid, and polyops in the docker group', () => {
    failLine(check('groupadd -g 10001 websvc; usermod -aG websvc polyops'), 'H9', ['polyops', '10001']);
    failLine(check('groupadd docker; usermod -aG docker polyops'), 'H9', ['docker']);
  });
  it('POLY-109 H10: a missing alert file, a second line in it, a value that is not one address, and a wrong mode', () => {
    failLine(check('rm /etc/polycarpic/staging-alert.env'), 'H10', ['staging-alert.env', 'missing']);
    failLine(check(plantAppend('/etc/polycarpic/prod-alert.env', 'POLY_INSTANCE=x')), 'H10', ['prod-alert.env', 'one line']);
    failLine(check(`echo 'OPERATOR_ALERT_EMAIL="a@b.example,c@d.example"' > /etc/polycarpic/prod-alert.env`), 'H10', ['prod-alert.env', 'one line']);
    failLine(check('chmod 0600 /etc/polycarpic/staging-alert.env'), 'H10', ['staging-alert.env', '644']);
  });
  it('H10: MAIL_FROM outside mail.<domain>, MAIL_FROM back in host.env, a second key in the mail file, a missing mail file, and a secret-named key in host.env', () => {
    failLine(check(`sed -i 's/^MAIL_FROM=.*/MAIL_FROM=x@polycarpic.com/' /etc/polycarpic/mail.env`), 'H10', ['mail_from']);
    failLine(check(plantAppend('/etc/polycarpic/host.env', 'MAIL_FROM=x@mail.polycarpic.com')), 'H10', ['mail_from']);
    failLine(check(plantAppend('/etc/polycarpic/staging-mail.env', 'POLY_INSTANCE=x')), 'H10', ['staging-mail.env']);
    failLine(check('rm /etc/polycarpic/mail.env'), 'H10', ['mail.env']);
    failLine(check(plantAppend('/etc/polycarpic/host.env', 'RESEND_API_KEY=abc')), 'H10', ['resend_api_key']);
    failLine(check(plantAppend('/etc/polycarpic/staging-host.env', 'DB_PASSWORD=abc')), 'H10', ['db_password']);
  });
  it('H11: zero recipient lines, and two', () => {
    failLine(check(': > /etc/polycarpic/age-recipients.txt'), 'H11', ['age-recipients']);
    failLine(check('age-keygen 2>/dev/null | age-keygen -y >> /etc/polycarpic/age-recipients.txt'), 'H11', ['2']);
  });
  it('H14: NTP not synchronised', () => {
    failLine(check('echo no > /var/fake-state/ntp'), 'H14', ['ntp']);
  });
});

describe('H14 waits a bounded time for synchronisation (real run F2: NTPSynchronized=no for the first seconds after a reboot)', () => {
  // Pin: POLY_NTP_WAIT = seconds to wait (default 60). The fake's timedatectl answers "no" for the first N calls (`ntp-no-calls`).
  const timed = (plant: string, wait: number) => {
    const t0 = Date.now();
    // calls = the timedatectl looks of this run only (the snapshot's log may hold earlier ones).
    const count = `grep -c '^timedatectl' /var/fake-state/calls.log 2>/dev/null || true`;
    const r = run(`${b2Fixture({})}\n${plant}\nbefore=$(${count}); POLY_NTP_WAIT=${wait} bash /repo/infra/provision-check.sh --b2-capabilities ${CAPS} --b2-bucket ${BUCKET}; echo "calls=$(( $(${count}) - \${before:-0} ))"`, { image: COMPLETE });
    return { r, secs: (Date.now() - t0) / 1000 };
  };
  it('the default wait is 60 s (a bounded wait, named in the script)', () => {
    expect(readFileSync(join(ROOT, 'infra', 'provision-check.sh'), 'utf8')).toMatch(/POLY_NTP_WAIT:-60/);
  });
  it('becomes synchronised within the wait: PASS H14, more than one timedatectl call, no FAIL', () => {
    const { r } = timed('echo 2 > /var/fake-state/ntp-no-calls', 8);
    expect(find(r.out, 'PASS', 'H14')).toBeDefined();
    expect(find(r.out, 'FAIL', 'H14')).toBeUndefined();
    expect(Number(/calls=(\d+)/.exec(r.out)![1])).toBeGreaterThanOrEqual(3);
  });
  // POLY-187 row 14: the two upper time bounds (15 s and 25 s over a container run) are counts of looks instead. The script looks once, then once
  // a second until POLY_NTP_WAIT, so the count is exact on any runner; the lower bound stays: a load only makes the wait longer.
  it('already synchronised: one look, no waiting', () => {
    const { r } = timed('', 30);
    expect(find(r.out, 'PASS', 'H14')).toBeDefined();
    expect(Number(/calls=(\d+)/.exec(r.out)![1]), 'one timedatectl look').toBe(1);
  });
  it('never synchronises: waits the bounded time, then FAIL H14 with the fix line', () => {
    const { r, secs } = timed('echo no > /var/fake-state/ntp', 4);
    failLine(r, 'H14', ['ntp']);
    expect(secs).toBeGreaterThanOrEqual(3.5); // it did wait
    expect(r.out).toContain('NTP is not synchronised after 4s'); // and the wait is bounded: it stopped at POLY_NTP_WAIT
    expect(Number(/calls=(\d+)/.exec(r.out)![1]), 'a look at 0, 1, 2, 3 and 4 s').toBe(5);
  });
});

describe('H12: the box B2 key (R6, S4, S5)', () => {
  it('PASS when the key holds exactly the box-key constant, is restricted to the bucket, and has no name prefix', () => {
    const r = check('');
    expect(find(r.out, 'PASS', 'H12')).toBeDefined();
  });
  it('a key that also holds listFiles fails, naming the capability, with the delete-and-recreate fix', () => {
    const t = failLine(check('', { b2: { capabilities: ['listBuckets', 'writeFiles', 'listFiles'] } }), 'H12', ['listFiles']);
    expect(t).toMatch(/fix: delete key polycarpic-put-only; recreate it with infra\/operator\/b2-setup\.py/);
  });
  it('a key missing a capability fails, naming it', () => {
    failLine(check('', { b2: { capabilities: ['listBuckets'] } }), 'H12', ['writeFiles']);
  });
  it('an unrestricted key (no bucketId / bucketName) fails', () => {
    failLine(check('', { b2: { bucketId: null, bucketName: null } }), 'H12', ['bucket']);
  });
  it('a key restricted to another bucket fails', () => {
    failLine(check('', { b2: { bucketName: 'someone-elses-bucket' } }), 'H12', ['someone-elses-bucket']);
  });
  it('a key with a namePrefix fails', () => {
    failLine(check('', { b2: { namePrefix: 'wal/' } }), 'H12', ['prefix']);
  });
  it('a rejected credential (401) fails with the fix, not a crash', () => {
    const r = run(`rm -f /var/fake-state/b2-authorize.json; ${CHECK}`, { image: COMPLETE });
    failLine(r, 'H12', [/401|unauthor|reject|denied/i]);
  });
  it('3c: a missing --b2-bucket, a missing --b2-capabilities, or an unreadable file is a FAIL with the pass-the-flags fix, never a WAIT or a skip', () => {
    const base = `${b2Fixture({})}\n`;
    const FIXTXT = 'pass --b2-capabilities <file> --b2-bucket <name>';
    for (const args of [`--b2-capabilities ${CAPS}`, `--b2-bucket ${BUCKET}`, `--b2-capabilities /nonexistent.json --b2-bucket ${BUCKET}`, '']) {
      const r = run(`${base}bash /repo/infra/provision-check.sh ${args}`, { image: COMPLETE });
      const t = failLine(r, 'H12', []);
      expect(t).toContain(FIXTXT);
      expect(find(r.out, 'WAIT', 'H12')).toBeUndefined();
    }
  });
  it('3b: the bucket comes from --b2-bucket alone: a different bucketName in the file is ignored, the flag wins', () => {
    const r = run(`${b2Fixture({})}\nsed 's/polycarpic-hetzner-backups/some-other-bucket/' ${CAPS} > /tmp/caps.json; bash /repo/infra/provision-check.sh --b2-capabilities /tmp/caps.json --b2-bucket ${BUCKET}`, { image: COMPLETE });
    expect(find(r.out, 'PASS', 'H12')).toBeDefined();
  });
  it('WAIT while backup_store_credential is absent', () => {
    const r = check('rm -f /etc/polycarpic/secrets/uploader/backup_store_credential');
    const w = find(r.out, 'WAIT', 'H12');
    expect(w).toBeDefined();
    expect(find(r.out, 'FAIL', 'H12')).toBeUndefined();
  });
  it('sends the credential to curl on stdin (--config -), never in argv; prints no credential, token or response header', () => {
    const r = run(`${b2Fixture({})}\n${CHECK} > /tmp/out 2>&1; cat /tmp/out; echo ==CALLS==; grep '^curl' /var/fake-state/calls.log`, { image: COMPLETE });
    const [out, calls] = r.out.split('==CALLS==');
    expect(calls).toMatch(/curl .*(--config|-K) -/);
    for (const v of Object.values(FX)) {
      expect(calls, `argv leaks ${v}`).not.toContain(v);
      expect(out, `output leaks ${v}`).not.toContain(v);
    }
    expect(out).not.toMatch(/authorizationToken|^HTTP\/|^authorization:/im);
  });
  it('the failure path prints no authorizationToken either', () => {
    const r = check('', { b2: { capabilities: ['listFiles', 'writeFiles'] } });
    for (const v of Object.values(FX)) expect(r.all).not.toContain(v);
  });
});

describe('H13 and H15 (R4, R6)', () => {
  it('H13 PASS when heartbeat_url exists', () => {
    expect(find(check('').out, 'PASS', 'H13')).toBeDefined();
  });
  it('H13 absent: WARN with the exact consequence text, never a PASS', () => {
    const r = check('rm /etc/polycarpic/secrets/host/heartbeat_url');
    const w = find(r.out, 'WARN', 'H13');
    expect(w?.text).toBe('heartbeat not configured: alert path B does not exist; a box going quiet or a full bucket goes unnoticed');
    expect(find(r.out, 'PASS', 'H13')).toBeUndefined();
  });
  it('H13 absent under --prod is a FAIL, not a WARN', () => {
    const r = check('rm /etc/polycarpic/secrets/host/heartbeat_url', { args: '--prod' });
    failLine(r, 'H13', ['heartbeat']);
    expect(find(r.out, 'WARN', 'H13')).toBeUndefined();
  });
  it('H15: sshd -T shows allowusers polyops; a drop-in that adds another user fails', () => {
    failLine(check(`${plantAppend('/etc/ssh/sshd_config.d/00-evil.conf', 'AllowUsers polyops mallory')}`), 'H15', ['allowusers']);
  });
  it('H15: the polyops sudoers drop-in is exactly one line and mode 0440', () => {
    failLine(check('chmod 0644 /etc/sudoers.d/*polyops* /etc/sudoers.d/90-* 2>/dev/null; true'), 'H15', ['0440']);
    failLine(check(`f=$(ls /etc/sudoers.d/* | grep -v README | head -1); echo '# x' >> $f; echo 'polyops ALL=(ALL) ALL' >> $f`), 'H15', ['sudoers']);
  });
  it('H15: any other sudoers file granting beyond Ubuntu\'s defaults fails', () => {
    failLine(check(`echo 'mallory ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/99-mallory; chmod 0440 /etc/sudoers.d/99-mallory`), 'H15', ['mallory']);
  });
  it('H15: a second account with a login shell and an authorized_keys fails', () => {
    failLine(check(`useradd -m -s /bin/bash mallory; mkdir -p /home/mallory/.ssh; echo 'ssh-ed25519 AAAA x' > /home/mallory/.ssh/authorized_keys`), 'H15', ['mallory']);
  });
  it('H15 positive: a service account with no shell and no keys is fine', () => {
    const r = check(`useradd -r -s /usr/sbin/nologin svc1`);
    expect(find(r.out, 'PASS', 'H15')).toBeDefined();
  });
});

// POLY-160 R6 (box half): the script finds its own directory before it leaves it, whatever the working directory, the spelling of its path or CDPATH.
// A planted /deploy/compose-version (what `cd /` plus a relative dirname resolves to) says 9.9.9: a run that reads it stops on "does not list ...", or prints 9.9.9.
// [red if: `here=` is resolved below `cd /`, or `unset CDPATH` is removed]
describe('POLY-160 R6: relative invocations and CDPATH reach the script\'s own files', () => {
  const variants: Array<[string, string]> = [
    ['bash provision.sh from infra/', 'cd /repo/infra && bash provision.sh'],
    ['bash ./provision.sh from infra/', 'cd /repo/infra && bash ./provision.sh'],
    ['bash infra/provision.sh from the repo root', 'cd /repo && bash infra/provision.sh'],
    ['bash provision.sh from infra/ with CDPATH set', 'cd /repo/infra && CDPATH=/:/repo bash provision.sh'],
    ['bash infra/provision.sh from the repo root with CDPATH set', 'cd /repo && CDPATH=/:/repo/infra bash infra/provision.sh'],
  ];
  for (const [name, cmd] of variants) {
    it(`${name}: the host stage reads the real infra/deploy/compose-version and ends 0`, () => {
      const r = run(`mkdir -p /deploy; echo 9.9.9 > /deploy/compose-version; ${cmd} ${HOST_ARGS} > /tmp/p.out 2>&1; echo "rc=$?"; tail -5 /tmp/p.out`, { image: HOST });
      expect(r.out, r.out).toMatch(/rc=0/);
      expect(r.out).not.toContain('9.9.9');
      expect(r.out).not.toMatch(/does not hold one version|does not list/);
    });
  }
});

// POLY-160 R7 (box half): the render home is used only as a real, empty, root-owned 0755 directory; absent is `/`; a link or a directory holding `.env` is `/` and H24 FAIL.
// The fake docker logs its argv; every compose call the check makes names --project-directory and --env-file /dev/null.
// [red if: the fallback is removed; the link or content check is removed; a call lacks --env-file /dev/null]
describe('POLY-160 R7: the render home the check hands to compose', () => {
  const HOME = '/var/lib/polycarpic/state/deploy/render-home';
  const calls = (setup: string) => {
    const r = run(`${b2Fixture({})}\n${setup}; : > /var/fake-state/calls.log; ${CHECK} > /tmp/c.out 2>&1; grep -E 'compose' /var/fake-state/calls.log | grep -E 'project-directory' || true; echo '---'; grep -E 'H24' /tmp/c.out; echo '---'; grep -E '^FAIL D1 ' /tmp/c.out`, { image: COMPLETE });
    const [argv, h24, d1] = r.out.split('---');
    return { argv: (argv ?? '').split('\n').filter(Boolean), h24: h24 ?? '', all: r.all + (d1 ?? '') };
  };
  const dirsOf = (argv: string[]) => argv.map((l) => /--project-directory (\S+)/.exec(l)?.[1]);
  it('no render home: every compose call names `/` and --env-file /dev/null', () => {
    const c = calls(`rm -rf ${HOME}`);
    expect(c.argv.length, c.all).toBeGreaterThan(0);
    expect(new Set(dirsOf(c.argv))).toEqual(new Set(['/']));
    for (const l of c.argv) expect(l).toContain('--env-file /dev/null');
  });
  it('a real, empty, root-owned 0755 render home is used as it is', () => {
    const c = calls(`rm -rf ${HOME}; install -d -m 0755 -o 0 -g 0 ${HOME}`);
    expect(new Set(dirsOf(c.argv)), c.all).toEqual(new Set([HOME]));
  });
  it('a link in its place: it is never handed to compose, H24 fails naming it and the database checks FAIL (they do not wait)', () => {
    const c = calls(`rm -rf ${HOME}; ln -s / ${HOME}`);
    expect(dirsOf(c.argv).filter((d) => d !== '/'), c.all).toEqual([]);
    expect(c.h24).toMatch(/FAIL H24/);
    expect(c.h24).toContain('render-home');
    expect(c.all).toMatch(/FAIL D1 /);
  });
  it('a render home holding `.env`: never handed to compose, H24 fails', () => {
    const c = calls(`rm -rf ${HOME}; install -d -m 0755 -o 0 -g 0 ${HOME}; echo X=1 > ${HOME}/.env`);
    expect(dirsOf(c.argv).filter((d) => d !== '/'), c.all).toEqual([]);
    expect(c.h24).toMatch(/FAIL H24/);
    expect(c.all).toMatch(/FAIL D1 /);
  });
});
