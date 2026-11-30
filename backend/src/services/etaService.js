const prisma = require('../config/prisma');
const { computeRecommendedArrival, getTodayDateString } = require('../utils/dateTime');
const { calculateEffectiveCapacity } = require('./capacityService');
const { createNotification } = require('./notificationService');

const MIN_HISTORICAL_RECORDS = 3;

/**
 * Computes average processing time per farmer:
 * Uses rolling average from recent ProcessingRecord entries when >= 3 exist,
 * otherwise falls back to the centre's configured defaultAvgMinutes.
 */
function computeAverageProcessingMinutes({
  records = [],
  fallbackMinutes = 5,
  minRecordsRequired = MIN_HISTORICAL_RECORDS,
}) {
  if (records.length >= minRecordsRequired) {
    const sum = records.reduce((acc, r) => acc + Number(r.durationMinutes || 0), 0);
    const avg = Math.max(1, Number((sum / records.length).toFixed(2)));
    return {
      avgMinutes: avg,
      source: 'HISTORICAL_ROLLING',
      sampleCount: records.length,
    };
  }

  return {
    avgMinutes: Math.max(1, Number(fallbackMinutes || 5)),
    source: 'CONFIGURED_FALLBACK',
    sampleCount: records.length,
  };
}

/**
 * Adjusts processing time based on simulation speedMultiplier and capacity bottlenecks.
 * When Effective Capacity drops below baseline, service slows down proportionally.
 */
function computeAdjustedProcessingMinutes({
  baseAvgMinutes,
  speedMultiplier = 1.0,
  baselineCapacity = 40,
  effectiveCapacity = 40,
}) {
  if (effectiveCapacity <= 0) {
    return null; // Centre effectively halted
  }

  const safeSpeed = Math.max(0.2, Number(speedMultiplier || 1.0));
  const capacityFactor = Math.max(1, Number(baselineCapacity || 40) / Number(effectiveCapacity));
  return Number(((baseAvgMinutes / safeSpeed) * capacityFactor).toFixed(2));
}

function buildEtaSnapshot({
  farmersAhead,
  adjustedAvgMinutes,
  baseAvgInfo,
  capacityInfo,
  centre,
  queueDate,
  slotStartTime,
  now = new Date(),
}) {
  if (centre.isTemporarilyClosed || adjustedAvgMinutes === null) {
    return {
      isPaused: true,
      farmersAhead,
      estimatedWaitMinutes: 0,
      recommendedArrivalTime: 'Paused — Centre Temporarily Closed / Zero Capacity',
      formulaText: centre.isTemporarilyClosed
        ? 'Queue paused because centre is temporarily closed.'
        : 'Queue paused because effective capacity dropped to 0.',
    };
  }

  const estimatedWaitMinutes = Math.round(farmersAhead * adjustedAvgMinutes);
  const arrival = computeRecommendedArrival({
    queueDate,
    slotStartTime,
    estimatedWaitMinutes,
    arrivalBufferMinutes: centre.arrivalBufferMinutes ?? 15,
    openTime: centre.openTime,
    closeTime: centre.closeTime,
    now,
  });

  const sourceLabel =
    baseAvgInfo.source === 'HISTORICAL_ROLLING'
      ? `rolling average of last ${baseAvgInfo.sampleCount} completed farmers (${baseAvgInfo.avgMinutes} min)`
      : `configured demo fallback (${baseAvgInfo.avgMinutes} min, < ${MIN_HISTORICAL_RECORDS} historical records)`;

  const factorNote =
    capacityInfo.isConstrained || (capacityInfo.speedMultiplier && capacityInfo.speedMultiplier !== 1)
      ? ` Adjusted to ${adjustedAvgMinutes} min/farmer due to ${
          capacityInfo.isConstrained ? `${capacityInfo.limitingResourceLabel} bottleneck` : 'speed setting'
        }.`
      : '';

  const formulaText = `ETA = ${farmersAhead} farmers ahead × ${adjustedAvgMinutes} min/farmer = ${estimatedWaitMinutes} min (using ${sourceLabel}).${factorNote} Arrival includes ${
    centre.arrivalBufferMinutes ?? 15
  } min buffer within ${centre.openTime}–${centre.closeTime}.`;

  return {
    isPaused: false,
    farmersAhead,
    adjustedAvgMinutes,
    estimatedWaitMinutes,
    recommendedArrivalTime: arrival.display,
    formulaText,
  };
}

