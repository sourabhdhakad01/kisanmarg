const express = require('express');
const {
  registerSchema,
  loginSchema,
  registerFarmer,
  login,
  getMe,
} = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.post('/register', validateBody(registerSchema), registerFarmer);
router.post('/login', validateBody(loginSchema), login);
router.get('/me', authenticate, getMe);

module.exports = router;
