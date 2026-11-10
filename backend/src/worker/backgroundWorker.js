const { Op } = require('sequelize');
const { models } = require('../models');
const { getCacheStore } = require('../cache/redisCache');

const QUEUE_NAME = 'devpulse:jobs:v1';

let workerTimers = [];
let retryTimer = null;

function safeJsonParse(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function defaultStr(val, fallback) {
  return val && String(val).trim() !== '' ? val : fallback;
}

/**
 * Populates ai_category, ai_priority, and ai_summary deterministically from title, body, and labels.
 */
function classifyIssueData(issue) {
  const text = `${issue.title || ''} ${issue.body || ''} ${issue.labels || ''}`.toLowerCase();

  if (
    text.includes('security') ||
    text.includes('hmac') ||
    text.includes('auth') ||
    text.includes('vuln')
  ) {
    issue.ai_category = 'security';
    issue.ai_priority = 'P0';
    issue.ai_summary =
      'AI Suggestion: Security/Authentication boundary issue. Verify signature validation and token scopes immediately.';
  } else if (
    text.includes('perf') ||
    text.includes('index') ||
    text.includes('slow') ||
    text.includes('spike') ||
    text.includes('latency')
  ) {
    issue.ai_category = 'performance';
    issue.ai_priority = 'P1';
    issue.ai_summary =
      'AI Suggestion: Performance & query optimization opportunity. Check database composite indexes and cache TTLs.';
  } else if (
    text.includes('bug') ||
    text.includes('fail') ||
    text.includes('error') ||
    text.includes('crash')
  ) {
    issue.ai_category = 'bug';
    issue.ai_priority = 'P1';
    issue.ai_summary =
      'AI Suggestion: Functional defect impacting reliability. Add regression test coverage alongside fix.';
  } else if (
    text.includes('worker') ||
    text.includes('retry') ||
    text.includes('dead-letter') ||
    text.includes('queue')
  ) {
    issue.ai_category = 'reliability';
    issue.ai_priority = 'P1';
    issue.ai_summary =
      'AI Suggestion: Asynchronous worker resilience task. Ensure idempotency and exponential backoff guards.';
  } else {
    issue.ai_category = 'feature';
    issue.ai_priority = 'P2';
    issue.ai_summary =
      'AI Suggestion: Product enhancement aligned with developer workflow roadmap.';
  }
  return issue;
}

async function classifyIssueWithAI(issueId) {
  const issue = await models.Issue.findByPk(issueId);
  if (!issue) {
    throw new Error('Issue not found');
  }
  classifyIssueData(issue);
  await issue.save();
  return issue;
}

/**
 * Recomputes repository open counts, CI reliability percentage, and last_synced_at.
 */
async function refreshRepositoryMetrics(repoId) {
  if (!repoId) return;
  const repo = await models.Repository.findByPk(repoId);
  if (!repo) {
    throw new Error('Repository not found');
  }

  const openIssues = await models.Issue.count({
    where: { repo_id: repo.id, state: 'open' },
  });

  const prs = await models.PullRequest.findAll({
    where: { repo_id: repo.id },
  });

  let openPRs = 0;
  let ciSuccessCount = 0;
  for (const pr of prs) {
    if (pr.state === 'open') openPRs += 1;
    if (pr.ci_state === 'success') ciSuccessCount += 1;
  }

  const ciRel =
    prs.length > 0 ? Math.round(((ciSuccessCount * 100.0) / prs.length) * 10) / 10 : 100.0;

  repo.open_issues_count = openIssues;
  repo.open_prs_count = openPRs;
  repo.ci_reliability = ciRel;
  repo.last_synced_at = new Date();
  await repo.save();
}

async function upsertInboxItem(itemData) {
  const existing = await models.InboxItem.findOne({
    where: {
      user_id: itemData.user_id,
      ref_type: itemData.ref_type,
      ref_id: itemData.ref_id,
      signal_type: itemData.signal_type,
    },
  });

  if (existing) {
    existing.priority_score = itemData.priority_score;
    existing.urgency_score = itemData.urgency_score;
    existing.age_weight = itemData.age_weight;
    existing.direct_assignment_score = itemData.direct_assignment_score;
    existing.blocking_factor = itemData.blocking_factor;
    existing.repo_weight = itemData.repo_weight;
    existing.explanation = itemData.explanation;
    existing.title = itemData.title;
    existing.subtitle = itemData.subtitle;
    await existing.save();
    return;
  }

  await models.InboxItem.create({
    ...itemData,
    status: 'unread',
  });
}

/**
 * Deterministic Priority Scoring Engine:
 * score = urgency + age_weight + direct_assignment + blocking_factor + repository_weight
 */
async function recomputeDeveloperInbox(userId, orgId) {
  const user = await models.User.findByPk(userId);
  if (!user) return;

  const repos = await models.Repository.findAll({
    where: { org_id: orgId },
  });

  const repoMap = new Map();
  const repoIds = [];
  for (const r of repos) {
    repoMap.set(r.id, r);
    repoIds.push(r.id);
  }

  const nowMs = Date.now();
  const hourMs = 3600 * 1000;

  if (repoIds.length > 0) {
    const openPRs = await models.PullRequest.findAll({
      where: { repo_id: { [Op.in]: repoIds }, state: 'open' },
    });

    for (const pr of openPRs) {
      const repo = repoMap.get(pr.repo_id);
      if (!repo) continue;

      const openedMs = new Date(pr.opened_at).getTime();
      const ageHours = Math.max(0, Math.floor((nowMs - openedMs) / hourMs));
      const ageWeight = Math.min(25, Math.max(5, Math.floor(ageHours / 3)));
      const repoWeight = repo.importance || 15;

      // Signal A: CI failure on open PR
      if (pr.ci_state === 'failure') {
        const urgency = 35;
        const directAssign = 20;
        const blocking = 25;
        const score = urgency + ageWeight + directAssign + blocking + repoWeight;
        const explanation = `Urgency(${urgency}) + Age(${ageWeight}) + DirectAssignment(${directAssign}) + BlockingCI(${blocking}) + RepoWeight(${repoWeight}) = ${score}`;

        await upsertInboxItem({
          user_id: userId,
          org_id: orgId,
          repo_id: repo.id,
          repo_full_name: repo.full_name,
          signal_type: 'ci_failure',
          title: `CI Failing on PR #${pr.number}: ${pr.title}`,
          subtitle: `${repo.full_name} • Branch blocked by failing CI checks (${pr.files_changed} files touched)`,
          source_url: `${repo.html_url}/pull/${pr.number}`,
          ref_type: 'pr',
          ref_id: pr.id,
          priority_score: score,
          urgency_score: urgency,
          age_weight: ageWeight,
          direct_assignment_score: directAssign,
          blocking_factor: blocking,
          repo_weight: repoWeight,
          explanation,
        });
      }

      // Signal B: PR needs review
      const urgency = 25;
      const isDirect =
        (pr.requested_reviewer &&
          pr.requested_reviewer.toLowerCase() === (user.username || '').toLowerCase()) ||
        Boolean(pr.requested_reviewer);
      const directAssign = isDirect ? 25 : 15;
      const blocking = pr.files_changed > 5 ? 18 : 10;
      const score = urgency + ageWeight + directAssign + blocking + repoWeight;
      const explanation = `Urgency(${urgency}) + Age(${ageWeight}) + ReviewerRequested(${directAssign}) + ScopeBlocking(${blocking}) + RepoWeight(${repoWeight}) = ${score}`;

      await upsertInboxItem({
        user_id: userId,
        org_id: orgId,
        repo_id: repo.id,
        repo_full_name: repo.full_name,
        signal_type: 'pr_needs_review',
        title: `Review Requested on PR #${pr.number}: ${pr.title}`,
        subtitle: `${repo.full_name} • Author: @${pr.author_login} • +${pr.additions}/-${pr.deletions} across ${pr.files_changed} files`,
        source_url: `${repo.html_url}/pull/${pr.number}`,
        ref_type: 'pr_review',
        ref_id: pr.id,
        priority_score: score,
        urgency_score: urgency,
        age_weight: ageWeight,
        direct_assignment_score: directAssign,
        blocking_factor: blocking,
        repo_weight: repoWeight,
        explanation,
      });
    }

    // Signal C: Open aging or high-priority issues
    const openIssues = await models.Issue.findAll({
      where: { repo_id: { [Op.in]: repoIds }, state: 'open' },
    });

    for (const iss of openIssues) {
      const repo = repoMap.get(iss.repo_id);
      if (!repo) continue;

      const openedMs = new Date(iss.opened_at).getTime();
      const ageHours = Math.max(0, Math.floor((nowMs - openedMs) / hourMs));
      const ageWeight = Math.min(30, Math.max(5, Math.floor(ageHours / 4)));
      let urgency = 15;
      let blocking = 10;
      if ((iss.labels || '').includes('security') || iss.ai_priority === 'P0') {
        urgency = 35;
        blocking = 25;
      } else if ((iss.labels || '').includes('bug') || iss.ai_priority === 'P1') {
        urgency = 25;
        blocking = 15;
      }
      const directAssign = iss.assignee_id && iss.assignee_id === userId ? 20 : 15;
      const repoWeight = repo.importance || 15;
      const score = urgency + ageWeight + directAssign + blocking + repoWeight;
      const explanation = `Urgency(${urgency}) + IssueAge(${ageWeight}) + Assigned(${directAssign}) + Severity(${blocking}) + RepoWeight(${repoWeight}) = ${score}`;

      await upsertInboxItem({
        user_id: userId,
        org_id: orgId,
        repo_id: repo.id,
        repo_full_name: repo.full_name,
        signal_type: 'old_issue',
        title: `Issue #${iss.number} (${defaultStr(iss.ai_priority, 'P2')}): ${iss.title}`,
        subtitle: `${repo.full_name} • Opened ${ageHours}h ago • Labels: ${defaultStr(iss.labels, 'none')}`,
        source_url: `${repo.html_url}/issues/${iss.number}`,
        ref_type: 'issue',
        ref_id: iss.id,
        priority_score: score,
        urgency_score: urgency,
        age_weight: ageWeight,
        direct_assignment_score: directAssign,
        blocking_factor: blocking,
        repo_weight: repoWeight,
        explanation,
      });
    }
  }

  // Signal D: Workspace tasks due soon / overdue
  const tasks = await models.Task.findAll({
    where: { org_id: orgId, status: { [Op.ne]: 'done' } },
  });

  for (const t of tasks) {
    let urgency = 20;
    if (t.priority === 'urgent') urgency = 35;
    else if (t.priority === 'high') urgency = 28;

    let ageWeight = 10;
    if (t.due_at) {
      const hoursUntilDue = Math.floor((new Date(t.due_at).getTime() - nowMs) / hourMs);
      if (hoursUntilDue <= 0) ageWeight = 30;
      else if (hoursUntilDue <= 24) ageWeight = 22;
    }

    const directAssign = 20;
    const blocking = t.status === 'blocked' ? 25 : 12;
    const repoWeight = 15;
    const score = urgency + ageWeight + directAssign + blocking + repoWeight;
    const explanation = `TaskPriority(${urgency}) + DueUrgency(${ageWeight}) + Assigned(${directAssign}) + StatusFactor(${blocking}) + WorkspaceWeight(${repoWeight}) = ${score}`;

    await upsertInboxItem({
      user_id: userId,
      org_id: orgId,
      repo_full_name: 'Workspace Task',
      signal_type: 'task_due_soon',
      title: `Task [${String(t.priority || 'medium').toUpperCase()}]: ${t.title}`,
      subtitle: `Status: ${t.status} • ${t.description || ''}`,
      source_url: '/tasks',
      ref_type: 'task',
      ref_id: t.id,
      priority_score: score,
      urgency_score: urgency,
      age_weight: ageWeight,
      direct_assignment_score: directAssign,
      blocking_factor: blocking,
      repo_weight: repoWeight,
      explanation,
    });
  }
}

async function runInitialSync(repoId) {
  if (!repoId) return;
  const repo = await models.Repository.findByPk(repoId);
  if (!repo) {
    throw new Error('Repository not found');
  }

  const nowMs = Date.now();
  const hourMs = 3600 * 1000;
  const issueCount = await models.Issue.count({ where: { repo_id: repo.id } });

  if (issueCount === 0) {
    const newIssues = [
      {
        repo_id: repo.id,
        github_id: (nowMs % 900000) + 10000,
        number: 1,
        title: `Investigate memory spike in ${repo.name} under high webhook concurrency`,
        body: 'Observed p99 latency increase during burst webhook deliveries.',
        state: 'open',
        labels: 'bug,performance',
        author_login: repo.owner,
        opened_at: new Date(nowMs - 36 * hourMs),
      },
      {
        repo_id: repo.id,
        github_id: (nowMs % 900000) + 20000,
        number: 2,
        title: `Add automated integration test suite for ${repo.name}`,
        body: 'Cover idempotency, rate limit headers, and fallback mode.',
        state: 'open',
        labels: 'testing,enhancement',
        author_login: repo.owner,
        opened_at: new Date(nowMs - 14 * hourMs),
      },
    ];
    for (const iss of newIssues) {
      classifyIssueData(iss);
      await models.Issue.create(iss);
    }

    await models.PullRequest.create({
      repo_id: repo.id,
      github_id: (nowMs % 900000) + 30000,
      number: 10,
      title: `feat(${repo.name}): add structured telemetry and health checks`,
      body: 'Adds /health and /ready probes along with job latency metrics.',
      author_login: repo.owner,
      requested_reviewer: repo.owner,
      state: 'open',
      files_changed: 4,
      additions: 145,
      deletions: 18,
      ci_state: 'success',
      ai_summary: 'Adds liveness/readiness probes and structured logging.',
      ai_risk_notes: 'Low risk; backwards-compatible endpoints.',
      opened_at: new Date(nowMs - 8 * hourMs),
      first_review_at: new Date(nowMs - 4 * hourMs),
    });
  }

  repo.last_synced_at = new Date(nowMs);
  await repo.save();
  await refreshRepositoryMetrics(repo.id);

  const members = await models.OrganizationMember.findAll({
    where: { org_id: repo.org_id },
  });
  for (const m of members) {
    await recomputeDeveloperInbox(m.user_id, repo.org_id);
  }
}

async function runProcessWebhookEvent(eventId) {
  if (!eventId) return;
  const ev = await models.GitHubEvent.findByPk(eventId);
  if (!ev) {
    throw new Error('GitHub event not found');
  }
  if (ev.processed) {
    return;
  }

  const now = new Date();
  const payload = safeJsonParse(ev.payload_ref);
  const title = payload.title || `Webhook ${ev.event_type} (${ev.action})`;

  let repo = null;
  if (ev.repo_id > 0) {
    repo = await models.Repository.findByPk(ev.repo_id);
  }

  if (ev.event_type === 'issues') {
    const issue = {
      repo_id: ev.repo_id,
      github_id: Math.floor(now.getTime() % 1000000) + Math.floor(Math.random() * 1000),
      number: Math.floor((now.getTime() / 1000) % 500) + 1,
      title,
      body: `Ingested in near real-time via GitHub Webhook delivery ${ev.delivery_id}`,
      state: 'open',
      labels: 'webhook,triage',
      author_login: 'github-webhook',
      opened_at: now,
    };
    classifyIssueData(issue);
    await models.Issue.create(issue);
  } else if (ev.event_type === 'pull_request') {
    const ciState =
      ev.action === 'failed' || title.toLowerCase().includes('fail') ? 'failure' : 'success';
    await models.PullRequest.create({
      repo_id: ev.repo_id,
      github_id: Math.floor(now.getTime() % 1000000) + Math.floor(Math.random() * 1000),
      number: Math.floor((now.getTime() / 1000) % 300) + 1,
      title,
      body: `Pull request synchronized via GitHub webhook ${ev.delivery_id}`,
      author_login: 'contributor',
      requested_reviewer: repo ? repo.owner : '',
      state: 'open',
      files_changed: 6,
      additions: 164,
      deletions: 29,
      ci_state: ciState,
      ai_summary: 'Webhook-ingested pull request awaiting review.',
      ai_risk_notes: 'Automated webhook ingestion.',
      opened_at: now,
    });
  } else if (ev.event_type === 'workflow_run') {
    const openPR = await models.PullRequest.findOne({
      where: { repo_id: ev.repo_id, state: 'open' },
      order: [['created_at', 'DESC']],
    });
    if (openPR) {
      openPR.ci_state = ev.action === 'failed' ? 'failure' : 'success';
      await openPR.save();
    }
  }

  ev.processed = true;
  ev.processed_at = now;
  await ev.save();

  if (repo) {
    await refreshRepositoryMetrics(repo.id);
    const members = await models.OrganizationMember.findAll({
      where: { org_id: repo.org_id },
    });
    for (const m of members) {
      await recomputeDeveloperInbox(m.user_id, repo.org_id);
      await models.Notification.create({
        user_id: m.user_id,
        event_id: ev.id,
        title: `GitHub ${ev.event_type}: ${ev.action}`,
        message: `[${repo.full_name}] ${title}`,
        type: ev.event_type,
        link: '/inbox',
      });
    }
  }
}

async function executeJobPayload(job) {
  const payload = safeJsonParse(job.payload);

  if (payload.simulate_fail === true) {
    throw new Error(
      'GitHub API 429 Too Many Requests: secondary rate limit exceeded (Retry-After: backoff)'
    );
  }

  switch (job.job_type) {
    case 'github.initial_sync':
      await runInitialSync(Number(payload.repo_id || 0));
      break;
    case 'github.process_event':
      await runProcessWebhookEvent(Number(payload.event_id || 0));
      break;
    case 'notifications.create': {
      const userId = Number(payload.user_id || 0);
      if (userId > 0 && payload.title) {
        await models.Notification.create({
          user_id: userId,
          title: payload.title,
          message: payload.message || '',
          type: payload.type || 'info',
          link: '/inbox',
        });
      }
      break;
    }
    case 'metrics.refresh_repo':
      await refreshRepositoryMetrics(Number(payload.repo_id || 0));
      break;
    case 'metrics.refresh_user': {
      const userId = Number(payload.user_id || 0);
      const orgId = Number(payload.org_id || 0);
      if (userId > 0 && orgId > 0) {
        await recomputeDeveloperInbox(userId, orgId);
      }
      break;
    }
    case 'ai.classify_issue':
      await classifyIssueWithAI(Number(payload.issue_id || 0));
      break;
    case 'github.reconcile': {
      const repos = await models.Repository.findAll();
      for (const r of repos) {
        await refreshRepositoryMetrics(r.id);
      }
      break;
    }
    default:
      break;
  }
}

async function processJobById(jobId) {
  const job = await models.JobRun.findByPk(jobId);
  if (!job) return;
  if (
    job.status === 'completed' ||
    job.status === 'dead_letter' ||
    job.status === 'running'
  ) {
    return;
  }

  job.status = 'running';
  job.attempts += 1;
  job.started_at = new Date();
  await job.save();

  try {
    await executeJobPayload(job);
    job.status = 'completed';
    job.error = '';
    job.finished_at = new Date();
    job.next_retry_at = null;
    await job.save();

    const cache = getCacheStore();
    await cache.invalidatePrefix('dashboard:');
    await cache.invalidatePrefix('analytics:');
  } catch (err) {
    const finishTime = new Date();
    job.error = err.message || String(err);
    if (job.attempts >= job.max_attempts) {
      job.status = 'dead_letter';
      job.finished_at = finishTime;
      job.next_retry_at = null;
      if (process.env.NODE_ENV !== 'test') {
        console.log(
          `[Worker] Job #${job.id} (${job.job_type}) moved to dead_letter after ${job.attempts} attempts: ${job.error}`
        );
      }
    } else {
      const backoffSeconds = Math.pow(2, job.attempts);
      job.status = 'retrying';
      job.next_retry_at = new Date(finishTime.getTime() + backoffSeconds * 1000);
      if (process.env.NODE_ENV !== 'test') {
        console.log(
          `[Worker] Job #${job.id} (${job.job_type}) failed (attempt ${job.attempts}/${job.max_attempts}), retrying in ${backoffSeconds}s: ${job.error}`
        );
      }
    }
    await job.save();
  }
}

async function enqueueJob(jobType, payloadObj = {}) {
  const job = await models.JobRun.create({
    job_type: jobType,
    payload: JSON.stringify(payloadObj),
    status: 'queued',
    attempts: 0,
    max_attempts: 3,
  });

  const cache = getCacheStore();
  await cache.enqueue(QUEUE_NAME, String(job.id));
  return job;
}

function startWorkerPool(concurrency = 2) {
  stopWorkerPool();
  const workersCount = Math.max(1, concurrency);
  console.log(`Starting DevPulse background worker pool (${workersCount} workers)`);

  for (let i = 0; i < workersCount; i++) {
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const cache = getCacheStore();
        const { value, ok } = await cache.dequeue(QUEUE_NAME);
        if (ok && value) {
          const jobId = Number.parseInt(value, 10);
          if (Number.isFinite(jobId) && jobId > 0) {
            await processJobById(jobId);
          }
        }
      } catch {
        // Prevent uncaught exceptions inside background loop
      } finally {
        busy = false;
      }
    }, 350);
    workerTimers.push(timer);
  }

  let retryBusy = false;
  retryTimer = setInterval(async () => {
    if (retryBusy || !models.JobRun) return;
    retryBusy = true;
    try {
      const now = new Date();
      const threeSecondsAgo = new Date(now.getTime() - 3000);
      const dueJobs = await models.JobRun.findAll({
        where: {
          [Op.or]: [
            {
              status: 'retrying',
              [Op.or]: [{ next_retry_at: null }, { next_retry_at: { [Op.lte]: now } }],
            },
            {
              status: 'queued',
              created_at: { [Op.lte]: threeSecondsAgo },
            },
          ],
        },
        limit: 10,
      });

      for (const job of dueJobs) {
        await processJobById(job.id);
      }
    } catch {
      // Ignore retry loop errors
    } finally {
      retryBusy = false;
    }
  }, 2000);
}

function stopWorkerPool() {
  for (const timer of workerTimers) {
    clearInterval(timer);
  }
  workerTimers = [];
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
}

module.exports = {
  QUEUE_NAME,
  enqueueJob,
  startWorkerPool,
  stopWorkerPool,
  processJobById,
  refreshRepositoryMetrics,
  recomputeDeveloperInbox,
  classifyIssueWithAI,
  classifyIssueData,
};

