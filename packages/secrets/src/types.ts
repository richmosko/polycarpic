export type Binding = { connection_id: string; entity_id: string; provider: string };

export type Recipient = { key_id: string; publicKey: Uint8Array };

export type Sealed = {
  enc: Uint8Array;
  ciphertext: Uint8Array;
  key_id: string;
  alg_version: 1;
};

// A type alias, not an interface: qa's opener test casts it to Record<string, unknown>,
// which TypeScript refuses for an interface (no implicit index signature).
export type Opener = {
  use<R>(sealed: Sealed, fn: (plain: Uint8Array) => Promise<R> | R): Promise<R>;
};
