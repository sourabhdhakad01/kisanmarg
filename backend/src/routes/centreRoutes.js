const express = require('express');
const {
  createCentreSchema,
  updateCentreSchema,
  listCentres,
  getCentreById,
  getCentreSlots,
  createCentre,
  updateCentre,
} = require('../controllers/centreController');
const { authenticate, authorize } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.get('/', authenticate, listCentres);
router.get('/:id', authenticate, getCentreById);
router.get('/:id/slots', authenticate, getCentreSlots);
router.post('/', authenticate, authorize('ADMIN'), validateBody(createCentreSchema), createCentre);
router.put(
  '/:id',
  authenticate,
  authorize('ADMIN', 'OPERATOR'),
  validateBody(updateCentreSchema),
  updateCentre
);

module.exports = router;
