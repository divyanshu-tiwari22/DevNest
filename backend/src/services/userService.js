const { Op } = require('sequelize');
const { models } = require('../models');
const { ensureUserWorkspace } = require('../db/database');
const { hashPassword, verifyPassword } = require('../auth/security');
const { recomputeDeveloperInbox } = require('../worker/backgroundWorker');

const ALLOWED_SORT_COLUMNS = {
  id: 'id',
  username: 'username',
  email: 'email',
  created_at: 'created_at',
};

class UserService {
  async createUser(data) {
    const passwordHash = await hashPassword(data.password);
    const name = data.name && data.name.trim() !== '' ? data.name : data.username;
    const githubUsername =
      data.github_username && data.github_username.trim() !== ''
        ? data.github_username
        : data.username;

    const user = await models.User.create({
      email: data.email,
      username: data.username,
      name,
      password_hash: passwordHash,
      github_username: githubUsername,
      avatar_url: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(data.username)}`,
    });

    const org = await ensureUserWorkspace(user);
    if (org) {
      await recomputeDeveloperInbox(user.id, org.id);
    }

    return user;
  }

  async getUsers(page = 1, limit = 20, search = '', sortBy = 'id', order = 'asc') {
    const where = {};
    if (search && search.trim() !== '') {
      const pattern = `%${search.trim().toLowerCase()}%`;
      where[Op.or] = [
        models.User.sequelize.where(
          models.User.sequelize.fn('LOWER', models.User.sequelize.col('username')),
          { [Op.like]: pattern }
        ),
        models.User.sequelize.where(
          models.User.sequelize.fn('LOWER', models.User.sequelize.col('email')),
          { [Op.like]: pattern }
        ),
      ];
    }

    const total = await models.User.count({ where });
    const col = ALLOWED_SORT_COLUMNS[sortBy] || 'id';
    const dir = String(order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const offset = (page - 1) * limit;

    const items = await models.User.findAll({
      where,
      order: [[col, dir]],
      offset,
      limit,
    });

    return { items, total };
  }

  async getUserById(id) {
    return models.User.findByPk(id);
  }

  async updateUser(user, data) {
    const updates = {};
    if (data.email !== undefined) updates.email = data.email;
    if (data.username !== undefined) updates.username = data.username;
    if (data.name !== undefined) updates.name = data.name;
    if (data.github_username !== undefined) updates.github_username = data.github_username;

    if (Object.keys(updates).length === 0) {
      return user;
    }

    await user.update(updates);
    return user;
  }

  async deleteUser(user) {
    await user.destroy();
  }

  async registerUser(data) {
    const existing = await models.User.findOne({
      where: {
        [Op.or]: [{ email: data.email }, { username: data.username }],
      },
    });
    if (existing) {
      const err = new Error('User already exists');
      err.statusCode = 409;
      throw err;
    }
    return this.createUser(data);
  }

  async authenticateUser(usernameOrEmail, password) {
    const user = await models.User.findOne({
      where: {
        [Op.or]: [{ username: usernameOrEmail }, { email: usernameOrEmail }],
      },
    });
    if (!user) return null;

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) return null;

    const org = await ensureUserWorkspace(user);
    if (org) {
      await recomputeDeveloperInbox(user.id, org.id);
    }
    return user;
  }

  async getOrCreateDemoUser() {
    const existing = await models.User.findOne({
      where: { username: 'alex-dev' },
    });
    if (existing) {
      const org = await ensureUserWorkspace(existing);
      if (org) {
        await recomputeDeveloperInbox(existing.id, org.id);
      }
      return existing;
    }

    return this.createUser({
      email: 'alex@devpulse.dev',
      username: 'alex-dev',
      name: 'Alex Rivera',
      password: 'demo1234',
      github_username: 'alex-dev',
    });
  }
}

module.exports = {
  UserService,
};

