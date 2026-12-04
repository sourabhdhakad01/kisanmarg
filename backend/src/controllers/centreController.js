const { z } = require('zod');
const prisma = require('../config/prisma');
const { AppError } = require('../middleware/errorHandler');
const { parsePositiveIntId } = require('../middleware/validate');
const { calculateEffectiveCapacity, upsertCentreCapacity } = require('../services/capacityService');
const {
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  recalculateCentreQueueEtas,
} = require('../services/etaService');
const { ensureSlotsForDate } = require('../services/slotService');
const { createNotification } = require('../services/notificationService');
const { getTodayDateString, parseTimeToMinutes } = require('../utils/dateTime');
const { recordAuditLog } = require('../utils/audit');

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const createCentreSchema = z
  .object({
    name: z.string().trim().min(3),
    code: z.string().trim().min(3).max(20),
    village: z.string().trim().min(2),
    district: z.string().trim().min(2),
    state: z.string().trim().min(2),
    address: z.string().trim().optional().nullable(),
    openTime: z.string().regex(TIME_HHMM_REGEX, 'Open time must be HH:mm (00:00-23:59)').default('09:00'),
    closeTime: z.string().regex(TIME_HHMM_REGEX, 'Close time must be HH:mm (00:00-23:59)').default('17:00'),
    dailyCapacity: z.coerce.number().int().min(1).max(1000).default(40),
    machineCapacity: z.coerce.number().int().min(0).max(1000).optional(),
    labourCapacity: z.coerce.number().int().min(0).max(1000).optional(),
    storageCapacity: z.coerce.number().int().min(0).max(1000).optional(),
    transportCapacity: z.coerce.number().int().min(0).max(1000).optional(),
    defaultAvgMinutes: z.coerce.number().min(1).max(120).default(5),
    arrivalBufferMinutes: z.coerce.number().int().min(0).max(120).default(15),
    isActive: z.boolean().optional().default(true),
  })
  .refine((d) => parseTimeToMinutes(d.openTime) < parseTimeToMinutes(d.closeTime), {
    message: 'Closing time must be after opening time',
    path: ['closeTime'],
  });

const updateCentreSchema = z.object({
  name: z.string().trim().min(3).optional(),
  village: z.string().trim().min(2).optional(),
  district: z.string().trim().min(2).optional(),
  state: z.string().trim().min(2).optional(),
  address: z.string().trim().optional().nullable(),
  openTime: z.string().regex(TIME_HHMM_REGEX, 'Open time must be HH:mm (00:00-23:59)').optional(),
  closeTime: z.string().regex(TIME_HHMM_REGEX, 'Close time must be HH:mm (00:00-23:59)').optional(),
  dailyCapacity: z.coerce.number().int().min(1).max(1000).optional(),
  machineCapacity: z.coerce.number().int().min(0).max(1000).optional(),
  labourCapacity: z.coerce.number().int().min(0).max(1000).optional(),
  storageCapacity: z.coerce.number().int().min(0).max(1000).optional(),
  transportCapacity: z.coerce.number().int().min(0).max(1000).optional(),
  defaultAvgMinutes: z.coerce.number().min(1).max(120).optional(),
  arrivalBufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
  isActive: z.boolean().optional(),
});

function parseQueryDate(rawDate) {
  if (rawDate === undefined || rawDate === null || rawDate === '') {
    return getTodayDateString();
  }
  const str = String(rawDate).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new AppError('Invalid date format. Expected YYYY-MM-DD.', 400);
  }
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new AppError('Invalid calendar date provided.', 400);
  }
  return str;
}

