import mermaid from 'mermaid';
import type { IdeProject, IdeUploadedPaper } from './ide-types';
import { renderSafeMarkdown } from './workspace-markdown';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Re-render a Mermaid diagram specifically with Mermaid's print-friendly `neutral` (black-on-white)
 * theme, then restore the user's current screen theme cleanly.
 */
async function renderLightMermaidSvg(code: string, restoreTheme: 'dark' | 'light'): Promise<string> {
  if (!code.trim()) return '';
  try {
    mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict' });
    const id = `mmd-print-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const { svg } = await mermaid.render(id, code);
    return svg;
  } catch {
    return `<pre>${esc(code)}</pre>`;
  } finally {
    try {
      mermaid.initialize({ startOnLoad: false, theme: restoreTheme === 'dark' ? 'dark' : 'default', securityLevel: 'strict' });
    } catch {}
  }
}

/**
 * Generate a clean downloadable Markdown file for either an uploaded paper or the auto-synthesized paper.
 */
export function buildPaperMarkdownExport(p: IdeProject, activePaper: IdeUploadedPaper | null): string {
  if (activePaper) {
    const lines = [
      '---',
      `title: ${JSON.stringify(activePaper.title)}`,
      ...(activePaper.authors ? [`authors: ${JSON.stringify(activePaper.authors)}`] : []),
      `project: ${JSON.stringify(p.name)}`,
      `repository: ${JSON.stringify(p.repoFullName)}`,
      `uploadedAt: ${JSON.stringify(activePaper.uploadedAt)}`,
      ...(activePaper.keywords.length ? [`keywords: ${JSON.stringify(activePaper.keywords)}`] : []),
      '---',
      '',
      `# ${activePaper.title}`,
      '',
    ];
    if (activePaper.abstract) {
      lines.push('## Abstract', '', activePaper.abstract, '');
    }
    if (activePaper.formattedMarkdown) {
      lines.push(activePaper.formattedMarkdown, '');
    }
    return lines.join('\n');
  }

  const lines = [
    '---',
    `title: ${JSON.stringify(`${p.name}: Architecture, Capabilities & Roadmap`)}`,
    `project: ${JSON.stringify(p.name)}`,
    `category: ${JSON.stringify(p.categoryLabel)}`,
    `repository: ${JSON.stringify(p.repoFullName)}`,
    `stage: ${JSON.stringify(p.stage)}`,
    `verified: ${JSON.stringify(p.lastVerified)}`,
    ...(p.topics.length ? [`keywords: ${JSON.stringify(p.topics.slice(0, 8))}`] : []),
    '---',
    '',
    `# ${p.name}: Architecture, Capabilities & Roadmap`,
    '',
    '## Abstract',
    '',
    p.curated?.modelRealism || p.narrative,
    '',
  ];
  let sec = 1;
  if (p.mermaidDiagram) {
    lines.push(`## ${sec++}. System Architecture & Data Flow`, '', '```mermaid', p.mermaidDiagram, '```', '');
  }
  const highlights = p.curated?.highlights || p.features || [];
  if (highlights.length) {
    lines.push(`## ${sec++}. Core Subsystems & Key Highlights`, '', ...highlights.map((h) => `- ${h}`), '');
  }
  if (p.curated?.trainedModels?.length) {
    lines.push(
      `## ${sec++}. Model Training & Evaluation Results`,
      '',
      '| Model / Run | Size | Dataset | Measured Result | Status |',
      '| :--- | :--- | :--- | :--- | :--- |',
      ...p.curated.trainedModels.map((m) => `| ${m.run} | ${m.size} | ${m.data} | ${m.result} | ${m.status} |`),
      ''
    );
  }
  if (p.intel?.milestones?.length) {
    lines.push(`## ${sec++}. Key Milestones & Shipped Work`, '', ...p.intel.milestones.slice(0, 10).map((m) => `- ${m.text}`), '');
  }
  if (p.intel?.decisions?.length) {
    lines.push(`## ${sec++}. Architectural Decisions & Trade-offs`, '', ...p.intel.decisions.slice(0, 10).map((d) => `- ${d.text}`), '');
  }
  if (p.intel?.bugs?.length) {
    lines.push(`## ${sec++}. Known Friction, Bugs & Fixes`, '', ...p.intel.bugs.slice(0, 8).map((b) => `- ${b.text}`), '');
  }
  lines.push(`## ${sec++}. Continuation Plan & Open Gaps`, '', p.whereWorkStopped, '', ...(p.whatsLeft || []).map((w) => `- [ ] ${w}`), '');
  lines.push('## References', '', `1. Source Repository: ${p.repoUrl || p.repoFullName}`, ...(p.docs || []).slice(0, 10).map((d, i) => `${i + 2}. ${d.path} (${d.source})`), '');
  return lines.join('\n');
}

