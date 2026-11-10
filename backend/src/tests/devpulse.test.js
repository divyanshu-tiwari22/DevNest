process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { loadConfig } = require('../config/config');
const { connectDatabase, closeDatabase } = require('../db/database');
const { initCache, CacheStore } = require('../cache/redisCache');
const { hashPassword, verifyPassword, createAccessToken, decodeAccessToken } = require('../auth/security');
const {
  classifyIssueData,
  processJobById,
} = require('../worker/backgroundWorker');
const {
  computeHMACSignature,
  verifyHMACSignature,
} = require('../controllers/webhooksController');
const { createApp } = require('../app');

describe('DevPulse Unit & Security Helpers', () => {
  it('verifies GitHub webhook HMAC-SHA256 signatures accurately', () => {
    const secret = 'devpulse-webhook-secret-2026';
    const payload = Buffer.from('{"action":"opened","repo_id":1,"title":"Test PR"}', 'utf8');

    const sig = computeHMACSignature(payload, secret);
    assert.equal(verifyHMACSignature(payload, sig, secret), true);
    assert.equal(verifyHMACSignature(payload, 'sha256=deadbeef', secret), false);
  });

  it('classifies issues deterministically by category and priority', () => {
    const secIssue = {
      title: 'Webhook HMAC signature validation bypass',
      body: 'Verify raw bytes before auth check',
      labels: 'security,bug',
    };
    classifyIssueData(secIssue);
    assert.equal(secIssue.ai_category, 'security');
    assert.equal(secIssue.ai_priority, 'P0');

    const perfIssue = {
      title: 'Slow sequential scan on pull_requests index',
      body: 'Latency spike on dashboard query',
      labels: 'performance',
    };
    classifyIssueData(perfIssue);
    assert.equal(perfIssue.ai_category, 'performance');
    assert.equal(perfIssue.ai_priority, 'P1');
  });

  it('hashes passwords and signs/decodes JWT tokens with string sub claim', async () => {
    const cfg = loadConfig();
    const hash = await hashPassword('secret123');
    assert.equal(await verifyPassword('secret123', hash), true);
    assert.equal(await verifyPassword('wrongpass', hash), false);

    const token = createAccessToken(42, cfg);
    const decodedId = decodeAccessToken(token, cfg);
    assert.equal(decodedId, 42);
  });

  it('supports cache-aside and fixed-window rate limiting in fallback mode', async () => {
    const store = new CacheStore('localhost:63999');
    await store.set('dashboard:user:1:v1', '{"ok":true}', 60);

    const { value, hit } = await store.get('dashboard:user:1:v1');
    assert.equal(hit, true);
    assert.equal(value, '{"ok":true}');

    await store.invalidatePrefix('dashboard:');
    const afterInvalidate = await store.get('dashboard:user:1:v1');
    assert.equal(afterInvalidate.hit, false);

    const r1 = await store.allowRateLimit('test-client', 2, 60);
    const r2 = await store.allowRateLimit('test-client', 2, 60);
    const r3 = await store.allowRateLimit('test-client', 2, 60);

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);

    await store.close();
  });
});

