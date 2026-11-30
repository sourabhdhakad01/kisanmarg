const { z } = require('zod');
const prisma = require('../config/prisma');
const { AppError } = require('../middleware/errorHandler');
const { upsertCentreCapacity } = require('../services/capacityService');
const { recalculateCentreQueueEtas } = require('../services/etaService');
const { createNotification } = require('../services/notificationService');
const { getTodayDateString } = require('../utils/dateTime');
const { recordAuditLog } = require('../utils/audit');

const simulationSchema = z.object({
  centreId: z.coerce.number().int().positive(),
  eventType: z.enum([
    'SPEED_CHANGE',
    'MACHINE_BREAKDOWN',
    'MACHINE_RESTORED',
    'LABOUR_SHORTAGE',
    'STORAGE_REDUCED',
    'TRANSPORT_DISRUPTION',
    'CENTRE_CLOSED',
    'CENTRE_REOPENED',
  ]),
  value: z.coerce.number().optional(),
  reason: z.string().trim().max(250).optional(),
});

async function triggerSimulation(req, res, next) {
  try {
    const { centreId, eventType, value, reason } = req.validated;

    if (
      req.user.role === 'OPERATOR' &&
      req.user.assignedCentreId &&
      req.user.assignedCentreId !== centreId
    ) {
      throw new AppError('Operators can only run simulations on their assigned centre.', 403);
    }

    const today = getTodayDateString();

    const output = await prisma.$transaction(async (tx) => {
      const centre = await tx.procurementCentre.findUnique({
        where: { id: centreId },
        include: { capacity: true },
      });

      if (!centre) {
        throw new AppError('Procurement centre not found.', 404);
      }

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

      const previousState = {
        isTemporarilyClosed: centre.isTemporarilyClosed,
        machineCapacity: cap.machineCapacity,
        labourCapacity: cap.labourCapacity,
        storageCapacity: cap.storageCapacity,
        transportCapacity: cap.transportCapacity,
        effectiveCapacity: cap.effectiveCapacity,
        limitingResource: cap.limitingResource,
        speedMultiplier: cap.speedMultiplier,
        machineOperational: cap.machineOperational,
      };

      const capUpdates = {};
      const centreUpdates = {};
      let description = '';
      let notifType = 'DISRUPTION';
      let notifTitle = '';
      let notifBody = '';

      const baseline = cap.baselineDailyCapacity || centre.dailyCapacity;

      switch (eventType) {
        case 'SPEED_CHANGE': {
          const speed = Math.max(0.25, Math.min(3.0, Number(value ?? 0.5)));
          capUpdates.speedMultiplier = speed;
          description = `[SIMULATED] Processing speed changed to ${speed}x (${reason || 'Demo speed adjustment'}).`;
          notifType = 'ETA_CHANGE';
          notifTitle = `${centre.name}: Processing Speed Changed (${speed}x)`;
          notifBody = `Simulated processing speed adjusted to ${speed}x. Queue ETAs have been recalculated.`;
          break;
        }
        case 'MACHINE_BREAKDOWN': {
          const degraded = Math.max(0, Math.min(baseline, Math.round(value ?? Math.floor(baseline * 0.25))));
          capUpdates.machineCapacity = degraded;
          capUpdates.machineOperational = false;
          description = `[SIMULATED] Machine breakdown occurred! Machine capacity dropped from ${cap.machineCapacity} to ${degraded}/day.`;
          notifType = 'DISRUPTION';
          notifTitle = `${centre.name}: Simulated Machine Breakdown`;
          notifBody = `Weighing/cleaning machine capacity dropped to ${degraded}/day. Queue wait times have been updated.`;
          break;
        }
        case 'MACHINE_RESTORED': {
          capUpdates.machineCapacity = baseline;
          capUpdates.machineOperational = true;
          description = `[SIMULATED] Machine restored to full capacity (${baseline}/day).`;
          notifType = 'CENTRE_REOPENED';
          notifTitle = `${centre.name}: Machine Restored`;
          notifBody = `Machinery is back online at full capacity (${baseline}/day). Your updated ETA is ready.`;
          break;
        }
        case 'LABOUR_SHORTAGE': {
          const reduced = Math.max(1, Math.min(baseline, Math.round(value ?? Math.floor(baseline * 0.4))));
          capUpdates.labourCapacity = reduced;
          description = `[SIMULATED] Labour shortage simulated. Labour capacity reduced to ${reduced}/day.`;
          notifType = 'DISRUPTION';
          notifTitle = `${centre.name}: Labour Shortage Alert (Simulated)`;
          notifBody = `Available loading labour dropped to ${reduced}/day, slowing queue throughput.`;
          break;
        }
        case 'STORAGE_REDUCED': {
          const reduced = Math.max(1, Math.min(baseline, Math.round(value ?? Math.floor(baseline * 0.35))));
          capUpdates.storageCapacity = reduced;
          description = `[SIMULATED] Warehouse storage reduced to ${reduced}/day.`;
          notifType = 'DISRUPTION';
          notifTitle = `${centre.name}: Storage Constraint Alert (Simulated)`;
          notifBody = `Available godown storage dropped to ${reduced}/day. Arrival times have been adjusted.`;
          break;
        }
        case 'TRANSPORT_DISRUPTION': {
          const reduced = Math.max(1, Math.min(baseline, Math.round(value ?? Math.floor(baseline * 0.3))));
          capUpdates.transportCapacity = reduced;
          description = `[SIMULATED] Dispatch transport disruption. Transport capacity reduced to ${reduced}/day.`;
          notifType = 'DISRUPTION';
          notifTitle = `${centre.name}: Transport Disruption (Simulated)`;
          notifBody = `Dispatch truck availability dropped to ${reduced}/day, creating a bottleneck.`;
          break;
        }
        case 'CENTRE_CLOSED': {
          centreUpdates.isTemporarilyClosed = true;
          centreUpdates.closureReason = reason || 'Simulated temporary operational closure';
          description = `[SIMULATED] Centre temporarily closed: ${centreUpdates.closureReason}.`;
          notifType = 'DISRUPTION';
          notifTitle = `${centre.name}: Temporarily Closed (Simulated)`;
          notifBody = `Operations are temporarily paused (${centreUpdates.closureReason}). Please do not travel until reopened.`;
          break;
        }
        case 'CENTRE_REOPENED': {
          centreUpdates.isTemporarilyClosed = false;
          centreUpdates.closureReason = null;
          capUpdates.machineCapacity = baseline;
          capUpdates.labourCapacity = baseline;
          capUpdates.storageCapacity = baseline;
          capUpdates.transportCapacity = baseline;
          capUpdates.speedMultiplier = 1.0;
          capUpdates.machineOperational = true;
          description = `[SIMULATED] Centre reopened and all capacities restored to baseline (${baseline}/day).`;
          notifType = 'CENTRE_REOPENED';
          notifTitle = `${centre.name}: Centre Reopened & Restored`;
          notifBody = `Operations have resumed at normal capacity (${baseline}/day). Check your updated recommended arrival time.`;
          break;
        }
      }

      if (Object.keys(centreUpdates).length > 0) {
        await tx.procurementCentre.update({ where: { id: centreId }, data: centreUpdates });
      }

      const { capacity: updatedCap, analysis } = await upsertCentreCapacity(centreId, capUpdates, tx);

      const etaSummary = await recalculateCentreQueueEtas(
        centreId,
        today,
        { notifyOnShift: false },
        tx
      );

      // Notify every farmer with an active waiting/called token today
      const affectedTokens = await tx.queueToken.findMany({
        where: {
          centreId,
          queueDate: today,
          status: { in: ['WAITING', 'CALLED'] },
        },
        include: { booking: true },
      });

      for (const token of affectedTokens) {
        const extra =
          centreUpdates.isTemporarilyClosed || analysis.effectiveCapacity === 0
            ? ''
            : ` Updated ETA for ${token.tokenCode}: ${token.estimatedWaitMinutes} min (Arrive: ${token.recommendedArrivalTime}).`;

        await createNotification(
          {
            userId: token.booking.farmerId,
            bookingId: token.bookingId,
            centreId,
            type: notifType,
            title: notifTitle,
            message: `${notifBody}${extra}`,
            isDemo: token.isDemo,
          },
          tx
        );
      }

      const newState = {
        isTemporarilyClosed:
          centreUpdates.isTemporarilyClosed !== undefined
            ? centreUpdates.isTemporarilyClosed
            : centre.isTemporarilyClosed,
        machineCapacity: updatedCap.machineCapacity,
        labourCapacity: updatedCap.labourCapacity,
        storageCapacity: updatedCap.storageCapacity,
        transportCapacity: updatedCap.transportCapacity,
        effectiveCapacity: updatedCap.effectiveCapacity,
        limitingResource: updatedCap.limitingResource,
        speedMultiplier: updatedCap.speedMultiplier,
        machineOperational: updatedCap.machineOperational,
      };

      const simEvent = await tx.simulationEvent.create({
        data: {
          centreId,
          triggeredById: req.user.id,
          eventType,
          description,
          previousState,
          newState,
          isSimulated: true,
          isDemo: centre.isDemo,
        },
      });

      await recordAuditLog(
        {
          userId: req.user.id,
          role: req.user.role,
          action: `SIMULATION_${eventType}`,
          entityType: 'ProcurementCentre',
          entityId: centreId,
          details: {
            description,
            affectedFarmersCount: affectedTokens.length,
            effectiveCapacity: updatedCap.effectiveCapacity,
            limitingResource: updatedCap.limitingResource,
          },
          isDemo: centre.isDemo,
        },
        tx
      );

      return {
        simEvent,
        capacity: { ...updatedCap, ...analysis },
        affectedFarmersCount: affectedTokens.length,
        adjustedAvgMinutes: etaSummary?.adjustedAvgMinutes,
      };
    });

    return res.json({
      success: true,
      message: `${output.simEvent.description} (${output.affectedFarmersCount} active farmer(s) notified).`,
      ...output,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  simulationSchema,
  triggerSimulation,
};
