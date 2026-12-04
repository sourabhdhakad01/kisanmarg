const { z } = require('zod');
const prisma = require('../config/prisma');
const { AppError } = require('../middleware/errorHandler');
const { parsePositiveIntId } = require('../middleware/validate');
const { calculateEffectiveCapacity } = require('../services/capacityService');
const {
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  recalculateCentreQueueEtas,
} = require('../services/etaService');
const { createNotification } = require('../services/notificationService');
const { getTodayDateString } = require('../utils/dateTime');
const { recordAuditLog } = require('../utils/audit');

const STAGES_ORDER = ['GATE', 'QUALITY_CHECK', 'WEIGHMENT', 'PROCUREMENT', 'PAYMENT'];

function validateStageTransition({ tokenStatus, existingEvents = [], targetStage, targetStatus }) {
  if (tokenStatus !== 'PROCESSING') {
    throw new AppError('Token must be in PROCESSING status before updating procurement stages.', 400);
  }

  const stageIdx = STAGES_ORDER.indexOf(targetStage);
  if (stageIdx === -1) {
    throw new AppError(`Invalid procurement stage: ${targetStage}.`, 400);
  }

  const stageStates = {};
  for (const s of STAGES_ORDER) {
    stageStates[s] = 'PENDING';
  }
  for (const ev of existingEvents) {
    if (ev.stage in stageStates) {
      stageStates[ev.stage] = ev.status;
    }
  }

  for (let i = 0; i < stageIdx; i += 1) {
    const priorStage = STAGES_ORDER[i];
    if (stageStates[priorStage] !== 'COMPLETED') {
      throw new AppError(
        `Cannot update ${targetStage.replace('_', ' ')} before completing ${priorStage.replace('_', ' ')}.`,
        400
      );
    }
  }

  const currentStageStatus = stageStates[targetStage];
  if (currentStageStatus === 'COMPLETED') {
    if (targetStatus === 'COMPLETED') {
      throw new AppError(`Stage ${targetStage.replace('_', ' ')} is already completed.`, 400);
    }
    throw new AppError(
      `Cannot revert completed stage ${targetStage.replace('_', ' ')} to ${targetStatus}.`,
      400
    );
  }

  if (currentStageStatus === 'IN_PROGRESS' && targetStatus === 'PENDING') {
    throw new AppError(
      `Cannot revert in-progress stage ${targetStage.replace('_', ' ')} to PENDING.`,
      400
    );
  }
}

const updateStageSchema = z.object({
  stage: z.enum(STAGES_ORDER),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED']).default('COMPLETED'),
  notes: z.string().trim().max(300).optional().nullable(),
});

