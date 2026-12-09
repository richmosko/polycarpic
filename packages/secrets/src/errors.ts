// The nine named errors of the secrets seam (SECURITY §6.3, S8). Each has a
// fixed text, no `cause`, and never echoes key material or file content.

export class BindingInvalid extends Error {
  override name = 'BindingInvalid';
  constructor(field: 'purpose' | 'connection_id' | 'entity_id' | 'provider' | 'key_id' | 'alg_version') {
    super(`the credential binding is invalid: ${field}`);
  }
}

export class PublicKeyInvalid extends Error {
  override name = 'PublicKeyInvalid';
  constructor() {
    super('the sealing public key is invalid');
  }
}

export class PlaintextInvalid extends Error {
  override name = 'PlaintextInvalid';
  constructor() {
    super('the credential plaintext is empty or too long');
  }
}

export class SealedInvalid extends Error {
  override name = 'SealedInvalid';
  constructor(field: 'alg_version' | 'key_id' | 'enc' | 'ciphertext') {
    super(`the sealed credential is malformed: ${field}`);
  }
}

export class KeyringMissing extends Error {
  override name = 'KeyringMissing';
  constructor() {
    super('the credential keyring file is missing');
  }
}

export class KeyringUnreadable extends Error {
  override name = 'KeyringUnreadable';
  constructor() {
    super('the credential keyring file cannot be read');
  }
}

export class KeyringInvalid extends Error {
  override name = 'KeyringInvalid';
  constructor(
    reason:
      | 'not a regular file'
      | 'writable by group or others'
      | 'empty'
      | 'too large'
      | { line: number },
  ) {
    super(
      `the credential keyring file is invalid: ${typeof reason === 'string' ? reason : `line ${reason.line}`}`,
    );
  }
}

export class UnknownKeyId extends Error {
  override name = 'UnknownKeyId';
  // key_id has passed the key_id grammar before this is constructed.
  constructor(keyId: string) {
    super(`no credential key for key_id ${keyId}`);
  }
}

export class OpenFailed extends Error {
  override name = 'OpenFailed';
  constructor() {
    super('the sealed credential did not open');
  }
}