async function enrichCentreWithLiveStats(centre, dateStr) {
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

  const today = getTodayDateString();
  const [tokens, recentRecords, slots] = await Promise.all([
    prisma.queueToken.findMany({
      where: { centreId: centre.id, queueDate: dateStr },
      orderBy: { tokenNumber: 'asc' },
    }),
    prisma.processingRecord.findMany({
      where: { centreId: centre.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
    dateStr < today
      ? prisma.slot.findMany({
          where: { centreId: centre.id, slotDate: dateStr },
          orderBy: { startTime: 'asc' },
        })
      : ensureSlotsForDate(centre, dateStr),
  ]);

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

  const waitingCount = tokens.filter((t) => t.status === 'WAITING').length;
  const calledCount = tokens.filter((t) => t.status === 'CALLED').length;
  const processingCount = tokens.filter((t) => t.status === 'PROCESSING').length;
  const completedCount = tokens.filter((t) => t.status === 'COMPLETED').length;
  const totalTodayTokens = tokens.filter((t) => t.status !== 'CANCELLED').length;

  const activeSlots = slots.filter((s) => s.isActive);
  const availableSlotsCount = activeSlots.filter((s) => s.maxBookings - s.bookedCount > 0).length;
  const totalRemainingSlotSpots = activeSlots.reduce(
    (sum, s) => sum + Math.max(0, s.maxBookings - s.bookedCount),
    0
  );
  const estimatedNewWaitMinutes =
    centre.isTemporarilyClosed || adjustedAvgMinutes === null
      ? 0
      : Math.max(0, Math.round((waitingCount + calledCount) * adjustedAvgMinutes));

  return {
    ...centre,
    capacity: {
      ...cap,
      ...capacityAnalysis,
    },
    liveStats: {
      date: dateStr,
      currentlyServingToken: currentlyServing ? currentlyServing.tokenCode : null,
      waitingCount,
      calledCount,
      processingCount,
      completedCount,
      totalTodayTokens,
      availableSlotsCount,
      totalSlotsCount: activeSlots.length,
      totalRemainingSlotSpots,
      remainingDailyCapacity: Math.max(0, centre.dailyCapacity - totalTodayTokens),
      estimatedNewWaitMinutes,
      baseAvgMinutes: baseAvgInfo.avgMinutes,
      avgSource: baseAvgInfo.source,
      sampleCount: baseAvgInfo.sampleCount,
      adjustedAvgMinutes,
    },
  };
}

async function listCentres(req, res, next) {
  try {
    const includeInactive = req.user.role === 'ADMIN' || req.user.role === 'OPERATOR';
    const dateStr = parseQueryDate(req.query.date);

    const centres = await prisma.procurementCentre.findMany({
      where: includeInactive ? {} : { isActive: true },
      include: { capacity: true },
      orderBy: { id: 'asc' },
    });

    const enriched = await Promise.all(centres.map((c) => enrichCentreWithLiveStats(c, dateStr)));

    return res.json({
      success: true,
      centres: enriched,
    });
  } catch (err) {
    next(err);
  }
}

async function getCentreById(req, res, next) {
  try {
    const centreId = parsePositiveIntId(req.params.id, 'centre ID');
    const dateStr = parseQueryDate(req.query.date);

    const centre = await prisma.procurementCentre.findUnique({
      where: { id: centreId },
      include: { capacity: true },
    });

    if (!centre) {
      throw new AppError('Procurement centre not found.', 404);
    }

    const enriched = await enrichCentreWithLiveStats(centre, dateStr);
    return res.json({ success: true, centre: enriched });
  } catch (err) {
    next(err);
  }
}

async function getCentreSlots(req, res, next) {
  try {
    const centreId = parsePositiveIntId(req.params.id, 'centre ID');
    const slotDate = parseQueryDate(req.query.date);

    const centre = await prisma.procurementCentre.findUnique({
      where: { id: centreId },
    });

    if (!centre) {
      throw new AppError('Procurement centre not found.', 404);
    }

    const slots =
      slotDate < getTodayDateString()
        ? await prisma.slot.findMany({
            where: { centreId: centre.id, slotDate },
            orderBy: { startTime: 'asc' },
          })
        : await ensureSlotsForDate(centre, slotDate);

    return res.json({
      success: true,
      slotDate,
      centre: {
        id: centre.id,
        name: centre.name,
        isActive: centre.isActive,
        isTemporarilyClosed: centre.isTemporarilyClosed,
        closureReason: centre.closureReason,
      },
      slots: slots.map((s) => ({
        ...s,
        availableSpots: Math.max(0, s.maxBookings - s.bookedCount),
      })),
    });
  } catch (err) {
    next(err);
  }
}

async function createCentre(req, res, next) {
  try {
    const data = req.validated;
    const today = getTodayDateString();

    const created = await prisma.$transaction(async (tx) => {
      const centre = await tx.procurementCentre.create({
        data: {
          name: data.name,
          code: data.code.toUpperCase(),
          village: data.village,
          district: data.district,
          state: data.state,
          address: data.address || null,
          openTime: data.openTime,
          closeTime: data.closeTime,
          dailyCapacity: data.dailyCapacity,
          defaultAvgMinutes: data.defaultAvgMinutes,
          arrivalBufferMinutes: data.arrivalBufferMinutes,
          isActive: data.isActive,
          isDemo: false,
        },
      });

      await upsertCentreCapacity(
        centre.id,
        {
          baselineDailyCapacity: data.dailyCapacity,
          machineCapacity: data.machineCapacity ?? data.dailyCapacity,
          labourCapacity: data.labourCapacity ?? data.dailyCapacity,
          storageCapacity: data.storageCapacity ?? data.dailyCapacity,
          transportCapacity: data.transportCapacity ?? data.dailyCapacity,
        },
        tx
      );

      await ensureSlotsForDate(centre, today, tx);

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'CENTRE_CREATED',
          entityType: 'ProcurementCentre',
          entityId: centre.id,
          details: { name: centre.name, code: centre.code, dailyCapacity: centre.dailyCapacity },
        },
        tx
      );

      return tx.procurementCentre.findUnique({
        where: { id: centre.id },
        include: { capacity: true },
      });
    });

    const enriched = await enrichCentreWithLiveStats(created, today);
    return res.status(201).json({
      success: true,
      message: 'Procurement centre created successfully.',
      centre: enriched,
    });
  } catch (err) {
    next(err);
  }
}

async function updateCentre(req, res, next) {
  try {
    const centreId = parsePositiveIntId(req.params.id, 'centre ID');
    const data = req.validated;

    if (req.user.role === 'OPERATOR' && (!req.user.assignedCentreId || req.user.assignedCentreId !== centreId)) {
      throw new AppError('Operators can only configure their own assigned procurement centre.', 403);
    }

    const today = getTodayDateString();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.procurementCentre.findUnique({
        where: { id: centreId },
        include: { capacity: true },
      });
      if (!existing) {
        throw new AppError('Procurement centre not found.', 404);
      }

      const effectiveOpen = data.openTime ?? existing.openTime;
      const effectiveClose = data.closeTime ?? existing.closeTime;
      if (parseTimeToMinutes(effectiveOpen) >= parseTimeToMinutes(effectiveClose)) {
        throw new AppError('Closing time must be after opening time.', 400);
      }

      const centreUpdates = {};
      for (const field of [
        'name',
        'village',
        'district',
        'state',
        'address',
        'openTime',
        'closeTime',
        'dailyCapacity',
        'defaultAvgMinutes',
        'arrivalBufferMinutes',
        'isActive',
      ]) {
        if (data[field] !== undefined) {
          centreUpdates[field] = data[field];
        }
      }

      const updatedCentre = await tx.procurementCentre.update({
        where: { id: centreId },
        data: centreUpdates,
      });

      const capUpdates = {};
      if (data.dailyCapacity !== undefined) capUpdates.baselineDailyCapacity = data.dailyCapacity;
      if (data.machineCapacity !== undefined) capUpdates.machineCapacity = data.machineCapacity;
      if (data.labourCapacity !== undefined) capUpdates.labourCapacity = data.labourCapacity;
      if (data.storageCapacity !== undefined) capUpdates.storageCapacity = data.storageCapacity;
      if (data.transportCapacity !== undefined) capUpdates.transportCapacity = data.transportCapacity;

      const { analysis } = await upsertCentreCapacity(centreId, capUpdates, tx);

      const etaSummary = await recalculateCentreQueueEtas(
        centreId,
        today,
        {
          notifyOnShift: true,
          minShiftMinutes: 5,
          reasonMessage: analysis.isConstrained
            ? `Capacity constrained by ${analysis.limitingResourceLabel}`
            : 'Centre capacity settings updated',
        },
        tx
      );

      if (analysis.isConstrained) {
        const waitingTokens = await tx.queueToken.findMany({
          where: { centreId, queueDate: today, status: 'WAITING' },
          include: { booking: true },
        });
        for (const t of waitingTokens) {
          await createNotification(
            {
              userId: t.booking.farmerId,
              bookingId: t.bookingId,
              centreId,
              type: 'DISRUPTION',
              title: `${updatedCentre.name}: Capacity Bottleneck Alert`,
              message: `${analysis.limitingResourceLabel} capacity reduced to ${analysis.effectiveCapacity}/day. Your updated ETA is ${t.estimatedWaitMinutes} min (recommended arrival: ${t.recommendedArrivalTime}).`,
              isDemo: t.isDemo,
            },
            tx
          );
        }
      }

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'CENTRE_UPDATED',
          entityType: 'ProcurementCentre',
          entityId: centreId,
          details: { centreUpdates, capUpdates, effectiveCapacity: analysis.effectiveCapacity },
          isDemo: existing.isDemo,
        },
        tx
      );

      const fresh = await tx.procurementCentre.findUnique({
        where: { id: centreId },
        include: { capacity: true },
      });

      return { fresh, etaSummary };
    });

    const enriched = await enrichCentreWithLiveStats(result.fresh, today);
    return res.json({
      success: true,
      message: 'Centre configuration updated and queue ETAs recalculated.',
      centre: enriched,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createCentreSchema,
  updateCentreSchema,
  listCentres,
  getCentreById,
  getCentreSlots,
  createCentre,
  updateCentre,
};
