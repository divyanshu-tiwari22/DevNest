const { Op } = require('sequelize');
const { models } = require('../models');
const { ensureUserWorkspace } = require('../db/database');
const { getCacheStore } = require('../cache/redisCache');
const { checkOrgMembership } = require('../middleware/authMiddleware');
const {
  enqueueJob,
  refreshRepositoryMetrics,
  recomputeDeveloperInbox,
  classifyIssueData,
} = require('../worker/backgroundWorker');
const {
  repositoryConnectSchema,
  issueCreateSchema,
  issueUpdateSchema,
  validateBody,
} = require('../schemas/validationSchemas');
const { parsePositiveInt, queryInt } = require('./usersController');

function createRepositoriesController() {
  async function listRepositories(req, res, next) {
    try {
      const user = req.currentUser;
      let orgID = queryInt(req, 'org_id', 0);
      if (orgID === 0) {
        const org = await ensureUserWorkspace(user);
        if (org) orgID = org.id;
      }

      const { isMember } = await checkOrgMembership(user.id, orgID);
      if (!isMember) {
        return res.status(403).json({ detail: 'Not a member of this organization' });
      }

      const repos = await models.Repository.findAll({
        where: { org_id: orgID },
        order: [
          ['importance', 'DESC'],
          ['created_at', 'DESC'],
        ],
      });
      return res.status(200).json(repos);
    } catch (err) {
      return next(err);
    }
  }

  async function connectRepository(req, res, next) {
    try {
      const user = req.currentUser;
      const parsed = validateBody(repositoryConnectSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      const { isMember } = await checkOrgMembership(user.id, body.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Not a member of this organization' });
      }

      const trimmed = body.full_name.trim();
      const parts = trimmed.split('/').filter(Boolean);
      let owner = user.username;
      let name = trimmed;
      if (parts.length >= 2) {
        owner = parts[0];
        name = parts[1];
      }
      const fullName = `${owner}/${name}`;

      const lang = body.language || 'JavaScript';
      const imp = body.importance > 0 ? body.importance : 18;
      const desc =
        body.description ||
        `Connected GitHub repository ${fullName} monitored by DevPulse`;

      const now = new Date();
      const githubId = (now.getTime() % 9000000) + 200000 + Math.floor(Math.random() * 999);

      const repo = await models.Repository.create({
        github_id: githubId,
        org_id: body.org_id,
        full_name: fullName,
        name,
        owner,
        description: desc,
        default_branch: 'main',
        html_url: `https://github.com/${fullName}`,
        language: lang,
        stars: 42,
        ci_reliability: 96.0,
        importance: imp,
        last_synced_at: now,
      });

      const job = await enqueueJob('github.initial_sync', {
        repo_id: repo.id,
        full_name: repo.full_name,
      });

      const cache = getCacheStore();
      if (cache) await cache.invalidatePrefix('dashboard:');

      return res.status(201).json({
        repository: repo,
        sync_job: job,
      });
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: 'Repository already connected' });
      }
      return next(err);
    }
  }

  async function getRepository(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      return res.status(200).json(repo);
    } catch (err) {
      return next(err);
    }
  }

  async function syncRepository(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const job = await enqueueJob('github.initial_sync', {
        repo_id: repo.id,
        full_name: repo.full_name,
        user_id: user.id,
      });

      return res.status(202).json({
        status: 'queued',
        message: `Sync job #${job.id} queued for ${repo.full_name}`,
        job,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function listIssues(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const page = Math.max(1, queryInt(req, 'page', 1));
      const limit = Math.max(1, Math.min(100, queryInt(req, 'limit', 20)));
      const state = req.query.state ? String(req.query.state) : '';
      const search = req.query.search ? String(req.query.search) : '';
      const category = req.query.category ? String(req.query.category) : '';

      const where = { repo_id: repo.id };
      if (state && state !== 'all') where.state = state;
      if (category && category !== 'all') where.ai_category = category;
      if (search) {
        const pattern = `%${search.toLowerCase()}%`;
        where[Op.or] = [
          models.Issue.sequelize.where(
            models.Issue.sequelize.fn('LOWER', models.Issue.sequelize.col('title')),
            { [Op.like]: pattern }
          ),
          models.Issue.sequelize.where(
            models.Issue.sequelize.fn('LOWER', models.Issue.sequelize.col('labels')),
            { [Op.like]: pattern }
          ),
        ];
      }

      const total = await models.Issue.count({ where });
      const offset = (page - 1) * limit;
      const issues = await models.Issue.findAll({
        where,
        order: [['opened_at', 'DESC']],
        offset,
        limit,
      });

      const totalPages = Math.max(1, Math.ceil(total / limit));
      return res.status(200).json({
        items: issues,
        page,
        limit,
        total,
        total_pages: totalPages,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function createIssue(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const parsed = validateBody(issueCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      const count = await models.Issue.count({ where: { repo_id: repo.id } });
      const now = new Date();
      const author = body.author_login || user.username;

      const issueData = {
        repo_id: repo.id,
        github_id: (now.getTime() % 9000000) + Math.floor(Math.random() * 999),
        number: count + 50,
        title: body.title,
        body: body.body || '',
        state: 'open',
        labels: body.labels || '',
        assignee_id: user.id,
        author_login: author,
        opened_at: now,
      };
      classifyIssueData(issueData);

      const issue = await models.Issue.create(issueData);

      await enqueueJob('ai.classify_issue', {
        issue_id: issue.id,
        repo_id: repo.id,
      });
      await refreshRepositoryMetrics(repo.id);
      await recomputeDeveloperInbox(user.id, repo.org_id);

      const cache = getCacheStore();
      if (cache) {
        await cache.invalidatePrefix('dashboard:');
        await cache.invalidatePrefix('analytics:');
      }

      return res.status(201).json(issue);
    } catch (err) {
      return next(err);
    }
  }

  async function updateIssue(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }
      const issueIdCheck = parsePositiveInt(req.params.issueId, 'issue ID');
      if (!issueIdCheck.valid) {
        return res.status(400).json({ detail: 'Invalid issue ID' });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const issue = await models.Issue.findOne({
        where: { id: issueIdCheck.value, repo_id: repo.id },
      });
      if (!issue) {
        return res.status(404).json({ detail: 'Issue not found' });
      }

      const parsed = validateBody(issueUpdateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      if (body.state !== undefined) {
        issue.state = body.state;
        if (issue.state === 'closed') {
          issue.closed_at = new Date();
          await models.InboxItem.update(
            { status: 'resolved' },
            { where: { ref_type: 'issue', ref_id: issue.id } }
          );
        }
      }
      if (body.labels !== undefined) issue.labels = body.labels;
      if (body.ai_category !== undefined) issue.ai_category = body.ai_category;
      if (body.ai_priority !== undefined) issue.ai_priority = body.ai_priority;

      await issue.save();
      await refreshRepositoryMetrics(repo.id);
      await recomputeDeveloperInbox(user.id, repo.org_id);

      const cache = getCacheStore();
      if (cache) {
        await cache.invalidatePrefix('dashboard:');
        await cache.invalidatePrefix('analytics:');
      }

      return res.status(200).json(issue);
    } catch (err) {
      return next(err);
    }
  }

  async function listPullRequests(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const repo = await models.Repository.findByPk(idCheck.value);
      if (!repo) {
        return res.status(404).json({ detail: 'Repository not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, repo.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const state = req.query.state ? String(req.query.state) : '';
      const ciState = req.query.ci_state ? String(req.query.ci_state) : '';
      const where = { repo_id: repo.id };
      if (state && state !== 'all') where.state = state;
      if (ciState && ciState !== 'all') where.ci_state = ciState;

      const prs = await models.PullRequest.findAll({
        where,
        order: [['opened_at', 'DESC']],
      });

      return res.status(200).json({
        items: prs,
        total: prs.length,
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    listRepositories,
    connectRepository,
    getRepository,
    syncRepository,
    listIssues,
    createIssue,
    updateIssue,
    listPullRequests,
  };
}

module.exports = {
  createRepositoriesController,
};