describe('DevPulse API Integration Suite', () => {
  let app;
  let cfg;
  let cacheStore;
  let token;
  let orgId;
  let repoId;
  let createdIssueId;

  before(async () => {
    cfg = {
      ...loadConfig(),
      databaseUrl: 'sqlite::memory:',
      redisUrl: 'localhost:63999',
    };
    await connectDatabase(cfg.databaseUrl);
    cacheStore = initCache(cfg.redisUrl);
    app = createApp(cfg, { rateLimitMax: 500, rateLimitWindowSec: 60 });
  });

  after(async () => {
    await cacheStore.close();
    await closeDatabase();
  });

  it('responds to /health and /ready probes', async () => {
    const health = await request(app).get('/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.service, 'devpulse-api');

    const ready = await request(app).get('/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.status, 'ready');
    assert.equal(ready.body.database, 'connected');
  });

  it('registers, logs in, and provisions user workspace cleanly', async () => {
    const regRes = await request(app).post('/auth/register').send({
      email: 'alice@devpulse.dev',
      username: 'alice-dev',
      name: 'Alice Dev',
      password: 'password123',
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.username, 'alice-dev');
    assert.equal(regRes.body.password_hash, undefined);

    const loginRes = await request(app).post('/auth/login').send({
      username: 'alice-dev',
      password: 'password123',
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.access_token);
    token = loginRes.body.access_token;

    const meRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.username, 'alice-dev');
  });

  it('supports demo login endpoint', async () => {
    const demoRes = await request(app).post('/auth/demo');
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.body.user.username, 'alex-dev');
    assert.ok(demoRes.body.access_token);
  });

  it('serves dashboard with cache MISS then HIT and invalidation', async () => {
    const missRes = await request(app)
      .get('/dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(missRes.status, 200);
    assert.equal(missRes.headers['x-cache'], 'MISS');
    assert.equal(missRes.body.cache_hit, false);
    assert.equal(missRes.body.repositories.length, 3);
    assert.ok(missRes.body.kpis.connected_repos >= 3);

    const hitRes = await request(app)
      .get('/dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(hitRes.status, 200);
    assert.equal(hitRes.headers['x-cache'], 'HIT');
    assert.equal(hitRes.body.cache_hit, true);

    const invRes = await request(app)
      .post('/dashboard/invalidate-cache')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(invRes.status, 200);
    assert.equal(invRes.body.status, 'invalidated');
  });

  it('handles organizations, projects, and tasks CRUD', async () => {
    const orgsRes = await request(app)
      .get('/organizations')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(orgsRes.status, 200);
    assert.ok(orgsRes.body.length >= 1);
    orgId = orgsRes.body[0].id;

    const taskCreate = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        org_id: orgId,
        title: 'Verify Node.js backend migration',
        description: 'Run full test suite',
        priority: 'high',
        due_at: '',
      });
    assert.equal(taskCreate.status, 201);
    const taskId = taskCreate.body.id;

    const taskPatch = await request(app)
      .patch(`/tasks/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'done' });
    assert.equal(taskPatch.status, 200);
    assert.equal(taskPatch.body.status, 'done');

    const taskDel = await request(app)
      .delete(`/tasks/${taskId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(taskDel.status, 204);
  });

  it('manages repositories, issues, PRs, and analytics', async () => {
    const reposRes = await request(app)
      .get('/repositories')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(reposRes.status, 200);
    assert.equal(reposRes.body.length, 3);
    repoId = reposRes.body[0].id;

    const createIss = await request(app)
      .post(`/repositories/${repoId}/issues`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Latency spike in API query',
        body: 'Needs composite index',
        labels: 'performance',
      });
    assert.equal(createIss.status, 201);
    assert.equal(createIss.body.ai_category, 'performance');
    createdIssueId = createIss.body.id;

    const aiRes = await request(app)
      .post(`/ai/classify-issue/${createdIssueId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(aiRes.status, 200);

    const prsRes = await request(app)
      .get(`/repositories/${repoId}/pull-requests`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(prsRes.status, 200);
    assert.ok(prsRes.body.items.length >= 1);

    const anaRes = await request(app)
      .get(`/analytics/repositories/${repoId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(anaRes.status, 200);
    assert.equal(anaRes.body.daily_series.length, 14);
    assert.ok(anaRes.body.health_metrics.pr_cycle_time_hours > 0);
  });

  it('verifies raw webhook HMAC & idempotency plus notifications & jobs retry', async () => {
    const payload = JSON.stringify({ repo_id: repoId, action: 'opened', title: 'Webhook test issue' });
    const sig = computeHMACSignature(Buffer.from(payload, 'utf8'), cfg.githubWebhookSecret);

    const badSig = await request(app)
      .post('/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=bad0000')
      .set('X-GitHub-Event', 'issues')
      .set('X-GitHub-Delivery', 'deliv-node-test-1')
      .send(payload);
    assert.equal(badSig.status, 401);

    const firstWh = await request(app)
      .post('/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', sig)
      .set('X-GitHub-Event', 'issues')
      .set('X-GitHub-Delivery', 'deliv-node-test-1')
      .send(payload);
    assert.equal(firstWh.status, 202);
    assert.equal(firstWh.body.idempotent, false);

    const dupWh = await request(app)
      .post('/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', sig)
      .set('X-GitHub-Event', 'issues')
      .set('X-GitHub-Delivery', 'deliv-node-test-1')
      .send(payload);
    assert.equal(dupWh.status, 200);
    assert.equal(dupWh.body.status, 'duplicate_ignored');
    assert.equal(dupWh.body.idempotent, true);

    const trigRes = await request(app)
      .post('/jobs/trigger')
      .set('Authorization', `Bearer ${token}`)
      .send({ job_type: 'metrics.refresh_repo', repo_id: repoId, simulate_fail: true });
    assert.equal(trigRes.status, 202);
    await processJobById(trigRes.body.id);

    const retryRes = await request(app)
      .post(`/jobs/${trigRes.body.id}/retry`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.body.status, 'queued');
    await processJobById(trigRes.body.id);

    const notifsRes = await request(app)
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(notifsRes.status, 200);
    assert.ok(notifsRes.body.items.length >= 1);

    const readOne = await request(app)
      .post(`/notifications/${notifsRes.body.items[0].id}/read`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(readOne.status, 200);
    assert.ok(readOne.body.read_at);

    const readAll = await request(app)
      .post('/notifications/mark-all-read')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(readAll.status, 200);
  });

  it('supports inbox filtering, actions, and users CRUD', async () => {
    const inboxRes = await request(app)
      .get('/inbox')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(inboxRes.status, 200);
    assert.ok(inboxRes.body.items.length >= 1);

    const patchInbox = await request(app)
      .patch(`/inbox/${inboxRes.body.items[0].id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'snooze', snooze_hours: 4 });
    assert.equal(patchInbox.status, 200);
    assert.equal(patchInbox.body.status, 'snoozed');

    const usersList = await request(app).get('/users?page=1&limit=10&sort_by=id&order=asc');
    assert.equal(usersList.status, 200);
    assert.ok(usersList.body.total >= 2);
  });

  it('exercises full remaining endpoints: /me, form login, orgs, members, projects, repos sync, simulate webhook, exponential backoff DLQ, user CRUD, and rate limiting', async () => {
    // 1. GET /me
    const meAlias = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(meAlias.status, 200);
    assert.equal(meAlias.body.username, 'alice-dev');

    // 2. Form-urlencoded login & unauthorized checks
    const formLogin = await request(app)
      .post('/auth/login')
      .type('form')
      .send({ username: 'alice@devpulse.dev', password: 'password123' });
    assert.equal(formLogin.status, 200);
    assert.ok(formLogin.body.access_token);

    const noAuth = await request(app).get('/dashboard');
    assert.equal(noAuth.status, 401);

    // 3. Create second user & add as org member + create org & project
    const bobRes = await request(app).post('/users').send({
      email: 'bob@devpulse.dev',
      username: 'bob-dev',
      name: 'Bob Builder',
      password: 'password123',
    });
    assert.equal(bobRes.status, 201);
    const bobId = bobRes.body.id;

    const addMem = await request(app)
      .post(`/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ username: 'bob-dev', role: 'admin' });
    assert.equal(addMem.status, 201);
    assert.equal(addMem.body.role, 'admin');

    const memList = await request(app)
      .get(`/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(memList.status, 200);
    assert.ok(memList.body.some((m) => m.username === 'bob-dev'));

    const newOrg = await request(app)
      .post('/organizations')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Platform Ops', description: 'Internal infra org' });
    assert.equal(newOrg.status, 201);
    assert.equal(newOrg.body.role, 'owner');

    const newProj = await request(app)
      .post('/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ org_id: orgId, name: 'Activity Engine', description: 'Core analytics' });
    assert.equal(newProj.status, 201);

    const projs = await request(app)
      .get(`/projects?org_id=${orgId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(projs.status, 200);
    assert.ok(projs.body.length >= 1);

    // 4. Connect new repo, get single repo, trigger sync, list issues, close issue
    const connRepo = await request(app)
      .post('/repositories')
      .set('Authorization', `Bearer ${token}`)
      .send({ org_id: orgId, full_name: 'alice-dev/pulse-cli', language: 'TypeScript', importance: 22 });
    assert.equal(connRepo.status, 201);
    const newRepoId = connRepo.body.repository.id;

    const singleRepo = await request(app)
      .get(`/repositories/${newRepoId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(singleRepo.status, 200);
    assert.equal(singleRepo.body.name, 'pulse-cli');

    const syncRepo = await request(app)
      .post(`/repositories/${newRepoId}/sync`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(syncRepo.status, 202);
    await processJobById(syncRepo.body.job.id);

    const listIss = await request(app)
      .get(`/repositories/${newRepoId}/issues?state=open`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(listIss.status, 200);
    assert.ok(listIss.body.items.length >= 1);

    const patchIss = await request(app)
      .patch(`/repositories/${newRepoId}/issues/${listIss.body.items[0].id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ state: 'closed' });
    assert.equal(patchIss.status, 200);
    assert.equal(patchIss.body.state, 'closed');

    // 5. Simulate webhook (fresh + duplicate) & list events
    const simFresh = await request(app)
      .post('/webhooks/github/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo_id: newRepoId, event_type: 'workflow_run', duplicate: false });
    assert.equal(simFresh.status, 202);
    assert.equal(simFresh.body.signature_verified, true);

    const simDup = await request(app)
      .post('/webhooks/github/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ repo_id: newRepoId, event_type: 'workflow_run', duplicate: true });
    assert.equal(simDup.status, 200);
    assert.equal(simDup.body.idempotent, true);

    const eventsRes = await request(app)
      .get('/webhooks/events')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(eventsRes.status, 200);
    assert.ok(eventsRes.body.length >= 1);

    // 6. Inbox recompute + invalid action + resolve
    const recomputeRes = await request(app)
      .post('/inbox/recompute')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(recomputeRes.status, 200);
    assert.equal(recomputeRes.body.status, 'recomputed');

    const badInbox = await request(app)
      .patch(`/inbox/${recomputeRes.body.items[0].id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'invalid_action' });
    assert.equal(badInbox.status, 400);

    // 7. Job retry/dead_letter after 3 failures & list jobs
    const failJob = await request(app)
      .post('/jobs/trigger')
      .set('Authorization', `Bearer ${token}`)
      .send({ job_type: 'github.reconcile', simulate_fail: true });
    assert.equal(failJob.status, 202);
    await processJobById(failJob.body.id);
    await processJobById(failJob.body.id);
    await processJobById(failJob.body.id);

    const jobsList = await request(app)
      .get('/jobs')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(jobsList.status, 200);
    assert.ok(jobsList.body.stats.dead_letter >= 1);

    // 8. PATCH /notifications/:id/read and POST /notifications/read-all
    const notifsBefore = await request(app)
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`);
    if (notifsBefore.body.items.length > 0) {
      const patchNotif = await request(app)
        .patch(`/notifications/${notifsBefore.body.items[0].id}/read`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(patchNotif.status, 200);
    }
    const readAllAlias = await request(app)
      .post('/notifications/read-all')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(readAllAlias.status, 200);

    // 9. Single user GET, PATCH, DELETE
    const getBob = await request(app).get(`/users/${bobId}`);
    assert.equal(getBob.status, 200);
    const patchBob = await request(app).patch(`/users/${bobId}`).send({ name: 'Bob Updated' });
    assert.equal(patchBob.status, 200);
    assert.equal(patchBob.body.name, 'Bob Updated');
    const delBob = await request(app).delete(`/users/${bobId}`);
    assert.equal(delBob.status, 204);

    // 10. Rate limit enforcement (429) on dedicated tightly limited app instance
    const strictApp = createApp(cfg, { rateLimitMax: 2, rateLimitWindowSec: 60 });
    const rl1 = await request(strictApp).get('/health').set('X-Forwarded-For', '203.0.113.55');
    const rl2 = await request(strictApp).get('/health').set('X-Forwarded-For', '203.0.113.55');
    const rl3 = await request(strictApp).get('/health').set('X-Forwarded-For', '203.0.113.55');
    assert.equal(rl1.status, 200);
    assert.equal(rl2.status, 200);
    assert.equal(rl3.status, 429);
  });
});
