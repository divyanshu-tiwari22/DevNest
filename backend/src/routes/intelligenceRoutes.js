const express = require('express');
const { createIntelligenceController } = require('../controllers/intelligenceController');

function createIntelligenceRouter(authMW) {
  const router = express.Router();
  const controller = createIntelligenceController();

  // Developer Inbox & Priority Scoring
  router.get('/inbox', authMW, controller.getInbox);
  router.patch('/inbox/:id', authMW, controller.updateInboxItem);
  router.post('/inbox/recompute', authMW, controller.recomputeInbox);

  // Dashboard & Cache-Aside Control
  router.get('/dashboard', authMW, controller.getDashboard);
  router.post('/dashboard/invalidate-cache', authMW, controller.invalidateDashboardCache);

  // Repository Analytics
  router.get('/analytics/repositories/:id', authMW, controller.getRepositoryAnalytics);

  // Notifications (supports both PATCH and POST conventions used across clients)
  router.get('/notifications', authMW, controller.listNotifications);
  router.patch('/notifications/:id/read', authMW, controller.markNotificationRead);
  router.post('/notifications/:id/read', authMW, controller.markNotificationRead);
  router.post('/notifications/read-all', authMW, controller.markAllNotificationsRead);
  router.post('/notifications/mark-all-read', authMW, controller.markAllNotificationsRead);

  // Background Jobs & Dead-Letter Recovery
  router.get('/jobs', authMW, controller.listJobs);
  router.post('/jobs/trigger', authMW, controller.triggerJob);
  router.post('/jobs/:id/retry', authMW, controller.retryJob);

  // AI Issue Triage
  router.post('/ai/classify-issue/:id', authMW, controller.classifyIssueAI);

  return router;
}

module.exports = {
  createIntelligenceRouter,
};

