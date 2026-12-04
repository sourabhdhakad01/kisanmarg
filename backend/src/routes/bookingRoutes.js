const express = require('express');
const {
  createBookingSchema,
  cancelBookingSchema,
  createBooking,
  getMyBookings,
  cancelBooking,
} = require('../controllers/bookingController');
const { authenticate, authorize } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.get('/my', authenticate, authorize('FARMER'), getMyBookings);
router.post('/', authenticate, authorize('FARMER'), validateBody(createBookingSchema), createBooking);
router.patch(
  '/:id/cancel',
  authenticate,
  authorize('FARMER', 'ADMIN'),
  validateBody(cancelBookingSchema),
  cancelBooking
);

module.exports = router;
