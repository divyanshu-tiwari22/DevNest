const express = require('express');
const { createAuthController } = require('../controllers/authController');

function createAuthRouter(userService, cfg, authMW) {
  const router = express.Router();
  const controller = createAuthController(userService, cfg);

  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.post('/demo', controller.demoLogin);
  router.get('/me', authMW, controller.getMe);

  return { router, controller };
}

module.exports = {
  createAuthRouter,
};

