const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const { listCentres } = require('../src/controllers/centreController');
const {
  seedCentreWaitingQueue,
  SEHORE_FARMER_DEFS,
  BHOPAL_FARMER_DEFS,
} = require('../prisma/seedService');
const { getTodayDateString } = require('../src/utils/dateTime');

test('Seed Queue: seeds at least 5 WAITING demo farmers at Sehore and Bhopal idempotently', async () => {
  const today = getTodayDateString();
  let nextId = 1;
  const users = [];
  const bookings = [];
  const queueTokens = [];
  const slots = [
    { id: 10, centreId: 2, slotDate: today, startTime: '08:30', endTime: '10:30', maxBookings: 8, bookedCount: 0, isActive: true },
    { id: 11, centreId: 2, slotDate: today, startTime: '10:30', endTime: '12:30', maxBookings: 8, bookedCount: 0, isActive: true },
    { id: 20, centreId: 3, slotDate: today, startTime: '09:00', endTime: '11:00', maxBookings: 10, bookedCount: 0, isActive: true },
    { id: 21, centreId: 3, slotDate: today, startTime: '11:00', endTime: '13:00', maxBookings: 10, bookedCount: 0, isActive: true },
  ];

  const sehore = { id: 2, name: 'Sehore Procurement Hub (Demo)', dailyCapacity: 32, defaultAvgMinutes: 6, openTime: '08:30', closeTime: '16:30', arrivalBufferMinutes: 15, isDemo: true, capacity: null };
  const bhopal = { id: 3, name: 'Bhopal Procurement Hub (Demo)', dailyCapacity: 40, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', arrivalBufferMinutes: 15, isDemo: true, capacity: null };
  const centres = [sehore, bhopal];

  const tx = {
    procurementCentre: {
      findUnique: async ({ where }) => centres.find((c) => c.id === where.id) || null,
    },
    slot: {
      findMany: async ({ where }) => slots.filter((s) => s.centreId === where.centreId && s.slotDate === where.slotDate),
      update: async ({ where, data }) => {
        const s = slots.find((x) => x.id === where.id);
        s.bookedCount += data.bookedCount.increment;
        return s;
      },
    },
    user: {
      upsert: async ({ where, update, create }) => {
        const ex = users.find((u) => u.phone === where.phone);
        if (ex) {
          Object.assign(ex, update);
          return ex;
        }
        const rec = { id: nextId++, ...create };
        users.push(rec);
        return rec;
      },
    },
    booking: {
      findFirst: async ({ where }) =>
        bookings.find(
          (b) =>
            b.farmerId === where.farmerId &&
            b.centreId === where.centreId &&
            b.bookingDate === where.bookingDate &&
            where.status.in.includes(b.status)
        ) || null,
      count: async ({ where }) =>
        bookings.filter((b) => b.centreId === where.centreId && b.bookingDate === where.bookingDate && b.status !== where.status.not).length,
      create: async ({ data }) => {
        const rec = { id: nextId++, ...data };
        bookings.push(rec);
        return rec;
      },
    },
    queueToken: {
      findMany: async ({ where }) =>
        queueTokens
          .filter((t) => t.centreId === where.centreId && t.queueDate === where.queueDate && (!where.status || where.status.in.includes(t.status)))
          .sort((a, b) => b.tokenNumber - a.tokenNumber)
          .map((t) => {
            const b = bookings.find((bk) => bk.id === t.bookingId);
            const s = slots.find((sl) => sl.id === b?.slotId);
            return { ...t, booking: { ...b, slot: s } };
          }),
      create: async ({ data }) => {
        const rec = { id: nextId++, estimatedWaitMinutes: 0, recommendedArrivalTime: null, ...data };
        queueTokens.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const t = queueTokens.find((x) => x.id === where.id);
        Object.assign(t, data);
        return t;
      },
    },
    processingRecord: { findMany: async () => [] },
    procurementTracking: { create: async ({ data }) => ({ id: nextId++, ...data }) },
    notification: { create: async ({ data }) => ({ id: nextId++, ...data }) },
  };

  const sehAdded1 = await seedCentreWaitingQueue(tx, {
    centre: sehore,
    farmerDefs: SEHORE_FARMER_DEFS,
    farmerHash: 'hash',
    today,
    targetWaiting: 5,
  });
  const bplAdded1 = await seedCentreWaitingQueue(tx, {
    centre: bhopal,
    farmerDefs: BHOPAL_FARMER_DEFS,
    farmerHash: 'hash',
    today,
    targetWaiting: 5,
  });

  assert.equal(sehAdded1, 5);
  assert.equal(bplAdded1, 5);
  assert.equal(queueTokens.filter((t) => t.centreId === 2 && t.status === 'WAITING').length, 5);
  assert.equal(queueTokens.filter((t) => t.centreId === 3 && t.status === 'WAITING').length, 5);

  // Re-running must be idempotent and create 0 duplicates
  const sehAdded2 = await seedCentreWaitingQueue(tx, {
    centre: sehore,
    farmerDefs: SEHORE_FARMER_DEFS,
    farmerHash: 'hash',
    today,
    targetWaiting: 5,
  });
  const bplAdded2 = await seedCentreWaitingQueue(tx, {
    centre: bhopal,
    farmerDefs: BHOPAL_FARMER_DEFS,
    farmerHash: 'hash',
    today,
    targetWaiting: 5,
  });

  assert.equal(sehAdded2, 0);
  assert.equal(bplAdded2, 0);
  assert.equal(bookings.length, 10);
  assert.equal(queueTokens.length, 10);
});

test('listCentres returns accurate per-centre waitingCount, processingCount, and availableSlotsCount', async () => {
  const today = getTodayDateString();
  const origFindCentres = prisma.procurementCentre.findMany;
  const origFindTokens = prisma.queueToken.findMany;
  const origFindRecords = prisma.processingRecord.findMany;
  const origFindSlots = prisma.slot.findMany;

  const mockCentres = [
    { id: 1, name: 'Indore Krishi Mandi (Demo)', code: 'KC-IND-01', dailyCapacity: 40, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', isActive: true, isTemporarilyClosed: false, capacity: null },
    { id: 2, name: 'Sehore Procurement Hub (Demo)', code: 'KC-SEH-02', dailyCapacity: 32, defaultAvgMinutes: 6, openTime: '08:30', closeTime: '16:30', isActive: true, isTemporarilyClosed: false, capacity: null },
    { id: 3, name: 'Bhopal Procurement Hub (Demo)', code: 'KC-BPL-03', dailyCapacity: 40, defaultAvgMinutes: 5, openTime: '09:00', closeTime: '17:00', isActive: true, isTemporarilyClosed: false, capacity: null },
  ];

  const mockTokens = [
    { id: 1, centreId: 1, queueDate: today, tokenNumber: 1, tokenCode: 'T-001', status: 'COMPLETED' },
    { id: 2, centreId: 1, queueDate: today, tokenNumber: 2, tokenCode: 'T-002', status: 'PROCESSING' },
    { id: 3, centreId: 1, queueDate: today, tokenNumber: 3, tokenCode: 'T-003', status: 'WAITING' },
    // Sehore: 5 waiting, 0 processing
    ...[1, 2, 3, 4, 5].map((n) => ({ id: 10 + n, centreId: 2, queueDate: today, tokenNumber: n, tokenCode: `T-00${n}`, status: 'WAITING' })),
    // Bhopal: 5 waiting, 1 cancelled (must not be counted)
    ...[1, 2, 3, 4, 5].map((n) => ({ id: 20 + n, centreId: 3, queueDate: today, tokenNumber: n, tokenCode: `T-00${n}`, status: 'WAITING' })),
    { id: 29, centreId: 3, queueDate: today, tokenNumber: 6, tokenCode: 'T-006', status: 'CANCELLED' },
  ];

  const mockSlots = [
    { id: 1, centreId: 1, slotDate: today, maxBookings: 10, bookedCount: 10, isActive: true }, // full
    { id: 2, centreId: 1, slotDate: today, maxBookings: 10, bookedCount: 3, isActive: true }, // open
    { id: 3, centreId: 2, slotDate: today, maxBookings: 8, bookedCount: 5, isActive: true }, // open
    { id: 4, centreId: 3, slotDate: today, maxBookings: 10, bookedCount: 5, isActive: true }, // open
  ];

  prisma.procurementCentre.findMany = async () => mockCentres;
  prisma.queueToken.findMany = async ({ where }) =>
    mockTokens.filter((t) => t.centreId === where.centreId && t.queueDate === where.queueDate);
  prisma.processingRecord.findMany = async () => [];
  prisma.slot.findMany = async ({ where }) =>
    mockSlots.filter((s) => s.centreId === where.centreId && s.slotDate === where.slotDate);

  try {
    let payload = null;
    await listCentres(
      { user: { role: 'FARMER' }, query: { date: today } },
      { json: (p) => { payload = p; } },
      (err) => { if (err) throw err; }
    );

    assert.equal(payload.centres.length, 3);
    const [ind, seh, bpl] = payload.centres;

    assert.equal(ind.liveStats.waitingCount, 1);
    assert.equal(ind.liveStats.processingCount, 1);
    assert.equal(ind.liveStats.availableSlotsCount, 1);

    assert.equal(seh.liveStats.waitingCount, 5);
    assert.equal(seh.liveStats.processingCount, 0);
    assert.equal(seh.liveStats.availableSlotsCount, 1);

    assert.equal(bpl.liveStats.waitingCount, 5);
    assert.equal(bpl.liveStats.processingCount, 0);
    assert.equal(bpl.liveStats.availableSlotsCount, 1);
    assert.equal(bpl.liveStats.totalTodayTokens, 5); // CANCELLED excluded
  } finally {
    prisma.procurementCentre.findMany = origFindCentres;
    prisma.queueToken.findMany = origFindTokens;
    prisma.processingRecord.findMany = origFindRecords;
    prisma.slot.findMany = origFindSlots;
  }
});
