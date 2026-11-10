const { Sequelize } = require('sequelize');
const { initModels, models } = require('../models');

let sequelizeInstance = null;
const workspaceLocks = new Map();

/**
 * Initializes the database connection (PostgreSQL by default, SQLite supported for isolated tests),
 * syncs all 14 DevPulse tables, and ensures required unique indexes exist.
 */
async function connectDatabase(databaseUrl) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set');
  }

  if (databaseUrl.startsWith('sqlite:')) {
    const storage = databaseUrl.replace(/^sqlite:/, '') || ':memory:';
    sequelizeInstance = new Sequelize({
      dialect: 'sqlite',
      storage,
      logging: false,
    });
  } else {
    sequelizeInstance = new Sequelize(databaseUrl, {
      dialect: 'postgres',
      logging: false,
      pool: {
        max: 15,
        min: 2,
        acquire: 10000,
        idle: 10000,
      },
    });
  }

  await sequelizeInstance.authenticate();
  if (process.env.NODE_ENV !== 'test') {
    console.log('Database connection established');
  }

  initModels(sequelizeInstance);

  // Drop legacy SQLAlchemy unique constraints on users when connected to PostgreSQL
  if (sequelizeInstance.getDialect() === 'postgres') {
    const legacyStatements = [
      `DO $$
       DECLARE r RECORD;
       BEGIN
         IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'users') THEN
           FOR r IN (
             SELECT con.conname
             FROM pg_catalog.pg_constraint con
             INNER JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
             WHERE rel.relname = 'users' AND con.contype = 'u'
           ) LOOP
             EXECUTE 'ALTER TABLE "users" DROP CONSTRAINT IF EXISTS ' || quote_ident(r.conname);
           END LOOP;
         END IF;
       END $$;`,
      `ALTER TABLE IF EXISTS "users" DROP CONSTRAINT IF EXISTS "users_username_key";`,
      `ALTER TABLE IF EXISTS "users" DROP CONSTRAINT IF EXISTS "users_email_key";`,
    ];
    for (const stmt of legacyStatements) {
      try {
        await sequelizeInstance.query(stmt);
      } catch {
        // Ignore if table or constraint does not exist yet
      }
    }
  }

  await sequelizeInstance.sync();

  if (sequelizeInstance.getDialect() === 'postgres') {
    const uniqueIndexes = [
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique ON users (username)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_slug_unique ON organizations (slug)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_org_user_unique ON organization_members (org_id, user_id)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_repositories_github_id_unique ON repositories (github_id)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_github_events_delivery_id_unique ON github_events (delivery_id)`,
    ];
    for (const stmt of uniqueIndexes) {
      try {
        await sequelizeInstance.query(stmt);
      } catch {
        // Index already created via sync
      }
    }
  }

  if (process.env.NODE_ENV !== 'test') {
    console.log('Database migration complete (14 tables synced)');
  }

  return sequelizeInstance;
}

function getSequelize() {
  return sequelizeInstance;
}

async function pingDatabase() {
  if (!sequelizeInstance) {
    throw new Error('database not initialized');
  }
  await sequelizeInstance.authenticate();
}

async function closeDatabase() {
  if (sequelizeInstance) {
    await sequelizeInstance.close();
    sequelizeInstance = null;
  }
}

function formatTitleCase(str) {
  if (!str) return 'Developer';
  return str
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatDateYYYYMMDD(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Ensures the given user belongs to at least one Organization/Workspace,
 * and seeds initial repositories, issues, PRs, daily metrics, tasks, jobs, and notifications.
 * Uses an in-flight per-user lock so parallel API calls cannot duplicate seeding.
 */
async function ensureUserWorkspace(user) {
  if (!user || !user.id) return null;

  if (workspaceLocks.has(user.id)) {
    return workspaceLocks.get(user.id);
  }

  const workPromise = (async () => {
    const existingMembership = await models.OrganizationMember.findOne({
      where: { user_id: user.id },
      order: [['id', 'ASC']],
    });

    if (existingMembership) {
      const existingOrg = await models.Organization.findByPk(existingMembership.org_id);
      if (existingOrg) {
        return existingOrg;
      }
    }

    const baseSlug =
      String(user.username || 'dev')
        .toLowerCase()
        .replace(/\s+/g, '-') + '-workspace';
    const org = await models.Organization.create({
      name: `${formatTitleCase(user.username)} Engineering`,
      slug: `${baseSlug}-${user.id}`,
      description:
        'Primary engineering workspace for GitHub activity compilation, CI telemetry, and developer progress analytics',
    });

    await models.OrganizationMember.create({
      org_id: org.id,
      user_id: user.id,
      role: 'owner',
    });

    const coreProj = await models.Project.create({
      org_id: org.id,
      name: 'Core Platform & API',
      description: 'Backend services, webhook ingestion pipeline, and Redis worker fleet',
      status: 'active',
    });

    const uiProj = await models.Project.create({
      org_id: org.id,
      name: 'Developer Experience UI',
      description: 'React + TypeScript dashboard, analytics charts, and activity feed',
      status: 'active',
    });

    const nowMs = Date.now();
    const syncTime = new Date(nowMs - 12 * 60 * 1000);

    const repo1 = await models.Repository.create({
      github_id: 101000 + user.id * 10 + 1,
      org_id: org.id,
      project_id: coreProj.id,
      full_name: `${user.username}/devpulse-api`,
      name: 'devpulse-api',
      owner: user.username,
      description: 'Event-driven developer workflow & issue intelligence API service',
      default_branch: 'main',
      html_url: `https://github.com/${user.username}/devpulse-api`,
      language: 'JavaScript',
      stars: 142,
      open_issues_count: 4,
      open_prs_count: 3,
      ci_reliability: 94.5,
      importance: 20,
      last_synced_at: syncTime,
    });

    const repo2 = await models.Repository.create({
      github_id: 101000 + user.id * 10 + 2,
      org_id: org.id,
      project_id: uiProj.id,
      full_name: `${user.username}/devpulse-web`,
      name: 'devpulse-web',
      owner: user.username,
      description: 'React + TypeScript frontend for GitHub activity tracking and progress analytics',
      default_branch: 'main',
      html_url: `https://github.com/${user.username}/devpulse-web`,
      language: 'TypeScript',
      stars: 89,
      open_issues_count: 2,
      open_prs_count: 2,
      ci_reliability: 98.0,
      importance: 15,
      last_synced_at: syncTime,
    });

    const repo3 = await models.Repository.create({
      github_id: 101000 + user.id * 10 + 3,
      org_id: org.id,
      project_id: coreProj.id,
      full_name: `${user.username}/worker-runtime`,
      name: 'worker-runtime',
      owner: user.username,
      description: 'Asynchronous job processor with exponential backoff and dead-letter queue',
      default_branch: 'main',
      html_url: `https://github.com/${user.username}/worker-runtime`,
      language: 'JavaScript',
      stars: 64,
      open_issues_count: 1,
      open_prs_count: 1,
      ci_reliability: 88.2,
      importance: 18,
      last_synced_at: syncTime,
    });

    const hourMs = 3600 * 1000;

    const seededIssues = await models.Issue.bulkCreate([
      {
        repo_id: repo1.id,
        github_id: 5001 + user.id * 100,
        number: 42,
        title: 'Webhook signature verification fails when payload contains escaped unicode',
        body: "Raw request body must be hashed before JSON parsing so HMAC-SHA256 matches GitHub's X-Hub-Signature-256 header.",
        state: 'open',
        labels: 'bug,security,webhooks',
        assignee_id: user.id,
        author_login: 'sarah-chen',
        ai_category: 'security',
        ai_priority: 'P0',
        ai_summary:
          'Critical webhook HMAC validation edge case on raw byte stream; recommended immediate fix in webhook middleware.',
        opened_at: new Date(nowMs - 96 * hourMs),
      },
      {
        repo_id: repo1.id,
        github_id: 5002 + user.id * 100,
        number: 45,
        title: 'Redis rate limiter counter should expose X-RateLimit-Reset header',
        body: 'Clients need deterministic backoff windows when hitting 429 responses on sync endpoints.',
        state: 'open',
        labels: 'enhancement,redis,api',
        assignee_id: user.id,
        author_login: 'alex-k',
        ai_category: 'feature',
        ai_priority: 'P1',
        ai_summary:
          'Adds standard rate-limit headers from fixed-window Redis counters to improve client retry behavior.',
        opened_at: new Date(nowMs - 52 * hourMs),
      },
      {
        repo_id: repo1.id,
        github_id: 5003 + user.id * 100,
        number: 48,
        title: 'Optimize PostgreSQL composite index on pull_requests(repo_id, state, created_at)',
        body: 'Sequential scan observed when filtering open PRs across workspaces with >10k historical PR records.',
        state: 'open',
        labels: 'performance,database',
        assignee_id: user.id,
        author_login: user.username,
        ai_category: 'performance',
        ai_priority: 'P1',
        ai_summary:
          'Database query optimization using composite index to eliminate sequential scan during dashboard aggregation.',
        opened_at: new Date(nowMs - 28 * hourMs),
      },
      {
        repo_id: repo2.id,
        github_id: 5004 + user.id * 100,
        number: 19,
        title: 'Add score breakdown tooltip in Developer Inbox row cards',
        body: 'Show urgency, age_weight, direct_assignment, blocking_factor, and repo_weight on hover.',
        state: 'open',
        labels: 'ui,ux,inbox',
        assignee_id: user.id,
        author_login: 'priya-m',
        ai_category: 'feature',
        ai_priority: 'P2',
        ai_summary:
          'Frontend transparency enhancement displaying deterministic priority factors for each inbox signal.',
        opened_at: new Date(nowMs - 18 * hourMs),
      },
      {
        repo_id: repo3.id,
        github_id: 5005 + user.id * 100,
        number: 12,
        title: 'Dead-letter queue jobs should support one-click manual retry',
        body: 'When GitHub API recovers from outage, operators need to replay failed sync jobs without losing payload context.',
        state: 'open',
        labels: 'worker,reliability',
        assignee_id: user.id,
        author_login: 'marcus-v',
        ai_category: 'reliability',
        ai_priority: 'P1',
        ai_summary:
          'Worker observability control allowing dead-letter jobs to reset attempt counters and re-enter queue.',
        opened_at: new Date(nowMs - 140 * hourMs),
      },
    ]);

    await models.PullRequest.bulkCreate([
      {
        repo_id: repo1.id,
        github_id: 7001 + user.id * 100,
        number: 112,
        title: 'feat(webhooks): enforce unique delivery_id idempotency & HMAC verification',
        body: 'Prevents duplicate state transitions when GitHub redelivers webhook events.',
        author_id: user.id,
        author_login: 'sarah-chen',
        requested_reviewer: user.username,
        state: 'open',
        draft: false,
        files_changed: 8,
        additions: 312,
        deletions: 44,
        ci_state: 'failure',
        ai_summary: 'Adds HMAC-SHA256 verification and delivery_id unique constraint check.',
        ai_risk_notes:
          'High priority: touches authentication & webhook ingestion pipeline; 1 integration test failing in CI.',
        opened_at: new Date(nowMs - 16 * hourMs),
      },
      {
        repo_id: repo1.id,
        github_id: 7002 + user.id * 100,
        number: 115,
        title: 'perf(cache): implement Redis cache-aside for /dashboard with 60s TTL',
        body: 'Reduces dashboard P95 latency from 48ms to 1.8ms with automatic invalidation on webhook events.',
        author_id: user.id,
        author_login: 'alex-k',
        requested_reviewer: user.username,
        state: 'open',
        draft: false,
        files_changed: 5,
        additions: 198,
        deletions: 21,
        ci_state: 'success',
        ai_summary: 'Introduces cache-aside pattern with versioned keys and event-driven invalidation.',
        ai_risk_notes:
          'Low risk: includes graceful fallback to PostgreSQL when Redis is unreachable.',
        opened_at: new Date(nowMs - 9 * hourMs),
        first_review_at: new Date(nowMs - 6 * hourMs),
      },
      {
        repo_id: repo2.id,
        github_id: 7003 + user.id * 100,
        number: 64,
        title: 'feat(analytics): add PR cycle time and review latency SVG trend charts',
        body: 'Visualizes 14-day engineering velocity and review responsiveness per repository.',
        author_id: user.id,
        author_login: 'priya-m',
        requested_reviewer: user.username,
        state: 'open',
        draft: false,
        files_changed: 6,
        additions: 275,
        deletions: 38,
        ci_state: 'success',
        ai_summary: 'Adds repository health charts and workload distribution breakdown.',
        ai_risk_notes: 'Low risk: pure UI component update.',
        opened_at: new Date(nowMs - 30 * hourMs),
      },
      {
        repo_id: repo1.id,
        github_id: 7004 + user.id * 100,
        number: 108,
        title: 'feat(rbac): enforce organization membership role checks on all repo queries',
        body: 'Ensures owner/admin/member permissions are verified server-side.',
        author_id: user.id,
        author_login: user.username,
        requested_reviewer: 'sarah-chen',
        state: 'merged',
        draft: false,
        files_changed: 9,
        additions: 240,
        deletions: 55,
        ci_state: 'success',
        ai_summary: 'Server-side RBAC enforcement across organization-scoped endpoints.',
        ai_risk_notes: 'Verified with integration tests.',
        opened_at: new Date(nowMs - 44 * hourMs),
        first_review_at: new Date(nowMs - 40 * hourMs),
        merged_at: new Date(nowMs - 32 * hourMs),
      },
      {
        repo_id: repo3.id,
        github_id: 7005 + user.id * 100,
        number: 29,
        title: 'feat(worker): add exponential backoff retry policy for transient 429/5xx errors',
        body: 'Implements 2^attempt backoff and transitions permanently failing jobs to dead_letter.',
        author_id: user.id,
        author_login: 'marcus-v',
        requested_reviewer: user.username,
        state: 'merged',
        draft: false,
        files_changed: 4,
        additions: 185,
        deletions: 19,
        ci_state: 'success',
        ai_summary: 'Resilient worker retry engine with full database observability.',
        ai_risk_notes: 'Low risk.',
        opened_at: new Date(nowMs - 24 * hourMs),
        first_review_at: new Date(nowMs - 20 * hourMs),
        merged_at: new Date(nowMs - 14 * hourMs),
      },
    ]);

    await models.Task.bulkCreate([
      {
        org_id: org.id,
        project_id: coreProj.id,
        assignee_id: user.id,
        title: 'Fix failing CI integration test on PR #112 (webhook signature)',
        description: 'Inspect raw body buffer before HMAC verification and re-run workflow.',
        status: 'in_progress',
        priority: 'urgent',
        due_at: new Date(nowMs + 6 * hourMs),
      },
      {
        org_id: org.id,
        project_id: coreProj.id,
        assignee_id: user.id,
        title: 'Review PR #115: Redis cache-aside implementation',
        description: 'Verify cache key versioning and TTL settings before merge.',
        status: 'todo',
        priority: 'high',
        due_at: new Date(nowMs + 28 * hourMs),
      },
      {
        org_id: org.id,
        project_id: uiProj.id,
        assignee_id: user.id,
        title: 'Configure production GitHub Webhook secret in workspace settings',
        description: 'Ensure X-Hub-Signature-256 secret is rotated and stored in environment.',
        status: 'todo',
        priority: 'medium',
        due_at: new Date(nowMs - 12 * hourMs),
      },
    ]);

    // Seed 14 days of DailyMetrics across connected repositories
    const dailyRows = [];
    for (let d = 13; d >= 0; d--) {
      const dayDate = new Date(nowMs - d * 24 * hourMs);
      const day = formatDateYYYYMMDD(dayDate);
      const cycleTime = 11.5 - (13 - d) * 0.3 + (d % 3) * 0.6;
      const reviewLat = 3.8 - (13 - d) * 0.12 + (d % 2) * 0.35;
      let ciRel = 91.0 + ((13 - d) % 7) * 1.1;
      if (ciRel > 99.5) ciRel = 99.0;
      const commits = 6 + ((d * 3) % 11);

      dailyRows.push(
        { repo_id: repo1.id, metric_date: day, metric_name: 'pr_cycle_time_hours', value: cycleTime },
        { repo_id: repo1.id, metric_date: day, metric_name: 'review_latency_hours', value: reviewLat },
        { repo_id: repo1.id, metric_date: day, metric_name: 'ci_reliability_pct', value: ciRel },
        { repo_id: repo1.id, metric_date: day, metric_name: 'commits_count', value: commits },
        { repo_id: repo2.id, metric_date: day, metric_name: 'pr_cycle_time_hours', value: cycleTime * 0.85 },
        { repo_id: repo2.id, metric_date: day, metric_name: 'review_latency_hours', value: reviewLat * 0.9 },
        { repo_id: repo2.id, metric_date: day, metric_name: 'ci_reliability_pct', value: 97.5 },
        { repo_id: repo2.id, metric_date: day, metric_name: 'commits_count', value: Math.max(3, commits - 2) },
        { repo_id: repo3.id, metric_date: day, metric_name: 'pr_cycle_time_hours', value: cycleTime * 0.95 },
        { repo_id: repo3.id, metric_date: day, metric_name: 'review_latency_hours', value: reviewLat * 1.05 },
        { repo_id: repo3.id, metric_date: day, metric_name: 'ci_reliability_pct', value: 88.2 },
        { repo_id: repo3.id, metric_date: day, metric_name: 'commits_count', value: Math.max(2, commits - 4) }
      );
    }
    await models.DailyMetric.bulkCreate(dailyRows);

    const procAt = new Date(nowMs - 5 * 60 * 1000);
    await models.GitHubEvent.bulkCreate([
      {
        repo_id: repo1.id,
        event_type: 'pull_request',
        delivery_id: `deliv-init-pr-112-${user.id}`,
        action: 'opened',
        payload_ref: JSON.stringify({
          number: 112,
          action: 'opened',
          title: 'feat(webhooks): enforce unique delivery_id idempotency',
        }),
        processed: true,
        processed_at: procAt,
      },
      {
        repo_id: repo1.id,
        event_type: 'workflow_run',
        delivery_id: `deliv-init-ci-112-${user.id}`,
        action: 'completed',
        payload_ref: JSON.stringify({
          workflow: 'CI Build & Test',
          conclusion: 'failure',
          branch: 'feat/webhooks',
        }),
        processed: true,
        processed_at: procAt,
      },
    ]);

    const started = new Date(nowMs - 4 * 60 * 1000);
    const finished = new Date(nowMs - 4 * 60 * 1000 + 2000);
    await models.JobRun.bulkCreate([
      {
        job_type: 'github.initial_sync',
        payload: JSON.stringify({ repo_id: repo1.id, full_name: repo1.full_name }),
        status: 'completed',
        attempts: 1,
        max_attempts: 3,
        started_at: started,
        finished_at: finished,
      },
      {
        job_type: 'metrics.refresh_repo',
        payload: JSON.stringify({ repo_id: repo1.id }),
        status: 'completed',
        attempts: 1,
        max_attempts: 3,
        started_at: started,
        finished_at: finished,
      },
      {
        job_type: 'ai.classify_issue',
        payload: JSON.stringify({ issue_id: seededIssues[0].id, repo_id: repo1.id }),
        status: 'completed',
        attempts: 1,
        max_attempts: 3,
        started_at: started,
        finished_at: finished,
      },
    ]);

    await models.Notification.bulkCreate([
      {
        user_id: user.id,
        title: 'CI Failure on PR #112',
        message: `${repo1.full_name}: workflow 'CI Build & Test' failed on branch feat/webhooks`,
        type: 'ci_failure',
        link: '/inbox',
      },
      {
        user_id: user.id,
        title: 'Review Requested: PR #115',
        message: `alex-k requested your review on ${repo1.full_name}#115 (Redis cache-aside)`,
        type: 'review_requested',
        link: '/repositories',
      },
      {
        user_id: user.id,
        title: 'Repository Sync Completed',
        message: `Imported 5 issues and 5 pull requests across 3 repositories in ${org.name}`,
        type: 'sync_complete',
        link: '/dashboard',
      },
    ]);

    return org;
  })();

  workspaceLocks.set(user.id, workPromise);
  try {
    return await workPromise;
  } finally {
    workspaceLocks.delete(user.id);
  }
}

module.exports = {
  connectDatabase,
  getSequelize,
  pingDatabase,
  closeDatabase,
  ensureUserWorkspace,
};

