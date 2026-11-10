const express = require('express');
const { createWebhooksController } = require('../controllers/webhooksController');

function createWebhooksRouter(cfg, authMW) {
  const router = express.Router();
  const controller = createWebhooksController(cfg);

  // Raw body parser captures exact bytes before HMAC-SHA256 verification
  router.post(
    '/github',
    express.raw({ type: '*/*' }),
    controller.handleGitHubWebhook
  );
  router.post('/github/simulate', authMW, express.json(), controller.simulateWebhook);
  router.get('/events', authMW, controller.listWebhookEvents);

  return router;
}

module.exports = {
  createWebhooksRouter,
};

