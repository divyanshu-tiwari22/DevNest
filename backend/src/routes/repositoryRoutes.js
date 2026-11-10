const express = require('express');
const { createRepositoriesController } = require('../controllers/repositoriesController');

function createRepositoriesRouter(authMW) {
  const router = express.Router();
  const controller = createRepositoriesController();

  router.get('/', authMW, controller.listRepositories);
  router.post('/', authMW, controller.connectRepository);
  router.get('/:id', authMW, controller.getRepository);
  router.post('/:id/sync', authMW, controller.syncRepository);
  router.get('/:id/issues', authMW, controller.listIssues);
  router.post('/:id/issues', authMW, controller.createIssue);
  router.patch('/:id/issues/:issueId', authMW, controller.updateIssue);
  router.get('/:id/pull-requests', authMW, controller.listPullRequests);

  return router;
}

module.exports = {
  createRepositoriesRouter,
};

