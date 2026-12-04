const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const { calculateEffectiveCapacity } = require('../src/services/capacityService');
const {
  computeAverageProcessingMinutes,
  computeAdjustedProcessingMinutes,
  calculateFarmersAhead,
  buildEtaSnapshot,
} = require('../src/services/etaService');
const { createBooking } = require('../src/controllers/bookingController');
const {
  STAGES_ORDER,
  validateStageTransition,
  updateProcurementStage,
} = require('../src/controllers/operatorController');
const { getTodayDateString } = require('../src/utils/dateTime');

// ---------------------------------------------------------------------------
// 1. Capacity Service Tests
// ---------------------------------------------------------------------------
test('Capacity: baseline lower than all resource capacities caps effectiveCapacity at baseline', () => {
  const res = calculateEffectiveCapacity({
    baselineDailyCapacity: 40,
    machineCapacity: 60,
    labourCapacity: 50,
    storageCapacity: 55,
    transportCapacity: 50,
  });
  assert.equal(res.effectiveCapacity, 40);
  assert.equal(res.isConstrained, false);
  assert.equal(res.limitingResource, 'NONE');
  assert.equal(res.warnings.length, 0);
});

test('Capacity: one resource lower than baseline identifies bottleneck', () => {
  const res = calculateEffectiveCapacity({
    baselineDailyCapacity: 40,
    machineCapacity: 60,
    labourCapacity: 25,
    storageCapacity: 55,
    transportCapacity: 50,
  });
  assert.equal(res.effectiveCapacity, 25);
  assert.equal(res.isConstrained, true);
  assert.equal(res.limitingResource, 'LABOUR');
});

test('Capacity: zero capacity halts operations', () => {
  const res = calculateEffectiveCapacity({
    baselineDailyCapacity: 40,
    machineCapacity: 0,
    labourCapacity: 40,
    storageCapacity: 40,
    transportCapacity: 40,
  });
  assert.equal(res.effectiveCapacity, 0);
  assert.equal(res.isConstrained, true);
  assert.equal(res.limitingResource, 'MACHINE');
  assert.ok(res.warnings.some((w) => w.includes('operations halted')));
});

test('Capacity: missing, null, NaN, or negative values are handled safely', () => {
  const res = calculateEffectiveCapacity({
    baselineDailyCapacity: 40,
    machineCapacity: null,
    labourCapacity: undefined,
    storageCapacity: 'invalid',
    transportCapacity: -10,
  });
  assert.equal(res.effectiveCapacity, 0);
  assert.equal(res.isConstrained, true);
  assert.equal(Number.isNaN(res.effectiveCapacity), false);

  const zeroBaseline = calculateEffectiveCapacity({
    baselineDailyCapacity: null,
    machineCapacity: 20,
    labourCapacity: 20,
    storageCapacity: 20,
    transportCapacity: 20,
  });
  assert.equal(zeroBaseline.effectiveCapacity, 0);
  assert.equal(zeroBaseline.isConstrained, false);
  assert.equal(zeroBaseline.limitingResource, 'NONE');
});

// ---------------------------------------------------------------------------
// 2. ETA Engine & Queue Eligibility Tests
// ---------------------------------------------------------------------------
test('ETA: empty queue and single waiting farmer', () => {
  assert.equal(calculateFarmersAhead([], null), 0);

  const single = [{ id: 1, tokenNumber: 1, status: 'WAITING' }];
  assert.equal(calculateFarmersAhead(single, single[0]), 0);
});

test('ETA: processing farmer is NOT counted as waiting ahead', () => {
  const queue = [
    { id: 1, tokenNumber: 1, status: 'PROCESSING' },
    { id: 2, tokenNumber: 2, status: 'WAITING' },
    { id: 3, tokenNumber: 3, status: 'WAITING' },
  ];
  assert.equal(calculateFarmersAhead(queue, queue[0]), 0);
  assert.equal(calculateFarmersAhead(queue, queue[1]), 0);
  assert.equal(calculateFarmersAhead(queue, queue[2]), 1);
});

test('ETA: multiple waiting and called farmers with deterministic ordering', () => {
  const queue = [
    { id: 1, tokenNumber: 1, status: 'PROCESSING' },
    { id: 3, tokenNumber: 3, status: 'WAITING' },
    { id: 2, tokenNumber: 2, status: 'CALLED' },
    { id: 4, tokenNumber: 4, status: 'WAITING' },
  ];
  assert.equal(calculateFarmersAhead(queue, queue[2]), 0); // CALLED T-002
  assert.equal(calculateFarmersAhead(queue, queue[1]), 1); // WAITING T-003 (behind CALLED T-002)
  assert.equal(calculateFarmersAhead(queue, queue[3]), 2); // WAITING T-004
});

