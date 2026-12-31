/**
 * OSKA Wiki Uploaded Research Paper Store & Extractor (Node 22)
 * Stores uploaded research papers (.pdf, .md, .markdown, .txt) per project under:
 *   papers/<project-id>/
 *     ├── metadata.json
 *     └── <paper-id>.<ext>
 *
 * - Validates projectId, filename, extension, file size, and PDF %PDF- magic header.
 * - Extracts structured academic metadata (title, authors, abstract, keywords, formatted Markdown)
 *   from Markdown/Text directly and from PDFs via PyMuPDF (fitz) or pypdf when available.
 * - Strictly redacts secret patterns from any extracted text.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_TEXT_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXTS = new Set(['.pdf', '.md', '.markdown', '.txt']);

function redact(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY_HEADER]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]');
}

export function sanitizeFilename(raw, fallback = 'paper.pdf') {
  const base = path.basename(String(raw || fallback)).replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '-');
  return base.slice(0, 120) || fallback;
}

export function safePaperId(raw) {
  const id = String(raw || '').trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/.test(id) ? id : null;
}

/**
 * Parse academic paper structure from Markdown or plain extracted text:
 * detects title, authors, abstract, keywords, and clean formatted Markdown body.
 */
export function parseAcademicText(rawText, fallbackTitle = 'Research Paper') {
  const text = redact(String(rawText || '')).replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { title: fallbackTitle, authors: '', abstract: '', keywords: [], formattedMarkdown: '' };
  }

  let body = text;
  let title = '';
  let authors = '';
  let abstract = '';
  let keywords = [];

  // 1. Optional YAML frontmatter
  const fmMatch = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (fmMatch) {
    const fm = fmMatch[1];
    body = body.slice(fmMatch[0].length).trim();
    const getFm = (k) => {
      const m = new RegExp(`^${k}:\\s*(.+)$`, 'mi').exec(fm);
      return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
    };
    title = getFm('title');
    authors = getFm('authors?') || getFm('author');
    abstract = getFm('abstract') || getFm('summary');
    const kw = getFm('keywords');
    if (kw) {
      keywords = kw.replace(/^\[|\]$/g, '').split(/[,;]/).map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean).slice(0, 12);
    }
  }

  const lines = body.split('\n');

  // 2. Title from first H1 or prominent first non-empty line
  if (!title) {
    const h1Idx = lines.findIndex((l) => /^#\s+.+/.test(l.trim()));
    if (h1Idx >= 0 && h1Idx <= 6) {
      title = lines[h1Idx].trim().replace(/^#\s+/, '').trim();
      lines.splice(h1Idx, 1);
    } else {
      const firstIdx = lines.findIndex((l) => l.trim().length >= 6 && l.trim().length <= 160);
      if (firstIdx >= 0 && firstIdx <= 3) {
        title = lines[firstIdx].trim();
        lines.splice(firstIdx, 1);
      }
    }
  }

  // 3. Rejoin and normalize numbered plain-text academic headings (e.g., "1. Introduction" -> "## 1. Introduction")
  const normalized = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();

    if (!authors && /^(?:authors?|by)\s*:\s*(.+)$/i.test(t)) {
      authors = t.replace(/^(?:authors?|by)\s*:\s*/i, '').trim();
      continue;
    }
    if (keywords.length === 0 && /^(?:keywords?|index terms?)\s*[:—-]\s*(.+)$/i.test(t)) {
      keywords = t.replace(/^(?:keywords?|index terms?)\s*[:—-]\s*/i, '')
        .split(/[,;·•]/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && s.length <= 48)
        .slice(0, 12);
      continue;
    }

    // Detect standalone section headers in plain/PDF text
    if (!t.startsWith('#') && /^(?:[1-9]\d?(?:\.\d+)?\.?\s+[A-Z][A-Za-z0-9 &/,:()-]{2,80}|(?:Abstract|Introduction|Background|Related Work|Methodology|Architecture|System Design|Implementation|Experiments|Evaluation|Results|Discussion|Limitations|Future Work|Conclusion|Conclusions|References|Bibliography|Appendix)\s*)$/i.test(t)) {
      const isSub = /^[1-9]\d?\.\d+/.test(t);
      normalized.push(`${isSub ? '###' : '##'} ${t}`);
      continue;
    }
    normalized.push(line);
  }

  let formatted = normalized.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // 4. Extract Abstract block if not found in frontmatter
  if (!abstract) {
    const absHeading = /(?:^|\n)##\s*Abstract\s*\n+([\s\S]+?)(?=\n##\s|\n###\s|$)/i.exec(formatted);
    if (absHeading) {
      abstract = absHeading[1].replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
      formatted = (formatted.slice(0, absHeading.index) + '\n\n' + formatted.slice(absHeading.index + absHeading[0].length)).trim();
    } else {
      const absInline = /(?:^|\n)\**Abstract[.:\-—]*\**\s+([^\n]+(?:\n[^\n#]+){0,6})/i.exec(formatted);
      if (absInline) {
        abstract = absInline[1].replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
        formatted = (formatted.slice(0, absInline.index) + '\n\n' + formatted.slice(absInline.index + absInline[0].length)).trim();
      }
    }
  }

  return {
    title: title || fallbackTitle,
    authors,
    abstract,
    keywords,
    formattedMarkdown: formatted.slice(0, 120_000),
  };
}

/**
 * Extract text & page count from a local PDF file using Python (PyMuPDF / pypdf).
 * Falls back cleanly with extracted=false if Python or PDF libraries are unavailable.
 */
function extractPdfText(pdfFilePath) {
  const pyScript = [
    'import json, sys',
    'p = sys.argv[1]',
    'out = {"extracted": False, "pageCount": 0, "title": "", "author": "", "text": ""}',
    'try:',
    '  import fitz',
    '  doc = fitz.open(p)',
    '  out["pageCount"] = len(doc)',
    '  meta = doc.metadata or {}',
    '  out["title"] = (meta.get("title") or "").strip()',
    '  out["author"] = (meta.get("author") or "").strip()',
    '  parts = [doc[i].get_text("text") for i in range(min(len(doc), 80))]',
    '  out["text"] = "\\n\\n".join(parts)',
    '  out["extracted"] = True',
    'except Exception:',
    '  try:',
    '    from pypdf import PdfReader',
    '    r = PdfReader(p)',
    '    out["pageCount"] = len(r.pages)',
    '    meta = r.metadata or {}',
    '    out["title"] = str(meta.get("/Title") or "").strip()',
    '    out["author"] = str(meta.get("/Author") or "").strip()',
    '    parts = [(r.pages[i].extract_text() or "") for i in range(min(len(r.pages), 80))]',
    '    out["text"] = "\\n\\n".join(parts)',
    '    out["extracted"] = True',
    '  except Exception:',
    '    pass',
    'print(json.dumps(out))',
  ].join('\n');

  for (const bin of ['python', 'python3', 'py']) {
    try {
      const args = bin === 'py' ? ['-3', '-c', pyScript, pdfFilePath] : ['-c', pyScript, pdfFilePath];
      const stdout = execFileSync(bin, args, { encoding: 'utf8', timeout: 12_000, maxBuffer: 12 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
      const parsed = JSON.parse(stdout.trim());
      if (parsed && parsed.extracted) return parsed;
    } catch {
      // try next python binary or fall back cleanly
    }
  }
  return { extracted: false, pageCount: 0, title: '', author: '', text: '' };
}

export function createPapersStore({ papersDir }) {
  fs.mkdirSync(papersDir, { recursive: true });

  function projDir(projectId) {
    const dir = path.resolve(papersDir, projectId);
    if (!dir.startsWith(papersDir + path.sep)) throw new Error('Invalid project path');
    return dir;
  }

  function metaPath(projectId) {
    return path.join(projDir(projectId), 'metadata.json');
  }

  function readMeta(projectId) {
    const mp = metaPath(projectId);
    if (!fs.existsSync(mp)) return { activePaperId: null, papers: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(mp, 'utf8'));
      return {
        activePaperId: parsed.activePaperId || null,
        papers: Array.isArray(parsed.papers) ? parsed.papers : [],
      };
    } catch {
      return { activePaperId: null, papers: [] };
    }
  }

  function writeMeta(projectId, data) {
    const dir = projDir(projectId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(metaPath(projectId), JSON.stringify(data, null, 2) + '\n', 'utf8');
  }

  function publicPaperRecord(projectId, rec) {
    return {
      ...rec,
      fileUrl: `/papers/${encodeURIComponent(projectId)}/${encodeURIComponent(rec.storedFilename)}`,
      apiFileUrl: `/api/projects/${encodeURIComponent(projectId)}/papers/${encodeURIComponent(rec.id)}/file`,
    };
  }

  function listPapers(projectId) {
    const meta = readMeta(projectId);
    const papers = meta.papers
      .map((rec) => publicPaperRecord(projectId, rec))
      .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
    const activePaperId = meta.activePaperId && papers.some((p) => p.id === meta.activePaperId)
      ? meta.activePaperId
      : (papers[0]?.id || null);
    return { activePaperId, papers };
  }

  function savePaper(projectId, opts) {
    const originalFilename = sanitizeFilename(opts.filename || 'research-paper.pdf');
    const ext = path.extname(originalFilename).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      const err = new Error('Unsupported file type. Upload a .pdf, .md, .markdown, or .txt research paper.');
      err.statusCode = 400;
      throw err;
    }

    const base64Clean = String(opts.base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!base64Clean) {
      const err = new Error('File content (base64) is required.');
      err.statusCode = 400;
      throw err;
    }

    const buf = Buffer.from(base64Clean, 'base64');
    const isPdf = ext === '.pdf';
    if (buf.length === 0) {
      const err = new Error('Uploaded file is empty.');
      err.statusCode = 400;
      throw err;
    }
    if (isPdf && buf.length > MAX_PDF_BYTES) {
      const err = new Error(`PDF exceeds maximum size (${MAX_PDF_BYTES / 1048576} MB).`);
      err.statusCode = 413;
      throw err;
    }
    if (!isPdf && buf.length > MAX_TEXT_BYTES) {
      const err = new Error(`Markdown/Text file exceeds maximum size (${MAX_TEXT_BYTES / 1048576} MB).`);
      err.statusCode = 413;
      throw err;
    }
    if (isPdf && buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      const err = new Error('Invalid PDF file (missing %PDF- header).');
      err.statusCode = 400;
      throw err;
    }

    const dir = projDir(projectId);
    fs.mkdirSync(dir, { recursive: true });

    const paperId = `paper-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const storedFilename = `${paperId}${ext}`;
    const absFile = path.join(dir, storedFilename);
    fs.writeFileSync(absFile, buf);

    const fallbackTitle = path.basename(originalFilename, ext).replace(/[-_]+/g, ' ').trim() || 'Uploaded Research Paper';
    let pageCount = 0;
    let extractedFromPdf = false;
    let parsed;

    if (isPdf) {
      const pdfInfo = extractPdfText(absFile);
      pageCount = pdfInfo.pageCount || 0;
      extractedFromPdf = !!pdfInfo.extracted && (pdfInfo.text || '').trim().length > 0;
      const sourceText = String(opts.companionMarkdown || '').trim() || pdfInfo.text || '';
      parsed = parseAcademicText(sourceText, pdfInfo.title || fallbackTitle);
      if (!parsed.authors && pdfInfo.author) parsed.authors = redact(pdfInfo.author);
    } else {
      const textContent = buf.toString('utf8');
      parsed = parseAcademicText(textContent, fallbackTitle);
    }

    const userKeywords = Array.isArray(opts.keywords)
      ? opts.keywords.map((k) => String(k).trim()).filter(Boolean)
      : typeof opts.keywords === 'string' && opts.keywords.trim()
        ? opts.keywords.split(/[,;]/).map((k) => k.trim()).filter(Boolean)
        : [];

    const record = {
      id: paperId,
      projectId,
      kind: isPdf ? 'pdf' : 'markdown',
      originalFilename,
      storedFilename,
      mimeType: isPdf ? 'application/pdf' : ext === '.txt' ? 'text/plain; charset=utf-8' : 'text/markdown; charset=utf-8',
      sizeBytes: buf.length,
      pageCount,
      extractedFromPdf,
      title: redact(String(opts.title || '').trim()) || parsed.title || fallbackTitle,
      authors: redact(String(opts.authors || '').trim()) || parsed.authors || '',
      abstract: redact(String(opts.abstract || '').trim()) || parsed.abstract || '',
      keywords: userKeywords.length ? userKeywords.slice(0, 12) : parsed.keywords,
      formattedMarkdown: redact(String(opts.companionMarkdown || '').trim()) || parsed.formattedMarkdown || '',
      uploadedAt: new Date().toISOString(),
      uploadedBy: String(opts.uploadedBy || 'local'),
    };

    const meta = readMeta(projectId);
    meta.papers.unshift(record);
    if (opts.setActive !== false || !meta.activePaperId) {
      meta.activePaperId = record.id;
    }
    writeMeta(projectId, meta);
    return publicPaperRecord(projectId, record);
  }

  function updatePaper(projectId, paperId, patch) {
    const meta = readMeta(projectId);
    const idx = meta.papers.findIndex((p) => p.id === paperId);
    if (idx < 0) return null;
    const rec = meta.papers[idx];
    if (typeof patch.title === 'string' && patch.title.trim()) rec.title = redact(patch.title.trim().slice(0, 220));
    if (typeof patch.authors === 'string') rec.authors = redact(patch.authors.trim().slice(0, 220));
    if (typeof patch.abstract === 'string') rec.abstract = redact(patch.abstract.trim().slice(0, 2000));
    if (Array.isArray(patch.keywords)) rec.keywords = patch.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 12);
    if (typeof patch.formattedMarkdown === 'string') rec.formattedMarkdown = redact(patch.formattedMarkdown.slice(0, 120_000));
    if (patch.setActive === true) meta.activePaperId = rec.id;
    rec.updatedAt = new Date().toISOString();
    meta.papers[idx] = rec;
    writeMeta(projectId, meta);
    return publicPaperRecord(projectId, rec);
  }

  function deletePaper(projectId, paperId) {
    const meta = readMeta(projectId);
    const idx = meta.papers.findIndex((p) => p.id === paperId);
    if (idx < 0) return false;
    const [removed] = meta.papers.splice(idx, 1);
    const absFile = path.join(projDir(projectId), removed.storedFilename);
    try { if (fs.existsSync(absFile)) fs.unlinkSync(absFile); } catch {}
    if (meta.activePaperId === paperId) {
      meta.activePaperId = meta.papers[0]?.id || null;
    }
    writeMeta(projectId, meta);
    return true;
  }

  function resolveFileByPaperId(projectId, paperId) {
    const meta = readMeta(projectId);
    const rec = meta.papers.find((p) => p.id === paperId);
    if (!rec) return null;
    const absFile = path.resolve(projDir(projectId), rec.storedFilename);
    if (!absFile.startsWith(projDir(projectId) + path.sep) || !fs.existsSync(absFile)) return null;
    return { record: rec, filePath: absFile };
  }

  function resolveFileByFilename(projectId, filename) {
    const safeName = path.basename(String(filename || ''));
    if (!safeName || safeName === 'metadata.json') return null;
    const meta = readMeta(projectId);
    const rec = meta.papers.find((p) => p.storedFilename === safeName);
    if (!rec) return null;
    const absFile = path.resolve(projDir(projectId), safeName);
    if (!absFile.startsWith(projDir(projectId) + path.sep) || !fs.existsSync(absFile)) return null;
    return { record: rec, filePath: absFile };
  }

  return {
    listPapers,
    savePaper,
    updatePaper,
    deletePaper,
    resolveFileByPaperId,
    resolveFileByFilename,
  };
}
