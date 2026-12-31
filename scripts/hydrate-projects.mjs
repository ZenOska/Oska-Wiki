#!/usr/bin/env node
/**
 * Hydrates typed project JSON records (src/data/projects/*.json) and
 * Starlight project workspace pages (src/content/docs/projects/*.mdx)
 * from src/data/generated/github-inventory.json.
 *
 * Manual overrides in existing src/data/projects/*.json are preserved.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const INVENTORY_PATH = path.join(ROOT, 'src/data/generated/github-inventory.json');
const PROJECTS_DIR = path.join(ROOT, 'src/data/projects');
const DOCS_PROJECTS_DIR = path.join(ROOT, 'src/content/docs/projects');

const CATEGORY_LABEL = {
  oska: 'OSKA Projects',
  eozkahq: 'eOzkahq Projects',
  independent: 'Independent Projects',
};

function sanitizeString(s) {
  return String(s || '').replace(/\r\n/g, ' ').replace(/\n/g, ' ').trim();
}

function escapeYaml(s) {
  return JSON.stringify(sanitizeString(s));
}

function run() {
  if (!fs.existsSync(INVENTORY_PATH)) {
    throw new Error(`Missing inventory file at ${INVENTORY_PATH}. Run pnpm import:github first.`);
  }
  const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8'));

  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_PROJECTS_DIR, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);

  for (const item of inventory) {
    const jsonPath = path.join(PROJECTS_DIR, `${item.id}.json`);
    const existing = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
    const overrides = new Set(existing?.manualOverrides || []);

    const summary =
      overrides.has('summary') && existing?.summary
        ? existing.summary
        : sanitizeString(item.description || 'Not yet documented');

    const technologies = [];
    if (item.primaryLanguage && item.primaryLanguage !== 'Unknown') {
      technologies.push(item.primaryLanguage);
    }
    if (Array.isArray(item.topics)) {
      for (const topic of item.topics.slice(0, 6)) {
        if (!technologies.includes(topic)) technologies.push(topic);
      }
    }

    const record = {
      id: item.id,
      name: item.name,
      summary,
      category: item.category,
      sourceOrg: item.sourceOrg,
      repoFullName: item.repoFullName,
      repoUrl: item.repoUrl,
      visibility: item.visibility === 'public' ? 'public' : 'private',
      found: Boolean(item.found),
      status: existing?.status || (item.found ? 'active' : 'research'),
      health: existing?.health || 'unknown',
      stage: existing?.stage || 'Needs verification',
      ownerRole: existing?.ownerRole || 'Project maintainer (unassigned)',
      lastCompletedWork: existing?.lastCompletedWork || 'Not yet documented',
      currentFocus: existing?.currentFocus || 'Not yet documented',
      whereWorkStopped: existing?.whereWorkStopped || 'Not yet documented',
      recommendedNextStep:
        existing?.recommendedNextStep ||
        `Verify ${item.repoFullName} README, active branch, and open issues, then update handoff notes.`,
      blockers: existing?.blockers || [],
      dependencies: existing?.dependencies || [],
      relatedProjects: existing?.relatedProjects || [],
      technologies: existing?.technologies?.length ? existing.technologies : technologies,
      defaultBranch: item.defaultBranch || 'main',
      license: item.license || 'Not specified',
      pushedAt: item.pushedAt || '',
      updatedAt: item.updatedAt || '',
      lastVerified: existing?.lastVerified || today,
      confidence: item.found ? 'needs-verification' : 'unknown',
      provenance: {
        sourceOrg: item.sourceOrg,
        sourceRepo: item.repoFullName,
        sourceUrl: item.repoUrl,
        sourceFile: 'GitHub repository metadata (gh repo view)',
        retrievedAt: item.retrievedAt || new Date().toISOString(),
        confidence: item.found ? 'verified' : 'unknown',
      },
      manualOverrides: Array.from(overrides),
    };

    fs.writeFileSync(jsonPath, JSON.stringify(record, null, 2) + '\n', 'utf8');

    const mdxPath = path.join(DOCS_PROJECTS_DIR, `${item.id}.mdx`);
    const catLabel = CATEGORY_LABEL[item.category] || item.category;
    const mdx = `---
title: ${escapeYaml(item.name)}
description: ${escapeYaml(summary)}
hubType: project
visibility: ${record.visibility}
lastVerified: ${escapeYaml(record.lastVerified)}
ownerRole: ${escapeYaml(record.ownerRole)}
---

import ProjectDetail from '../../../components/ProjectDetail.astro';

<ProjectDetail projectId="${item.id}" />

## Overview & Purpose

${summary}

- **Category:** ${catLabel}
- **Repository:** [${item.repoFullName}](${item.repoUrl})
- **Default branch:** \`${record.defaultBranch}\`
- **License:** \`${record.license}\`
${item.homepageUrl ? `- **Homepage / Demo:** [${item.homepageUrl}](${item.homepageUrl})` : '- **Homepage / Demo:** Not yet documented'}

## Engineering Handoff

| Field | Current Record |
| :--- | :--- |
| **Last completed work** | ${record.lastCompletedWork} |
| **Current focus** | ${record.currentFocus} |
| **Exact point where work stopped** | ${record.whereWorkStopped} |
| **Recommended next step** | ${record.recommendedNextStep} |
| **Blockers** | ${record.blockers.length ? record.blockers.join(', ') : 'None documented (needs verification)'} |

## Getting Started & Setup

Not yet documented. Verify the README and build files in [\`${item.repoFullName}\`](${item.repoUrl}) and record reproducible local setup commands here.

## Architecture & Dependencies

- **Primary technologies:** ${record.technologies.length ? record.technologies.map((t) => `\`${t}\``).join(', ') : 'Unknown'}
- **Dependencies:** ${record.dependencies.length ? record.dependencies.join(', ') : 'Not yet documented'}
- **Related projects:** ${record.relatedProjects.length ? record.relatedProjects.join(', ') : 'See the [Knowledge Graph](/graph/) for connected items.'}

## Testing & Deployment

- **Testing instructions:** Not yet documented
- **Deployment notes:** Not yet documented

## Demonstrations & Media

No verified demonstrations or screenshots linked yet. Add reproducible demo entries under [Demonstrations](/demos/).

## Decisions, ADRs & Changelog

- No project-specific ADRs recorded yet. See [Decisions and ADRs](/decisions/).
- Last repository push (imported): \`${item.pushedAt ? item.pushedAt.slice(0, 10) : 'Unknown'}\`
- Last verified in hub: \`${record.lastVerified}\`
`;

    fs.writeFileSync(mdxPath, mdx, 'utf8');
  }

  console.log(`[OK] Hydrated ${inventory.length} project records and MDX pages.`);
}

run();