const completeTokenSchema = z.object({
  durationMinutes: z.coerce.number().min(0.5).max(240).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

function resolveCentreId(req) {
  const requestedId = req.query.centreId || req.body?.centreId;
  if (req.user.role === 'OPERATOR') {
    if (!req.user.assignedCentreId) {
      throw new AppError('Operator is not assigned to any procurement centre.', 403);
    }
    if (requestedId && Number(requestedId) !== req.user.assignedCentreId) {
      throw new AppError('Unauthorized: You can only manage your assigned centre.', 403);
    }
    return req.user.assignedCentreId;
  }
  if (!requestedId) {
    throw new AppError('centreId is required for administrators.', 400);
  }
  return parsePositiveIntId(requestedId, 'centre ID');
}

async function assertTokenBelongsToOperator(req, tokenId, tx = prisma) {
  const parsedTokenId = parsePositiveIntId(tokenId, 'token ID');
  const token = await tx.queueToken.findUnique({
    where: { id: parsedTokenId },
    include: {
      booking: {
        include: {
          farmer: { select: { id: true, fullName: true, phone: true } },
          slot: true,
        },
      },
      centre: { include: { capacity: true } },
    },
  });

  if (!token) {
    throw new AppError('Queue token not found.', 404);
  }

  if (req.user.role === 'OPERATOR' && token.centreId !== req.user.assignedCentreId) {
    throw new AppError('Unauthorized: Token belongs to a different procurement centre.', 403);
  }

  return token;
}

async function getCentreQueueOverview(req, res, next) {
  try {
    const centreId = resolveCentreId(req);
    const queueDate = req.query.date || getTodayDateString();

    const centre = await prisma.procurementCentre.findUnique({
      where: { id: centreId },
      include: { capacity: true },
    });

    if (!centre) {
      throw new AppError('Procurement centre not found.', 404);
    }

    const [tokens, recentRecords, simulationEvents] = await Promise.all([
      prisma.queueToken.findMany({
        where: { centreId, queueDate },
        include: {
          booking: {
            include: {
              farmer: {
                select: {
                  id: true,
                  fullName: true,
                  phone: true,
                  farmerProfile: true,
                },
              },
              slot: true,
              trackingEvents: { orderBy: { createdAt: 'asc' } },
            },
          },
          processingRecord: true,
        },
        orderBy: { tokenNumber: 'asc' },
      }),
      prisma.processingRecord.findMany({
        where: { centreId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.simulationEvent.findMany({
        where: { centreId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          triggeredBy: { select: { fullName: true, role: true } },
        },
      }),
    ]);

    const cap = centre.capacity || {
      baselineDailyCapacity: centre.dailyCapacity,
      machineCapacity: centre.dailyCapacity,
      labourCapacity: centre.dailyCapacity,
      storageCapacity: centre.dailyCapacity,
      transportCapacity: centre.dailyCapacity,
      effectiveCapacity: centre.dailyCapacity,
      limitingResource: 'NONE',
      speedMultiplier: 1.0,
      machineOperational: true,
    };

    const capacityAnalysis = calculateEffectiveCapacity(cap);
    const baseAvgInfo = computeAverageProcessingMinutes({
      records: recentRecords,
      fallbackMinutes: centre.defaultAvgMinutes,
    });
    const adjustedAvgMinutes = computeAdjustedProcessingMinutes({
      baseAvgMinutes: baseAvgInfo.avgMinutes,
      speedMultiplier: cap.speedMultiplier,
      baselineCapacity: cap.baselineDailyCapacity,
      effectiveCapacity: capacityAnalysis.effectiveCapacity,
    });

    const currentlyServing =
      tokens.find((t) => t.status === 'PROCESSING') ||
      tokens.find((t) => t.status === 'CALLED') ||
      null;

    return res.json({
      success: true,
      queueDate,
      centre: {
        ...centre,
        capacity: { ...cap, ...capacityAnalysis },
      },
      etaEngine: {
        ...baseAvgInfo,
        adjustedAvgMinutes,
        speedMultiplier: cap.speedMultiplier,
      },
      currentlyServing,
      tokens,
      simulationEvents,
    });
  } catch (err) {
    next(err);
  }
}

async function callNextFarmer(req, res, next) {
  try {
    const centreId = resolveCentreId(req);
    const queueDate = req.body?.queueDate || getTodayDateString();

    const result = await prisma.$transaction(async (tx) => {
      // Lock centre row to serialize concurrent callNextFarmer / startProcessingToken requests
      await tx.$queryRaw`SELECT id FROM "ProcurementCentre" WHERE id = ${centreId} FOR UPDATE`;

      const centre = await tx.procurementCentre.findUnique({
        where: { id: centreId },
        include: { capacity: true },
      });

      if (!centre) throw new AppError('Centre not found.', 404);
      if (centre.isTemporarilyClosed) {
        throw new AppError('Cannot call next farmer while centre is temporarily closed.', 400);
      }
      if (centre.capacity && centre.capacity.effectiveCapacity <= 0) {
        throw new AppError('Cannot call next farmer while effective capacity is 0.', 400);
      }

      const activeInDesk = await tx.queueToken.findFirst({
        where: {
          centreId,
          queueDate,
          status: { in: ['CALLED', 'PROCESSING'] },
        },
      });

      if (activeInDesk) {
        throw new AppError(
          `Token ${activeInDesk.tokenCode} is currently ${activeInDesk.status}. Complete or process it before calling the next farmer.`,
          400
        );
      }

      const nextToken = await tx.queueToken.findFirst({
        where: { centreId, queueDate, status: 'WAITING' },
        include: { booking: true },
        orderBy: { tokenNumber: 'asc' },
      });

      if (!nextToken) {
        throw new AppError('No waiting farmers left in the queue for this date.', 404);
      }

      const updated = await tx.queueToken.update({
        where: { id: nextToken.id },
        data: { status: 'CALLED', calledAt: new Date() },
      });

      await createNotification(
        {
          userId: nextToken.booking.farmerId,
          bookingId: nextToken.bookingId,
          centreId,
          type: 'TOKEN_UPDATE',
          title: `Your Turn Next — Token ${nextToken.tokenCode} Called!`,
          message: `${centre.name}: Please report to the entry gate now. Token ${nextToken.tokenCode} has been called.`,
          isDemo: nextToken.isDemo,
        },
        tx
      );

      await recalculateCentreQueueEtas(centreId, queueDate, { notifyOnShift: false }, tx);

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'QUEUE_CALL_NEXT',
          entityType: 'QueueToken',
          entityId: updated.id,
          details: { tokenCode: updated.tokenCode, centreId, queueDate },
          isDemo: updated.isDemo,
        },
        tx
      );

      return updated;
    });

    return res.json({
      success: true,
      message: `Called token ${result.tokenCode}.`,
      token: result,
    });
  } catch (err) {
    next(err);
  }
}

async function startProcessingToken(req, res, next) {
  try {
    const tokenId = parsePositiveIntId(req.params.tokenId, 'token ID');

    const updated = await prisma.$transaction(async (tx) => {
      const initialToken = await assertTokenBelongsToOperator(req, tokenId, tx);

      // Lock centre row and re-read token to serialize concurrent queue state transitions
      await tx.$queryRaw`SELECT id FROM "ProcurementCentre" WHERE id = ${initialToken.centreId} FOR UPDATE`;
      const token = await assertTokenBelongsToOperator(req, tokenId, tx);

      if (token.centre.isTemporarilyClosed) {
        throw new AppError('Centre is temporarily closed. Reopen it before processing.', 400);
      }

      if (token.centre.capacity && token.centre.capacity.effectiveCapacity <= 0) {
        throw new AppError('Cannot start processing while effective capacity is 0.', 400);
      }

      if (!['WAITING', 'CALLED'].includes(token.status)) {
        throw new AppError(`Cannot start processing a token in status ${token.status}.`, 400);
      }

      const anotherProcessing = await tx.queueToken.findFirst({
        where: {
          centreId: token.centreId,
          queueDate: token.queueDate,
          status: 'PROCESSING',
          id: { not: token.id },
        },
      });
      if (anotherProcessing) {
        throw new AppError(
          `Token ${anotherProcessing.tokenCode} is already processing. Complete it first.`,
          400
        );
      }

      const now = new Date();
      const upd = await tx.queueToken.update({
        where: { id: token.id },
        data: {
          status: 'PROCESSING',
          calledAt: token.calledAt || now,
          startedAt: now,
        },
      });

      await tx.booking.update({
        where: { id: token.bookingId },
        data: { status: 'IN_PROGRESS' },
      });

      await tx.procurementTracking.create({
        data: {
          bookingId: token.bookingId,
          stage: 'GATE',
          status: 'IN_PROGRESS',
          notes: 'Farmer checked in at Gate; procurement processing started.',
          updatedById: req.user.id,
          isDemo: token.isDemo,
        },
      });

      await createNotification(
        {
          userId: token.booking.farmerId,
          bookingId: token.bookingId,
          centreId: token.centreId,
          type: 'STAGE_UPDATE',
          title: `Processing Started — Token ${token.tokenCode}`,
          message: `${token.centre.name}: You are now at the Gate stage. Follow live progress on your dashboard.`,
          isDemo: token.isDemo,
        },
        tx
      );

      await recalculateCentreQueueEtas(
        token.centreId,
        token.queueDate,
        { notifyOnShift: false },
        tx
      );

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'QUEUE_START_PROCESSING',
          entityType: 'QueueToken',
          entityId: token.id,
          details: { tokenCode: token.tokenCode, centreId: token.centreId },
          isDemo: token.isDemo,
        },
        tx
      );

      return upd;
    });

    return res.json({
      success: true,
      message: `Started processing token ${updated.tokenCode}.`,
      token: updated,
    });
  } catch (err) {
    next(err);
  }
}

async function updateProcurementStage(req, res, next) {
  try {
    const tokenId = parsePositiveIntId(req.params.tokenId, 'token ID');
    const { stage, status, notes } = req.validated;

    const event = await prisma.$transaction(async (tx) => {
      const token = await assertTokenBelongsToOperator(req, tokenId, tx);

      const existingEvents = await tx.procurementTracking.findMany({
        where: { bookingId: token.bookingId },
        orderBy: { createdAt: 'asc' },
      });

      validateStageTransition({
        tokenStatus: token.status,
        existingEvents,
        targetStage: stage,
        targetStatus: status,
      });

      const stageNote =
        stage === 'PAYMENT'
          ? `${notes ? `${notes} ` : ''}[Simulated Payment Update — Demo Only, not a real government disbursement]`
          : notes || `${stage.replace('_', ' ')} marked ${status.toLowerCase()}.`;

      const tracking = await tx.procurementTracking.create({
        data: {
          bookingId: token.bookingId,
          stage,
          status,
          notes: stageNote,
          updatedById: req.user.id,
          isDemo: token.isDemo,
        },
      });

      await createNotification(
        {
          userId: token.booking.farmerId,
          bookingId: token.bookingId,
          centreId: token.centreId,
          type: 'STAGE_UPDATE',
          title: `Stage Update: ${stage.replace('_', ' ')} (${status})`,
          message: `Token ${token.tokenCode} at ${token.centre.name}: ${stageNote}`,
          isDemo: token.isDemo,
        },
        tx
      );

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'PROCUREMENT_STAGE_UPDATED',
          entityType: 'ProcurementTracking',
          entityId: tracking.id,
          details: { tokenCode: token.tokenCode, stage, status },
          isDemo: token.isDemo,
        },
        tx
      );

      return tracking;
    });

    return res.json({
      success: true,
      message: `Updated stage ${stage} to ${status}.`,
      trackingEvent: event,
    });
  } catch (err) {
    next(err);
  }
}