test('ETA: cancelled and completed tokens are excluded', () => {
  const queue = [
    { id: 1, tokenNumber: 1, status: 'COMPLETED' },
    { id: 2, tokenNumber: 2, status: 'CANCELLED' },
    { id: 3, tokenNumber: 3, status: 'PROCESSING' },
    { id: 4, tokenNumber: 4, status: 'WAITING' },
  ];
  assert.equal(calculateFarmersAhead(queue, queue[0]), 0);
  assert.equal(calculateFarmersAhead(queue, queue[1]), 0);
  assert.equal(calculateFarmersAhead(queue, queue[3]), 0);
});

test('ETA: missing service-rate data falls back safely without negative or NaN values', () => {
  const avg = computeAverageProcessingMinutes({
    records: [{ durationMinutes: null }, { durationMinutes: -5 }, { durationMinutes: 'bad' }],
    fallbackMinutes: null,
  });
  assert.equal(avg.source, 'CONFIGURED_FALLBACK');
  assert.equal(avg.avgMinutes, 5);

  const adj = computeAdjustedProcessingMinutes({
    baseAvgMinutes: avg.avgMinutes,
    speedMultiplier: 0,
    baselineCapacity: 40,
    effectiveCapacity: 40,
  });
  assert.ok(Number.isFinite(adj) && adj > 0);

  const snap = buildEtaSnapshot({
    farmersAhead: -3,
    adjustedAvgMinutes: adj,
    baseAvgInfo: avg,
    capacityInfo: { isConstrained: false, speedMultiplier: 1 },
    centre: { isTemporarilyClosed: false, openTime: '09:00', closeTime: '17:00', arrivalBufferMinutes: 15 },
    queueDate: '2099-01-01',
    slotStartTime: '10:00',
  });
  assert.equal(snap.farmersAhead, 0);
  assert.equal(snap.estimatedWaitMinutes, 0);
});

// ---------------------------------------------------------------------------
// 3. Concurrency-Safe Booking, Token Generation & Daily Capacity Tests
// ---------------------------------------------------------------------------
function createInMemoryBookingDb({ dailyCapacity = 40, slotMax = 10 } = {}) {
  const today = getTodayDateString();
  const state = {
    centres: [
      { id: 1, name: 'Indore Mandi', isActive: true, isTemporarilyClosed: false, dailyCapacity, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', arrivalBufferMinutes: 15, isDemo: false, capacity: null },
      { id: 2, name: 'Sehore Mandi', isActive: true, isTemporarilyClosed: false, dailyCapacity, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', arrivalBufferMinutes: 15, isDemo: false, capacity: null },
    ],
    slots: [
      { id: 101, centreId: 1, slotDate: today, startTime: '09:00', endTime: '23:59', maxBookings: slotMax, bookedCount: 0, isActive: true },
      { id: 102, centreId: 1, slotDate: '2099-12-31', startTime: '09:00', endTime: '11:00', maxBookings: slotMax, bookedCount: 0, isActive: true },
      { id: 201, centreId: 2, slotDate: today, startTime: '09:00', endTime: '23:59', maxBookings: slotMax, bookedCount: 0, isActive: true },
    ],
    bookings: [],
    queueTokens: [],
    tracking: [],
    notifications: [],
    auditLogs: [],
    nextId: 1,
  };

  let lockChain = Promise.resolve();

  function cloneState() {
    return JSON.parse(JSON.stringify(state));
  }

  function makeTx(draft) {
    return {
      $queryRaw: async () => [{ id: 1 }],
      procurementCentre: {
        findUnique: async ({ where }) => draft.centres.find((c) => c.id === where.id) || null,
      },
      slot: {
        findUnique: async ({ where }) => draft.slots.find((s) => s.id === where.id) || null,
        updateMany: async ({ where, data }) => {
          const slot = draft.slots.find(
            (s) => s.id === where.id && (where.bookedCount?.lt === undefined || s.bookedCount < where.bookedCount.lt)
          );
          if (!slot) return { count: 0 };
          slot.bookedCount += data.bookedCount.increment;
          return { count: 1 };
        },
      },
      booking: {
        findFirst: async ({ where }) =>
          draft.bookings.find(
            (b) =>
              b.farmerId === where.farmerId &&
              b.centreId === where.centreId &&
              b.bookingDate === where.bookingDate &&
              where.status.in.includes(b.status)
          ) || null,
        count: async ({ where }) =>
          draft.bookings.filter(
            (b) => b.centreId === where.centreId && b.bookingDate === where.bookingDate && b.status !== where.status.not
          ).length,
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.bookings.push(rec);
          return rec;
        },
        findUnique: async ({ where }) => {
          const b = draft.bookings.find((x) => x.id === where.id);
          if (!b) return null;
          return {
            ...b,
            centre: draft.centres.find((c) => c.id === b.centreId),
            slot: draft.slots.find((s) => s.id === b.slotId),
            queueToken: draft.queueTokens.find((t) => t.bookingId === b.id),
            trackingEvents: draft.tracking.filter((tr) => tr.bookingId === b.id),
          };
        },
      },
      queueToken: {
        findFirst: async ({ where, orderBy }) => {
          const list = draft.queueTokens.filter((t) => t.centreId === where.centreId && t.queueDate === where.queueDate);
          list.sort((a, b) => (orderBy.tokenNumber === 'desc' ? b.tokenNumber - a.tokenNumber : a.tokenNumber - b.tokenNumber));
          return list[0] || null;
        },
        findMany: async ({ where }) =>
          draft.queueTokens
            .filter(
              (t) =>
                t.centreId === where.centreId &&
                t.queueDate === where.queueDate &&
                where.status.in.includes(t.status)
            )
            .map((t) => {
              const b = draft.bookings.find((bk) => bk.id === t.bookingId);
              const s = draft.slots.find((sl) => sl.id === b?.slotId);
              return { ...t, booking: { ...b, slot: s } };
            }),
        create: async ({ data }) => {
          const dup = draft.queueTokens.find(
            (t) => t.centreId === data.centreId && t.queueDate === data.queueDate && t.tokenNumber === data.tokenNumber
          );
          if (dup) {
            const err = new Error('Unique constraint failed');
            err.code = 'P2002';
            err.meta = { target: ['centreId', 'queueDate', 'tokenNumber'] };
            throw err;
          }
          const rec = { id: draft.nextId++, estimatedWaitMinutes: 0, recommendedArrivalTime: null, ...data };
          draft.queueTokens.push(rec);
          return rec;
        },
        update: async ({ where, data }) => {
          const t = draft.queueTokens.find((x) => x.id === where.id);
          Object.assign(t, data);
          return t;
        },
      },
      processingRecord: {
        findMany: async () => [],
      },
      procurementTracking: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.tracking.push(rec);
          return rec;
        },
      },
      notification: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.notifications.push(rec);
          return rec;
        },
      },
      auditLog: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.auditLogs.push(rec);
          return rec;
        },
      },
    };
  }

  async function runTransaction(fn) {
    const run = async () => {
      const draft = cloneState();
      const result = await fn(makeTx(draft));
      // Commit draft back to state only on success (rollback automatically on throw)
      Object.assign(state, draft);
      return result;
    };
    const next = lockChain.then(run, run);
    lockChain = next.catch(() => {});
    return next;
  }

  return { state, runTransaction, today };
}

