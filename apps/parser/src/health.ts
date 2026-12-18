// `polycarpic parser health` (ruling §1 I7): one ping frame on the socket; exit 0 on a pong (or `parser_busy`: the server is up and parsing),
// 1 otherwise. No child is started for a ping. Run with --v8-pool-size=1 (Addendum 2: the pids cgroup counts threads).
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { byteReader, decodeJson, encodeFrame, encodeJson, readFrame } from '@poly/parse';

export const HEALTH_DEADLINE_MS = 5_000;

export async function ping(socketPath: string, deadlineMs: number = HEALTH_DEADLINE_MS): Promise<boolean> {
  const id = randomUUID();
  const sock = connect(socketPath);
  const timer = setTimeout(() => sock.destroy(), deadlineMs);
  try {
    await new Promise<void>((resolve, reject) => {
      sock.once('connect', resolve);
      sock.once('error', reject);
    });
    sock.write(encodeFrame(encodeJson({ v: 1, id, kind: 'ping' })));
    sock.write(encodeFrame(new Uint8Array(0)));
    const a = decodeJson(await readFrame(byteReader(sock), 4_096)) as Record<string, unknown>;
    return a.v === 1 && a.id === id && (a.ok === true || (a.ok === false && a.code === 'parser_busy'));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    sock.destroy();
  }
}
