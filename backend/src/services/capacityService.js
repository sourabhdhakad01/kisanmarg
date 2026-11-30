const prisma = require('../config/prisma');

/**
 * Pure bottleneck & effective capacity calculator:
 * Effective Capacity = MIN(Machine, Labour, Storage, Transport).
 */
function calculateEffectiveCapacity({
  machineCapacity,
  labourCapacity,
  storageCapacity,
  transportCapacity,
  baselineDailyCapacity = 40,
}) {
  const resources = [
    { key: 'MACHINE', label: 'Machinery', value: Number(machineCapacity) },
    { key: 'LABOUR', label: 'Labour', value: Number(labourCapacity) },
    { key: 'STORAGE', label: 'Storage', value: Number(storageCapacity) },
    { key: 'TRANSPORT', label: 'Transport', value: Number(transportCapacity) },
  ];

  const minResource = resources.reduce((min, curr) => (curr.value < min.value ? curr : min), resources[0]);
  const effectiveCapacity = Math.max(0, minResource.value);

  const isConstrained = effectiveCapacity < baselineDailyCapacity;
  const limitingResource = isConstrained ? minResource.key : 'NONE';

  const warnings = [];
  for (const r of resources) {
    if (r.value === 0) {
      warnings.push(`${r.label} capacity is 0 — operations halted until restored.`);
    } else if (r.value < baselineDailyCapacity) {
      warnings.push(
        `${r.label} capacity (${r.value}/day) is below baseline (${baselineDailyCapacity}/day)${
          r.key === minResource.key ? ' [ACTIVE BOTTLENECK]' : ''
        }.`
      );
    }
  }

  return {
    effectiveCapacity,
    limitingResource,
    limitingResourceLabel: isConstrained ? minResource.label : 'None (Operating at full baseline)',
    isConstrained,
    warnings,
  };
}

async function upsertCentreCapacity(centreId, partialUpdates, tx = prisma) {
  const existing = await tx.centreCapacity.findUnique({ where: { centreId } });
  const centre = await tx.procurementCentre.findUnique({ where: { id: centreId } });

  const base = existing || {
    baselineDailyCapacity: centre ? centre.dailyCapacity : 40,
    machineCapacity: centre ? centre.dailyCapacity : 40,
    labourCapacity: centre ? centre.dailyCapacity : 40,
    storageCapacity: centre ? centre.dailyCapacity : 40,
    transportCapacity: centre ? centre.dailyCapacity : 40,
    speedMultiplier: 1.0,
    machineOperational: true,
  };

  const merged = {
    baselineDailyCapacity:
      partialUpdates.baselineDailyCapacity ?? base.baselineDailyCapacity,
    machineCapacity: partialUpdates.machineCapacity ?? base.machineCapacity,
    labourCapacity: partialUpdates.labourCapacity ?? base.labourCapacity,
    storageCapacity: partialUpdates.storageCapacity ?? base.storageCapacity,
    transportCapacity: partialUpdates.transportCapacity ?? base.transportCapacity,
    speedMultiplier: partialUpdates.speedMultiplier ?? base.speedMultiplier,
    machineOperational: partialUpdates.machineOperational ?? base.machineOperational,
  };

  const analysis = calculateEffectiveCapacity(merged);

  const record = await tx.centreCapacity.upsert({
    where: { centreId },
    create: {
      centreId,
      ...merged,
      effectiveCapacity: analysis.effectiveCapacity,
      limitingResource: analysis.limitingResource,
    },
    update: {
      ...merged,
      effectiveCapacity: analysis.effectiveCapacity,
      limitingResource: analysis.limitingResource,
    },
  });

  return { capacity: record, analysis };
}

module.exports = { calculateEffectiveCapacity, upsertCentreCapacity };
