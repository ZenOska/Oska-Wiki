import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createProjectEditsHandlers } from '../api/_handlers/projects/edits.mjs';
import apiHandler from '../api/index.mjs';

function makeMockRes() {
  const headers = new Map();
  let body = '';
  return {
    statusCode: 200,
    writableEnded: false,
    headersSent: false,
    setHeader(k, v) {
      headers.set(String(k).toLowerCase(), v);
    },
    getHeader(k) {
      return headers.get(String(k).toLowerCase());
    },
    end(chunk = '') {
      body += chunk;
      this.writableEnded = true;
      this.headersSent = true;
    },
    json() {
      return body ? JSON.parse(body) : null;
    },
    text() {
      return body;
    },
  };
}

function makeMockReq(method, url, body = undefined, headers = {}) {
  const raw = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const stream = Readable.from(raw ? [Buffer.from(raw, 'utf8')] : []);
  stream.method = method;
  stream.url = url;
  stream.headers = { host: 'localhost', ...headers };
  return stream;
}

function createSandboxDeps(initialEdits = {}) {
  let dbReady = true;
  let session = { user: { id: 'inkesk', must_reset_pw: false } };
  const store = { edits: structuredClone(initialEdits), updatedAt: null };
  const audits = [];

  const handlers = createProjectEditsHandlers({
    isDbConfigured: () => dbReady,
    resolveDbSession: async () => session,
    getWikiDoc: async () => structuredClone(store),
    patchProjectEditDoc: async (projectId, patchObj) => {
      // Simulate async DB latency to verify concurrent merge safety
      await new Promise((r) => setTimeout(r, 10));
      const existing = store.edits[projectId] && typeof store.edits[projectId] === 'object'
        ? store.edits[projectId]
        : {};
      const merged = { ...existing, ...patchObj };
      store.edits[projectId] = merged;
      store.updatedAt = new Date().toISOString();
      return structuredClone(merged);
    },
    appendDbAudit: async (actor, action, details) => {
      audits.push({ actor, action, details });
    },
  });

  return {
    handlers,
    store,
    audits,
    setDbReady: (v) => { dbReady = v; },
    setSession: (v) => { session = v; },
  };
}

test('Save to Server sandbox: auth, RBAC, DB-missing, method, and payload validation edge cases', async () => {
  const sb = createSandboxDeps();

  // 1. Wrong HTTP methods
  let res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('POST', '/api/projects/vibhu-oska', {}), res, 'vibhu-oska');
  assert.equal(res.statusCode, 405);

  res = makeMockRes();
  await sb.handlers.handleProjectEditsGet(makeMockReq('DELETE', '/api/projects/edits'), res);
  assert.equal(res.statusCode, 405);

  // 2. DB not configured
  sb.setDbReady(false);
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', { summary: 'x' }), res, 'vibhu-oska');
  assert.equal(res.statusCode, 503);

  res = makeMockRes();
  await sb.handlers.handleProjectEditsGet(makeMockReq('GET', '/api/projects/edits'), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { edits: {} });
  sb.setDbReady(true);

  // 3. Unauthenticated
  sb.setSession(null);
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', { summary: 'x' }), res, 'vibhu-oska');
  assert.equal(res.statusCode, 401);

  res = makeMockRes();
  await sb.handlers.handleProjectEditsGet(makeMockReq('GET', '/api/projects/edits'), res);
  assert.equal(res.statusCode, 401);

  // 4. Must reset temporary password
  sb.setSession({ user: { id: 'harsh', must_reset_pw: true } });
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', { summary: 'x' }), res, 'vibhu-oska');
  assert.equal(res.statusCode, 403);

  res = makeMockRes();
  await sb.handlers.handleProjectEditsGet(makeMockReq('GET', '/api/projects/edits'), res);
  assert.equal(res.statusCode, 403);

  // Restore valid session
  sb.setSession({ user: { id: 'inkesk', must_reset_pw: false } });

  // 5. Invalid project IDs
  for (const badId of ['', '   ', '///---///']) {
    res = makeMockRes();
    await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/x', { summary: 'ok' }), res, badId);
    assert.equal(res.statusCode, 400);
  }

  // 6. Malformed JSON
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', '{broken'), res, 'vibhu-oska');
  assert.equal(res.statusCode, 400);

  // 7. Non-object JSON payloads
  for (const badBody of ['[]', '"hello"', '123', 'null']) {
    res = makeMockRes();
    await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', badBody), res, 'vibhu-oska');
    assert.equal(res.statusCode, 400);
  }

  // 8. Empty / unknown fields patch
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', { foo: 'bar' }), res, 'vibhu-oska');
  assert.equal(res.statusCode, 400);

  // 9. Invalid status returns 400
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/vibhu-oska', { status: 'not-a-status' }), res, 'vibhu-oska');
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /Invalid status/i);
});

