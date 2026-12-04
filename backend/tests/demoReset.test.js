const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const { resetDemoEnvironment } = require('../src/controllers/adminController');
const { authorize } = require('../src/middleware/auth');
const { DEMO_ADMIN_PHONE } = require('../prisma/seedService');

/**
 * In-memory relational database harness enforcing:
 * - User.phone uniqueness
 * - AuditLog_userId_fkey foreign key constraint
 * - isDemo-scoped deleteMany filtering
 * - Atomic transaction commit / rollback
 */
function createResetTestDb({ initialRealUser = null, initialRealBooking = null } = {}) {
  const state = {
    users: [],
    farmerProfiles: [],
    centres: [],
    centreCapacities: [],
    slots: [],
    bookings: [],
    queueTokens: [],
    processingRecords: [],
    tracking: [],
    notifications: [],
    simulationEvents: [],
    auditLogs: [],
    nextId: 100,
  };

  if (initialRealUser) {
    state.users.push({ ...initialRealUser });
  }
  if (initialRealBooking) {
    state.bookings.push({ ...initialRealBooking });
  }

  function matchesWhere(row, where = {}) {
    for (const [k, cond] of Object.entries(where)) {
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if ('not' in cond && row[k] === cond.not) return false;
        if ('in' in cond && !cond.in.includes(row[k])) return false;
      } else if (row[k] !== cond) {
        return false;
      }
    }
    return true;
  }

  function makeTable(key, extra = {}) {
    return {
      findFirst: async ({ where } = {}) => state[key].find((r) => matchesWhere(r, where)) || null,
      findUnique: async ({ where } = {}) => state[key].find((r) => matchesWhere(r, where)) || null,
      findMany: async ({ where } = {}) => state[key].filter((r) => matchesWhere(r, where)),
      create: async ({ data }) => {
        const rec = { id: state.nextId++, ...data };
        state[key].push(rec);
        return rec;
      },
      createMany: async ({ data }) => {
        for (const item of data) {
          state[key].push({ id: state.nextId++, ...item });
        }
        return { count: data.length };
      },
      update: async ({ where, data }) => {
        const rec = state[key].find((r) => matchesWhere(r, where));
        if (!rec) throw new Error(`Record not found in ${key}`);
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in v) {
            rec[k] = (rec[k] || 0) + v.increment;
          } else {
            rec[k] = v;
          }
        }
        return rec;
      },
      deleteMany: async ({ where } = {}) => {
        const before = state[key].length;
        state[key] = state[key].filter((r) => !matchesWhere(r, where));
        return { count: before - state[key].length };
      },
      ...extra,
    };
  }

  function buildTx(draft) {
    const db = {
      user: {
        ...makeTable('users'),
        findUnique: async ({ where }) => draft.users.find((r) => matchesWhere(r, where)) || null,
        create: async ({ data }) => {
          if (draft.users.some((u) => u.phone === data.phone)) {
            const err = new Error('Unique constraint failed on phone');
            err.code = 'P2002';
            throw err;
          }
          const { farmerProfile, ...userData } = data;
          const rec = { id: draft.nextId++, ...userData };
          draft.users.push(rec);
          if (farmerProfile?.create) {
            draft.farmerProfiles.push({ id: draft.nextId++, userId: rec.id, ...farmerProfile.create });
          }
          return rec;
        },
        upsert: async ({ where, update, create }) => {
          const existing = draft.users.find((u) => matchesWhere(u, where));
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const rec = { id: draft.nextId++, ...create };
          draft.users.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.users.length;
          draft.users = draft.users.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.users.length };
        },
      },
      farmerProfile: {
        deleteMany: async ({ where } = {}) => {
          const before = draft.farmerProfiles.length;
          draft.farmerProfiles = draft.farmerProfiles.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.farmerProfiles.length };
        },
      },
      procurementCentre: {
        findFirst: async ({ where } = {}) => draft.centres.find((r) => matchesWhere(r, where)) || null,
        findUnique: async ({ where } = {}) => {
          const c = draft.centres.find((r) => matchesWhere(r, where));
          if (!c) return null;
          return { ...c, capacity: draft.centreCapacities.find((cc) => cc.centreId === c.id) || null };
        },
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.centres.push(rec);
          return rec;
        },
        upsert: async ({ where, update, create }) => {
          const existing = draft.centres.find((r) => matchesWhere(r, where));
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const rec = { id: draft.nextId++, ...create };
          draft.centres.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.centres.length;
          draft.centres = draft.centres.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.centres.length };
        },
      },
      centreCapacity: {
        findUnique: async ({ where } = {}) => draft.centreCapacities.find((r) => matchesWhere(r, where)) || null,
        upsert: async ({ where, create, update }) => {
          const existing = draft.centreCapacities.find((r) => matchesWhere(r, where));
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const rec = { id: draft.nextId++, ...create };
          draft.centreCapacities.push(rec);
          return rec;
        },
      },
      slot: {
        findMany: async ({ where } = {}) => draft.slots.filter((r) => matchesWhere(r, where)),
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.slots.push(rec);
          return rec;
        },
        createMany: async ({ data, skipDuplicates }) => {
          let count = 0;
          for (const item of data) {
            const exists =
              skipDuplicates &&
              draft.slots.some(
                (s) => s.centreId === item.centreId && s.slotDate === item.slotDate && s.startTime === item.startTime
              );
            if (!exists) {
              draft.slots.push({ id: draft.nextId++, ...item });
              count += 1;
            }
          }
          return { count };
        },
        update: async ({ where, data }) => {
          const s = draft.slots.find((r) => matchesWhere(r, where));
          if (data.bookedCount?.increment) s.bookedCount += data.bookedCount.increment;
          return s;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.slots.length;
          draft.slots = draft.slots.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.slots.length };
        },
      },
      booking: {
        findFirst: async ({ where } = {}) => draft.bookings.find((r) => matchesWhere(r, where)) || null,
        count: async ({ where } = {}) => draft.bookings.filter((r) => matchesWhere(r, where)).length,
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.bookings.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.bookings.length;
          draft.bookings = draft.bookings.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.bookings.length };
        },
      },
      queueToken: {
        findMany: async ({ where, orderBy } = {}) => {
          const list = draft.queueTokens
            .filter((r) => matchesWhere(r, where))
            .map((t) => ({
              ...t,
              booking: draft.bookings.find((b) => b.id === t.bookingId) || null,
            }));
          if (orderBy?.tokenNumber === 'desc') {
            list.sort((a, b) => b.tokenNumber - a.tokenNumber);
          } else if (orderBy?.tokenNumber === 'asc') {
            list.sort((a, b) => a.tokenNumber - b.tokenNumber);
          }
          return list;
        },
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, estimatedWaitMinutes: 0, recommendedArrivalTime: null, ...data };
          draft.queueTokens.push(rec);
          return rec;
        },
        update: async ({ where, data }) => {
          const t = draft.queueTokens.find((r) => matchesWhere(r, where));
          Object.assign(t, data);
          return t;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.queueTokens.length;
          draft.queueTokens = draft.queueTokens.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.queueTokens.length };
        },
      },
      processingRecord: {
        findMany: async ({ where } = {}) => draft.processingRecords.filter((r) => matchesWhere(r, where)),
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.processingRecords.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.processingRecords.length;
          draft.processingRecords = draft.processingRecords.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.processingRecords.length };
        },
      },
      procurementTracking: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.tracking.push(rec);
          return rec;
        },
        createMany: async ({ data }) => {
          for (const item of data) {
            draft.tracking.push({ id: draft.nextId++, ...item });
          }
          return { count: data.length };
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.tracking.length;
          draft.tracking = draft.tracking.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.tracking.length };
        },
      },
      notification: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.notifications.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.notifications.length;
          draft.notifications = draft.notifications.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.notifications.length };
        },
      },
      simulationEvent: {
        create: async ({ data }) => {
          const rec = { id: draft.nextId++, ...data };
          draft.simulationEvents.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.simulationEvents.length;
          draft.simulationEvents = draft.simulationEvents.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.simulationEvents.length };
        },
      },
      auditLog: {
        create: async ({ data }) => {
          // Enforce AuditLog_userId_fkey
          if (data.userId !== null && data.userId !== undefined) {
            const exists = draft.users.some((u) => u.id === data.userId);
            if (!exists) {
              const err = new Error('Foreign key constraint violated on: AuditLog_userId_fkey');
              err.code = 'P2003';
              throw err;
            }
          }
          const rec = { id: draft.nextId++, ...data };
          draft.auditLogs.push(rec);
          return rec;
        },
        deleteMany: async ({ where } = {}) => {
          const before = draft.auditLogs.length;
          draft.auditLogs = draft.auditLogs.filter((r) => !matchesWhere(r, where));
          return { count: before - draft.auditLogs.length };
        },
      },
    };
    return db;
  }

  async function runTransaction(fn) {
    const draft = JSON.parse(JSON.stringify(state));
    const tx = buildTx(draft);
    const res = await fn(tx);
    Object.assign(state, draft);
    return res;
  }

  return { state, runTransaction };
}