/**
 * Print / Save as Publication-Grade A4 Research Paper PDF via an isolated hidden iframe.
 * Always produces pure white paper, sharp black serif typography, centered academic header,
 * ruled Abstract + Keywords, booktabs tables, and crisp neutral-theme Mermaid SVGs.
 */
export async function printPublicationPaper(
  p: IdeProject,
  activePaper: IdeUploadedPaper | null,
  currentTheme: 'dark' | 'light'
): Promise<void> {
  const title = activePaper ? activePaper.title : `${p.name}: Architecture, Capabilities & Roadmap`;
  const authors = activePaper?.authors || `${p.sourceOrg} Engineering · ${p.categoryLabel}`;
  const dateLine = activePaper
    ? `Uploaded ${activePaper.uploadedAt.slice(0, 10)} · Source: ${activePaper.originalFilename}`
    : `${p.repoFullName} · Stage: ${p.stage} · Verified ${p.lastVerified}`;
  const abstractText = activePaper
    ? activePaper.abstract
    : (p.curated?.modelRealism || p.narrative);
  const keywords = activePaper?.keywords?.length ? activePaper.keywords : p.topics.slice(0, 8);

  let bodyHtml = '';
  if (activePaper) {
    let mdHtml = renderSafeMarkdown(activePaper.formattedMarkdown || '');
    // Replace any mermaid code blocks inside uploaded markdown with crisp neutral SVGs
    const matches = Array.from(mdHtml.matchAll(/<div class="mermaid-box"><pre class="mermaid">([\s\S]*?)<\/pre><\/div>/g));
    for (const m of matches) {
      const rawCode = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      const svg = await renderLightMermaidSvg(rawCode, currentTheme);
      mdHtml = mdHtml.replace(m[0], `<figure class="pub-figure">${svg}</figure>`);
    }
    bodyHtml = mdHtml || `<p><em>Original document stored as PDF (${esc(activePaper.originalFilename)}). Use "View as PDF" to print or download the original binary PDF directly.</em></p>`;
  } else {
    let sec = 1;
    const parts: string[] = [];

    if (p.mermaidDiagram) {
      const svg = await renderLightMermaidSvg(p.mermaidDiagram, currentTheme);
      parts.push(`<h2>${sec++}. System Architecture &amp; Data Flow</h2><figure class="pub-figure">${svg}<figcaption>Figure 1: System architecture and component boundaries for ${esc(p.name)}.</figcaption></figure>`);
    }

    const highlights = p.curated?.highlights || p.features || [];
    if (highlights.length) {
      parts.push(`<h2>${sec++}. Core Subsystems &amp; Key Highlights</h2><ul>${highlights.map((h) => `<li>${renderSafeMarkdown(h).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul>`);
    }

    if (p.curated?.trainedModels?.length) {
      parts.push(`<h2>${sec++}. Model Training &amp; Evaluation Results</h2>
        <table class="booktabs">
          <caption>Table 1: Measured model training runs, dataset sizes, and evaluation benchmarks.</caption>
          <thead><tr><th>Model / Run</th><th>Size</th><th>Dataset</th><th>Measured Result</th><th>Status</th></tr></thead>
          <tbody>${p.curated.trainedModels.map((m) => `<tr><td class="mono">${esc(m.run)}</td><td>${esc(m.size)}</td><td>${esc(m.data)}</td><td>${esc(m.result)}</td><td>${esc(m.status)}</td></tr>`).join('')}</tbody>
        </table>`);
    }

    if (p.discussedTechs?.length) {
      parts.push(`<h2>${sec++}. Technology &amp; Implementation Stack</h2><p>Primary language: <code>${esc(p.primaryLanguage)}</code>. Observed technologies across repository and design artifacts: ${p.discussedTechs.slice(0, 10).map((t) => `<code>${esc(t.name)}</code>`).join(', ')}.</p>`);
    }

    if (p.intel?.milestones?.length) {
      parts.push(`<h2>${sec++}. Key Milestones &amp; Shipped Work</h2><ul>${p.intel.milestones.slice(0, 10).map((m) => `<li>${esc(m.text)}</li>`).join('')}</ul>`);
    }

    if (p.intel?.decisions?.length) {
      parts.push(`<h2>${sec++}. Architectural Decisions &amp; Trade-offs</h2><ul>${p.intel.decisions.slice(0, 10).map((d) => `<li>${esc(d.text)}</li>`).join('')}</ul>`);
    }

    if (p.intel?.bugs?.length) {
      parts.push(`<h2>${sec++}. Known Friction, Bugs &amp; Fixes</h2><ul>${p.intel.bugs.slice(0, 8).map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>`);
    }

    parts.push(`<h2>${sec++}. Continuation Plan &amp; Open Gaps</h2><p>${esc(p.whereWorkStopped)}</p>${p.whatsLeft?.length ? `<ul>${p.whatsLeft.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`);

    const refs = [
      p.repoUrl ? `Source Repository: ${p.repoUrl}` : `Source Scope: ${p.repoFullName}`,
      ...(p.docs || []).slice(0, 10).map((d) => `${d.path} (${d.source}, ${d.size.toLocaleString()} B)`),
    ];
    parts.push(`<h2>References</h2><ol class="pub-refs">${refs.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>`);
    bodyHtml = parts.join('\n');
  }

  const docHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(title)} — OSKA Wiki</title>
<style>
  @page {
    size: A4;
    margin: 20mm 18mm 22mm 18mm;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    font-family: Georgia, Cambria, 'Times New Roman', serif;
    font-size: 10.5pt;
    line-height: 1.52;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .pub-header {
    text-align: center;
    padding-bottom: 14pt;
    margin-bottom: 16pt;
    border-bottom: 1.5pt solid #111111;
  }
  .pub-kicker {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    font-size: 8pt;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #444444;
    margin-bottom: 6pt;
  }
  .pub-title {
    margin: 0 0 8pt;
    font-size: 19pt;
    font-weight: 700;
    line-height: 1.2;
    color: #000000;
  }
  .pub-authors {
    margin: 0 0 4pt;
    font-size: 10.5pt;
    color: #222222;
  }
  .pub-meta {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 8.5pt;
    color: #555555;
  }
  .pub-abstract {
    margin: 0 10mm 18pt;
    padding-bottom: 12pt;
    border-bottom: 0.75pt solid #888888;
    font-size: 9.5pt;
    line-height: 1.48;
    text-align: justify;
    break-inside: avoid;
  }
  .pub-abstract-label {
    text-align: center;
    font-weight: 700;
    font-size: 10pt;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    margin: 0 0 6pt;
  }
  .pub-keywords {
    margin-top: 8pt;
    font-size: 9pt;
    color: #333333;
  }
  h2 {
    font-size: 12.5pt;
    font-weight: 700;
    margin: 18pt 0 7pt;
    padding-bottom: 3pt;
    border-bottom: 0.5pt solid #cccccc;
    color: #000000;
    break-after: avoid;
    page-break-after: avoid;
  }
  h3 {
    font-size: 11pt;
    font-weight: 700;
    margin: 12pt 0 5pt;
    color: #111111;
    break-after: avoid;
  }
  p {
    margin: 0 0 8pt;
    text-align: justify;
    hyphens: auto;
    orphans: 3;
    widows: 3;
  }
  ul, ol {
    margin: 0 0 10pt;
    padding-left: 18pt;
  }
  li {
    margin-bottom: 4pt;
    text-align: justify;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 8.8pt;
    background: #f4f4f4;
    padding: 0.5pt 3pt;
    border-radius: 2pt;
  }
  pre {
    background: #f6f6f6;
    border: 0.5pt solid #cccccc;
    padding: 8pt 10pt;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 8.2pt;
    line-height: 1.4;
    white-space: pre-wrap;
    word-break: break-word;
    break-inside: avoid;
  }
  blockquote {
    margin: 8pt 0 10pt 10pt;
    padding-left: 10pt;
    border-left: 1.5pt solid #666666;
    color: #333333;
  }
  .pub-figure {
    margin: 10pt 0 14pt;
    padding: 8pt;
    text-align: center;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .pub-figure svg {
    max-width: 100%;
    max-height: 135mm;
    width: auto;
    height: auto;
  }
  .pub-figure figcaption {
    margin-top: 6pt;
    font-size: 9pt;
    font-style: italic;
    color: #444444;
  }
  table, .booktabs {
    width: 100%;
    border-collapse: collapse;
    margin: 10pt 0 14pt;
    font-size: 9pt;
    border-top: 1.25pt solid #111111;
    border-bottom: 1.25pt solid #111111;
    break-inside: avoid;
  }
  table caption {
    caption-side: top;
    text-align: left;
    font-size: 9pt;
    font-style: italic;
    color: #333333;
    margin-bottom: 5pt;
  }
  thead { display: table-header-group; }
  th, td {
    padding: 5pt 6pt;
    text-align: left;
    vertical-align: top;
  }
  th {
    font-weight: 700;
    border-bottom: 0.75pt solid #111111;
  }
  tbody tr + tr td {
    border-top: 0.35pt solid #e2e2e2;
  }
  .mono {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 8.5pt;
  }
  .pub-refs {
    font-size: 9pt;
    color: #222222;
  }
  .pub-footer {
    margin-top: 22pt;
    padding-top: 8pt;
    border-top: 0.5pt solid #cccccc;
    font-size: 8pt;
    color: #666666;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <header class="pub-header">
    <div class="pub-kicker">OSKA Wiki · Technical Research Paper</div>
    <h1 class="pub-title">${esc(title)}</h1>
    <p class="pub-authors">${esc(authors)}</p>
    <div class="pub-meta">${esc(dateLine)}</div>
  </header>
  ${abstractText ? `<section class="pub-abstract"><div class="pub-abstract-label">Abstract</div>${esc(abstractText)}${keywords.length ? `<div class="pub-keywords"><strong>Keywords:</strong> ${esc(keywords.join(', '))}</div>` : ''}</section>` : ''}
  <main>${bodyHtml}</main>
  <footer class="pub-footer">
    <span>OSKA Wiki · ${esc(p.name)}</span>
    <span>Generated ${new Date().toISOString().slice(0, 10)}</span>
  </footer>
</body>
</html>`;

  // Print via hidden same-origin iframe (never blocked by popup blockers, never flashes dark theme)
  const existing = document.getElementById('oska-print-frame');
  existing?.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'oska-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const iDoc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iDoc || !iframe.contentWindow) {
    window.print();
    return;
  }
  iDoc.open();
  iDoc.write(docHtml);
  iDoc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    window.setTimeout(() => iframe.remove(), 3000);
  }, 180);
}
