const {
  userCreateSchema,
  userUpdateSchema,
  toUserResponse,
  validateBody,
} = require('../schemas/validationSchemas');

function parsePositiveInt(raw, label = 'ID') {
  const num = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(num) || String(num) !== String(raw).trim() || num < 0) {
    return { valid: false, detail: `Invalid ${label}`, value: 0 };
  }
  return { valid: true, value: num };
}

function queryInt(req, key, defVal) {
  const raw = req.query[key];
  if (raw === undefined || raw === '') return defVal;
  const parsed = Number.parseInt(String(raw), 10);
  return Number.isFinite(parsed) ? parsed : defVal;
}

function queryStr(req, key, defVal) {
  const raw = req.query[key];
  return raw !== undefined && String(raw) !== '' ? String(raw) : defVal;
}

function mapUniqueUserConflict(err) {
  const msg = `${err.message || ''} ${JSON.stringify(err.errors || [])}`.toLowerCase();
  if (msg.includes('username')) return 'Username already exists';
  if (msg.includes('email')) return 'Email already exists';
  return 'User already exists';
}

function createUsersController(userService) {
  async function createUser(req, res, next) {
    try {
      const parsed = validateBody(userCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const user = await userService.createUser(parsed.data);
      return res.status(201).json(toUserResponse(user));
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: mapUniqueUserConflict(err) });
      }
      return next(err);
    }
  }

  async function getUsers(req, res, next) {
    try {
      const page = queryInt(req, 'page', 1);
      const limit = queryInt(req, 'limit', 20);
      const search = queryStr(req, 'search', '');
      const sortBy = queryStr(req, 'sort_by', 'id');
      const order = queryStr(req, 'order', 'asc');

      if (page < 1) {
        return res.status(400).json({ detail: 'Page must be greater than or equal to 1' });
      }
      if (limit < 1 || limit > 100) {
        return res.status(400).json({ detail: 'Limit must be between 1 and 100' });
      }
      if (order !== 'asc' && order !== 'desc') {
        return res.status(400).json({ detail: "Order must be 'asc' or 'desc'" });
      }

      const { items, total } = await userService.getUsers(page, limit, search, sortBy, order);
      const totalPages = Math.ceil(total / limit);

      return res.status(200).json({
        items: items.map(toUserResponse),
        page,
        limit,
        total,
        total_pages: totalPages,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function getUserById(req, res, next) {
    try {
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const user = await userService.getUserById(idCheck.value);
      if (!user) {
        return res.status(404).json({ detail: 'User not found' });
      }

      return res.status(200).json(toUserResponse(user));
    } catch (err) {
      return next(err);
    }
  }

  async function updateUser(req, res, next) {
    try {
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const user = await userService.getUserById(idCheck.value);
      if (!user) {
        return res.status(404).json({ detail: 'User not found' });
      }

      const parsed = validateBody(userUpdateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const updated = await userService.updateUser(user, parsed.data);
      return res.status(200).json(toUserResponse(updated));
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: mapUniqueUserConflict(err) });
      }
      return next(err);
    }
  }

  async function deleteUser(req, res, next) {
    try {
      const idCheck = parsePositiveInt(req.params.id, 'ID');
      if (!idCheck.valid) {
        return res.status(400).json({ detail: idCheck.detail });
      }

      const user = await userService.getUserById(idCheck.value);
      if (!user) {
        return res.status(404).json({ detail: 'User not found' });
      }

      await userService.deleteUser(user);
      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  }

  return {
    createUser,
    getUsers,
    getUserById,
    updateUser,
    deleteUser,
  };
}

module.exports = {
  createUsersController,
  parsePositiveInt,
  queryInt,
  queryStr,
};

