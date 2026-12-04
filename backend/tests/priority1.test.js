const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const { callNextFarmer, startProcessingToken } = require('../src/controllers/operatorController');
const { listCentres, getCentreSlots } = require('../src/controllers/centreController');
const { ensureSlotsForDate } = require('../src/services/slotService');

test('Priority 1: startProcessingToken rejects when centre effectiveCapacity is 0', async () => {
  const origTx = prisma.$transaction;
  prisma.$transaction = async (fn) =>
    fn({
      $queryRaw: async () => [{ id: 1 }],
      queueToken: {
        findUnique: async () => ({
          id: 10,
          centreId: 1,
          status: 'CALLED',
          bookingId: 20,
          booking: { farmer: { id: 5 }, slot: {} },
          centre: {
            id: 1,
            name: 'Indore Mandi',
            isTemporarilyClosed: false,
            capacity: { effectiveCapacity: 0 },
          },
        }),
      },
    });

  try {
    let caught = null;
    await startProcessingToken(
      { params: { tokenId: '10' }, user: { id: 2, role: 'OPERATOR', assignedCentreId: 1 } },
      { json: () => {} },
      (err) => {
        caught = err;
      }
    );
    assert.ok(caught);
    assert.equal(caught.statusCode, 400);
    assert.match(caught.message, /effective capacity is 0/i);
  } finally {
    prisma.$transaction = origTx;
  }
});

test('Priority 1: concurrent callNextFarmer calls serialize and never double-call', async () => {
  const origTx = prisma.$transaction;
  const tokens = [
    { id: 1, centreId: 1, queueDate: '2026-12-04', tokenNumber: 1, tokenCode: 'T-001', status: 'WAITING', isDemo: false, bookingId: 11, booking: { farmerId: 101, slot: { startTime: '09:00' } } },
    { id: 2, centreId: 1, queueDate: '2026-12-04', tokenNumber: 2, tokenCode: 'T-002', status: 'WAITING', isDemo: false, bookingId: 12, booking: { farmerId: 102, slot: { startTime: '09:00' } } },
  ];
  let lockChain = Promise.resolve();

  prisma.$transaction = async (fn) => {
    const run = async () => {
      const draftTokens = JSON.parse(JSON.stringify(tokens));
      const tx = {
        $queryRaw: async () => [{ id: 1 }],
        procurementCentre: {
          findUnique: async () => ({ id: 1, name: 'Indore', dailyCapacity: 40, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', isTemporarilyClosed: false, capacity: { effectiveCapacity: 40, baselineDailyCapacity: 40, machineCapacity: 40, labourCapacity: 40, storageCapacity: 40, transportCapacity: 40, speedMultiplier: 1 } }),
        },
        queueToken: {
          findFirst: async ({ where }) => {
            if (where.status?.in) return draftTokens.find((t) => where.status.in.includes(t.status)) || null;
            return draftTokens.find((t) => t.status === where.status) || null;
          },
          findMany: async () => [],
          update: async ({ where, data }) => {
            const t = draftTokens.find((x) => x.id === where.id);
            Object.assign(t, data);
            return t;
          },
        },
        processingRecord: { findMany: async () => [] },
        notification: { create: async ({ data }) => data },
        auditLog: { create: async ({ data }) => data },
      };
      const res = await fn(tx);
      tokens.splice(0, tokens.length, ...draftTokens);
      return res;
    };
    const next = lockChain.then(run, run);
    lockChain = next.catch(() => {});
    return next;
  };

  try {
    const invokeCallNext = () =>
      new Promise((resolve) => {
        let err = null;
        let body = null;
        callNextFarmer(
          { user: { id: 2, role: 'OPERATOR', assignedCentreId: 1 }, query: {}, body: { queueDate: '2026-12-04' } },
          { json: (p) => { body = p; resolve({ body, err }); } },
          (e) => { err = e; resolve({ body, err }); }
        );
      });

    const [r1, r2] = await Promise.all([invokeCallNext(), invokeCallNext()]);
    const successes = [r1, r2].filter((r) => !r.err);
    const failures = [r1, r2].filter((r) => r.err);

    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].err.statusCode, 400);
    assert.equal(tokens.filter((t) => t.status === 'CALLED').length, 1);
  } finally {
    prisma.$transaction = origTx;
  }
});

test('Priority 1: ensureSlotsForDate uses skipDuplicates createMany safely', async () => {
  const stored = [];
  const fakeTx = {
    slot: {
      findMany: async () => [...stored],
      createMany: async ({ data, skipDuplicates }) => {
        assert.equal(skipDuplicates, true);
        for (const row of data) {
          if (!stored.some((s) => s.startTime === row.startTime)) {
            stored.push({ id: stored.length + 1, ...row });
          }
        }
        return { count: data.length };
      },
    },
  };

  const centre = { id: 1, openTime: '09:00', closeTime: '17:00', dailyCapacity: 40, isDemo: false };
  const slots = await ensureSlotsForDate(centre, '2026-12-04', fakeTx);
  assert.equal(slots.length, 4);
});

test('Priority 1: listCentres and getCentreSlots reject invalid query dates with 400', async () => {
  for (const badDate of ['invalid', '2026-02-31', '2026/12/04']) {
    let err1 = null;
    await listCentres(
      { user: { role: 'FARMER' }, query: { date: badDate } },
      { json: () => {} },
      (e) => { err1 = e; }
    );
    assert.ok(err1);
    assert.equal(err1.statusCode, 400);

    let err2 = null;
    await getCentreSlots(
      { params: { id: '1' }, query: { date: badDate } },
      { json: () => {} },
      (e) => { err2 = e; }
    );
    assert.ok(err2);
    assert.equal(err2.statusCode, 400);
  }
});
