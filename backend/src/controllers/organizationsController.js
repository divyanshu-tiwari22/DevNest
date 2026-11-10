const { Op } = require('sequelize');
const { models } = require('../models');
const { ensureUserWorkspace } = require('../db/database');
const { getCacheStore } = require('../cache/redisCache');
const { checkOrgMembership } = require('../middleware/authMiddleware');
const { recomputeDeveloperInbox } = require('../worker/backgroundWorker');
const {
  organizationCreateSchema,
  addMemberSchema,
  projectCreateSchema,
  taskCreateSchema,
  taskUpdateSchema,
  validateBody,
} = require('../schemas/validationSchemas');
const { parsePositiveInt, queryInt } = require('./usersController');

function parseOptionalDate(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function createOrganizationsController() {
  async function listOrganizations(req, res, next) {
    try {
      const user = req.currentUser;
      if (!user) {
        return res.status(401).json({ detail: 'Unauthorized' });
      }

      await ensureUserWorkspace(user);

      const memberships = await models.OrganizationMember.findAll({
        where: { user_id: user.id },
      });

      const result = [];
      for (const m of memberships) {
        const org = await models.Organization.findByPk(m.org_id);
        if (!org) continue;
        const memberCount = await models.OrganizationMember.count({
          where: { org_id: org.id },
        });
        const repoCount = await models.Repository.count({
          where: { org_id: org.id },
        });

        result.push({
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
          role: m.role,
          member_count: memberCount,
          repo_count: repoCount,
          created_at: org.created_at,
        });
      }

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async function createOrganization(req, res, next) {
    try {
      const user = req.currentUser;
      const parsed = validateBody(organizationCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const rawSlug = parsed.data.name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-');
      const slug = `${rawSlug}-${Math.floor(Date.now() / 1000) % 10000}`;

      const org = await models.Organization.create({
        name: parsed.data.name,
        slug,
        description: parsed.data.description || '',
      });

      await models.OrganizationMember.create({
        org_id: org.id,
        user_id: user.id,
        role: 'owner',
      });

      return res.status(201).json({
        id: org.id,
        name: org.name,
        slug: org.slug,
        description: org.description,
        role: 'owner',
        member_count: 1,
        repo_count: 0,
        created_at: org.created_at,
      });
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: 'Could not create organization' });
      }
      return next(err);
    }
  }

  async function listMembers(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const { isMember } = await checkOrgMembership(user.id, idCheck.value);
      if (!isMember) {
        return res.status(403).json({ detail: 'Not a member of this organization' });
      }

      const memberships = await models.OrganizationMember.findAll({
        where: { org_id: idCheck.value },
      });

      const resp = [];
      for (const m of memberships) {
        const u = await models.User.findByPk(m.user_id);
        if (u) {
          resp.push({
            id: m.id,
            user_id: u.id,
            username: u.username,
            email: u.email,
            name: u.name,
            role: m.role,
            created_at: m.created_at,
          });
        }
      }

      return res.status(200).json(resp);
    } catch (err) {
      return next(err);
    }
  }

  async function addMember(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const { isMember, role } = await checkOrgMembership(user.id, idCheck.value);
      if (!isMember || (role !== 'owner' && role !== 'admin')) {
        return res.status(403).json({
          detail: 'Only organization owners or admins can add members',
        });
      }

      const parsed = validateBody(addMemberSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const targetUser = await models.User.findOne({
        where: {
          [Op.or]: [
            { username: parsed.data.username },
            { email: parsed.data.username },
          ],
        },
      });
      if (!targetUser) {
        return res.status(404).json({ detail: 'User not found' });
      }

      const memberRole = ['owner', 'admin', 'member'].includes(parsed.data.role)
        ? parsed.data.role
        : 'member';

      const membership = await models.OrganizationMember.create({
        org_id: idCheck.value,
        user_id: targetUser.id,
        role: memberRole,
      });

      return res.status(201).json({
        id: membership.id,
        user_id: targetUser.id,
        username: targetUser.username,
        email: targetUser.email,
        name: targetUser.name,
        role: membership.role,
        created_at: membership.created_at,
      });
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: 'User is already a member of this organization' });
      }
      return next(err);
    }
  }

  async function listProjects(req, res, next) {
    try {
      const user = req.currentUser;
      let orgID = queryInt(req, 'org_id', 0);
      if (orgID === 0) {
        const org = await ensureUserWorkspace(user);
        if (org) orgID = org.id;
      }

      const { isMember } = await checkOrgMembership(user.id, orgID);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden: not a member of organization' });
      }

      const projects = await models.Project.findAll({
        where: { org_id: orgID },
        order: [['created_at', 'DESC']],
      });
      return res.status(200).json(projects);
    } catch (err) {
      return next(err);
    }
  }

  async function createProject(req, res, next) {
    try {
      const user = req.currentUser;
      const parsed = validateBody(projectCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const { isMember } = await checkOrgMembership(user.id, parsed.data.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden: not a member of organization' });
      }

      const project = await models.Project.create({
        org_id: parsed.data.org_id,
        name: parsed.data.name,
        description: parsed.data.description || '',
        status: 'active',
      });

      return res.status(201).json(project);
    } catch (err) {
      return next(err);
    }
  }

  async function listTasks(req, res, next) {
    try {
      const user = req.currentUser;
      let orgID = queryInt(req, 'org_id', 0);
      if (orgID === 0) {
        const org = await ensureUserWorkspace(user);
        if (org) orgID = org.id;
      }

      const { isMember } = await checkOrgMembership(user.id, orgID);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden: not a member of organization' });
      }

      const where = { org_id: orgID };
      const status = req.query.status ? String(req.query.status) : '';
      const priority = req.query.priority ? String(req.query.priority) : '';
      const search = req.query.search ? String(req.query.search) : '';

      if (status && status !== 'all') {
        where.status = status;
      }
      if (priority && priority !== 'all') {
        where.priority = priority;
      }
      if (search) {
        const pattern = `%${search.toLowerCase()}%`;
        where[Op.or] = [
          models.Task.sequelize.where(
            models.Task.sequelize.fn('LOWER', models.Task.sequelize.col('title')),
            { [Op.like]: pattern }
          ),
          models.Task.sequelize.where(
            models.Task.sequelize.fn('LOWER', models.Task.sequelize.col('description')),
            { [Op.like]: pattern }
          ),
        ];
      }

      const tasks = await models.Task.findAll({
        where,
        order: [['created_at', 'DESC']],
      });
      return res.status(200).json(tasks);
    } catch (err) {
      return next(err);
    }
  }

  async function createTask(req, res, next) {
    try {
      const user = req.currentUser;
      const parsed = validateBody(taskCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      const { isMember } = await checkOrgMembership(user.id, body.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden: not a member of organization' });
      }

      const task = await models.Task.create({
        org_id: body.org_id,
        project_id: body.project_id ?? null,
        assignee_id: body.assignee_id ?? user.id,
        title: body.title,
        description: body.description || '',
        status: body.status || 'todo',
        priority: body.priority || 'medium',
        due_at: parseOptionalDate(body.due_at),
      });

      await recomputeDeveloperInbox(user.id, body.org_id);
      const cache = getCacheStore();
      if (cache) await cache.invalidatePrefix('dashboard:');

      return res.status(201).json(task);
    } catch (err) {
      return next(err);
    }
  }

  async function updateTask(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const task = await models.Task.findByPk(idCheck.value);
      if (!task) {
        return res.status(404).json({ detail: 'Task not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, task.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      const parsed = validateBody(taskUpdateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const body = parsed.data;
      if (body.title !== undefined) task.title = body.title;
      if (body.description !== undefined) task.description = body.description;
      if (body.status !== undefined) task.status = body.status;
      if (body.priority !== undefined) task.priority = body.priority;
      if (body.project_id !== undefined) task.project_id = body.project_id;
      if (body.assignee_id !== undefined) task.assignee_id = body.assignee_id;
      if (body.due_at !== undefined) task.due_at = parseOptionalDate(body.due_at);

      await task.save();

      if (task.status === 'done') {
        await models.InboxItem.update(
          { status: 'resolved' },
          { where: { ref_type: 'task', ref_id: task.id } }
        );
      } else {
        await recomputeDeveloperInbox(user.id, task.org_id);
      }

      const cache = getCacheStore();
      if (cache) await cache.invalidatePrefix('dashboard:');

      return res.status(200).json(task);
    } catch (err) {
      return next(err);
    }
  }

  async function deleteTask(req, res, next) {
    try {
      const user = req.currentUser;
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const task = await models.Task.findByPk(idCheck.value);
      if (!task) {
        return res.status(404).json({ detail: 'Task not found' });
      }

      const { isMember } = await checkOrgMembership(user.id, task.org_id);
      if (!isMember) {
        return res.status(403).json({ detail: 'Forbidden' });
      }

      await models.InboxItem.destroy({
        where: { ref_type: 'task', ref_id: task.id },
      });
      await task.destroy();

      const cache = getCacheStore();
      if (cache) await cache.invalidatePrefix('dashboard:');

      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  }

  return {
    listOrganizations,
    createOrganization,
    listMembers,
    addMember,
    listProjects,
    createProject,
    listTasks,
    createTask,
    updateTask,
    deleteTask,
  };
}

module.exports = {
  createOrganizationsController,
};

