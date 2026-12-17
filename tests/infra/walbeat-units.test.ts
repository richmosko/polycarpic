// POLY-190e, seceng S4: the WAL heartbeat units run one fixed command with no writable input. The committed files are checked, and each
// weakening planted in a copy of their text must be found. Runs alone:
//   pnpm exec vitest run -c tests/infra/vitest.config.ts walbeat-units
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(fileURLToPath(new URL(`../../infra/backup/systemd/${f}`, import.meta.url)), 'utf8');
const SERVICE = read('polycarpic-walbeat.service');
const TIMER = read('polycarpic-walbeat.timer');

const ARGV =
  '/usr/bin/docker compose -p polycarpic-prod --project-directory /var/lib/polycarpic/state/deploy/render-home --env-file /dev/null exec -T postgres psql -U postgres -d postgres -X -tAc "SELECT pg_catalog.pg_current_xact_id()"';
/** every directive the [Unit] and [Service] sections may hold, each exactly once: a new one (EnvironmentFile=, Requires=polycarpic-uploader…) is a fault */
const WANT: Record<string, string> = {
  After: 'docker.service',
  Requires: 'docker.service',
  Type: 'oneshot',
  ExecStart: ARGV,
  StandardOutput: 'null',
  TimeoutStartSec: '30',
  NoNewPrivileges: 'yes',
  PrivateTmp: 'yes',
  ProtectHome: 'yes',
};

function faults(text: string): string[] {
  const got = text.split('\n').filter((l) => l !== '' && !l.startsWith('[') && !l.startsWith('Description='));
  const want = Object.entries(WANT).map(([k, v]) => `${k}=${v}`);
  return [...got.filter((l) => !want.includes(l)).map((l) => `unexpected: ${l}`), ...want.filter((l) => got.filter((g) => g === l).length !== 1).map((l) => `not exactly once: ${l}`)];
}

describe('polycarpic-walbeat.service (S4)', () => {
  it('holds exactly the ruled directives: the fixed argv on database postgres, the timeout and the hardening  [red if: any line is added, dropped or changed]', () => {
    expect(faults(SERVICE)).toEqual([]);
  });
  const plants: Array<[string, (t: string) => string]> = [
    ['-d polycarpic', (t) => t.replace('-d postgres', '-d polycarpic')],
    ['an EnvironmentFile=', (t) => `${t}EnvironmentFile=/etc/polycarpic/walbeat.env\n`],
    ['sh -c', (t) => t.replace('ExecStart=', 'ExecStart=/bin/sh -c ')],
    ['a dependency on the uploader', (t) => t.replace('Requires=docker.service', 'Requires=docker.service polycarpic-uploader.service')],
    ['BindsTo= on the uploader', (t) => `${t}BindsTo=polycarpic-uploader.service\n`],
    ['no NoNewPrivileges', (t) => t.replace('NoNewPrivileges=yes\n', '')],
  ];
  for (const [name, plant] of plants) {
    it(`control: ${name} is found`, () => {
      expect(plant(SERVICE)).not.toBe(SERVICE);
      expect(faults(plant(SERVICE))).not.toEqual([]);
    });
  }
  it('the timer runs it every minute, and the uploader units do not name it  [red if: the beat slows, or the uploader waits on it]', () => {
    expect(TIMER).toContain('\nOnCalendar=minutely\n');
    expect(TIMER).toContain('\nWantedBy=timers.target\n');
    expect(read('polycarpic-uploader.service') + read('polycarpic-uploader.timer')).not.toContain('walbeat');
  });
});
