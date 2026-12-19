// @poly/parser (POLY-196): the parser sandbox's server, its health ping and its start refusals. The entrypoint is ./main.ts.
export { EXIT_RESIDUE, EXIT_START_REFUSED, PARSER_READ_DEADLINE_MS, residueCheck, serve, type ParserServer, type ServeOptions } from './server.ts';
export { HEALTH_DEADLINE_MS, ping } from './health.ts';
export { startRefusal } from './start.ts';
