// Builds apps/web/openapi/openapi.json from the /api/v1 registry (POLY-129 R3): `node scripts/openapi.ts` in apps/web. Deterministic (object
// keys sorted, no time or host), so CI's generated-output freshness step (infra/ci/generated.json) can compare it byte for byte.
// It has a directory to itself: the freshness check compares directory trees, and reads a single file as always fresh (POLY-143).
// Zod's own z.toJSONSchema writes every schema; no other library.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ROUTES, type ApiRoute } from '../src/lib/api/registry.ts';

const OUT_DIR = fileURLToPath(new URL('../openapi/', import.meta.url));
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
  const query = Object.entries(route.request?.query?.shape ?? {}).map(([name, schema]) => ({
    name,
    in: 'query',
    required: !(schema as z.ZodType).isOptional(),
    schema: jsonSchema(schema as z.ZodType, 'input'),
  }));
  const responses = Object.fromEntries(
    Object.entries(route.responses).map(([status, r]) => [status, { description: r.description, ...(r.schema ? { content: content(r.schema, 'output') } : {}) }]),
  );
  return {
    summary: route.summary,
    security: route.public ? [] : [{ [SESSION]: [] }],
    ...(params.length + query.length ? { parameters: [...params, ...query] } : {}),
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

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(`${OUT_DIR}openapi.json`, `${JSON.stringify(sorted(document), null, 2)}\n`);
