import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptSecret,
  detectTokenType,
  encryptSecret,
  generateEncryptionKeyHex,
  maskToken,
} from '../server/crypto.mjs';

test('AES-256-GCM secret encryption round-trip, tamper detection, masking, and fail-closed key check', () => {
  const key = generateEncryptionKeyHex();
  const wrongKey = generateEncryptionKeyHex();
  const fakePat = 'github_pat_EXAMPLE_DO_NOT_USE_1234567890abcd';

  const env = encryptSecret(fakePat, key);
  assert.ok(env.startsWith('v1:'));
  assert.equal(env.includes(fakePat), false);
  assert.equal(decryptSecret(env, key), fakePat);

  // Different IV every call
  const env2 = encryptSecret(fakePat, key);
  assert.notEqual(env, env2);
  assert.equal(decryptSecret(env2, key), fakePat);

  // Wrong key must fail
  assert.throws(() => decryptSecret(env, wrongKey));

  // Tampered ciphertext must fail GCM auth tag verification
  const parts = env.split(':');
  const flipped = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decryptSecret(`${parts[0]}:${parts[1]}:${parts[2]}:${flipped}`, key));

  // Missing/invalid key must fail closed
  assert.throws(() => encryptSecret(fakePat, ''));
  assert.throws(() => encryptSecret(fakePat, 'short-key'));

  // Masking & type detection
  assert.equal(maskToken(fakePat), '••••abcd');
  assert.equal(detectTokenType(fakePat), 'fine-grained');
  assert.equal(detectTokenType('ghp_abc'), 'classic');
  assert.equal(detectTokenType('gho_abc'), 'oauth');
  assert.equal(detectTokenType('other'), 'unknown');
});
