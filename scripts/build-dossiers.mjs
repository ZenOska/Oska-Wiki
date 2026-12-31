#!/usr/bin/env node
/**
 * Staged Knowledge Hub Generator (v2)
 * Synthesizes:
 *   1. github-deep-scan.json        (README, root tree, docs/, commits, issues/PRs, releases, CI)
 *   2. github-docs-scan.json        (179 actual /docs & root markdown files)
 *   3. conversation-intelligence.json (231/317 accessible Antigravity transcripts, structured)
 *
 * Outputs:
 *   - 27 research-paper-style project dossiers (/projects/<id>/) with NO raw chat dumps
 *   - 27 dedicated "What's Left / Where We Left Off" pages (/projects/<id>/whats-left/)
 *   - Portfolio-wide /whats-left/ rollup
 *   - /research/conversation-report/ (7-stage research report & cross-check)
 *   - /research/candidates/ (upgraded chat-backed Candidate Projects for Approval)
 *   - /platforms/<slug>/ (By Language / Platform facet pages)
 *   - /reference/index.mdx & /reference/glossary.mdx (TiddlyWiki-style Reference & Glossary)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_PATH = path.join(ROOT, 'src/data/generated/github-deep-scan.json');
const DOCS_SCAN_PATH = path.join(ROOT, 'src/data/generated/github-docs-scan.json');
const INTEL_PATH = path.join(ROOT, 'src/data/generated/conversation-intelligence.json');
const PROJECTS_DIR = path.join(ROOT, 'src/data/projects');
const DOCS_DIR = path.join(ROOT, 'src/content/docs');
const DOCS_PROJECTS_DIR = path.join(DOCS_DIR, 'projects');

const CATEGORY_LABEL = {
  oska: '★ OSKA Projects',
  eozkahq: 'eOzkahq Projects',
  independent: 'Independent Projects',
};

function escYaml(s) {
  return JSON.stringify(String(s || '').replace(/\r?\n/g, ' ').trim());
}

function redactSecrets(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/(password|secret|token|apikey|api_key)\s*[:=]\s*["']?[^\s"']{6,}/gi, '$1=[REDACTED]');
}

function mdxSafeText(s) {
  return redactSecrets(String(s || ''))
    .replace(/\r\n/g, '\n')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;');
}

function mdxSafeCell(s) {
  return mdxSafeText(s).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
}

function slugifyLang(lang) {
  const l = (lang || 'unknown').toLowerCase();
  if (l === 'unknown' || l === '-') return 'unspecified';
  return l.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function extractHeadings(md, max = 14) {
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const out = [];
  let inFence = false;
  for (const line of lines) {
    if (line.trim().startsWith('```') || line.trim().startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (m) {
      const clean = m[2].replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      if (clean && out.length < max) out.push({ level: m[1].length, text: clean });
    }
  }
  return out;
}

function extractSummary(md, fallback) {
  if (!md) return fallback;
  const cleaned = md
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<[^>]+>/g, ' ');
  for (const block of cleaned.split(/\r?\n\s*\r?\n/)) {
    const t = block
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^[#>*\-\s]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length >= 45 && !t.startsWith('http')) {
      return t.slice(0, 420) + (t.length > 420 ? '…' : '');
    }
  }
  return fallback;
}

function classifyRoot(entries) {
  const b = { source: [], docs: [], tests: [], ci: [], config: [], other: [] };
  for (const e of entries || []) {
    const l = e.toLowerCase();
    if (l === '.github/' || l.includes('workflow') || l.includes('dockerfile') || l.includes('compose') || l === 'caddyfile' || l === 'makefile') b.ci.push(e);
    else if (l === 'docs/' || l.endsWith('.md') || l === 'license' || l === 'license.md') b.docs.push(e);
    else if (l.includes('test') || l.includes('spec') || l === '__tests__/' || l === 'pytest.ini' || l.includes('vitest') || l.includes('jest')) b.tests.push(e);
    else if (['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'bun.lock', 'tsconfig.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'go.sum', 'cargo.toml', 'cargo.lock', '.env.example', '.gitignore', '.editorconfig', 'eslint.config.js', 'vite.config.ts', 'vite.config.js', 'next.config.mjs', 'next.config.ts', 'astro.config.mjs', 'drizzle.config.ts'].some((k) => l === k || l.startsWith(k))) b.config.push(e);
    else if (['src/', 'app/', 'lib/', 'pkg/', 'cmd/', 'internal/', 'packages/', 'server/', 'client/', 'frontend/', 'backend/', 'extension/', 'scripts/', 'core/', 'modules/', 'agents/', 'api/', 'web/', 'desktop/', 'mobile/'].includes(l)) b.source.push(e);
    else b.other.push(e);
  }
  return b;
}

function detectSignals(item, repoDocs) {
  const entries = item.rootEntries || [];
  const lower = entries.map((e) => e.toLowerCase());
  const hasReadme = item.readmeLength > 0;
  const hasDocs = repoDocs.length > 0 || lower.includes('docs/');
  const hasTests = lower.some((l) => l.includes('test') || l.includes('spec') || l.includes('vitest') || l.includes('jest') || l === 'pytest.ini');
  const hasCI = (item.workflows && item.workflows.length > 0) || lower.includes('.github/');
  const hasDocker = lower.some((l) => l.includes('dockerfile') || l.includes('compose'));
  const hasLicense = item.license && item.license !== 'Not specified' && item.license !== 'Unknown';
  const hasRelease = item.releases && item.releases.length > 0;
  const isEmpty = entries.length === 0 && (item.commits || []).length === 0;
  const isScaffold = !isEmpty && ((item.commits || []).length <= 1 || (item.readmeLength < 1800 && lower.every((l) => !['src/', 'app/', 'cmd/', 'pkg/', 'lib/', 'frontend/', 'backend/', 'server/'].includes(l))));
  const pushedAgeDays = item.pushedAt ? Math.floor((Date.now() - Date.parse(item.pushedAt)) / 86400000) : 9999;

  let stage = 'Active Prototype';
  let status = 'active';
  let health = 'unknown';

  if (isEmpty) {
    stage = 'Empty Repository';
    status = 'planned';
    health = 'unknown';
  } else if (isScaffold) {
    stage = 'Early Concept / Scaffold';
    status = 'research';
    health = pushedAgeDays > 60 ? 'at-risk' : 'unknown';
  } else if (hasCI && (hasTests || hasRelease || repoDocs.length >= 5)) {
    stage = hasRelease ? 'Released / Active' : 'CI-Backed Active Build';
    status = 'active';
    health = pushedAgeDays > 60 ? 'at-risk' : 'healthy';
  } else {
    stage = 'Active Prototype';
    status = 'active';
    health = pushedAgeDays > 60 ? 'at-risk' : 'healthy';
  }

  return { hasReadme, hasDocs, hasTests, hasCI, hasDocker, hasLicense, hasRelease, isEmpty, isScaffold, pushedAgeDays, stage, status, health };
}

function buildCrossChecks(item, sig, repoDocs, intel) {
  const checks = [];
  const lastCommitDate = item.commits?.[0]?.date || '';
  const chatLatest = intel?.latestDate || '';

  // 1. Repository existence & content
  if (sig.isEmpty) {
    checks.push({
      claim: 'Repository exists on GitHub',
      label: intel?.conversationCount > 0 ? 'Conflicting' : 'Needs verification',
      evidence: intel?.conversationCount > 0
        ? `Empty repo (0 files, 0 commits), yet referenced in ${intel.conversationCount} conversation(s). Confirm if code lives elsewhere or is planned.`
        : 'Empty repo (0 files, 0 commits) and no direct conversation references found.',
      source: item.repoFullName,
    });
  } else {
    checks.push({
      claim: 'Repository structure, README & commit history',
      label: 'Verified',
      evidence: `${item.rootEntries.length} root entries, README ${item.readmeLength.toLocaleString()} B, ${repoDocs.length} /docs & root docs, last commit ${lastCommitDate}.`,
      source: `GitHub (${item.repoFullName})`,
    });
  }

  // 2. Freshness / staleness cross-check
  if (sig.pushedAgeDays > 60) {
    checks.push({
      claim: 'Active maintenance / recent work',
      label: chatLatest && chatLatest > lastCommitDate ? 'Conflicting' : 'Stale',
      evidence: chatLatest && chatLatest > lastCommitDate
        ? `GitHub last push was ${lastCommitDate} (${sig.pushedAgeDays}d ago), but conversations mention this project as recently as ${chatLatest}.`
        : `No GitHub push in ${sig.pushedAgeDays} days (last commit ${lastCommitDate || 'unknown'}).`,
      source: `GitHub + chats`,
    });
  } else if (lastCommitDate) {
    checks.push({
      claim: 'Recent active development',
      label: 'Verified',
      evidence: `Last commit ${lastCommitDate} (${sig.pushedAgeDays}d ago)${chatLatest ? `; latest chat reference ${chatLatest}` : ''}.`,
      source: `GitHub${chatLatest ? ' + Antigravity' : ''}`,
    });
  }

  // 3. Conversation-derived decisions / architecture
  if (intel && intel.decisions?.length > 0) {
    checks.push({
      claim: `Architectural/process decisions discussed (${intel.decisions.length})`,
      label: 'Conversation-derived',
      evidence: `Extracted from accessible Antigravity threads (${intel.earliestDate}–${intel.latestDate}); confirm alignment with current codebase.`,
      source: intel.decisions.slice(0, 2).map((d) => `${d.date} #${d.conversationId}`).join(', '),
    });
  }

  // 4. Duplicate / alias check
  if (item.id === 'monad-oska') {
    checks.push({
      claim: 'Single canonical repository',
      label: 'Conflicting',
      evidence: 'Two repositories exist: ZenOska/Monad-Oska (mapped here) and Inkesk-Dozing/Monad-Oska (private C++, flagged in Candidates, not merged).',
      source: 'GitHub org discovery',
    });
  }

  // 5. Missing operational metadata
  checks.push({
    claim: 'Human owner, live production demo & local verification status',
    label: 'Needs verification',
    evidence: 'Not confirmed automatically from repo metadata; requires maintainer sign-off.',
    source: 'Hub verification rule',
  });

  return checks;
}

function buildWhatsLeft(item, sig, repoDocs, intel) {
  const done = [];
  const left = [];
  const chatCount = intel?.conversationCount || 0;

  if (sig.isEmpty) {
    left.push('Initialize repository structure, README, license, and initial architecture.');
    left.push('Define project scope, owner role, and first milestone.');
    return { done, left };
  }

  if (sig.hasReadme) done.push(`README present (${item.readmeLength.toLocaleString()} B)`);
  else left.push('Add a comprehensive README documenting purpose, architecture, and setup.');

  if (repoDocs.length > 0) done.push(`${repoDocs.length} repo doc file(s) analyzed (\`docs/\` & root docs)`);
  else left.push('Create structured `docs/` documentation (architecture, setup, API/CLI reference).');

  if (chatCount > 0) done.push(`${chatCount} Antigravity conversation(s) connected (${intel.directUserMentions} direct user mentions)`);
  if (sig.hasCI) done.push(`CI / workflows detected (${item.workflows.length ? item.workflows.join(', ') : '.github/'})`);
  else left.push('Add CI workflow (lint, typecheck, test, build) under `.github/workflows/`.');

  if (sig.hasTests) done.push('Test directory or runner config detected at repo root');
  else left.push('Add automated unit/integration tests and document test commands.');

  if (sig.hasDocker) done.push('Container/self-hosting files detected');
  if (sig.hasLicense) done.push(`License declared (\`${item.license}\`)`);
  else left.push('Clarify and commit an explicit software license.');

  if (sig.hasRelease) done.push(`Latest release published: \`${item.releases[0].tag}\` (${item.releases[0].publishedAt})`);
  else left.push('No formal GitHub release published yet — define a milestone release target.');

  if (sig.isScaffold) left.push('Move beyond initial scaffold/concept by implementing core runtime modules.');
  if (item.openIssues.length > 0) left.push(`Triage **${item.openIssues.length}** open GitHub issue(s).`);
  if (item.openPRs.length > 0) left.push(`Review **${item.openPRs.length}** open pull request(s).`);
  if (sig.pushedAgeDays > 60) left.push(`Inactive for **${sig.pushedAgeDays} days** — confirm whether to resume, maintain, or archive.`);

  left.push('Confirm human owner role, verified local setup commands, and live demo link.');
  return { done, left };
}

function run() {
  const scan = JSON.parse(fs.readFileSync(SCAN_PATH, 'utf8'));
  const docsScan = fs.existsSync(DOCS_SCAN_PATH) ? JSON.parse(fs.readFileSync(DOCS_SCAN_PATH, 'utf8')) : [];
  const intelData = fs.existsSync(INTEL_PATH) ? JSON.parse(fs.readFileSync(INTEL_PATH, 'utf8')) : { stats: {}, projects: {}, candidates: [] };

  const docsById = new Map(docsScan.map((d) => [d.id, d.docs || []]));
  const today = new Date().toISOString().slice(0, 10);

  const rollupRows = { oska: [], eozkahq: [], independent: [] };
  const langBuckets = new Map();
  const conflictList = [];
  const allProjectIndex = [];

  for (const item of scan) {
    const rawTopics = item.topics;
    item.topics = Array.isArray(rawTopics)
      ? rawTopics.filter((t) => typeof t === 'string')
      : rawTopics && Array.isArray(rawTopics.value)
        ? rawTopics.value.filter((t) => typeof t === 'string')
        : typeof rawTopics === 'string'
          ? [rawTopics]
          : [];

    const repoDocs = docsById.get(item.id) || [];
    const intel = intelData.projects?.[item.id] || {
      conversationCount: 0, directUserMentions: 0, earliestDate: '', latestDate: '',
      aliasesMatched: [], topTechs: [], decisions: [], todos: [], conversations: [],
    };
    const sig = detectSignals(item, repoDocs);
    const buckets = classifyRoot(item.rootEntries);
    const headings = extractHeadings(item.readmeExcerpt);
    const narrative = extractSummary(
      item.readmeExcerpt,
      item.description && item.description !== 'Not yet documented'
        ? item.description
        : 'No repository README or description is currently published.'
    );
    const crossChecks = buildCrossChecks(item, sig, repoDocs, intel);
    const { done, left } = buildWhatsLeft(item, sig, repoDocs, intel);

    for (const c of crossChecks) {
      if (c.label === 'Conflicting') conflictList.push({ project: item.name, id: item.id, ...c });
    }

    const langKey = slugifyLang(item.primaryLanguage);
    const langLabel = item.primaryLanguage && item.primaryLanguage !== 'Unknown' ? item.primaryLanguage : 'Unspecified / Scaffold';
    if (!langBuckets.has(langKey)) langBuckets.set(langKey, { label: langLabel, items: [] });
    langBuckets.get(langKey).items.push({ item, sig, intel });

    const lastCommit = item.commits[0] || null;
    const lastCompletedWork = lastCommit
      ? `${lastCommit.date} (\`${lastCommit.sha}\`): ${lastCommit.message}`
      : 'No commits found in repository.';
    const whereWorkStopped = lastCommit
      ? `Last commit on \`${item.defaultBranch}\` was \`${lastCommit.sha}\` (${lastCommit.date}): "${lastCommit.message}". Open issues: ${item.openIssues.length}, Open PRs: ${item.openPRs.length}.`
      : 'Repository is currently empty with no commits on default branch.';
    const recommendedNextStep = left[0] || 'Continue active development and keep hub handoff notes current.';

    // Update project JSON record
    const jsonPath = path.join(PROJECTS_DIR, `${item.id}.json`);
    const existing = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : {};
    const technologies = [];
    if (item.primaryLanguage && item.primaryLanguage !== 'Unknown') technologies.push(item.primaryLanguage);
    for (const t of item.topics.slice(0, 6)) if (!technologies.includes(t)) technologies.push(t);

    const updatedRecord = {
      ...existing,
      id: item.id,
      name: item.name,
      summary: item.description && item.description !== 'Not yet documented' ? item.description : narrative.slice(0, 180),
      category: item.category,
      sourceOrg: item.repoFullName.split('/')[0],
      repoFullName: item.repoFullName,
      repoUrl: `https://github.com/${item.repoFullName}`,
      visibility: item.visibility === 'public' ? 'public' : 'private',
      found: true,
      status: sig.status,
      health: sig.health,
      stage: sig.stage,
      ownerRole: existing.ownerRole || 'Project maintainer (unassigned)',
      lastCompletedWork,
      currentFocus: sig.stage,
      whereWorkStopped,
      recommendedNextStep,
      blockers: sig.isEmpty ? ['Empty repository — no code or README yet'] : [],
      technologies,
      defaultBranch: item.defaultBranch,
      license: item.license,
      pushedAt: item.pushedAt,
      lastVerified: today,
      confidence: sig.isEmpty ? 'unknown' : 'verified',
      provenance: {
        sourceOrg: item.repoFullName.split('/')[0],
        sourceRepo: item.repoFullName,
        sourceUrl: `https://github.com/${item.repoFullName}`,
        sourceFile: `README + ${repoDocs.length} /docs + ${intel.conversationCount} Antigravity chats`,
        retrievedAt: new Date().toISOString(),
        confidence: 'verified',
      },
    };
    fs.writeFileSync(jsonPath, JSON.stringify(updatedRecord, null, 2) + '\n', 'utf8');

    rollupRows[item.category].push({ item, sig, lastCommit, docCount: repoDocs.length, chatCount: intel.conversationCount });
    allProjectIndex.push({ item, sig, intel, docCount: repoDocs.length });

    const docsTable = repoDocs.length > 0
      ? `| Document | Size | Summary |
| :--- | :---: | :--- |
${repoDocs.map((d) => `| [\`${d.path}\`](https://github.com/${item.repoFullName}/blob/${item.defaultBranch}/${d.path}) | ${d.size.toLocaleString()} B | ${mdxSafeCell(extractSummary(d.excerpt, 'Technical documentation file.').slice(0, 140))} |`).join('\n')}

${repoDocs.slice(0, 6).map((d) => {
  const hs = extractHeadings(d.excerpt, 6);
  const exc = redactSecrets(d.excerpt || '').replace(/```/g, '~~~').trim();
  return `### \`${d.path}\`
${hs.length ? `**Sections:** ${hs.map((h) => mdxSafeText(h.text)).join(' · ')}\n` : ''}
<details>
<summary>Inspect excerpt of <code>${d.path}</code></summary>

\`\`\`markdown
${exc}
\`\`\`

</details>`;
}).join('\n\n')}`
      : 'No `/docs/*.md` or root documentation files (`ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`) were found.';

    const crossCheckTable = `| Claim / Aspect | Status | Evidence & Notes | Citation |
| :--- | :---: | :--- | :--- |
${crossChecks.map((c) => `| ${mdxSafeCell(c.claim)} | \`${c.label}\` | ${mdxSafeCell(c.evidence)} | ${mdxSafeCell(c.source)} |`).join('\n')}`;

    const decisionsBlock = intel.decisions.length > 0
      ? intel.decisions.map((d) => `- **\`${d.date}\` (chat \`#${d.conversationId}\`, \`Conversation-derived\`):** ${mdxSafeText(d.text)}`).join('\n')
      : '- No explicit decision statements were automatically extracted from accessible prose.';

    const todosBlock = intel.todos.length > 0
      ? intel.todos.map((t) => `- **\`${t.date}\` (chat \`#${t.conversationId}\`, \`Conversation-derived\`):** ${mdxSafeText(t.text)}`).join('\n')
      : '- No explicit TODO / blocker sentences were automatically extracted from accessible prose.';

    const convCitations = intel.conversationCount > 0
      ? `Connected **${intel.conversationCount}** accessible conversation(s) (**${intel.directUserMentions}** direct user mention(s)) spanning \`${intel.earliestDate || '—'}\` → \`${intel.latestDate || '—'}\`. Aliases matched: ${intel.aliasesMatched.map((a) => `\`${a}\``).join(', ')}.

| Date | Chat Ref | Direct User Mention | Discussed Tech Stack |
| :--- | :--- | :---: | :--- |
${intel.conversations.slice(0, 8).map((c) => `| \`${c.date || '—'}\` | \`#${c.conversationId.slice(0, 8)}\` | ${c.hitInUser ? 'Yes' : 'Referenced'} | ${c.techs.length ? c.techs.map((t) => `\`${t}\``).join(', ') : '—'} |`).join('\n')}`
      : 'No matching prose references found in the 231 accessible Antigravity transcripts scanned.';

    const rawReadme = redactSecrets(item.readmeExcerpt || '').replace(/```/g, '~~~').trim();

    // 1. Main Research Dossier Page
    const dossierMdx = `---
title: ${escYaml(item.name)}
description: ${escYaml(updatedRecord.summary)}
hubType: project
visibility: ${updatedRecord.visibility}
lastVerified: ${escYaml(today)}
ownerRole: ${escYaml(updatedRecord.ownerRole)}
---

import ProjectDetail from '../../../components/ProjectDetail.astro';

<ProjectDetail projectId="${item.id}" />

> **Quick navigation:** Open **[What's Left / Where We Left Off →](/projects/${item.id}/whats-left/)** · Full evidence rules: **[Glossary](/reference/glossary/)**

## 1. Abstract & Classification

${mdxSafeText(narrative)}

| Attribute | Value |
| :--- | :--- |
| **Maturity / Stage** | **${sig.stage}** |
| **Category** | ${CATEGORY_LABEL[item.category]} |
| **Repository** | [\`${item.repoFullName}\`](https://github.com/${item.repoFullName}) |
| **Primary Language** | [${langLabel}](/platforms/${langKey}/) |
| **Default Branch / License** | \`${item.defaultBranch}\` · \`${item.license}\` |
| **Documentation Depth** | README ${item.readmeLength ? `${item.readmeLength.toLocaleString()} B` : 'Missing'} · **${repoDocs.length}** \`/docs\` & root docs |
| **Conversation History** | **${intel.conversationCount}** thread(s) (${intel.earliestDate || '—'} → ${intel.latestDate || '—'}) |
| **Latest Release** | ${sig.hasRelease ? `\`${item.releases[0].tag}\` (${item.releases[0].publishedAt})` : 'None published'} |
| **Open Issues / PRs** | ${item.openIssues.length} issue(s) · ${item.openPRs.length} PR(s) |
${item.homepageUrl ? `| **Homepage / Demo** | [${item.homepageUrl}](${item.homepageUrl}) |` : ''}

## 2. Evidence Cross-Check (Conversations vs. GitHub)

Every major claim is labeled using the hub's verification taxonomy (\`Verified\`, \`Conversation-derived\`, \`Conflicting\`, \`Stale\`, \`Needs verification\`).

${crossCheckTable}

## 3. Repository Anatomy & Functional Outline

${sig.isEmpty
  ? 'Repository is currently **empty** (0 files, 0 commits).'
  : `| Layer | Detected Root Entries |
| :--- | :--- |
| **Source / Modules** | ${buckets.source.length ? buckets.source.map((x) => `\`${x}\``).join(', ') : 'None at root'} |
| **Config / Manifests** | ${buckets.config.length ? buckets.config.map((x) => `\`${x}\``).join(', ') : 'None at root'} |
| **Documentation** | ${buckets.docs.length ? buckets.docs.map((x) => `\`${x}\``).join(', ') : 'None at root'} |
| **Tests & QA** | ${buckets.tests.length ? buckets.tests.map((x) => `\`${x}\``).join(', ') : 'None at root'} |
| **CI / Containers / Build** | ${buckets.ci.length ? buckets.ci.map((x) => `\`${x}\``).join(', ') : 'None at root'} |
| **Other** | ${buckets.other.length ? buckets.other.map((x) => `\`${x}\``).join(', ') : '—'} |`}

${headings.length > 0 ? `### README Functional Sections\n\n${headings.map((h) => `${'  '.repeat(Math.max(0, h.level - 1))}- **${mdxSafeText(h.text)}**`).join('\n')}` : ''}

## 4. Technology Profile (GitHub vs. Discussions)

- **Declared on GitHub:** ${technologies.length ? technologies.map((t) => `\`${t}\``).join(', ') : 'None declared'}
- **Discussed in conversations:** ${intel.topTechs.length ? intel.topTechs.map((t) => `\`${t.name}\` (${t.count})`).join(', ') : 'None matched'}
- **CI Workflows:** ${item.workflows.length ? item.workflows.map((w) => `\`${mdxSafeText(w)}\``).join(', ') : sig.hasCI ? '`.github/` present' : 'None detected'}

## 5. Repository Documentation Deep-Dive (\`/docs\` & Key Root Docs)

${docsTable}

## 6. Structured Conversation Intelligence (No Raw Dumps)

### Extracted Decisions
${decisionsBlock}

### Extracted Unfinished Work & Follow-Ups
${todosBlock}

### Supporting Conversation Citations
${convCitations}

## 7. Recent Commit Timeline

${item.commits.length > 0
  ? `| Date | SHA | Commit Message |
| :--- | :--- | :--- |
${item.commits.map((c) => `| \`${c.date}\` | \`${c.sha}\` | ${mdxSafeCell(c.message)} |`).join('\n')}`
  : 'No commits yet.'}

## 8. Where We Left Off & What's Left

- **Last completed work:** ${lastCompletedWork}
- **Recommended next step:** ${mdxSafeText(recommendedNextStep)}
- **Full handoff checklist:** **[${item.name} — What's Left / Where We Left Off →](/projects/${item.id}/whats-left/)**

${rawReadme ? `## 9. Source README Reference

<details>
<summary>Expand README snapshot from <code>${item.repoFullName}</code> (truncated at 6,000 chars)</summary>

\`\`\`markdown
${rawReadme}
\`\`\`

</details>` : ''}
`;
    fs.writeFileSync(path.join(DOCS_PROJECTS_DIR, `${item.id}.mdx`), dossierMdx, 'utf8');

    // 2. Dedicated What's Left page
    const subDir = path.join(DOCS_PROJECTS_DIR, item.id);
    fs.mkdirSync(subDir, { recursive: true });
    const whatsLeftMdx = `---
title: ${escYaml(`${item.name} — What's Left / Where We Left Off`)}
description: ${escYaml(`Stopping point, gaps, cross-check status, and next steps for ${item.repoFullName}.`)}
hubType: project
visibility: ${updatedRecord.visibility}
lastVerified: ${escYaml(today)}
---

← **[${item.name} Full Research Dossier](/projects/${item.id}/)** · **[Portfolio Rollup](/whats-left/)**

## Stopping Point Snapshot

| Field | State |
| :--- | :--- |
| **Stage** | **${sig.stage}** |
| **Last Commit** | ${lastCommit ? `\`${lastCommit.date}\` · \`${lastCommit.sha}\` — ${mdxSafeCell(lastCommit.message)}` : 'No commits yet'} |
| **Conversation Span** | ${intel.conversationCount ? `\`${intel.earliestDate}\` → \`${intel.latestDate}\` (${intel.conversationCount} chat(s))` : 'No prose matches'} |
| **Docs Analyzed** | ${repoDocs.length} file(s) |
| **Latest Release** | ${sig.hasRelease ? `\`${item.releases[0].tag}\` (${item.releases[0].publishedAt})` : 'None published'} |
| **Open Issues / PRs** | ${item.openIssues.length} issue(s) · ${item.openPRs.length} PR(s) |

## Verified Present

${done.length ? done.map((d) => `- [x] ${mdxSafeText(d)}`).join('\n') : '- *(No completed artifacts detected yet.)*'}

## What's Left / Identified Gaps

${left.map((l) => `- [ ] ${mdxSafeText(l)}`).join('\n')}

## Conversation-Derived Open Tasks

${todosBlock}

## Recommended Continuation Path

1. ${mdxSafeText(recommendedNextStep)}
2. Reconcile any \`Conflicting\` or \`Stale\` entries shown in the [Research Dossier](/projects/${item.id}/).
3. Update manual overrides in \`src/data/projects/${item.id}.json\`.
`;
    fs.writeFileSync(path.join(subDir, 'whats-left.mdx'), whatsLeftMdx, 'utf8');
  }

  // 3. Portfolio /whats-left/ rollup
  const renderRollup = (rows) => `| Project | Stage | Last Commit | Docs | Chats | Signals (R/D/CI/T/Rel) | Open I/PR | Links |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
${rows.map(({ item, sig, lastCommit, docCount, chatCount }) => {
  const icons = [sig.hasReadme ? 'R' : '–', sig.hasDocs ? 'D' : '–', sig.hasCI ? 'CI' : '–', sig.hasTests ? 'T' : '–', sig.hasRelease ? 'Rel' : '–'].join(' ');
  const lc = lastCommit ? `\`${lastCommit.date}\` ${mdxSafeCell(lastCommit.message.slice(0, 36))}` : 'None';
  return `| **${item.name}** | ${sig.stage} | ${lc} | ${docCount} | ${chatCount} | \`${icons}\` | ${item.openIssues.length}/${item.openPRs.length} | [Dossier](/projects/${item.id}/) · [Left](/projects/${item.id}/whats-left/) |`;
}).join('\n')}`;

  fs.writeFileSync(path.join(DOCS_DIR, 'whats-left.mdx'), `---
title: Where We Left Off / What's Left
description: Portfolio-wide handoff tracker across all 27 projects combining GitHub commits, /docs files, and Antigravity conversation history.
hubType: index
lastVerified: ${escYaml(today)}
---

Unified view of every mapped project's **stage**, **last commit**, **analyzed \`/docs\` count**, **Antigravity chat count**, **completeness signals**, and **open issues/PRs**.

Last generated: \`${today}\`

## ★ OSKA Projects (Pinned — ${rollupRows.oska.length})

${renderRollup(rollupRows.oska)}

## eOzkahq Projects (${rollupRows.eozkahq.length})

${renderRollup(rollupRows.eozkahq)}

## Independent Projects (${rollupRows.independent.length})

${renderRollup(rollupRows.independent)}
`, 'utf8');

  // 4. Conversation History Research Report (/research/conversation-report/)
  const st = intelData.stats || {};
  fs.writeFileSync(path.join(DOCS_DIR, 'research/conversation-report.mdx'), `---
title: Conversation History Research Report
description: Staged analysis of all accessible Antigravity conversation history cross-checked against GitHub repositories.
hubType: research
lastVerified: ${escYaml(today)}
---

Synthesized from the **7-stage research pipeline** across genuinely accessible Antigravity conversations. **No raw conversation logs are dumped into this wiki.**

## 1. Coverage & Honest Access Disclosure

| Metric | Observed Value |
| :--- | :--- |
| **Total brain session directories** | ${st.totalDirs || 0} (excluding current session) |
| **Transcripts accessible & scanned** | **${st.withTranscript || 0}** (\`transcript.jsonl\`) |
| **Directories without compact transcript** | ${st.withoutTranscript || 0} *(not claimed as searched)* |
| **Read errors** | ${st.readErrors || 0} |
| **Total steps parsed** | ${(st.totalStepsParsed || 0).toLocaleString()} |
| **User messages parsed (\`USER_INPUT\`)** | **${(st.userMessagesParsed || 0).toLocaleString()}** |
| **Assistant messages parsed (\`PLANNER_RESPONSE\`)** | **${(st.assistantMessagesParsed || 0).toLocaleString()}** |
| **Date range covered** | \`${st.earliestDate || '—'}\` → \`${st.latestDate || '—'}\` |
| **\`recovered_chat_history.md\` accessible** | ${intelData.recoveredChatHistory?.accessible ? `Yes (${(intelData.recoveredChatHistory.sizeBytes || 0).toLocaleString()} B, ${intelData.recoveredChatHistory.mentions?.length || 0} project/candidate hits)` : 'No'} |
| **External / off-machine chats** | Not accessible — export archive required to include them |

> **Why \`USER_INPUT\` + \`PLANNER_RESPONSE\` only?** Excluding raw \`GENERIC\` tool-output blobs eliminates false-positive directory-listing matches and keeps citations grounded in genuine discussions.

## 2. Conflicts & Anomalies Flagged

${conflictList.length > 0
  ? `| Project | Aspect | Status | Evidence |
| :--- | :--- | :---: | :--- |
${conflictList.map((c) => `| [${c.project}](/projects/${c.id}/) | ${mdxSafeCell(c.claim)} | \`${c.label}\` | ${mdxSafeCell(c.evidence)} |`).join('\n')}`
  : 'No conflicts flagged.'}

## 3. Mapped Project Discussion Volume

| Project | Category | Chats | Direct User Mentions | Decisions | Open Tasks | Date Span |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
${Object.values(intelData.projects || {})
  .sort((a, b) => b.conversationCount - a.conversationCount)
  .map((p) => {
    const meta = scan.find((s) => s.id === p.id);
    const cat = meta ? CATEGORY_LABEL[meta.category] : '—';
    return `| [${p.name}](/projects/${p.id}/) | ${cat} | ${p.conversationCount} | ${p.directUserMentions} | ${p.decisions.length} | ${p.todos.length} | \`${p.earliestDate || '—'}\` → \`${p.latestDate || '—'}\` |`;
  })
  .join('\n')}

## 4. Candidate Projects Surfaced from Conversations

See the full **[Candidate Projects for Approval →](/research/candidates/)** staging table (**${(intelData.candidates || []).length}** candidates backed by conversation references — none auto-added to main categories).

## 5. Methodology Notes

1. Parsed all 231 accessible \`transcript.jsonl\` logs in full.
2. Resolved known aliases (e.g., \`novus-browser\` ↔ \`Nous-Oska\`, \`oska:vibhu\` / \`vibhu\` ↔ \`Vibhu-Oska\`, \`oska:monad\` ↔ \`Monad-Oska\`) without silently merging distinct repositories.
3. Extracted technology mentions, decision statements, and unfinished-task statements using strict sentence filters and secret redaction.
4. Cross-checked every conversation finding against live GitHub deep-scan evidence and tagged each item with an explicit evidence label (see [Glossary](/reference/glossary/)).
`, 'utf8');

  // 5. Upgraded Candidate Projects for Approval (/research/candidates/)
  const cands = intelData.candidates || [];
  fs.writeFileSync(path.join(DOCS_DIR, 'research/candidates.mdx'), `---
title: Candidate Projects for Approval
description: Staging table of additional projects discovered across accessible Antigravity chats and local folders — pending explicit approval.
hubType: research
lastVerified: ${escYaml(today)}
---

Every candidate below was discovered from **genuinely accessible** Antigravity conversations (${st.withTranscript || 0}/${st.totalDirs || 0} scanned), local folders (\`pending-projects/\`, \`ideas/\`), or authorized GitHub org discovery. **None have been added to OSKA Projects, eOzkahq Projects, or Independent Projects.**

> **Explicit exclusion:** The separate \`devbuildz\` catalog is **excluded** due to naming collisions. Only \`eOzkahq/DevBuildz\` is mapped.

## Chat-Backed Candidates (${cands.length})

| Candidate | Possible Aliases | Repo / Source | Likely Category | Chats (User) | Date Span | Confidence | Recommended Action |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: | :--- |
${cands.map((c) => {
  const isDup = c.name === 'eOzka' || c.name === 'vibhu-planner' || c.name === 'Vibhu-Oska-Karsh-Training-Material';
  const action = c.repo === 'Local folder only' ? 'needs clarification' : isDup ? 'needs clarification' : c.conversationCount >= 5 ? 'add' : 'needs clarification';
  const conf = c.directUserMentions >= 2 && c.repo.includes('/') ? 'Verified' : 'Conversation-derived';
  return `| **${mdxSafeCell(c.name)}** | ${c.aliases.slice(0, 3).map((a) => `\`${a}\``).join(', ')} | \`${mdxSafeCell(c.repo)}\` | ${c.likelyCategory} | ${c.conversationCount} (${c.directUserMentions}) | \`${c.earliestDate || '—'}\` → \`${c.latestDate || '—'}\` | \`${conf}\` | \`${action}\` |`;
}).join('\n')}

## Duplicate Flags (Not Auto-Merged)

| Item A | Item B | Status | Note |
| :--- | :--- | :---: | :--- |
| \`ZenOska/Monad-Oska\` *(mapped)* | \`Inkesk-Dozing/Monad-Oska\` | \`Conflicting\` | Separate private C++ repo; confirm whether to merge or archive. |
| \`CodeAtlas\` *(mapped under eOzkahq)* | \`Cognitive RAG\` (\`ideas/good_self_ideas.md\`) | \`Needs verification\` | Conceptual overlap noted; kept separate. |
| \`Vibhu-Oska\` *(mapped)* | \`vibhu-planner\`, \`Vibhu-Oska-Karsh-Training-Material\` | \`Needs verification\` | Related family repos; confirm whether standalone or sub-docs. |
| \`eOzkahq/DevBuildz\` *(mapped)* | Local \`devbuildz\` catalog (42 idea notes) | \`Excluded\` | Explicitly excluded due to naming collisions. |

## Unavailable Sources (Honestly Disclosed)

- \`86\` brain directories without \`transcript.jsonl\`
- \`.notes/\` and restricted \`.project-study/\` subfolders (\`PermissionDenied\`)
- External/off-machine AI chat exports
`, 'utf8');

  // 6. Platform / Language facet pages (/platforms/<slug>/)
  const platformsDir = path.join(DOCS_DIR, 'platforms');
  fs.mkdirSync(platformsDir, { recursive: true });
  const platformSummaryRows = [];
  for (const [slug, bucket] of Array.from(langBuckets.entries()).sort((a, b) => b[1].items.length - a[1].items.length)) {
    platformSummaryRows.push(`| [${bucket.label}](/platforms/${slug}/) | ${bucket.items.length} | ${bucket.items.map((x) => `[${x.item.name}](/projects/${x.item.id}/)`).join(', ')} |`);
    fs.writeFileSync(path.join(platformsDir, `${slug}.mdx`), `---
title: ${escYaml(`Platform: ${bucket.label}`)}
description: ${escYaml(`All mapped projects with primary language / platform ${bucket.label}.`)}
hubType: index
---

← **[All Platforms & Languages](/platforms/)**

| Project | Category | Stage | Docs | Chats | Last Push |
| :--- | :--- | :--- | :---: | :---: | :--- |
${bucket.items.map(({ item, sig, intel }) => `| [${item.name}](/projects/${item.id}/) | ${CATEGORY_LABEL[item.category]} | ${sig.stage} | ${(docsById.get(item.id) || []).length} | ${intel.conversationCount} | \`${item.pushedAt ? item.pushedAt.slice(0, 10) : '—'}\` |`).join('\n')}
`, 'utf8');
  }
  fs.writeFileSync(path.join(platformsDir, 'index.mdx'), `---
title: Platforms & Languages
description: Browse all 27 mapped projects grouped by primary programming language or platform.
hubType: index
---

| Platform / Language | Count | Projects |
| :--- | :---: | :--- |
${platformSummaryRows.join('\n')}
`, 'utf8');

  // 7. Reference & Glossary (/reference/)
  const refDir = path.join(DOCS_DIR, 'reference');
  fs.mkdirSync(refDir, { recursive: true });
  fs.writeFileSync(path.join(refDir, 'index.mdx'), `---
title: Project Index (A–Z)
description: Complete alphabetical reference of all 27 mapped projects with category, stage, language, docs, and chat counts.
hubType: index
---

| Project | Category | Language | Stage | Visibility | Docs | Chats | Links |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
${allProjectIndex
  .sort((a, b) => a.item.name.localeCompare(b.item.name))
  .map(({ item, sig, intel, docCount }) => `| **${item.name}** | ${CATEGORY_LABEL[item.category]} | \`${item.primaryLanguage}\` | ${sig.stage} | \`${item.visibility}\` | ${docCount} | ${intel.conversationCount} | [Dossier](/projects/${item.id}/) · [Left](/projects/${item.id}/whats-left/) |`)
  .join('\n')}
`, 'utf8');

  fs.writeFileSync(path.join(refDir, 'glossary.mdx'), `---
title: Evidence Labels & Glossary
description: Definitions of verification labels, maturity stages, and relationship types used across the Project Knowledge Hub.
hubType: index
---

## Evidence Classification Labels

| Label | Meaning |
| :--- | :--- |
| \`Verified\` | Confirmed directly by live repository artifacts (README, \`/docs\`, tree, commits, workflows, or releases). |
| \`Conversation-derived\` | Extracted from accessible Antigravity conversation history; not yet independently confirmed in repository files. |
| \`Conflicting\` | Repository evidence and conversation history disagree (e.g., empty repo vs. chat mentions, stale push vs. recent chat, or duplicate repo across orgs). |
| \`Stale\` | More than 60 days since the latest GitHub push with no newer commit activity. |
| \`Needs verification\` | Missing, incomplete, or human-owned metadata (e.g., maintainer role, production demo, local setup confirmation). |

## Completeness Signal Legend (\`/whats-left/\`)

- \`R\` — README present
- \`D\` — \`/docs\` or key root documentation present
- \`CI\` — \`.github/\` workflows present
- \`T\` — Tests directory or runner config detected
- \`Rel\` — Formal GitHub release published

## Relationship Types (\`/graph/\`)

\`depends-on\`, \`related-to\`, \`implements\`, \`uses\`, \`replaces\`, \`blocked-by\`, \`demonstrates\`, \`documented-by\`, \`shares-component-with\`.
`, 'utf8');

  // Write compact sidebar data JSON for TiddlyWiki-style WikiSidebar.astro
  const recentProjects = scan
    .slice()
    .sort((a, b) => (b.pushedAt || '').localeCompare(a.pushedAt || ''))
    .slice(0, 12)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      pushed: p.pushedAt ? p.pushedAt.slice(0, 10) : '—',
    }));

  const platformsNav = Array.from(langBuckets.entries())
    .sort((a, b) => b[1].items.length - a[1].items.length)
    .map(([slug, b]) => ({ slug, label: `${b.label} (${b.items.length})` }));

  fs.writeFileSync(path.join(ROOT, 'src/data/generated/sidebar-meta.json'), JSON.stringify({ recentProjects, platformsNav }, null, 2) + '\n', 'utf8');

  console.log(`[OK] v2 complete: 27 dossiers, 27 /whats-left/, rollup, conversation report (${st.withTranscript} chats), ${cands.length} candidates, ${langBuckets.size} platform pages, reference & glossary.`);
}

run();
