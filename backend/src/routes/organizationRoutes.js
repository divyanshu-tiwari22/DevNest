const express = require('express');
const { createOrganizationsController } = require('../controllers/organizationsController');

function createOrganizationsRouter(authMW) {
  const router = express.Router();
  const controller = createOrganizationsController();

  // Organizations and RBAC members
  router.get('/organizations', authMW, controller.listOrganizations);
  router.post('/organizations', authMW, controller.createOrganization);
  router.get('/organizations/:id/members', authMW, controller.listMembers);
  router.post('/organizations/:id/members', authMW, controller.addMember);

  // Projects
  router.get('/projects', authMW, controller.listProjects);
  router.post('/projects', authMW, controller.createProject);

  // Tasks
  router.get('/tasks', authMW, controller.listTasks);
  router.post('/tasks', authMW, controller.createTask);
  router.patch('/tasks/:id', authMW, controller.updateTask);
  router.delete('/tasks/:id', authMW, controller.deleteTask);

  return router;
}

module.exports = {
  createOrganizationsRouter,
};

