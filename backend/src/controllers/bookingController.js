const { z } = require('zod');
const prisma = require('../config/prisma');
const { AppError } = require('../middleware/errorHandler');
const { parsePositiveIntId } = require('../middleware/validate');
const {
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  calculateFarmersAhead,
  buildEtaSnapshot,
  recalculateCentreQueueEtas,
} = require('../services/etaService');
const { calculateEffectiveCapacity } = require('../services/capacityService');
const { createNotification } = require('../services/notificationService');
const { getTodayDateString, parseTimeToMinutes } = require('../utils/dateTime');
const { recordAuditLog } = require('../utils/audit');

const createBookingSchema = z.object({
  centreId: z.coerce.number().int().positive(),
  slotId: z.coerce.number().int().positive(),
  cropType: z.string().trim().min(2).max(50).optional().default('Wheat'),
  estimatedQuantityQuintals: z.coerce.number().positive().max(500).optional().default(10),
});

const cancelBookingSchema = z.object({
  reason: z.string().trim().max(250).optional(),
});

const MAX_BOOKING_TX_RETRIES = 3;

function isRetryableTxConflict(err) {
  if (!err || !err.code) return false;
  if (err.code === 'P2034') return true;
  if (err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target || '');
    return target.includes('tokenNumber') || target.includes('QueueToken');
  }
  return false;
}

async function createBooking(req, res, next) {
  try {
    const { centreId, slotId, cropType, estimatedQuantityQuintals } = req.validated;
    const farmerId = req.user.id;

    let booking = null;
    for (let attempt = 1; attempt <= MAX_BOOKING_TX_RETRIES; attempt += 1) {
      try {
        booking = await prisma.$transaction(async (tx) => {
          // Row-level lock on centre serializes concurrent daily capacity checks and token numbering
          await tx.$queryRaw`SELECT id FROM "ProcurementCentre" WHERE id = ${centreId} FOR UPDATE`;

          const centre = await tx.procurementCentre.findUnique({
            where: { id: centreId },
            include: { capacity: true },
          });

          if (!centre || !centre.isActive) {
            throw new AppError('Selected procurement centre is not active.', 400);
          }

          if (centre.isTemporarilyClosed) {
            throw new AppError(
              `This centre is temporarily closed (${centre.closureReason || 'Operational disruption'}). Please choose another centre or try later.`,
              400
            );
          }

          const slot = await tx.slot.findUnique({ where: { id: slotId } });
          if (!slot || slot.centreId !== centreId || !slot.isActive) {
            throw new AppError('Selected time slot is unavailable.', 400);
          }

          const now = new Date();
          const today = getTodayDateString(now);
          if (slot.slotDate < today) {
            throw new AppError('Cannot book a slot for a past date.', 400);
          }
          if (slot.slotDate === today && slot.endTime) {
            const currentMin = now.getHours() * 60 + now.getMinutes();
            if (parseTimeToMinutes(slot.endTime) <= currentMin) {
              throw new AppError(
                'This time slot has already ended for today. Please choose an upcoming slot.',
                400
              );
            }
          }

          // Prevent duplicate active booking for same farmer at same centre on same date
          const duplicate = await tx.booking.findFirst({
            where: {
              farmerId,
              centreId,
              bookingDate: slot.slotDate,
              status: { in: ['CONFIRMED', 'IN_PROGRESS'] },
            },
          });

          if (duplicate) {
            throw new AppError(
              `You already have an active booking at ${centre.name} on ${slot.slotDate}. Cancel it first if you wish to rebook.`,
              409
            );
          }

          // Check daily total active bookings vs centre dailyCapacity (protected by centre FOR UPDATE lock)
          const activeDayBookings = await tx.booking.count({
            where: {
              centreId,
              bookingDate: slot.slotDate,
              status: { not: 'CANCELLED' },
            },
          });
          if (activeDayBookings >= centre.dailyCapacity) {
            throw new AppError('Centre daily booking capacity is full for this date.', 400);
          }

          // Atomic slot increment prevents slot-level overbooking
          const updatedSlot = await tx.slot.updateMany({
            where: {
              id: slotId,
              bookedCount: { lt: slot.maxBookings },
            },
            data: {
              bookedCount: { increment: 1 },
            },
          });

          if (updatedSlot.count === 0) {
            throw new AppError('This time slot just filled up. Please choose another available slot.', 409);
          }

          // Generate unique sequential token number per (centreId, queueDate)
          const lastToken = await tx.queueToken.findFirst({
            where: { centreId, queueDate: slot.slotDate },
            orderBy: { tokenNumber: 'desc' },
          });
          const nextTokenNumber = (lastToken?.tokenNumber || 0) + 1;
          const tokenCode = `T-${String(nextTokenNumber).padStart(3, '0')}`;

          const newBooking = await tx.booking.create({
            data: {
              farmerId,
              centreId,
              slotId,
              bookingDate: slot.slotDate,
              cropType,
              estimatedQuantityQuintals,
              status: 'CONFIRMED',
              isDemo: req.user.isDemo || centre.isDemo,
            },
          });

          const createdToken = await tx.queueToken.create({
            data: {
              bookingId: newBooking.id,
              centreId,
              queueDate: slot.slotDate,
              tokenNumber: nextTokenNumber,
              tokenCode,
              status: 'WAITING',
              isDemo: newBooking.isDemo,
            },
          });

          await tx.procurementTracking.create({
            data: {
              bookingId: newBooking.id,
              stage: 'GATE',
              status: 'PENDING',
              notes: 'Slot booked; awaiting arrival at procurement centre gate.',
              updatedById: farmerId,
              isDemo: newBooking.isDemo,
            },
          });

          const etaSummary = await recalculateCentreQueueEtas(
            centreId,
            slot.slotDate,
            { notifyOnShift: false },
            tx
          );

          const myTokenData = etaSummary?.updatedTokens?.find((t) => t.id === createdToken.id);

          await createNotification(
            {
              userId: farmerId,
              bookingId: newBooking.id,
              centreId,
              type: 'BOOKING_CONFIRMED',
              title: `Slot Booked — Token ${tokenCode}`,
              message: `Confirmed at ${centre.name} on ${slot.slotDate} (${slot.startTime}–${slot.endTime}). Token: ${tokenCode}. Estimated wait: ${
                myTokenData?.estimatedWaitMinutes ?? 0
              } min. Recommended arrival: ${myTokenData?.recommendedArrivalTime ?? slot.startTime}.`,
              isDemo: newBooking.isDemo,
            },
            tx
          );

          await recordAuditLog(
            {
              userId: farmerId,
              role: req.user.role,
              action: 'BOOKING_CREATED',
              entityType: 'Booking',
              entityId: newBooking.id,
              details: { centreId, slotId, tokenCode, bookingDate: slot.slotDate },
              isDemo: newBooking.isDemo,
            },
            tx
          );

          return tx.booking.findUnique({
            where: { id: newBooking.id },
            include: {
              centre: { include: { capacity: true } },
              slot: true,
              queueToken: true,
              trackingEvents: { orderBy: { createdAt: 'asc' } },
            },
          });
        });
        break;
      } catch (txErr) {
        if (attempt < MAX_BOOKING_TX_RETRIES && isRetryableTxConflict(txErr)) {
          continue;
        }
        throw txErr;
      }
    }

    return res.status(201).json({
      success: true,
      message: `Booking confirmed! Your token is ${booking.queueToken.tokenCode}.`,
      booking,
    });
  } catch (err) {
    next(err);
  }
}

