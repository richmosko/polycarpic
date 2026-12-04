// POLY-186: the sign-in route count `image.sh check` expects, read from the source list (POLY-143 D8: no number is kept anywhere else).
// Needs the installed workspace (route-policy.ts imports better-auth), so it runs in a job that has run `pnpm install`, never in `build`.
// Prints the count on stdout; any failure exits non-zero with nothing printed.
const m = await import(new URL('../../packages/auth/src/route-policy.ts', import.meta.url).href);
const n = Object.keys(m.AUTH_ROUTES).length;
if (!Number.isInteger(n) || n < 1) {
  console.error(`auth-route-count: the route count read from the source is '${n}'`);
  process.exit(1);
}
console.log(n);
