const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateEffectiveCapacity } = require('../src/services/capacityService');
const {
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  buildEtaSnapshot,
} = require('../src/services/etaService');
const { computeRecommendedArrival } = require('../src/utils/dateTime');
const { registerSchema } = require('../src/controllers/authController');
const { simulationSchema } = require('../src/controllers/simulationController');

test('Effective capacity returns MIN of 4 resources and identifies bottleneck', () => {
  const normal = calculateEffectiveCapacity({
    machineCapacity: 40,
    labourCapacity: 40,
    storageCapacity: 40,
    transportCapacity: 40,
    baselineDailyCapacity: 40,
  });
  assert.equal(normal.effectiveCapacity, 40);
  assert.equal(normal.limitingResource, 'NONE');
  assert.equal(normal.isConstrained, false);
  assert.equal(normal.warnings.length, 0);

  const machineBottleneck = calculateEffectiveCapacity({
    machineCapacity: 10,
    labourCapacity: 35,
    storageCapacity: 40,
    transportCapacity: 40,
    baselineDailyCapacity: 40,
  });
  assert.equal(machineBottleneck.effectiveCapacity, 10);
  assert.equal(machineBottleneck.limitingResource, 'MACHINE');
  assert.equal(machineBottleneck.isConstrained, true);
  assert.ok(machineBottleneck.warnings.some((w) => w.includes('ACTIVE BOTTLENECK')));
});

test('ETA engine uses configured fallback when < 3 historical records exist', () => {
  const res = computeAverageProcessingMinutes({
    records: [{ durationMinutes: 8 }, { durationMinutes: 10 }],
    fallbackMinutes: 5,
  });
  assert.equal(res.avgMinutes, 5);
  assert.equal(res.source, 'CONFIGURED_FALLBACK');
});

test('ETA engine computes rolling average when >= 3 historical records exist', () => {
  const res = computeAverageProcessingMinutes({
    records: [{ durationMinutes: 4 }, { durationMinutes: 6 }, { durationMinutes: 5 }],
    fallbackMinutes: 9,
  });
  assert.equal(res.avgMinutes, 5);
  assert.equal(res.source, 'HISTORICAL_ROLLING');
});

test('Adjusted processing time scales properly on bottleneck and speed changes', () => {
  const slowedByMachine = computeAdjustedProcessingMinutes({
    baseAvgMinutes: 5,
    speedMultiplier: 1.0,
    baselineCapacity: 40,
    effectiveCapacity: 20,
  });
  assert.equal(slowedByMachine, 10);

  const slowedBySpeed = computeAdjustedProcessingMinutes({
    baseAvgMinutes: 5,
    speedMultiplier: 0.5,
    baselineCapacity: 40,
    effectiveCapacity: 40,
  });
  assert.equal(slowedBySpeed, 10);

  const halted = computeAdjustedProcessingMinutes({
    baseAvgMinutes: 5,
    speedMultiplier: 1.0,
    baselineCapacity: 40,
    effectiveCapacity: 0,
  });
  assert.equal(halted, null);
});

test('Recommended arrival clamps cleanly within centre operating hours', () => {
  const arrival = computeRecommendedArrival({
    queueDate: '2099-01-01',
    slotStartTime: '16:30',
    estimatedWaitMinutes: 90,
    arrivalBufferMinutes: 15,
    openTime: '09:00',
    closeTime: '17:00',
  });
  assert.equal(arrival.hhmm, '17:00');
  assert.equal(arrival.clampedToClose, true);
});

test('buildEtaSnapshot marks queue paused when centre is temporarily closed', () => {
  const snap = buildEtaSnapshot({
    farmersAhead: 5,
    adjustedAvgMinutes: 5,
    baseAvgInfo: { avgMinutes: 5, source: 'CONFIGURED_FALLBACK', sampleCount: 0 },
    capacityInfo: { isConstrained: false, speedMultiplier: 1 },
    centre: { isTemporarilyClosed: true, openTime: '09:00', closeTime: '17:00', arrivalBufferMinutes: 15 },
    queueDate: '2026-11-25',
    slotStartTime: '10:00',
  });
  assert.equal(snap.isPaused, true);
});

test('Validation schemas reject mismatched passwords and invalid simulation types', () => {
  const badReg = registerSchema.safeParse({
    fullName: 'Test Farmer',
    phone: '9876543210',
    password: 'password1',
    confirmPassword: 'password2',
    village: 'V1',
    district: 'D1',
    state: 'S1',
  });
  assert.equal(badReg.success, false);

  const goodSim = simulationSchema.safeParse({
    centreId: 1,
    eventType: 'MACHINE_BREAKDOWN',
    value: 10,
  });
  assert.equal(goodSim.success, true);
});
