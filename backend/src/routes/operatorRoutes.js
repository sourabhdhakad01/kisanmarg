const express = require('express');
const {
  updateStageSchema,
  completeTokenSchema,
  getCentreQueueOverview,
  callNextFarmer,
  startProcessingToken,
  updateProcurementStage,
  completeProcessingToken,
} = require('../controllers/operatorController');
const { simulationSchema, triggerSimulation } = require('../controllers/simulationController');
const { authenticate, authorize } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate, authorize('OPERATOR', 'ADMIN'));

router.get('/queue', getCentreQueueOverview);
router.post('/queue/call-next', callNextFarmer);
router.post('/tokens/:tokenId/start', startProcessingToken);
router.post('/tokens/:tokenId/stage', validateBody(updateStageSchema), updateProcurementStage);
router.post('/tokens/:tokenId/complete', validateBody(completeTokenSchema), completeProcessingToken);
router.post('/simulate', validateBody(simulationSchema), triggerSimulation);

module.exports = router;
