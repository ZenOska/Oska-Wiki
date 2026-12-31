import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hashPassword } from '../server/auth.mjs';

const ROOT = process.cwd();
const PORT = 4399;
const BASE = `http://127.0.0.1:${PORT}`;

function setupTempEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oska-wiki-test-'));
  const dataDir = path.join(tmp, 'data');
  const projectsDir = path.join(tmp, 'projects');
  const papersDir = path.join(tmp, 'papers');
  const taxonomyPath = path.join(tmp, 'taxonomy.json');
  const resourcesPath = path.join(tmp, 'resources.json');
  const tasksPath = path.join(tmp, 'tasks.json');
  const pagesDir = path.join(tmp, 'pages');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectsDir, { recursive: true });
  fs.mkdirSync(papersDir, { recursive: true });
  fs.mkdirSync(pagesDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src/data/taxonomy.json'), taxonomyPath);
  fs.copyFileSync(path.join(ROOT, 'src/data/resources.json'), resourcesPath);
  fs.copyFileSync(path.join(ROOT, 'src/data/tasks.json'), tasksPath);
  for (const f of fs.readdirSync(path.join(ROOT, 'src/data/pages'))) {
    fs.copyFileSync(path.join(ROOT, 'src/data/pages', f), path.join(pagesDir, f));
  }

  const now = new Date().toISOString();
  const users = [
    { id: 'inkesk', role: 'superadmin', displayLabel: 'Superadmin', permissions: ['admin:users'], passwordHash: hashPassword('TestSuperAdmin!123'), mustResetPasswordOnFirstLogin: true, disabled: false, sessionVersion: 1, createdAt: now, passwordUpdatedAt: now },
    { id: 'harsh', role: 'team', displayLabel: 'Team', permissions: ['project:edit'], passwordHash: hashPassword('TestTeamMember!123'), mustResetPasswordOnFirstLogin: false, disabled: false, sessionVersion: 1, createdAt: now, passwordUpdatedAt: now },
  ];
  fs.writeFileSync(path.join(dataDir, 'users.json'), JSON.stringify({ version: 1, users }, null, 2));
  fs.writeFileSync(path.join(projectsDir, 'vibhu-oska.json'), JSON.stringify({ id: 'vibhu-oska', summary: 'Initial', manualOverrides: [] }));
  return { tmp, dataDir, projectsDir, papersDir, taxonomyPath, resourcesPath, tasksPath, pagesDir };
}

async function waitHealth(timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not become healthy in time');
}

