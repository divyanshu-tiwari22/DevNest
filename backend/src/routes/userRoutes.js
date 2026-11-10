const express = require('express');
const { createUsersController } = require('../controllers/usersController');

function createUsersRouter(userService) {
  const router = express.Router();
  const controller = createUsersController(userService);

  router.post('/', controller.createUser);
  router.get('/', controller.getUsers);
  router.get('/:id', controller.getUserById);
  router.patch('/:id', controller.updateUser);
  router.delete('/:id', controller.deleteUser);

  return router;
}

module.exports = {
  createUsersRouter,
};