async function getMyBookings(req, res, next) {
  try {
    const farmerId = req.user.id;

    const bookings = await prisma.booking.findMany({
      where: { farmerId },
      include: {
        centre: { include: { capacity: true } },
        slot: true,
        queueToken: true,
        trackingEvents: {
          orderBy: { createdAt: 'asc' },
          include: {
            updatedBy: { select: { fullName: true, role: true } },
          },
        },
      },
      orderBy: [{ bookingDate: 'desc' }, { createdAt: 'desc' }],
    });

    // Attach real-time queue context (currently serving, farmers ahead, ETA explanation)
    const enriched = await Promise.all(
      bookings.map(async (b) => {
        if (!b.queueToken || b.status === 'CANCELLED' || b.status === 'COMPLETED') {
          return { ...b, liveQueue: null };
        }

        const activeTokens = await prisma.queueToken.findMany({
          where: {
            centreId: b.centreId,
            queueDate: b.bookingDate,
            status: { in: ['WAITING', 'CALLED', 'PROCESSING'] },
          },
          orderBy: { tokenNumber: 'asc' },
        });

        const recentRecords = await prisma.processingRecord.findMany({
          where: { centreId: b.centreId },
          orderBy: { createdAt: 'desc' },
          take: 10,
        });

        const cap = b.centre.capacity || {
          baselineDailyCapacity: b.centre.dailyCapacity,
          machineCapacity: b.centre.dailyCapacity,
          labourCapacity: b.centre.dailyCapacity,
          storageCapacity: b.centre.dailyCapacity,
          transportCapacity: b.centre.dailyCapacity,
          speedMultiplier: 1.0,
        };
        const capAnalysis = calculateEffectiveCapacity(cap);
        const baseAvgInfo = computeAverageProcessingMinutes({
          records: recentRecords,
          fallbackMinutes: b.centre.defaultAvgMinutes,
        });
        const adjustedAvgMinutes = computeAdjustedProcessingMinutes({
          baseAvgMinutes: baseAvgInfo.avgMinutes,
          speedMultiplier: cap.speedMultiplier,
          baselineCapacity: cap.baselineDailyCapacity,
          effectiveCapacity: capAnalysis.effectiveCapacity,
        });

        const servingToken =
          activeTokens.find((t) => t.status === 'PROCESSING') ||
          activeTokens.find((t) => t.status === 'CALLED') ||
          null;

        const farmersAhead = calculateFarmersAhead(activeTokens, b.queueToken);

        const etaSnapshot = buildEtaSnapshot({
          farmersAhead,
          adjustedAvgMinutes,
          baseAvgInfo,
          capacityInfo: { ...capAnalysis, speedMultiplier: cap.speedMultiplier },
          centre: b.centre,
          queueDate: b.bookingDate,
          slotStartTime: b.slot?.startTime,
        });

        return {
          ...b,
          liveQueue: {
            nowServingToken: servingToken ? servingToken.tokenCode : 'Waiting to start',
            farmersAhead,
            queueTotalActive: activeTokens.length,
            estimatedWaitMinutes: etaSnapshot.estimatedWaitMinutes,
            recommendedArrivalTime: etaSnapshot.recommendedArrivalTime,
            isPaused: etaSnapshot.isPaused,
            formulaText: etaSnapshot.formulaText,
            capacityWarnings: capAnalysis.warnings,
            limitingResource: capAnalysis.limitingResourceLabel,
          },
        };
      })
    );

    return res.json({
      success: true,
      bookings: enriched,
    });
  } catch (err) {
    next(err);
  }
}