test('OSKA Wiki production server: auth, RBAC, forced reset, persistence, private dossier gate, papers upload/PDF, taxonomy CRUD, feed, resources, tasks, pages, disablement', async () => {
  const { tmp, dataDir, projectsDir, papersDir, taxonomyPath, resourcesPath, tasksPath, pagesDir } = setupTempEnv();
  const proc = spawn('node', ['server/index.mjs'], {
    cwd: ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), DATA_DIR: dataDir, PROJECTS_DIR: projectsDir, PAPERS_DIR: papersDir, TAXONOMY_PATH: taxonomyPath, RESOURCES_PATH: resourcesPath, TASKS_PATH: tasksPath, PAGES_DIR: pagesDir, AUTH_REQUIRED: 'true', COOKIE_SECURE: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitHealth();

    // 1. Health check
    const h = await (await fetch(`${BASE}/api/health`)).json();
    assert.equal(h.status, 'ok');
    assert.equal(h.authRequired, true);
    assert.equal(h.usersBootstrapped, true);

    // 2. Private dossier gated when unauthenticated (401), public dossier allowed (200)
    const privUnauth = await fetch(`${BASE}/data/projects/vibhu-oska.json`);
    assert.equal(privUnauth.status, 401);
    const pubUnauth = await fetch(`${BASE}/data/projects/dike.json`);
    assert.equal(pubUnauth.status, 200);

    // 3. Invalid login returns 401
    const bad = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
      body: JSON.stringify({ username: 'inkesk', password: 'wrong' }),
    });
    assert.equal(bad.status, 401);

    // 4. Login as superadmin (mustResetPasswordOnFirstLogin = true)
    const sLogin = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
      body: JSON.stringify({ username: 'inkesk', password: 'TestSuperAdmin!123' }),
    });
    assert.equal(sLogin.status, 200);
    let adminCookie = sLogin.headers.get('set-cookie').split(';')[0];
    const sBody = await sLogin.json();
    assert.equal(sBody.user.mustResetPasswordOnFirstLogin, true);

    // Forced reset blocks private dossier until reset completes (403)
    assert.equal((await fetch(`${BASE}/data/projects/vibhu-oska.json`, { headers: { Cookie: adminCookie } })).status, 403);

    // Complete password reset -> rotates cookie
    const pwRes = await fetch(`${BASE}/api/auth/reset-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: adminCookie },
      body: JSON.stringify({ newPassword: 'NewStrongSuperPassword!99' }),
    });
    assert.equal(pwRes.status, 200);
    adminCookie = pwRes.headers.get('set-cookie').split(';')[0];

    // Now private dossier returns 200!
    assert.equal((await fetch(`${BASE}/data/projects/vibhu-oska.json`, { headers: { Cookie: adminCookie } })).status, 200);

    // 5. Login as team member `harsh`
    const tLogin = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
      body: JSON.stringify({ username: 'harsh', password: 'TestTeamMember!123' }),
    });
    assert.equal(tLogin.status, 200);
    const teamCookie = tLogin.headers.get('set-cookie').split(';')[0];

    // 6. RBAC: team member gets 403 on admin users & audit; superadmin gets 200 & zero hashes leaked
    assert.equal((await fetch(`${BASE}/api/admin/users`, { headers: { Cookie: teamCookie } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/admin/audit`, { headers: { Cookie: teamCookie } })).status, 403);
    const adminUsersRes = await (await fetch(`${BASE}/api/admin/users`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(adminUsersRes.users.length, 2);
    assert.equal(JSON.stringify(adminUsersRes).includes('passwordHash'), false);

    // 7. Project metadata edit persistence + audit entry
    const editRes = await fetch(`${BASE}/api/projects/vibhu-oska`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ summary: 'Updated by harsh', priority: 'Critical' }),
    });
    assert.equal(editRes.status, 200);
    const edits = await (await fetch(`${BASE}/api/projects/edits`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(edits.edits['vibhu-oska'].summary, 'Updated by harsh');

    // 8. Per-user workspace persistence isolation
    assert.equal((await fetch(`${BASE}/api/workspace`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: adminCookie }, body: JSON.stringify({ theme: 'light' }) })).status, 200);
    assert.equal((await fetch(`${BASE}/api/workspace`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie }, body: JSON.stringify({ theme: 'dark' }) })).status, 200);
    assert.equal((await (await fetch(`${BASE}/api/workspace`, { headers: { Cookie: adminCookie } })).json()).workspace.theme, 'light');
    assert.equal((await (await fetch(`${BASE}/api/workspace`, { headers: { Cookie: teamCookie } })).json()).workspace.theme, 'dark');

    // 9. Path traversal blocked
    const trav = await fetch(`${BASE}/..%2Fpackage.json`);
    assert.ok([400, 403, 404].includes(trav.status));

    // 9b. Research Papers API: auth gate, Markdown upload & academic parsing, spoofed PDF rejection, valid PDF upload + inline SAMEORIGIN view, PATCH, DELETE
    assert.equal((await fetch(`${BASE}/api/projects/vibhu-oska/papers`)).status, 401);
    const initialPapers = await (await fetch(`${BASE}/api/projects/vibhu-oska/papers`, { headers: { Cookie: teamCookie } })).json();
    assert.equal(initialPapers.papers.length, 0);

    // Upload Markdown paper with frontmatter + secret pattern (must redact secret and parse academic fields)
    const mdSample = [
      '---',
      'title: Vibhu-Oska Sovereign Architecture',
      'authors: OSKA Engineering Team',
      'keywords: Sovereign AI, Multi-Agent, SQLite',
      '---',
      '## Abstract',
      'A compact evaluation of the Vibhu-Oska gateway and vault with zero token leaks (ghp_1234567890abcdef123456).',
      '',
      '## 1. Introduction',
      'This paper details the multi-worker architecture.',
    ].join('\n');
    const mdUploadRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ filename: 'vibhu-paper.md', base64: Buffer.from(mdSample, 'utf8').toString('base64') }),
    });
    assert.equal(mdUploadRes.status, 201);
    const mdUpload = await mdUploadRes.json();
    assert.equal(mdUpload.paper.kind, 'markdown');
    assert.equal(mdUpload.paper.title, 'Vibhu-Oska Sovereign Architecture');
    assert.equal(mdUpload.paper.authors, 'OSKA Engineering Team');
    assert.ok(mdUpload.paper.abstract.includes('[REDACTED]'));
    assert.equal(mdUpload.paper.abstract.includes('ghp_1234567890abcdef123456'), false);
    assert.deepEqual(mdUpload.paper.keywords, ['Sovereign AI', 'Multi-Agent', 'SQLite']);
    assert.ok(fs.existsSync(path.join(papersDir, 'vibhu-oska', mdUpload.paper.storedFilename)));

    // Reject spoofed PDF (missing %PDF- magic header)
    const spoofPdfRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ filename: 'fake.pdf', base64: Buffer.from('not really a pdf').toString('base64') }),
    });
    assert.equal(spoofPdfRes.status, 400);

    // Upload valid minimal PDF binary
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 595 842]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000054 00000 n \n0000000109 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF\n',
      'latin1',
    );
    const pdfUploadRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({
        filename: 'vibhu-whitepaper.pdf',
        title: 'Vibhu-Oska Technical Report (PDF)',
        authors: 'OSKA Research Group',
        abstract: 'Uploaded PDF whitepaper for inline reading.',
        keywords: ['PDF', 'Vibhu-Oska'],
        base64: minimalPdf.toString('base64'),
      }),
    });
    assert.equal(pdfUploadRes.status, 201);
    const pdfUpload = await pdfUploadRes.json();
    assert.equal(pdfUpload.paper.kind, 'pdf');
    assert.equal(pdfUpload.activePaperId, pdfUpload.paper.id);
    assert.ok(pdfUpload.paper.fileUrl.startsWith('/papers/vibhu-oska/'));

    // Direct /papers/:id/:filename route must enforce AUTH_REQUIRED (401 unauth) and serve inline SAMEORIGIN when signed in
    assert.equal((await fetch(`${BASE}${pdfUpload.paper.fileUrl}`)).status, 401);
    const inlinePdfRes = await fetch(`${BASE}${pdfUpload.paper.fileUrl}`, { headers: { Cookie: teamCookie } });
    assert.equal(inlinePdfRes.status, 200);
    assert.equal(inlinePdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(inlinePdfRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok((inlinePdfRes.headers.get('content-disposition') || '').startsWith('inline;'));
    const streamedBytes = Buffer.from(await inlinePdfRes.arrayBuffer());
    assert.equal(streamedBytes.subarray(0, 5).toString('latin1'), '%PDF-');

    // Also verify /api/projects/:id/papers/:paperId/file?download=1 returns attachment
    const dlPdfRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers/${pdfUpload.paper.id}/file?download=1`, { headers: { Cookie: teamCookie } });
    assert.equal(dlPdfRes.status, 200);
    assert.ok((dlPdfRes.headers.get('content-disposition') || '').startsWith('attachment;'));

    // PATCH active paper & title
    const patchRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers/${mdUpload.paper.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ title: 'Vibhu-Oska Revised Spec', setActive: true }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.activePaperId, mdUpload.paper.id);
    assert.equal(patched.paper.title, 'Vibhu-Oska Revised Spec');

    // DELETE removes PDF from disk and metadata
    const delRes = await fetch(`${BASE}/api/projects/vibhu-oska/papers/${pdfUpload.paper.id}`, {
      method: 'DELETE',
      headers: { 'X-OSKA-CSRF': '1', Cookie: teamCookie },
    });
    assert.equal(delRes.status, 200);
    assert.equal(fs.existsSync(path.join(papersDir, 'vibhu-oska', pdfUpload.paper.storedFilename)), false);

    // 9c. Dynamic Taxonomy API: auth gate, Core/Anex default, pinned profileO, custom group creation, project move, hide & rename persistence
    assert.equal((await fetch(`${BASE}/api/taxonomy`)).status, 401);
    const initTaxRes = await fetch(`${BASE}/api/taxonomy`, { headers: { Cookie: teamCookie } });
    assert.equal(initTaxRes.status, 200);
    const initTax = (await initTaxRes.json()).taxonomy;
    assert.ok(initTax.groups.some((g) => g.id === 'core' && g.label === 'Core' && g.brand === ''));
    assert.ok(initTax.groups.some((g) => g.id === 'anex' && g.label === 'Anex' && g.projectIds.includes('alisa') && g.projectIds.includes('network-parallel') && g.projectIds.includes('vibhu-pilot') && g.projectIds.includes('edge') && g.projectIds.includes('decidenso')));
    assert.ok(initTax.groups.some((g) => g.id === 'eozkahq' && g.projectIds.includes('avenzaaesthetics') && g.projectIds.includes('xyrun') && !g.projectIds.includes('edge')));
    assert.ok(Array.isArray(initTax.pinnedProjectIds) && initTax.pinnedProjectIds.includes('profileo'));

    // Reject empty groups array (400)
    const badTaxRes = await fetch(`${BASE}/api/taxonomy`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ groups: [] }),
    });
    assert.equal(badTaxRes.status, 400);

    // Create custom group, move a project, pin a project, hide a project, and rename a project -> persisted to disk
    const updatedGroups = [
      ...initTax.groups.map((g) => ({
        ...g,
        projectIds: g.projectIds.filter((id) => id !== 'xyrun' && id !== 'dike'),
      })),
      { id: 'research-labs', label: 'Research Labs', brand: '', description: 'Experimental lab track', icon: 'flask', pinned: false, collapsedByDefault: false, projectIds: ['dike'] },
    ];
    const putTaxRes = await fetch(`${BASE}/api/taxonomy`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ groups: updatedGroups, pinnedProjectIds: ['profileo', 'vibhu-oska'], hiddenProjectIds: ['xyrun'], projectRenames: { dike: 'DIKE Engine' } }),
    });
    assert.equal(putTaxRes.status, 200);
    const savedTax = (await putTaxRes.json()).taxonomy;
    assert.ok(savedTax.groups.some((g) => g.id === 'research-labs' && g.projectIds.includes('dike')));
    assert.deepEqual(savedTax.pinnedProjectIds, ['profileo', 'vibhu-oska']);
    assert.deepEqual(savedTax.hiddenProjectIds, ['xyrun']);
    assert.equal(savedTax.projectRenames.dike, 'DIKE Engine');
    const diskTax = JSON.parse(fs.readFileSync(taxonomyPath, 'utf8'));
    assert.equal(diskTax.updatedBy, 'harsh');
    assert.ok(diskTax.groups.some((g) => g.id === 'research-labs'));
    assert.deepEqual(diskTax.pinnedProjectIds, ['profileo', 'vibhu-oska']);

    // 9d. Activity Feed API: public-filtered when unauthenticated, full feed when authenticated
    const pubFeedRes = await fetch(`${BASE}/api/feed`);
    assert.equal(pubFeedRes.status, 200);
    const pubFeed = await pubFeedRes.json();
    assert.ok(Array.isArray(pubFeed.dailyHeatmap) && pubFeed.dailyHeatmap.length === 84);
    assert.ok(Array.isArray(pubFeed.repoVelocity));
    assert.ok(pubFeed.events.every((ev) => ev.visibility === 'public'));

    const fullFeedRes = await fetch(`${BASE}/api/feed`, { headers: { Cookie: teamCookie } });
    assert.equal(fullFeedRes.status, 200);
    const fullFeed = await fullFeedRes.json();
    assert.ok(fullFeed.events.length >= pubFeed.events.length);
    assert.ok(Array.isArray(fullFeed.events) && fullFeed.events.length >= pubFeed.events.length);
    assert.ok(fullFeed.stats && typeof fullFeed.stats.pushes === 'number');
    assert.ok(fullFeed.tracker && Array.isArray(fullFeed.tracker.byProject) && Array.isArray(fullFeed.tracker.byPerson));
    assert.equal(pubFeed.tracker.publicOnly, true);
    assert.ok(pubFeed.tracker.byProject.every((p) => p.visibility === 'public'));
    assert.equal(fullFeed.tracker.publicOnly, false);
    assert.equal(fullFeed.tracker.viewerId, 'harsh');
    assert.equal(fullFeed.tracker.viewerRole, 'team');
    assert.ok(fullFeed.tracker.byPerson.filter((m) => m.isTeam).length === 5);

    const trackerApiRes = await fetch(`${BASE}/api/feed/tracker`, { headers: { Cookie: adminCookie } });
    assert.equal(trackerApiRes.status, 200);
    const trackerApi = await trackerApiRes.json();
    assert.equal(trackerApi.viewerId, 'inkesk');
    assert.equal(trackerApi.viewerRole, 'superadmin');
    assert.equal(trackerApi.summary.prsOpen, trackerApi.summary.prsUnreviewed + trackerApi.summary.prsReviewed);

    // 9e. Advanced Resources v2 Library API: categories, paper citation metadata, cross-links & OSKA project connectors
    assert.equal((await fetch(`${BASE}/api/resources`)).status, 401);
    const initResLibRes = await fetch(`${BASE}/api/resources`, { headers: { Cookie: teamCookie } });
    assert.equal(initResLibRes.status, 200);
    const initResLib = (await initResLibRes.json()).resources;
    assert.ok(Array.isArray(initResLib.categories) && initResLib.categories.some((c) => c.id === 'skills') && initResLib.categories.some((c) => c.id === 'papers'));
    assert.ok(Array.isArray(initResLib.groups) && initResLib.groups.length >= 4);
    assert.ok(Array.isArray(initResLib.items) && initResLib.items.some((x) => x.kind === 'paper' && x.authors));

    const nextResPayload = {
      categories: initResLib.categories,
      groups: [...initResLib.groups, { id: 'custom-lab-skills', name: 'Lab Skills', categoryId: 'skills', description: 'Experimental skills', icon: 'flask', color: 'green' }],
      items: [
        ...initResLib.items,
        {
          id: 'res-test-decidenso-skill',
          title: 'Decision Matrix Skill',
          url: 'https://github.com/Decidenso/wiki',
          kind: 'skill',
          categoryId: 'skills',
          groupId: 'custom-lab-skills',
          description: 'Weighted choice trade-off framework for Decidenso.',
          usageNote: 'npx skills@latest add decidenso/wiki',
          authors: 'Decidenso Team',
          year: '2026',
          venue: 'Internal Spec',
          tags: ['decision', 'matrix'],
          linkedProjectIds: ['decidenso', 'edge'],
          linkedPageIds: ['page-test-note'],
          relatedResourceIds: ['paper-attention-2017'],
          starred: true,
        },
      ],
    };
    const putResLib = await fetch(`${BASE}/api/resources`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify(nextResPayload),
    });
    assert.equal(putResLib.status, 200);
    const savedResLib = (await putResLib.json()).resources;
    const savedSkill = savedResLib.items.find((x) => x.id === 'res-test-decidenso-skill');
    assert.ok(savedSkill);
    assert.equal(savedSkill.categoryId, 'skills');
    assert.equal(savedSkill.authors, 'Decidenso Team');
    assert.deepEqual(savedSkill.linkedProjectIds, ['decidenso', 'edge']);
    assert.deepEqual(savedSkill.linkedPageIds, ['page-test-note']);
    const diskRes = JSON.parse(fs.readFileSync(resourcesPath, 'utf8'));
    assert.equal(diskRes.updatedBy, 'harsh');
    assert.ok(diskRes.groups.some((g) => g.id === 'custom-lab-skills'));

    // 9f. Google Tasks API (/api/tasks): auth gate, project-linked tasks & subtasks persistence
    assert.equal((await fetch(`${BASE}/api/tasks`)).status, 401);
    const initTasks = (await (await fetch(`${BASE}/api/tasks`, { headers: { Cookie: teamCookie } })).json()).tasks;
    assert.ok(Array.isArray(initTasks.lists) && initTasks.lists.length >= 2);
    assert.ok(initTasks.items.some((t) => t.projectId === 'decidenso'));

    const putTasks = await fetch(`${BASE}/api/tasks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({
        lists: initTasks.lists,
        items: [
          ...initTasks.items,
          {
            id: 'task-test-edge-check',
            listId: 'oska-sprint',
            title: 'Verify Edge Prometheus dashboard',
            projectId: 'edge',
            starred: true,
            dueDate: '2027-01-10',
            subtasks: [{ id: 's1', title: 'Check alerts', completed: false }],
          },
        ],
      }),
    });
    assert.equal(putTasks.status, 200);
    const diskTasks = JSON.parse(fs.readFileSync(tasksPath, 'utf8'));
    assert.equal(diskTasks.updatedBy, 'harsh');
    assert.ok(diskTasks.items.some((t) => t.id === 'task-test-edge-check' && t.projectId === 'edge' && t.subtasks.length === 1));

    // 9g. Notion-Style Wiki Pages API (/api/pages): visibility filter, CRUD, Markdown file write & secret redaction
    const pubPages = (await (await fetch(`${BASE}/api/pages`)).json()).pages;
    assert.ok(pubPages.every((pg) => pg.visibility === 'public'));
    assert.equal((await fetch(`${BASE}/api/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' }, body: JSON.stringify({ title: 'NoAuth' }) })).status, 401);

    const createPgRes = await fetch(`${BASE}/api/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({
        title: 'Decidenso Notes Test',
        group: 'Research Notes',
        topics: ['decision-theory', 'architecture'],
        projectId: 'decidenso',
        linkedProjectIds: ['decidenso', 'edge'],
        linkedResourceIds: ['paper-attention-2017'],
        locked: false,
        markdown: '# Test\nToken leak ghp_1234567890abcdef1234567890 must redact.',
      }),
    });
    assert.equal(createPgRes.status, 201);
    const createdPg = await createPgRes.json();
    assert.equal(createdPg.page.projectId, 'decidenso');
    assert.equal(createdPg.page.group, 'Research Notes');
    assert.ok(createdPg.page.topics.includes('decision-theory'));
    assert.ok(createdPg.page.linkedProjectIds.includes('edge'));
    assert.ok(createdPg.page.linkedResourceIds.includes('paper-attention-2017'));
    assert.ok(createdPg.markdown.includes('[REDACTED]'));
    assert.equal(createdPg.markdown.includes('ghp_1234567890abcdef1234567890'), false);
    assert.ok(fs.existsSync(path.join(pagesDir, `${createdPg.page.id}.md`)));

    const updPgRes = await fetch(`${BASE}/api/pages/${createdPg.page.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: teamCookie },
      body: JSON.stringify({ title: 'Decidenso Notes Updated', locked: true, markdown: '# Updated\n- [x] Done' }),
    });
    assert.equal(updPgRes.status, 200);
    const updatedPgJson = await updPgRes.json();
    assert.equal(updatedPgJson.page.title, 'Decidenso Notes Updated');
    assert.equal(updatedPgJson.page.locked, true);

    const delPgRes = await fetch(`${BASE}/api/pages/${createdPg.page.id}`, {
      method: 'DELETE',
      headers: { 'X-OSKA-CSRF': '1', Cookie: teamCookie },
    });
    assert.equal(delPgRes.status, 200);
    assert.equal(fs.existsSync(path.join(pagesDir, `${createdPg.page.id}.md`)), false);

    // 10. Superadmin-only Team & PAT Overview (`/api/admin/team-overview`)
    assert.equal((await fetch(`${BASE}/api/admin/team-overview`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/admin/team-overview`, { headers: { Cookie: teamCookie } })).status, 403);
    const overviewRes = await fetch(`${BASE}/api/admin/team-overview`, { headers: { Cookie: adminCookie } });
    assert.equal(overviewRes.status, 200);
    const overviewJson = await overviewRes.json();
    assert.equal(overviewJson.members.length, 5);
    const ovInkesk = overviewJson.members.find((m) => m.id === 'inkesk');
    const ovHarsh = overviewJson.members.find((m) => m.id === 'harsh');
    assert.equal(ovInkesk?.githubHandle, 'Inkesk-Dozing');
    assert.equal(ovHarsh?.githubHandle, 'Inkesk-Dozing');
    assert.equal(ovHarsh?.aliasOf, 'inkesk');
    assert.equal(JSON.stringify(overviewJson).includes('NewStrongSuperPassword'), false);
    assert.equal(JSON.stringify(overviewJson).includes('TestTeamMember'), false);

    // 11. Superadmin disables `harsh` -> active session immediately invalidated (401)
    assert.equal((await fetch(`${BASE}/api/admin/users/harsh/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1', Cookie: adminCookie },
      body: JSON.stringify({ disabled: true }),
    })).status, 200);
    assert.equal((await fetch(`${BASE}/api/workspace`, { headers: { Cookie: teamCookie } })).status, 401);

    // 12. Audit log contains entries and zero leaked passwords
    const auditRes = await (await fetch(`${BASE}/api/admin/audit`, { headers: { Cookie: adminCookie } })).json();
    assert.ok(auditRes.entries.length >= 4);
    assert.equal(JSON.stringify(auditRes).includes('NewStrongSuperPassword'), false);
    assert.equal(JSON.stringify(auditRes).includes('TestTeamMember'), false);
  } finally {
    proc.kill('SIGTERM');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
