const prisma = require('../config/prisma');
const { parseTimeToMinutes, minutesToHHMM } = require('../utils/dateTime');

/**
 * Generates default 2-hour booking windows between centre openTime and closeTime
 * for a given date if no slots exist yet. Distributes dailyCapacity across windows.
 */
async function ensureSlotsForDate(centre, slotDate, tx = prisma) {
  const existing = await tx.slot.findMany({
    where: { centreId: centre.id, slotDate },
    orderBy: { startTime: 'asc' },
  });

  if (existing.length > 0) {
    return existing;
  }

  const openMin = parseTimeToMinutes(centre.openTime || '09:00');
  const closeMin = parseTimeToMinutes(centre.closeTime || '17:00');
  const windowDuration = 120; // 2 hours per slot window

  const windows = [];
  for (let start = openMin; start < closeMin; start += windowDuration) {
    const end = Math.min(closeMin, start + windowDuration);
    if (end - start >= 30) {
      windows.push({
        startTime: minutesToHHMM(start),
        endTime: minutesToHHMM(end),
      });
    }
  }

  if (windows.length === 0) {
    windows.push({ startTime: centre.openTime, endTime: centre.closeTime });
  }

  const perSlotCap = Math.max(1, Math.ceil((centre.dailyCapacity || 40) / windows.length));

  await tx.slot.createMany({
    data: windows.map((w) => ({
      centreId: centre.id,
      slotDate,
      startTime: w.startTime,
      endTime: w.endTime,
      maxBookings: perSlotCap,
      bookedCount: 0,
      isActive: true,
      isDemo: centre.isDemo,
    })),
    skipDuplicates: true,
  });

  return tx.slot.findMany({
    where: { centreId: centre.id, slotDate },
    orderBy: { startTime: 'asc' },
  });
}

module.exports = { ensureSlotsForDate };