test('Save to Server sandbox: persistence, partial merge, clearing, clamping, unicode, custom project, and concurrent edits', async () => {
  const sb = createSandboxDeps();

  // 1. Full valid save with uppercase status normalization
  let res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(
    makeMockReq('PUT', '/api/projects/vibhu-oska', {
      summary: '  Core AI engine — नमस्ते 🚀  ',
      owner: ' @Inkesk-Dozing ',
      priority: 'High',
      stage: 'Beta',
      status: ' ACTIVE ',
    }),
    res,
    'vibhu-oska',
  );
  assert.equal(res.statusCode, 200);
  const d1 = res.json();
  assert.equal(d1.ok, true);
  assert.equal(d1.storage, 'neon-postgres');
  assert.equal(d1.record.summary, 'Core AI engine — नमस्ते 🚀');
  assert.equal(d1.record.owner, '@Inkesk-Dozing');
  assert.equal(d1.record.ownerRole, '@Inkesk-Dozing');
  assert.equal(d1.record.status, 'active');
  assert.equal(d1.record.lastUpdatedBy, 'inkesk');
  assert.ok(d1.record.lastUpdatedAt);
  assert.equal(sb.audits.length, 1);

  // 2. Partial update preserves untouched fields
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(
    makeMockReq('PUT', '/api/projects/vibhu-oska', { status: 'paused' }),
    res,
    'vibhu-oska',
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().record.summary, 'Core AI engine — नमस्ते 🚀');
  assert.equal(res.json().record.owner, '@Inkesk-Dozing');
  assert.equal(res.json().record.status, 'paused');

  // 3. Empty string clears a field without dropping others
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(
    makeMockReq('PUT', '/api/projects/vibhu-oska', { owner: '' }),
    res,
    'vibhu-oska',
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().record.owner, '');
  assert.equal(res.json().record.ownerRole, '');
  assert.equal(res.json().record.summary, 'Core AI engine — नमस्ते 🚀');

  // 4. ownerRole alias compatibility & long summary clamping (600 chars)
  const longSummary = 'A'.repeat(900);
  res = makeMockRes();
  await sb.handlers.handleProjectUpdatePut(
    makeMockReq('PUT', '/api/projects/custom-proj-ab12', { summary: longSummary, ownerRole: 'Kushagra' }),
    res,
    'custom-proj-ab12',
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().record.summary.length, 600);
  assert.equal(res.json().record.owner, 'Kushagra');
  assert.equal(res.json().record.ownerRole, 'Kushagra');

  // 5. Concurrent saves across 2 users preserve both edits
  const rA = makeMockRes();
  const rB = makeMockRes();
  await Promise.all([
    sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/proj-a', { summary: 'Alpha' }), rA, 'proj-a'),
    sb.handlers.handleProjectUpdatePut(makeMockReq('PUT', '/api/projects/proj-b', { summary: 'Beta' }), rB, 'proj-b'),
  ]);
  assert.equal(rA.statusCode, 200);
  assert.equal(rB.statusCode, 200);

  // 6. GET returns all saved edits intact
  const getRes = makeMockRes();
  await sb.handlers.handleProjectEditsGet(makeMockReq('GET', '/api/projects/edits'), getRes);
  assert.equal(getRes.statusCode, 200);
  const allEdits = getRes.json().edits;
  assert.equal(allEdits['proj-a'].summary, 'Alpha');
  assert.equal(allEdits['proj-b'].summary, 'Beta');
  assert.equal(allEdits['custom-proj-ab12'].owner, 'Kushagra');
  assert.equal(allEdits['vibhu-oska'].status, 'paused');
});

test('api/index.mjs router: URL decoding, malformed encoding, trailing slash, ?__path rewrite, and 404', async () => {
  // 1. Malformed percent-encoding returns 400 JSON instead of crashing
  let res = makeMockRes();
  await apiHandler(makeMockReq('PUT', '/api/projects/%E0%A4%A', { summary: 'x' }), res);
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /encoding/i);

  // 2. Trailing slash & ?__path rewrite work cleanly (returns 503 if DATABASE_URL unset, never 404)
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    res = makeMockRes();
    await apiHandler(makeMockReq('PUT', '/api/projects/vibhu-oska/', { summary: 'x' }), res);
    assert.equal(res.statusCode, 503);

    res = makeMockRes();
    await apiHandler(makeMockReq('PUT', '/api/index?__path=projects/my%20project', { summary: 'x' }), res);
    assert.equal(res.statusCode, 503);

    res = makeMockRes();
    await apiHandler(makeMockReq('GET', '/api/does-not-exist'), res);
    assert.equal(res.statusCode, 404);
  } finally {
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }
});
