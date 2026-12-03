// POLY-143 item 4c: a port the OS says is free on the address the service will bind. A port derived from the pid sat inside Linux's ephemeral
// range, so a live socket could hold it (EADDRINUSE 0.0.0.0:41620 on CI). The auth service listens on 0.0.0.0, so that is the address to probe
// (the probe is closed again, so a start can still lose the race to another process: callers retry once on EADDRINUSE).
import net from 'node:net';

export const freePort = (host = '127.0.0.1'): Promise<number> => new Promise<number>((res, rej) => {
  const s = net.createServer();
  s.once('error', rej);
  s.listen(0, host, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => res(p)); });
});
