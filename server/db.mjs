/**
 * Neon Postgres Database Client (Serverless HTTP driver: @neondatabase/serverless)
 * Activated whenever process.env.DATABASE_URL is set.
 */
import { neon } from '@neondatabase/serverless';

export function isDbConfigured() {
  return Boolean(String(process.env.DATABASE_URL || '').trim());
}

let cachedSql = null;

export function getSql() {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (!url) throw new Error('DATABASE_URL is not configured.');
  if (!cachedSql) cachedSql = neon(url);
  return cachedSql;
}

export async function appendDbAudit(actor, action, details = {}) {
  const sql = getSql();
  const safe = {};
  for (const [k, v] of Object.entries(details || {})) {
    if (/(password|token|secret|authorization|cookie|hash|encrypted)/i.test(k)) continue;
    safe[k] = typeof v === 'string' ? v.slice(0, 300) : v;
  }
  await sql`
    INSERT INTO audit_log (actor, action, details_json)
    VALUES (${String(actor || 'anonymous')}, ${String(action)}, ${JSON.stringify(safe)}::jsonb)
  `;
}
