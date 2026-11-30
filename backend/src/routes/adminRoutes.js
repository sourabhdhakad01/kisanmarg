const express = require('express');
const {
  createStaffSchema,
  getAdminDashboardStats,
  listUsers,
  createStaffUser,
  toggleUserStatus,
  resetDemoEnvironment,
} = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/stats', getAdminDashboardStats);
router.get('/users', listUsers);
router.post('/users', validateBody(createStaffSchema), createStaffUser);
router.patch('/users/:id/toggle', toggleUserStatus);
router.post('/demo/reset', resetDemoEnvironment);

module.exports = router;
