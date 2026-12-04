const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const { parsePositiveIntId } = require('../src/middleware/validate');
const { errorHandler } = require('../src/middleware/errorHandler');
const { createCentreSchema, getCentreById } = require('../src/controllers/centreController');
const { createBooking, cancelBookingSchema } = require('../src/controllers/bookingController');
const { createStaffUser } = require('../src/controllers/adminController');
const { getTodayDateString } = require('../src/utils/dateTime');

test('Priority 2: parsePositiveIntId rejects non-positive/non-integer IDs with 400', () => {
  assert.equal(parsePositiveIntId('42', 'centre ID'), 42);
  for (const bad of ['abc', '-5', '0', '1.5', '', null, undefined]) {
    assert.throws(() => parsePositiveIntId(bad, 'centre ID'), (err) => err.statusCode === 400);
  }
});

test('Priority 2: getCentreById returns 400 instead of 500 on invalid ID', async () => {
  let caught = null;
  await getCentreById({ params: { id: 'abc' }, query: {} }, { json: () => {} }, (e) => {
    caught = e;
  });
  assert.ok(caught);
  assert.equal(caught.statusCode, 400);
});

test('Priority 2: createCentreSchema rejects invalid HH:mm and openTime >= closeTime', () => {
  const badHour = createCentreSchema.safeParse({
    name: 'Test Centre',
    code: 'KC-TST-01',
    village: 'V1',
    district: 'D1',
    state: 'S1',
    openTime: '25:00',
    closeTime: '17:00',
  });
  assert.equal(badHour.success, false);

  const inverted = createCentreSchema.safeParse({
    name: 'Test Centre',
    code: 'KC-TST-01',
    village: 'V1',
    district: 'D1',
    state: 'S1',
    openTime: '18:00',
    closeTime: '09:00',
  });
  assert.equal(inverted.success, false);
});

test('Priority 2: cancelBookingSchema validates reason length and allows empty body', () => {
  assert.equal(cancelBookingSchema.safeParse({}).success, true);
  assert.equal(cancelBookingSchema.safeParse({ reason: 'x'.repeat(251) }).success, false);
});

test('Priority 2: errorHandler maps Prisma P2003 to HTTP 400', () => {
  let statusCode = 0;
  let payload = null;
  const res = {
    status(c) {
      statusCode = c;
      return this;
    },
    json(p) {
      payload = p;
      return this;
    },
  };
  errorHandler({ code: 'P2003' }, {}, res, () => {});
  assert.equal(statusCode, 400);
  assert.equal(payload.success, false);
});

test('Priority 2: createStaffUser rejects non-existent assignedCentreId with 404', async () => {
  const origFindCentre = prisma.procurementCentre.findUnique;
  prisma.procurementCentre.findUnique = async () => null;
  try {
    let caught = null;
    await createStaffUser(
      {
        user: { id: 1, role: 'ADMIN' },
        validated: {
          fullName: 'Op Test',
          phone: '9111111111',
          password: 'Password@1',
          role: 'OPERATOR',
          assignedCentreId: 9999,
        },
      },
      { status: () => ({ json: () => {} }) },
      (e) => {
        caught = e;
      }
    );
    assert.ok(caught);
    assert.equal(caught.statusCode, 404);
  } finally {
    prisma.procurementCentre.findUnique = origFindCentre;
  }
});

test('Priority 2: createBooking rejects an already-ended same-day slot', async () => {
  const today = getTodayDateString();
  const origTx = prisma.$transaction;
  prisma.$transaction = async (fn) =>
    fn({
      $queryRaw: async () => [{ id: 1 }],
      procurementCentre: {
        findUnique: async () => ({ id: 1, name: 'Indore', isActive: true, isTemporarilyClosed: false }),
      },
      slot: {
        findUnique: async () => ({
          id: 1,
          centreId: 1,
          slotDate: today,
          startTime: '00:00',
          endTime: '00:01',
          maxBookings: 10,
          bookedCount: 0,
          isActive: true,
        }),
      },
    });

  try {
    let caught = null;
    await createBooking(
      {
        user: { id: 1, role: 'FARMER', isDemo: false },
        validated: { centreId: 1, slotId: 1, cropType: 'Wheat', estimatedQuantityQuintals: 10 },
      },
      { status: () => ({ json: () => {} }) },
      (e) => {
        caught = e;
      }
    );
    assert.ok(caught);
    assert.equal(caught.statusCode, 400);
    assert.match(caught.message, /already ended/i);
  } finally {
    prisma.$transaction = origTx;
  }
});
