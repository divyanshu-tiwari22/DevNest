const { createAccessToken } = require('../auth/security');
const { ensureUserWorkspace } = require('../db/database');
const { recomputeDeveloperInbox } = require('../worker/backgroundWorker');
const {
  userCreateSchema,
  loginSchema,
  toUserResponse,
  validateBody,
} = require('../schemas/validationSchemas');

function createAuthController(userService, cfg) {
  /**
   * POST /auth/register
   */
  async function register(req, res, next) {
    try {
      const parsed = validateBody(userCreateSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: parsed.detail });
      }

      const user = await userService.registerUser(parsed.data);
      return res.status(201).json(toUserResponse(user));
    } catch (err) {
      if (err.statusCode === 409 || err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ detail: err.message || 'User already exists' });
      }
      return next(err);
    }
  }

  /**
   * POST /auth/login (supports both application/json and application/x-www-form-urlencoded)
   */
  async function login(req, res, next) {
    try {
      const parsed = validateBody(loginSchema, req.body);
      if (!parsed.ok) {
        return res.status(422).json({ detail: 'username and password are required' });
      }

      const user = await userService.authenticateUser(
        parsed.data.username,
        parsed.data.password
      );
      if (!user) {
        return res.status(401).json({ detail: 'Incorrect username or password' });
      }

      const token = createAccessToken(user.id, cfg);
      return res.status(200).json({
        access_token: token,
        token_type: 'bearer',
        user: toUserResponse(user),
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * POST /auth/demo
   */
  async function demoLogin(req, res, next) {
    try {
      const user = await userService.getOrCreateDemoUser();
      if (!user) {
        return res.status(500).json({ detail: 'Failed to provision demo workspace' });
      }

      const token = createAccessToken(user.id, cfg);
      return res.status(200).json({
        access_token: token,
        token_type: 'bearer',
        user: toUserResponse(user),
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /auth/me and GET /me
   */
  async function getMe(req, res, next) {
    try {
      const user = req.currentUser;
      if (!user) {
        return res.status(401).json({ detail: 'Unauthorized' });
      }

      const org = await ensureUserWorkspace(user);
      if (org) {
        await recomputeDeveloperInbox(user.id, org.id);
      }

      return res.status(200).json(toUserResponse(user));
    } catch (err) {
      return next(err);
    }
  }

  return {
    register,
    login,
    demoLogin,
    getMe,
  };
}

module.exports = {
  createAuthController,
};

