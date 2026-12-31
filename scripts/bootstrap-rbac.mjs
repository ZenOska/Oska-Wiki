#!/usr/bin/env node
/**
 * One-time local RBAC bootstrap script.
 * - Reads account metadata from src/data/rbac/principals.json.
 * - Generates cryptographically secure temporary passwords (never hardcoded).
 * - Stores ONLY salted scrypt password hashes in gitignored data/auth-runtime/users.json.
 * - Prints each temporary password ONCE to stdout during interactive setup.
 * - Sets mustResetPasswordOnFirstLogin = true for every account.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PRINCIPALS_PATH = path.join(ROOT, 'src/data/rbac/principals.json');
const RUNTIME_DIR = path.join(ROOT, 'data/auth-runtime');
const USERS_PATH = path.join(RUNTIME_DIR, 'users.json');
const AUDIT_PATH = path.join(RUNTIME_DIR, 'audit.log.jsonl');

const FORCE = process.argv.includes('--force');

function generateSecurePassword() {
  return crypto.randomBytes(18).toString('base64url');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function main() {
  if (fs.existsSync(USERS_PATH) && !FORCE) {
    console.log(`[SKIP] ${USERS_PATH} already exists. Re-run with --force to rotate bootstrap credentials.`);
    return;
  }

  const principals = JSON.parse(fs.readFileSync(PRINCIPALS_PATH, 'utf8'));
  const now = new Date().toISOString();

  fs.mkdirSync(RUNTIME_DIR, { recursive: true });

  const users = [];
  console.log('\n=== ONE-TIME RBAC BOOTSTRAP CREDENTIALS (SHOWN ONCE — DO NOT COMMIT) ===\n');
  for (const p of principals) {
    const tempPassword = generateSecurePassword();
    console.log(`  userId: ${p.id.padEnd(10)} | role: ${p.role.padEnd(10)} | tempPassword: ${tempPassword}`);
    users.push({
      id: p.id,
      role: p.role,
      displayLabel: p.displayLabel,
      permissions: p.permissions,
      passwordHash: hashPassword(tempPassword),
      mustResetPasswordOnFirstLogin: true,
      disabled: false,
      sessionVersion: 1,
      createdAt: now,
      passwordUpdatedAt: now,
    });
  }

  fs.writeFileSync(USERS_PATH, JSON.stringify({ version: 1, generatedAt: now, users }, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });

  const auditEntry = {
    timestamp: now,
    actor: 'system:bootstrap',
    action: FORCE ? 'rbac.bootstrap.rotated' : 'rbac.bootstrap.initialized',
    targetCount: users.length,
    note: 'Salted scrypt hashes stored in data/auth-runtime/users.json; passwords not logged.',
  };
  fs.appendFileSync(AUDIT_PATH, JSON.stringify(auditEntry) + '\n', { encoding: 'utf8', mode: 0o600 });

  console.log(`\n[OK] Wrote hashed user store to ${USERS_PATH}`);
  console.log(`[OK] Recorded audit event in ${AUDIT_PATH}`);
  console.log('[NOTE] Every account is required to reset its password on first login.\n');
}

main();
