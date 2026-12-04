// Must COMPILE: no export of the @poly/db index (value or type) is a session-user-id constructor or brand. (POLY-153 R7.1: withSession and
// NoLiveSession are exported there on purpose; only the brand names are refused.)
import type * as db from '@poly/db';

type Expect<T extends true> = T;
type Keys = keyof typeof db;
export type NoSessionConstructor = Expect<Extract<Keys, `${'session' | 'Session'}UserId`> extends never ? true : false>;

// POLY-131 N3 (real refusals): each import must fail to compile, or the @ts-expect-error itself is the error.
// @ts-expect-error PoolConfig is not exported by the index
import type { PoolConfig as _NoPoolConfig } from '@poly/db';
// @ts-expect-error configure is not exported by the index
import { configure as _noConfigure } from '@poly/db';
// @ts-expect-error close is not exported by the index
import { close as _noClose } from '@poly/db';

// POLY-131 N3: the pool settings are not on the index (they are on db/startup, apps only).
export type NoConfigure = Expect<Extract<Keys, 'configure' | 'close' | 'PoolConfig'> extends never ? true : false>;
