const { decodeAccessToken } = require('../auth/security');
const { models } = require('../models');

/**
 * Validates the Bearer JWT from Authorization header and attaches req.currentUser.
 */
function createAuthMiddleware(cfg) {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ detail: 'Could not validate credentials' });
    }

    const tokenStr = authHeader.slice('Bearer '.length).trim();
    let userId;
    try {
      userId = decodeAccessToken(tokenStr, cfg);
    } catch {
      return res.status(401).json({ detail: 'Could not validate credentials' });
    }

    try {
      const user = await models.User.findByPk(userId);
      if (!user) {
        return res.status(401).json({ detail: 'User not found' });
      }
      req.currentUser = user;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Checks whether a user belongs to an organization (RBAC).
 * Returns { member: true, role } or { member: false, role: '' }.
 */
async function checkOrgMembership(userId, orgId) {
  if (!userId || !orgId) {
    return { isMember: false, role: '' };
  }
  const membership = await models.OrganizationMember.findOne({
    where: { org_id: orgId, user_id: userId },
  });
  if (!membership) {
    return { isMember: false, role: '' };
  }
  return { isMember: true, role: membership.role };
}

module.exports = {
  createAuthMiddleware,
  checkOrgMembership,
};