async function invokeReset(user) {
  let body = null;
  let error = null;
  await resetDemoEnvironment(
    { user },
    {
      json(payload) {
        body = payload;
        return this;
      },
    },
    (err) => {
      error = err;
    }
  );
  return { body, error };
}

test('Test 1 & Test 3: Normal reset succeeds and creates AuditLog without FK violation (Demo Admin & Real Admin)', async () => {
  const realAdmin = { id: 1, fullName: 'Real Admin', phone: '9999999999', role: 'ADMIN', isDemo: false };
  const demoAdmin = { id: 2, fullName: 'Demo Admin', phone: DEMO_ADMIN_PHONE, role: 'ADMIN', isDemo: true };
  const db = createResetTestDb({ initialRealUser: realAdmin });
  db.state.users.push(demoAdmin);

  const originalTx = prisma.$transaction;
  prisma.$transaction = db.runTransaction;
  try {
    // Reset triggered by Demo Admin (whose row is preserved, not deleted)
    const demoRes = await invokeReset(demoAdmin);
    assert.equal(demoRes.error, null);
    assert.equal(demoRes.body.success, true);
    assert.equal(demoRes.body.counts.centres, 3);
    assert.equal(demoRes.body.counts.farmers, 19);

    const resetLog1 = db.state.auditLogs.find((l) => l.action === 'DEMO_DATA_RESET');
    assert.ok(resetLog1);
    assert.equal(resetLog1.userId, demoAdmin.id);
    assert.equal(resetLog1.role, 'ADMIN');

    // Reset triggered by Real Admin
    const realRes = await invokeReset(realAdmin);
    assert.equal(realRes.error, null);
    assert.equal(realRes.body.success, true);

    const resetLog2 = db.state.auditLogs.find((l) => l.action === 'DEMO_DATA_RESET');
    assert.ok(resetLog2);
    assert.equal(resetLog2.userId, realAdmin.id);
    assert.equal(resetLog2.isDemo, false);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Test 2 & Test 7: Mixed database protects real farmer accounts and real bookings', async () => {
  const realAdmin = { id: 1, fullName: 'Real Admin', phone: '9999999999', role: 'ADMIN', isDemo: false };
  const realFarmer = { id: 2, fullName: 'Real Farmer', phone: '8888888888', role: 'FARMER', isDemo: false };
  const realBooking = { id: 10, farmerId: 2, centreId: 50, slotId: 60, bookingDate: '2026-12-03', status: 'CONFIRMED', isDemo: false };

  const db = createResetTestDb({ initialRealUser: realAdmin, initialRealBooking: realBooking });
  db.state.users.push(realFarmer);

  const originalTx = prisma.$transaction;
  prisma.$transaction = db.runTransaction;
  try {
    const res = await invokeReset(realAdmin);
    assert.equal(res.error, null);
    assert.equal(res.body.success, true);

    // Genuine records untouched
    assert.ok(db.state.users.some((u) => u.id === realFarmer.id && u.phone === '8888888888'));
    assert.ok(db.state.users.some((u) => u.id === realAdmin.id && u.phone === '9999999999'));
    assert.ok(db.state.bookings.some((b) => b.id === realBooking.id && b.isDemo === false));

    // Demo records recreated
    assert.equal(db.state.centres.filter((c) => c.isDemo).length, 3);
    assert.ok(db.state.centres.some((c) => c.code === 'KC-BPL-03' && c.district === 'Bhopal'));
    assert.equal(db.state.bookings.filter((b) => b.isDemo).length, 19);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Test 4: Repeated reset is idempotent and produces no duplicate demo records', async () => {
  const demoAdmin = { id: 5, fullName: 'Demo Admin', phone: DEMO_ADMIN_PHONE, role: 'ADMIN', isDemo: true };
  const db = createResetTestDb({ initialRealUser: demoAdmin });

  const originalTx = prisma.$transaction;
  prisma.$transaction = db.runTransaction;
  try {
    const first = await invokeReset(demoAdmin);
    assert.equal(first.error, null);

    const second = await invokeReset(demoAdmin);
    assert.equal(second.error, null);

    assert.equal(db.state.centres.length, 3);
    assert.equal(db.state.users.filter((u) => u.role === 'FARMER').length, 19);
    assert.equal(db.state.users.filter((u) => u.phone === DEMO_ADMIN_PHONE).length, 1);
    assert.equal(db.state.users.find((u) => u.phone === DEMO_ADMIN_PHONE).id, demoAdmin.id);
    assert.equal(db.state.bookings.length, 19);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Test 5: Transaction failure rolls back all changes cleanly', async () => {
  const realAdmin = { id: 1, fullName: 'Real Admin', phone: '9999999999', role: 'ADMIN', isDemo: false };
  const db = createResetTestDb({ initialRealUser: realAdmin });

  const originalTx = prisma.$transaction;
  prisma.$transaction = db.runTransaction;
  try {
    // Seed initial demo data first
    const initRes = await invokeReset(realAdmin);
    assert.equal(initRes.error, null);
    const snapshotBeforeFailure = JSON.stringify(db.state);

    // Simulate failure during audit log step at end of reset transaction
    prisma.$transaction = async (fn) =>
      db.runTransaction(async (tx) => {
        const origAuditCreate = tx.auditLog.create;
        let calls = 0;
        tx.auditLog.create = async (args) => {
          calls += 1;
          if (calls >= 2) {
            throw new Error('Simulated DB failure during reset');
          }
          return origAuditCreate(args);
        };
        return fn(tx);
      });

    const failedRes = await invokeReset(realAdmin);
    assert.ok(failedRes.error);
    assert.equal(JSON.stringify(db.state), snapshotBeforeFailure);
  } finally {
    prisma.$transaction = originalTx;
  }
});

test('Test 6: Unauthorized access by FARMER and OPERATOR is rejected with 403', () => {
  const adminOnly = authorize('ADMIN');

  for (const role of ['FARMER', 'OPERATOR']) {
    let caught = null;
    adminOnly({ user: { id: 10, role } }, {}, (err) => {
      caught = err;
    });
    assert.ok(caught);
    assert.equal(caught.statusCode, 403);
  }
});
