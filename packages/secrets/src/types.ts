export type Purpose = 'credential' | 'job_grant';

export type Binding = { purpose: Purpose; connection_id: string; entity_id: string; provider: string };

export type Recipient = { key_id: string; publicKey: Uint8Array };

export type Sealed = {
  enc: Uint8Array;
  ciphertext: Uint8Array;
  key_id: string;
  alg_version: 1;
};

export interface Opener {
  use<R>(sealed: Sealed, fn: (plain: Uint8Array) => Promise<R> | R): Promise<R>;
}