async function cancelBooking(req, res, next) {
  try {
    const bookingId = parsePositiveIntId(req.params.id, 'booking ID');
    const reason = (req.validated?.reason ?? req.body?.reason ?? '').trim() || 'Cancelled by farmer';

    const cancelled = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { queueToken: true, centre: true },
      });

      if (!booking) {
        throw new AppError('Booking not found.', 404);
      }

      if (booking.farmerId !== req.user.id && req.user.role !== 'ADMIN') {
        throw new AppError('You can only cancel your own bookings.', 403);
      }

      if (booking.status !== 'CONFIRMED' || booking.queueToken?.status !== 'WAITING') {
        throw new AppError(
          'Only waiting bookings that have not yet been called can be cancelled.',
          400
        );
      }

      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: { status: 'CANCELLED', cancelledReason: reason },
      });

      if (booking.queueToken) {
        await tx.queueToken.update({
          where: { id: booking.queueToken.id },
          data: { status: 'CANCELLED' },
        });
      }

      await tx.slot.updateMany({
        where: { id: booking.slotId, bookedCount: { gt: 0 } },
        data: { bookedCount: { decrement: 1 } },
      });

      await createNotification(
        {
          userId: booking.farmerId,
          bookingId: booking.id,
          centreId: booking.centreId,
          type: 'BOOKING_CANCELLED',
          title: `Booking Cancelled (${booking.queueToken?.tokenCode || ''})`,
          message: `Your slot at ${booking.centre.name} on ${booking.bookingDate} has been cancelled.`,
          isDemo: booking.isDemo,
        },
        tx
      );

      await recalculateCentreQueueEtas(
        booking.centreId,
        booking.bookingDate,
        {
          notifyOnShift: true,
          minShiftMinutes: 5,
          reasonMessage: 'An earlier booking was cancelled',
        },
        tx
      );

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: 'BOOKING_CANCELLED',
          entityType: 'Booking',
          entityId: booking.id,
          details: { reason, tokenCode: booking.queueToken?.tokenCode },
          isDemo: booking.isDemo,
        },
        tx
      );

      return updatedBooking;
    });

    return res.json({
      success: true,
      message: 'Booking cancelled and queue ETAs updated.',
      booking: cancelled,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createBookingSchema,
  cancelBookingSchema,
  createBooking,
  getMyBookings,
  cancelBooking,
};
