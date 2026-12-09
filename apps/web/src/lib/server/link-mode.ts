// Whether this server runs in production (POLY-194 N11): fake-family providers are neither offered nor linkable there. The mode is read from
// the running process's configuration; a configuration that cannot be read counts as production, so the refusal fails closed.
import { loadConfig } from '@poly/config';

export function isProduction(): boolean {
  try {
    return loadConfig('web', process.env).appEnv === 'production';
  } catch {
    return true;
  }
}
