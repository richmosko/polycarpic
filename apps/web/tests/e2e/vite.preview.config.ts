// POLY-143 form A: the e2e preview's own Vite config (serve.ts starts `vite preview --config tests/e2e/vite.preview.config.ts`).
// It is the shipped config with ONE entry replaced: preview.proxy['/api/auth'], so that a test's client-address header becomes the address the sign-in
// service sees. The target is read from the shipped entry; nothing else under `preview` (host, port, strictPort) is set here.
import { mergeConfig, type UserConfig } from 'vite';
import base from '../../vite.config.ts';
import { e2eAuthProxy } from './client-address.ts';

const target = ((base as UserConfig).preview!.proxy!['/api/auth'] as { target: string }).target;

export default mergeConfig(base as UserConfig, { preview: { proxy: { '/api/auth': e2eAuthProxy(target) } } });
