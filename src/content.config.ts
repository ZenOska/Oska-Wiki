import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';

export const ProjectCategory = z.enum(['oska', 'eozkahq', 'independent']);
export const ProjectStatus = z.enum([
  'idea',
  'research',
  'planned',
  'active',
  'paused',
  'blocked',
  'maintenance',
  'complete',
  'archived',
]);
export const ProjectHealth = z.enum(['healthy', 'at-risk', 'blocked', 'unknown']);
export const Visibility = z.enum(['private', 'team', 'public']);
export const Confidence = z.enum(['verified', 'inferred', 'needs-verification', 'unknown']);
export const RelationType = z.enum([
  'depends-on',
  'related-to',
  'implements',
  'uses',
  'replaces',
  'blocked-by',
  'demonstrates',
  'documented-by',
  'shares-component-with',
]);

const provenanceSchema = z.object({
  sourceOrg: z.string(),
  sourceRepo: z.string(),
  sourceUrl: z.string().url(),
  sourceFile: z.string().default('GitHub repository metadata'),
  retrievedAt: z.string(),
  confidence: Confidence.default('verified'),
});

const docs = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    hubType: z
      .enum(['home', 'project', 'index', 'graph', 'demo', 'research', 'decision', 'operation', 'convention', 'about'])
      .optional(),
    visibility: Visibility.optional(),
    lastVerified: z.string().optional(),
    ownerRole: z.string().optional(),
  }),
});

const projects = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/data/projects' }),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    summary: z.string(),
    category: ProjectCategory,
    sourceOrg: z.string(),
    repoFullName: z.string(),
    repoUrl: z.string().url(),
    visibility: Visibility,
    found: z.boolean().default(true),
    status: ProjectStatus.default('active'),
    health: ProjectHealth.default('unknown'),
    stage: z.string().default('Needs verification'),
    ownerRole: z.string().default('Engineering lead (unassigned)'),
    lastCompletedWork: z.string().default('Not yet documented'),
    currentFocus: z.string().default('Not yet documented'),
    whereWorkStopped: z.string().default('Not yet documented'),
    recommendedNextStep: z.string().default('Audit README, open issues, and confirm current milestone.'),
    blockers: z.array(z.string()).default([]),
    dependencies: z.array(z.string()).default([]),
    relatedProjects: z.array(z.string()).default([]),
    technologies: z.array(z.string()).default([]),
    defaultBranch: z.string().default('main'),
    license: z.string().default('Not specified'),
    pushedAt: z.string().default(''),
    updatedAt: z.string().default(''),
    lastVerified: z.string().default('Needs verification'),
    confidence: Confidence.default('needs-verification'),
    provenance: provenanceSchema,
    manualOverrides: z.array(z.string()).default([]),
  }),
});

const relationships = defineCollection({
  loader: file('./src/data/graph/relationships.json'),
  schema: z.object({
    id: z.string(),
    source: z.string(),
    sourceType: z.enum([
      'project',
      'repository',
      'technology',
      'service',
      'concept',
      'decision',
      'demo',
      'role',
      'research',
    ]),
    relation: RelationType,
    target: z.string(),
    targetType: z.enum([
      'project',
      'repository',
      'technology',
      'service',
      'concept',
      'decision',
      'demo',
      'role',
      'research',
    ]),
    rationale: z.string(),
    sourceCitation: z.string(),
    confidence: Confidence,
    lastVerified: z.string(),
    visibility: Visibility.default('team'),
  }),
});

const rbacUsers = defineCollection({
  loader: file('./src/data/rbac/principals.json'),
  schema: z.object({
    id: z.string(),
    role: z.enum(['superadmin', 'team']),
    displayLabel: z.string(),
    description: z.string(),
    permissions: z.array(z.string()),
    mustResetPasswordOnFirstLogin: z.boolean().default(true),
  }),
});

export const collections = { docs, projects, relationships, rbacUsers };
