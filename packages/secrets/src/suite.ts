import { Aes256Gcm, CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } from '@hpke/core';

// RFC 9180 base mode, single-shot only (S2). The only module that imports @hpke/core.
export const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});

export const INFO: Uint8Array = new TextEncoder().encode('polycarpic credential v1');

export const ALG_VERSION = 1;
