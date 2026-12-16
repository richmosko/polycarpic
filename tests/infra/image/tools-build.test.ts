// POLY-234: the rclone we ship in the tools image, read from the built binary (CVE-2026-97044, -97047, -97048, -97049, -97053).
// Runs in the `image` job (needs a Docker daemon). `go version -m` comes from the Caddy builder, which that job already pulls.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { atLeast, effectiveMod, goVersion } from './gobin.ts';
import { ROOT, sh } from './stack.ts';

describe('the built rclone', () => {
  const df = readFileSync(join(ROOT, 'infra', 'caddy', 'Dockerfile'), 'utf8');
  const GO = (/^FROM (caddy:\S+-builder@sha256:[0-9a-f]{64}) AS build/m.exec(df) ?? [])[1] ?? '';
  const IMG = 'poly234-tools-build:test';
  it('/usr/local/bin/rclone: v1.76.0, static, Go >= 1.27.5, x/net >= 0.64.0', { timeout: 900_000 }, () => {
    const b = sh('docker', ['build', '-t', IMG, '-f', join(ROOT, 'infra', 'backup', 'tools.Dockerfile'), join(ROOT, 'infra', 'backup')]);
    expect(b.code, b.err.slice(-400)).toBe(0);
    const ver = sh('docker', ['run', '--rm', '--network', 'none', '--entrypoint', '/usr/local/bin/rclone', IMG, 'version']);
    expect(ver.code, ver.err).toBe(0);
    expect(ver.out.split('\n')[0]).toBe('rclone v1.76.0'); // red: a build with no version flag, or another release
    expect(ver.out).toContain('go/linking: static'); // red: CGO_ENABLED=0 taken out
    const name = `poly234bin${process.pid}`;
    const dir = mkdtempSync(join(tmpdir(), 'poly234-bin-'));
    try {
      expect(sh('docker', ['create', '--name', name, IMG]).code).toBe(0);
      const cp = sh('docker', ['cp', `${name}:/usr/local/bin/rclone`, join(dir, 'rclone')]);
      expect(cp.code, cp.err).toBe(0);
      const v = sh('docker', ['run', '--rm', '-v', `${dir}:/b:ro`, '--entrypoint', 'go', GO, 'version', '-m', '/b/rclone']);
      expect(v.code, v.err).toBe(0);
      const go = goVersion(v.out);
      expect(go, 'the binary names its Go release').not.toBeNull();
      expect.soft(atLeast(go!, '1.27.5'), `Go ${go}`).toBe(true); // red: the 1.27.3 release binary
      const xnet = effectiveMod(v.out, 'golang.org/x/net');
      expect(xnet, 'the binary lists golang.org/x/net').not.toBeNull();
      expect.soft(atLeast(xnet!, 'v0.64.0'), `effective x/net ${xnet}`).toBe(true); // red: x/net 0.62.0
    } finally { sh('docker', ['rm', '-f', name]); rmSync(dir, { recursive: true, force: true }); }
  });
});
