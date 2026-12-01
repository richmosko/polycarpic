// Builds apps/web/openapi.json from the /api/v1 registry (POLY-129 R3): `node scripts/openapi.ts` in apps/web. Deterministic (object
// keys sorted, no time or host), so CI's generated-output freshness step (infra/ci/generated.json) can compare it byte for byte.
// Zod's own z.toJSONSchema writes every schema; no other library.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ROUTES, type ApiRoute } from '../src/lib/api/registry.ts';

const OUT = fileURLToPath(new URL('../openapi.json', import.meta.url));
const SESSION = 'session';

function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): Record<string, unknown> {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io }) as Record<string, unknown>;
  return rest;
}
const content = (schema: z.ZodType, io: 'input' | 'output') => ({ 'application/json': { schema: jsonSchema(schema, io) } });

function operation(route: ApiRoute): Record<string, unknown> {
  const params = Object.entries(route.request?.params?.shape ?? {}).map(([name, schema]) => ({
    name,
    in: 'path',
    required: true,
    schema: jsonSchema(schema as z.ZodType, 'input'),
  }));
  const responses = Object.fromEntries(
    Object.entries(route.responses).map(([status, r]) => [status, { description: r.description, ...(r.schema ? { content: content(r.schema, 'output') } : {}) }]),
  );
  return {
    summary: route.summary,
    security: route.public ? [] : [{ [SESSION]: [] }],
    ...(params.length ? { parameters: params } : {}),
    ...(route.request?.body ? { requestBody: { required: true, content: content(route.request.body, 'input') } } : {}),
    responses,
  };
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
  );
}

const paths: Record<string, Record<string, unknown>> = {};
for (const route of ROUTES) (paths[route.path] ??= {})[route.method.toLowerCase()] = operation(route);

const document = {
  openapi: '3.1.0',
  info: { title: 'polycarpic API', version: 'v1' },
  components: { securitySchemes: { [SESSION]: { type: 'apiKey', in: 'cookie', name: '__Host-poly_handle' } } },
  paths,
};

writeFileSync(OUT, `${JSON.stringify(sorted(document), null, 2)}\n`);
