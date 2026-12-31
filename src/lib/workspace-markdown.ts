/**
 * XSS-safe Markdown renderer & secret redactor for OSKA Wiki docs, READMEs, and Research Papers.
 * Supports headings, paragraphs, bold/italic/code, links, blockquotes, fenced code blocks,
 * unordered/ordered/task lists, horizontal rules, and GFM tables.
 * Never injects unescaped raw HTML. Allows only http:, https:, or root-relative / URLs.
 */

export function redactSecrets(input: string): string {
  return String(input || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY_HEADER]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return escapeHtml(trimmed);
  if (trimmed.startsWith('#')) return escapeHtml(trimmed);
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return escapeHtml(u.toString());
  } catch {
    // reject invalid or javascript: URLs
  }
  return '#';
}

function renderInline(escaped: string): string {
  return escaped
    .replace(/!\[([^\]]*)\]\([^)\s]+\)/g, '<span class="md-img-alt">[image: $1]</span>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => {
      const cleanUrl = url.replace(/&amp;/g, '&');
      const isExt = /^https?:\/\//i.test(cleanUrl);
      const attrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${safeHref(cleanUrl)}"${attrs}>${label}</a>`;
    });
}

function isTableDivider(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(t);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

export function renderSafeMarkdown(md: string): string {
  const lines = redactSecrets(String(md || ''))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const html: string[] = [];
  let inCode = false;
  let codeLang = '';
  let codeBuf: string[] = [];
  let listTag: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (listTag) {
      html.push(`</${listTag}>`);
      listTag = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const fence = /^```([A-Za-z0-9_-]*)/.exec(rawLine.trim());
    if (fence) {
      closeList();
      if (inCode) {
        if (codeLang.toLowerCase() === 'mermaid') {
          html.push(`<div class="mermaid-box"><pre class="mermaid">${escapeHtml(codeBuf.join('\n'))}</pre></div>`);
        } else {
          html.push(`<pre><code${codeLang ? ` class="lang-${escapeHtml(codeLang)}"` : ''}>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        }
        codeBuf = [];
        codeLang = '';
        inCode = false;
      } else {
        codeLang = fence[1] || '';
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }

    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      closeList();
      const headers = splitTableRow(trimmed);
      html.push('<div class="data-table-wrap"><table class="data-table"><thead><tr>');
      headers.forEach((h) => html.push(`<th>${renderInline(escapeHtml(h))}</th>`));
      html.push('</tr></thead><tbody>');
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !/^\s*$/.test(lines[i])) {
        const cells = splitTableRow(lines[i]);
        html.push('<tr>');
        for (let c = 0; c < headers.length; c++) {
          html.push(`<td>${renderInline(escapeHtml(cells[c] ?? ''))}</td>`);
        }
        html.push('</tr>');
        i++;
      }
      i--;
      html.push('</tbody></table></div>');
      continue;
    }

    // Headings (note: cap h1 to h2 inside embedded docs so page keeps a single h1!)
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      closeList();
      const lvl = Math.min(5, Math.max(2, heading[1].length + 1));
      html.push(`<h${lvl}>${renderInline(escapeHtml(heading[2].replace(/\s*#+\s*$/, '')))}</h${lvl}>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      html.push('<hr />');
      continue;
    }

    if (trimmed.startsWith('>')) {
      closeList();
      html.push(`<blockquote>${renderInline(escapeHtml(trimmed.replace(/^>\s?/, '')))}</blockquote>`);
      continue;
    }

    // Check task list BEFORE plain bullet list!
    const check = /^[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(trimmed);
    if (check) {
      if (listTag !== 'ul') { closeList(); html.push('<ul class="md-task-list">'); listTag = 'ul'; }
      const checked = check[1].toLowerCase() === 'x';
      html.push(`<li><span class="mono" style="margin-right:6px;color:${checked ? 'var(--status-ok)' : 'var(--text-muted)'};">${checked ? '[x]' : '[ ]'}</span>${renderInline(escapeHtml(check[2]))}</li>`);
      continue;
    }

    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (bullet) {
      if (listTag !== 'ul') { closeList(); html.push('<ul>'); listTag = 'ul'; }
      html.push(`<li>${renderInline(escapeHtml(bullet[1]))}</li>`);
      continue;
    }

    const ordered = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ordered) {
      if (listTag !== 'ol') { closeList(); html.push('<ol>'); listTag = 'ol'; }
      html.push(`<li>${renderInline(escapeHtml(ordered[1]))}</li>`);
      continue;
    }

    // Strip raw HTML tags safely instead of showing ugly tag text
    const stripped = trimmed.replace(/<\/?(?:div|span|p|br|a|img|picture|source|details|summary|table|tr|td|th|thead|tbody|h[1-6]|center|align)[^>]*>/gi, '').trim();
    if (!stripped) continue;

    closeList();
    html.push(`<p>${renderInline(escapeHtml(stripped))}</p>`);
  }

  closeList();
  if (inCode && codeBuf.length > 0) {
    html.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  }

  return html.join('\n');
}

export function buildWikiExportMarkdown(opts: {
  title: string;
  projectId: string;
  linkType: string;
  author: string;
  updatedAt: string;
  content: string;
}): string {
  const safeContent = redactSecrets(opts.content);
  return [
    '---',
    `title: ${JSON.stringify(opts.title)}`,
    `projectId: ${JSON.stringify(opts.projectId)}`,
    `entryType: ${JSON.stringify(opts.linkType)}`,
    `author: ${JSON.stringify(opts.author)}`,
    `updatedAt: ${JSON.stringify(opts.updatedAt)}`,
    'status: "draft"',
    '---',
    '',
    safeContent,
    '',
  ].join('\n');
}