async function completeProcessingToken(req, res, next) {
  try {
    const tokenId = parsePositiveIntId(req.params.tokenId, 'token ID');
    const { durationMinutes, notes } = req.validated;

    const result = await prisma.$transaction(async (tx) => {
      const token = await assertTokenBelongsToOperator(req, tokenId, tx);

      if (token.status !== 'PROCESSING') {
        throw new AppError('Only a token currently in PROCESSING can be completed.', 400);
      }

      const completedAt = new Date();
      const startedAt = token.startedAt || completedAt;
      const computedDuration = Math.max(
        1,
        Number(((completedAt.getTime() - startedAt.getTime()) / 60000).toFixed(2))
      );
      const finalDuration = durationMinutes ?? computedDuration;

      const updatedToken = await tx.queueToken.update({
        where: { id: token.id },
        data: {
          status: 'COMPLETED',
          completedAt,
          estimatedWaitMinutes: 0,
        },
      });

      await tx.booking.update({
        where: { id: token.bookingId },
        data: { status: 'COMPLETED' },
      });

      const processingRecord = await tx.processingRecord.create({
        data: {
          tokenId: token.id,
          centreId: token.centreId,
          operatorId: req.user.id,
          startedAt,
          completedAt,
          durationMinutes: finalDuration,
          notes: notes || null,
          isDemo: token.isDemo,
        },
      });

      // Ensure final simulated payment stage is recorded if operator jumped directly to Complete
      const paymentDone = await tx.procurementTracking.findFirst({
        where: { bookingId: token.bookingId, stage: 'PAYMENT', status: 'COMPLETED' },
      });
      if (!paymentDone) {
        await tx.procurementTracking.create({
          data: {
            bookingId: token.bookingId,
            stage: 'PAYMENT',
            status: 'COMPLETED',
            notes: 'Procurement completed [Simulated Payment — Demo Only, not a real government payment].',
            updatedById: req.user.id,
            isDemo: token.isDemo,
          },
        });
      }

      await createNotification(
        {
          userId: token.booking.farmerId,
          bookingId: token.bookingId,
          centreId: token.centreId,
          type: 'STAGE_UPDATE',
          title: `Procurement Completed — Token ${token.tokenCode}`,
          message: `${token.centre.name}: Processing completed in ${finalDuration} min (simulated demo receipt recorded).`,
          isDemo: token.isDemo,
        },
        tx
      );

      await recalculateCentreQueueEtas(
        token.centreId,
        token.queueDate,
        {
          notifyOnShift: true,
          minShiftMinutes: 5,
          reasonMessage: `Token ${token.tokenCode} completed`,
        },
        tx
      );

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'QUEUE_COMPLETE_PROCESSING',
          entityType: 'QueueToken',
          entityId: token.id,
          details: { tokenCode: token.tokenCode, durationMinutes: finalDuration },
          isDemo: token.isDemo,
        },
        tx
      );

      return { updatedToken, processingRecord };
    });

    return res.json({
      success: true,
      message: `Completed token ${result.updatedToken.tokenCode} (${result.processingRecord.durationMinutes} min recorded). Queue ETAs updated.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  STAGES_ORDER,
  validateStageTransition,
  updateStageSchema,
  completeTokenSchema,
  getCentreQueueOverview,
  callNextFarmer,
  startProcessingToken,
  updateProcurementStage,
  completeProcessingToken,
};