/**
 * Recalculates ETA & Recommended Arrival Time for all active tokens of a centre on a date.
 * Optionally sends in-app notifications when ETA shifts meaningfully or on disruptions.
 */
async function recalculateCentreQueueEtas(
  centreId,
  queueDate = getTodayDateString(),
  { notifyOnShift = false, minShiftMinutes = 5, reasonMessage = null } = {},
  tx = prisma
) {
  const centre = await tx.procurementCentre.findUnique({
    where: { id: centreId },
    include: { capacity: true },
  });

  if (!centre) return null;

  const cap = centre.capacity || {
    baselineDailyCapacity: centre.dailyCapacity,
    machineCapacity: centre.dailyCapacity,
    labourCapacity: centre.dailyCapacity,
    storageCapacity: centre.dailyCapacity,
    transportCapacity: centre.dailyCapacity,
    effectiveCapacity: centre.dailyCapacity,
    limitingResource: 'NONE',
    speedMultiplier: 1.0,
  };

  const capAnalysis = calculateEffectiveCapacity(cap);

  const recentRecords = await tx.processingRecord.findMany({
    where: { centreId },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });

  const baseAvgInfo = computeAverageProcessingMinutes({
    records: recentRecords,
    fallbackMinutes: centre.defaultAvgMinutes,
  });

  const adjustedAvgMinutes = computeAdjustedProcessingMinutes({
    baseAvgMinutes: baseAvgInfo.avgMinutes,
    speedMultiplier: cap.speedMultiplier,
    baselineCapacity: cap.baselineDailyCapacity,
    effectiveCapacity: capAnalysis.effectiveCapacity,
  });

  const activeTokens = await tx.queueToken.findMany({
    where: {
      centreId,
      queueDate,
      status: { in: ['WAITING', 'CALLED', 'PROCESSING'] },
    },
    include: {
      booking: {
        include: {
          slot: true,
        },
      },
    },
    orderBy: { tokenNumber: 'asc' },
  });

  const now = new Date();
  const updatedTokens = [];

  for (let i = 0; i < activeTokens.length; i += 1) {
    const token = activeTokens[i];
    // PROCESSING farmer has 0 ahead; CALLED/WAITING count active tokens strictly ahead of them
    const farmersAhead = token.status === 'PROCESSING' ? 0 : i;

    const eta = buildEtaSnapshot({
      farmersAhead,
      adjustedAvgMinutes,
      baseAvgInfo,
      capacityInfo: { ...capAnalysis, speedMultiplier: cap.speedMultiplier },
      centre,
      queueDate,
      slotStartTime: token.booking?.slot?.startTime,
      now,
    });

    const previousWait = token.estimatedWaitMinutes;
    const updated = await tx.queueToken.update({
      where: { id: token.id },
      data: {
        estimatedWaitMinutes: eta.estimatedWaitMinutes,
        recommendedArrivalTime: eta.recommendedArrivalTime,
      },
    });
    updatedTokens.push({ ...updated, farmersAhead, formulaText: eta.formulaText });

    if (notifyOnShift && token.status === 'WAITING') {
      const diff = eta.estimatedWaitMinutes - previousWait;
      if (Math.abs(diff) >= minShiftMinutes || eta.isPaused) {
        const direction = diff > 0 ? `increased by ${diff} min` : `decreased by ${Math.abs(diff)} min`;
        await createNotification(
          {
            userId: token.booking.farmerId,
            bookingId: token.bookingId,
            centreId,
            type: 'ETA_CHANGE',
            title: `Token ${token.tokenCode} ETA Updated`,
            message: eta.isPaused
              ? `${centre.name}: Queue is temporarily paused. ${reasonMessage || 'Please wait for updates.'}`
              : `${centre.name}: Your estimated wait ${direction} to ${eta.estimatedWaitMinutes} min. Recommended arrival: ${eta.recommendedArrivalTime}.${
                  reasonMessage ? ` (${reasonMessage})` : ''
                }`,
            isDemo: token.isDemo,
          },
          tx
        );
      }
    }
  }

  return {
    centre,
    capacityAnalysis: capAnalysis,
    baseAvgInfo,
    adjustedAvgMinutes,
    activeCount: activeTokens.length,
    updatedTokens,
  };
}

module.exports = {
  MIN_HISTORICAL_RECORDS,
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  buildEtaSnapshot,
  recalculateCentreQueueEtas,
};
