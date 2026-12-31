#!/usr/bin/env node
/**
 * One-time Neon Postgres schema initializer & RBAC principal seeder.
 * Usage:
 *   DATABASE_URL="postgres://..." node scripts/init-neon-db.mjs
 *
 * Security:
 * - Zero hardcoded passwords. Generates cryptographically random temporary passwords
 *   per new account, stores ONLY salted scrypt hashes, and prints temp passwords ONCE.
 * - Forces password reset on first login (`must_reset_pw = TRUE`).
 * - Idempotent: existing users are never overwritten.
 */
import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';
import path from 'node:path';
import { generateTempPassword, hashPassword } from '../server/auth.mjs';

const dbUrl = String(process.env.DATABASE_URL || '').trim();
if (!dbUrl) {
  console.error('[ERROR] DATABASE_URL environment variable is required.');
  process.exit(1);
}

const sql = neon(dbUrl);
const root = process.cwd();
const schemaPath = path.join(root, 'server/schema.sql');
const principalsPath = path.join(root, 'src/data/rbac/principals.json');

const schemaSql = fs.readFileSync(schemaPath, 'utf8');
const statements = schemaSql
  .split(/;\s*\n/)
  .map((s) => s.replace(/--.*$/gm, '').trim())
  .filter(Boolean);

console.log(`Applying ${statements.length} schema statements...`);
for (const stmt of statements) {
  await sql.query(stmt);
}
console.log('[OK] Schema initialized.');

const principals = JSON.parse(fs.readFileSync(principalsPath, 'utf8'));
const primaryByHandle = new Map();
for (const pr of principals) {
  const handle = String(pr.githubHandle || '').trim();
  if (!handle) continue;
  const low = handle.toLowerCase();
  const prev = primaryByHandle.get(low);
  if (!prev || (prev.role !== 'superadmin' && pr.role === 'superadmin')) {
    primaryByHandle.set(low, { id: String(pr.id).toLowerCase(), role: pr.role });
  }
}

const created = [];
for (const pr of principals) {
  const id = String(pr.id).toLowerCase();
  const handle = String(pr.githubHandle || '').trim();
  const primary = handle ? primaryByHandle.get(handle.toLowerCase()) : null;
  const aliasOf = primary && primary.id !== id ? primary.id : null;
  const existing = await sql`SELECT id FROM users WHERE id = ${id}`;
  if (existing.length > 0) {
    console.log(`[SKIP] User ${id} already exists.`);
    continue;
  }
  const tempPassword = generateTempPassword();
  const passwordHash = hashPassword(tempPassword);
  await sql`
    INSERT INTO users (id, role, display_label, github_handle, alias_of, permissions, password_hash, must_reset_pw, disabled, session_version)
    VALUES (
      ${id},
      ${pr.role === 'superadmin' ? 'superadmin' : 'team'},
      ${String(pr.displayLabel || id)},
      ${handle},
      ${aliasOf},
      ${Array.isArray(pr.permissions) ? pr.permissions : []},
      ${passwordHash},
      TRUE,
      FALSE,
      1
    )
  `;
  created.push({ id, role: pr.role, githubHandle: handle, aliasOf, tempPassword });
}

if (created.length > 0) {
  console.log('\n=== ONE-TIME TEMPORARY PASSWORDS (copy now — never stored or shown again!) ===');
  for (const u of created) {
    console.log(`  ${u.id.padEnd(10)} (${u.role.padEnd(10)}, @${u.githubHandle}${u.aliasOf ? ` -> alias of ${u.aliasOf}` : ''}): ${u.tempPassword}`);
  }
  console.log('Each account MUST reset its password on first login at /login/\n');
} else {
  console.log('[OK] All 5 RBAC accounts already present.');
}
