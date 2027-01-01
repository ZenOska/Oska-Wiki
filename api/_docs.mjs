import fs from 'node:fs';
import path from 'node:path';
import { getSql, isDbConfigured } from '../server/db.mjs';

export function redactSecrets(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]');
}

export function readSeedJson(relPath, fallback) {
  try {
    const p = path.join(process.cwd(), relPath);
    if (!fs.existsSync(p)) return fallback;
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

export async function getWikiDoc(docKey, fallback) {
  if (!isDbConfigured()) return fallback;
  const sql = getSql();
  const rows = await sql`SELECT payload FROM wiki_documents WHERE doc_key = ${docKey} LIMIT 1`;
  if (rows.length > 0 && rows[0].payload != null) return rows[0].payload;
  return fallback;
}

export async function putWikiDoc(docKey, payload, updatedBy = 'team') {
  const sql = getSql();
  await sql`
    INSERT INTO wiki_documents (doc_key, payload, updated_by, updated_at)
    VALUES (${docKey}, ${JSON.stringify(payload)}::jsonb, ${String(updatedBy)}, NOW())
    ON CONFLICT (doc_key) DO UPDATE SET
      payload = EXCLUDED.payload,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
  `;
  return payload;
}

/**
 * Atomically merges a single project's metadata patch into the `project_edits` JSONB document.
 * Prevents concurrent read-modify-write clobbering across users or parallel requests.
 */
export async function patchProjectEditDoc(projectId, patchObj, updatedBy = 'team') {
  const sql = getSql();
  const nowIso = new Date().toISOString();
  const patchJson = JSON.stringify(patchObj);
  const rows = await sql`
    INSERT INTO wiki_documents (doc_key, payload, updated_by, updated_at)
    VALUES (
      'project_edits',
      jsonb_build_object(
        'edits', jsonb_build_object(${projectId}::text, ${patchJson}::jsonb),
        'updatedAt', ${nowIso}::text
      ),
      ${String(updatedBy)},
      NOW()
    )
    ON CONFLICT (doc_key) DO UPDATE SET
      payload = jsonb_set(
        jsonb_set(
          COALESCE(wiki_documents.payload, '{"edits":{}}'::jsonb),
          '{edits}',
          COALESCE(wiki_documents.payload->'edits', '{}'::jsonb)
            || jsonb_build_object(
                 ${projectId}::text,
                 COALESCE(wiki_documents.payload->'edits'->${projectId}::text, '{}'::jsonb)
                   || ${patchJson}::jsonb
               ),
          true
        ),
        '{updatedAt}',
        to_jsonb(${nowIso}::text),
        true
      ),
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
    RETURNING payload->'edits'->${projectId}::text AS record
  `;
  return rows[0]?.record || patchObj;
}

export function safePageId(raw) {
  const id = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return id || null;
}

export function loadSeedPages() {
  const idx = readSeedJson('src/data/pages/index.json', { version: 2, pages: [] });
  const pages = Array.isArray(idx.pages) ? idx.pages : [];
  const markdowns = {};
  for (const pg of pages) {
    if (!pg?.id) continue;
    const p = path.join(process.cwd(), 'src/data/pages', `${pg.id}.md`);
    try {
      markdowns[pg.id] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    } catch {
      markdowns[pg.id] = '';
    }
  }
  return { version: 2, pages, markdowns };
}
