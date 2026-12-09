// Whether this server runs in production (POLY-194 N11): fake-family providers are neither offered nor linkable there. The mode is read from
// the running process's configuration; a configuration that cannot be read counts as production, so the refusal fails closed.
import { loadConfig } from '@poly/config';

export function appEnv(): string {
  try {
    return loadConfig('web', process.env).appEnv;
  } catch {
    return 'production';
  }
}

export const isProduction = (): boolean => appEnv() === 'production';
