// The parser entrypoint (POLY-196): `polycarpic parser` serves; `parser health` pings; `parser check-config` checks the start refusals and
// exits. Imports @poly/parse and node built-ins only: never db, secrets or config (layer rule). Exit 78 on a start refusal (SC11).
// Importing this module runs nothing; only the entrypoint (`node main.ts`) does.
import { ping } from './health.ts';
import { EXIT_START_REFUSED, serve } from './server.ts';
import { startRefusal } from './start.ts';

export { serve };

async function run(cmd: string | undefined): Promise<void> {
  const refusal = startRefusal(process.env);
  if (cmd === 'health') {
    process.exit(refusal === null && (await ping(process.env.PARSER_SOCKET!)) ? 0 : 1);
  } else if (cmd === 'check-config') {
    if (refusal !== null) process.stderr.write(`parser: ${refusal}\n`);
    process.exit(refusal === null ? 0 : EXIT_START_REFUSED);
  } else if (cmd === undefined) {
    if (refusal !== null) {
      process.stderr.write(`parser: ${refusal}\n`);
      process.exit(EXIT_START_REFUSED);
    }
    await serve(process.env.PARSER_SOCKET!);
    process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), level: 'info', service: 'parser', event: 'parser.started' })}\n`);
    process.on('SIGTERM', () => process.exit(0));
  } else {
    process.stderr.write('usage: polycarpic parser [health|check-config]\n');
    process.exit(64);
  }
}

if (import.meta.main) await run(process.argv[2]);