async function invokeCreateBooking({ farmerId, centreId, slotId }) {
  const req = {
    user: { id: farmerId, role: 'FARMER', isDemo: false },
    validated: { centreId, slotId, cropType: 'Wheat', estimatedQuantityQuintals: 10 },
  };
  let statusCode = 200;
  let body = null;
  let error = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  await createBooking(req, res, (err) => {
    error = err;
  });
  return { statusCode, body, error };
}

test('Booking & Token Generation: simultaneous requests produce unique sequential tokens and independent sequences', async () => {
  const { state, runTransaction } = createInMemoryBookingDb({ dailyCapacity: 10, slotMax: 10 });
  const originalTx = prisma.$transaction;
  prisma.$transaction = runTransaction;

  try {
    const results = await Promise.all([
      invokeCreateBooking({ farmerId: 1, centreId: 1, slotId: 101 }),
      invokeCreateBooking({ farmerId: 2, centreId: 1, slotId: 101 }),
      invokeCreateBooking({ farmerId: 3, centreId: 1, slotId: 101 }),
      invokeCreateBooking({ farmerId: 4, centreId: 1, slotId: 102 }), // different date
      invokeCreateBooking({ farmerId: 5, centreId: 2, slotId: 201 }), // different centre
    ]);

    for (const r of results) {
      assert.equal(r.error, null);
      assert.equal(r.statusCode, 201);
    }

    const centre1TodayTokens = state.queueTokens
      .filter((t) => t.centreId === 1 && t.queueDate !== '2099-12-31')
      .map((t) => t.tokenNumber);
    assert.deepEqual(centre1TodayTokens, [1, 2, 3]);

    const centre1FutureTokens = state.queueTokens
      .filter((t) => t.centreId === 1 && t.queueDate === '2099-12-31')
      .map((t) => t.tokenNumber);
    assert.deepEqual(centre1FutureTokens, [1]);

    const centre2TodayTokens = state.queueTokens
      .filter((t) => t.centreId === 2)
      .map((t) => t.tokenNumber);
    assert.deepEqual(centre2TodayTokens, [1]);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Booking Capacity: enforces slot limit, daily centre capacity, and rolls back on failure', async () => {
  const { state, runTransaction } = createInMemoryBookingDb({ dailyCapacity: 2, slotMax: 2 });
  const originalTx = prisma.$transaction;
  prisma.$transaction = runTransaction;

  try {
    const concurrent = await Promise.all([
      invokeCreateBooking({ farmerId: 1, centreId: 1, slotId: 101 }),
      invokeCreateBooking({ farmerId: 2, centreId: 1, slotId: 101 }),
      invokeCreateBooking({ farmerId: 3, centreId: 1, slotId: 101 }),
    ]);

    const successes = concurrent.filter((r) => r.statusCode === 201);
    const failures = concurrent.filter((r) => r.error !== null);

    assert.equal(successes.length, 2);
    assert.equal(failures.length, 1);
    assert.equal(state.bookings.length, 2);
    assert.equal(state.queueTokens.length, 2);
    assert.equal(state.slots.find((s) => s.id === 101).bookedCount, 2);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Booking Rollback: failure mid-transaction leaves no partial booking or slot increment', async () => {
  const { state, runTransaction } = createInMemoryBookingDb({ dailyCapacity: 5, slotMax: 5 });
  const originalTx = prisma.$transaction;
  prisma.$transaction = async (fn) =>
    runTransaction(async (tx) => {
      const origCreate = tx.queueToken.create;
      tx.queueToken.create = async () => {
        throw new Error('Simulated DB failure');
      };
      return fn(tx, origCreate);
    });

  try {
    const res = await invokeCreateBooking({ farmerId: 1, centreId: 1, slotId: 101 });
    assert.ok(res.error);
    assert.equal(state.bookings.length, 0);
    assert.equal(state.queueTokens.length, 0);
    assert.equal(state.slots.find((s) => s.id === 101).bookedCount, 0);
  } finally {
    prisma.$transaction = originalTx;
  }
});

// ---------------------------------------------------------------------------
// 4. Procurement Stage Validation & Operator Authorization Tests
// ---------------------------------------------------------------------------
test('Procurement Stages: valid sequential progression succeeds', () => {
  const events = [];
  for (const stage of STAGES_ORDER) {
    assert.doesNotThrow(() =>
      validateStageTransition({
        tokenStatus: 'PROCESSING',
        existingEvents: events,
        targetStage: stage,
        targetStatus: 'COMPLETED',
      })
    );
    events.push({ stage, status: 'COMPLETED' });
  }
});

test('Procurement Stages: invalid stage skipping is rejected', () => {
  assert.throws(
    () =>
      validateStageTransition({
        tokenStatus: 'PROCESSING',
        existingEvents: [{ stage: 'GATE', status: 'IN_PROGRESS' }],
        targetStage: 'QUALITY_CHECK',
        targetStatus: 'COMPLETED',
      }),
    /Cannot update QUALITY CHECK before completing GATE/
  );

  assert.throws(
    () =>
      validateStageTransition({
        tokenStatus: 'PROCESSING',
        existingEvents: [{ stage: 'GATE', status: 'COMPLETED' }],
        targetStage: 'PAYMENT',
        targetStatus: 'COMPLETED',
      }),
    /Cannot update PAYMENT before completing QUALITY CHECK/
  );
});

test('Procurement Stages: repeated completed stage or non-PROCESSING token is rejected', () => {
  assert.throws(
    () =>
      validateStageTransition({
        tokenStatus: 'PROCESSING',
        existingEvents: [{ stage: 'GATE', status: 'COMPLETED' }],
        targetStage: 'GATE',
        targetStatus: 'COMPLETED',
      }),
    /already completed/
  );

  assert.throws(
    () =>
      validateStageTransition({
        tokenStatus: 'CALLED',
        existingEvents: [],
        targetStage: 'GATE',
        targetStatus: 'COMPLETED',
      }),
    /PROCESSING/
  );
});

test('Procurement Stages: unauthorized operator from another centre is rejected', async () => {
  const originalTx = prisma.$transaction;
  prisma.$transaction = async (fn) =>
    fn({
      queueToken: {
        findUnique: async () => ({
          id: 99,
          centreId: 2,
          status: 'PROCESSING',
          bookingId: 50,
          booking: { farmer: { id: 10 }, slot: {} },
          centre: { id: 2, name: 'Sehore' },
        }),
      },
    });

  try {
    let caughtError = null;
    await updateProcurementStage(
      {
        params: { tokenId: '99' },
        user: { id: 7, role: 'OPERATOR', assignedCentreId: 1 },
        validated: { stage: 'GATE', status: 'COMPLETED', notes: null },
      },
      { json: () => {} },
      (err) => {
        caughtError = err;
      }
    );
    assert.ok(caughtError);
    assert.equal(caughtError.statusCode, 403);
  } finally {
    prisma.$transaction = originalTx;
  }
});
