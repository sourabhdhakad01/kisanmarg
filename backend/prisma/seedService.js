const bcrypt = require('bcryptjs');
const prisma = require('../src/config/prisma');
const { getDateOffsetString } = require('../src/utils/dateTime');
const { upsertCentreCapacity } = require('../src/services/capacityService');
const { ensureSlotsForDate } = require('../src/services/slotService');
const { recalculateCentreQueueEtas } = require('../src/services/etaService');

const DEMO_ADMIN_PHONE = '9000000001';

const SEHORE_FARMER_DEFS = [
  {
    fullName: 'Mohanlal Parmar',
    phone: '9800000101',
    village: 'Ashta',
    district: 'Sehore',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-SEH-201',
    crop: 'Wheat',
    qty: 16,
  },
  {
    fullName: 'Kamla Bai',
    phone: '9800000102',
    village: 'Ichhawar',
    district: 'Sehore',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-SEH-202',
    crop: 'Soybean',
    qty: 14,
  },
  {
    fullName: 'Rajendra Mewada',
    phone: '9800000103',
    village: 'Nasrullaganj',
    district: 'Sehore',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-SEH-203',
    crop: 'Wheat',
    qty: 20,
  },
  {
    fullName: 'Savita Gour',
    phone: '9800000104',
    village: 'Budhni',
    district: 'Sehore',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-SEH-204',
    crop: 'Gram',
    qty: 12,
  },
  {
    fullName: 'Bhagwan Singh',
    phone: '9800000105',
    village: 'Shyampur',
    district: 'Sehore',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-SEH-205',
    crop: 'Wheat',
    qty: 18,
  },
];

const BHOPAL_FARMER_DEFS = [
  {
    fullName: 'Ramcharan Kushwaha',
    phone: '9800000201',
    village: 'Berasia',
    district: 'Bhopal',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-BPL-301',
    crop: 'Wheat',
    qty: 15,
  },
  {
    fullName: 'Laxmi Vishwakarma',
    phone: '9800000202',
    village: 'Phanda',
    district: 'Bhopal',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-BPL-302',
    crop: 'Soybean',
    qty: 13,
  },
  {
    fullName: 'Devendra Ahirwar',
    phone: '9800000203',
    village: 'Kolar',
    district: 'Bhopal',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-BPL-303',
    crop: 'Wheat',
    qty: 21,
  },
  {
    fullName: 'Anita Sahu',
    phone: '9800000204',
    village: 'Misrod',
    district: 'Bhopal',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-BPL-304',
    crop: 'Gram',
    qty: 10,
  },
  {
    fullName: 'Prem Narayan Lodhi',
    phone: '9800000205',
    village: 'Ratibad',
    district: 'Bhopal',
    state: 'Madhya Pradesh',
    farmerIdCode: 'DEMO-BPL-305',
    crop: 'Wheat',
    qty: 17,
  },
];

/**
 * Idempotently ensures at least `targetWaiting` WAITING demo farmers exist at `centre` for `today`.
 * Respects existing tokens, dailyCapacity, and slot maxBookings without creating duplicates.
 */
async function seedCentreWaitingQueue(tx, { centre, farmerDefs, farmerHash, today, targetWaiting = 5 }) {
  const existingTokens = await tx.queueToken.findMany({
    where: { centreId: centre.id, queueDate: today },
    orderBy: { tokenNumber: 'desc' },
  });
  const currentWaiting = existingTokens.filter((t) => t.status === 'WAITING').length;
  if (currentWaiting >= targetWaiting) {
    return 0;
  }

  let nextTokenNumber = (existingTokens[0]?.tokenNumber || 0) + 1;
  const slots = await ensureSlotsForDate(centre, today, tx);
  let activeDayBookings = await tx.booking.count({
    where: { centreId: centre.id, bookingDate: today, status: { not: 'CANCELLED' } },
  });

  let createdCount = 0;
  for (let i = 0; i < farmerDefs.length; i += 1) {
    if (currentWaiting + createdCount >= targetWaiting) break;
    if (activeDayBookings >= centre.dailyCapacity) break;

    const meta = farmerDefs[i];
    const user = await tx.user.upsert({
      where: { phone: meta.phone },
      update: {
        fullName: meta.fullName,
        passwordHash: farmerHash,
        role: 'FARMER',
        isActive: true,
        isDemo: true,
      },
      create: {
        fullName: meta.fullName,
        phone: meta.phone,
        passwordHash: farmerHash,
        role: 'FARMER',
        isActive: true,
        isDemo: true,
        farmerProfile: {
          create: {
            village: meta.village,
            district: meta.district,
            state: meta.state,
            farmerIdCode: meta.farmerIdCode,
            isDemo: true,
          },
        },
      },
    });

    const existingBooking = await tx.booking.findFirst({
      where: {
        farmerId: user.id,
        centreId: centre.id,
        bookingDate: today,
        status: { in: ['CONFIRMED', 'IN_PROGRESS'] },
      },
    });
    if (existingBooking) continue;

    // Pick first active slot with available spots (distributing across slots 0 and 1)
    const preferredOrder = [slots[i < 3 ? 0 : 1], ...slots].filter(Boolean);
    const chosenSlot = preferredOrder.find((s) => s.isActive && s.bookedCount < s.maxBookings);
    if (!chosenSlot) break;

    const tokenNumber = nextTokenNumber++;
    const tokenCode = `T-${String(tokenNumber).padStart(3, '0')}`;

    const booking = await tx.booking.create({
      data: {
        farmerId: user.id,
        centreId: centre.id,
        slotId: chosenSlot.id,
        bookingDate: today,
        cropType: meta.crop,
        estimatedQuantityQuintals: meta.qty,
        status: 'CONFIRMED',
        isDemo: true,
      },
    });

    await tx.slot.update({
      where: { id: chosenSlot.id },
      data: { bookedCount: { increment: 1 } },
    });
    chosenSlot.bookedCount += 1;
    activeDayBookings += 1;

    await tx.queueToken.create({
      data: {
        bookingId: booking.id,
        centreId: centre.id,
        queueDate: today,
        tokenNumber,
        tokenCode,
        status: 'WAITING',
        isDemo: true,
      },
    });

    await tx.procurementTracking.create({
      data: {
        bookingId: booking.id,
        stage: 'GATE',
        status: 'PENDING',
        notes: 'Slot booked; awaiting turn at gate (Demo).',
        updatedById: user.id,
        isDemo: true,
      },
    });

    await tx.notification.create({
      data: {
        userId: user.id,
        bookingId: booking.id,
        centreId: centre.id,
        type: 'BOOKING_CONFIRMED',
        title: `Demo Booking Confirmed — ${tokenCode}`,
        message: `Booked at ${centre.name} for ${today} (${chosenSlot.startTime}–${chosenSlot.endTime}).`,
        isDemo: true,
      },
    });

    createdCount += 1;
  }

  await recalculateCentreQueueEtas(centre.id, today, { notifyOnShift: false }, tx);
  return createdCount;
}

async function clearDemoRecords(tx) {
  await tx.auditLog.deleteMany({ where: { isDemo: true } });
  await tx.simulationEvent.deleteMany({ where: { isDemo: true } });
  await tx.notification.deleteMany({ where: { isDemo: true } });
  await tx.procurementTracking.deleteMany({ where: { isDemo: true } });
  await tx.processingRecord.deleteMany({ where: { isDemo: true } });
  await tx.queueToken.deleteMany({ where: { isDemo: true } });
  await tx.booking.deleteMany({ where: { isDemo: true } });
  await tx.slot.deleteMany({ where: { isDemo: true } });
  await tx.farmerProfile.deleteMany({ where: { isDemo: true } });
  // Keep Demo Admin row in place (upserted below) so an active Demo Admin session/audit FK stays valid
  await tx.user.deleteMany({ where: { isDemo: true, phone: { not: DEMO_ADMIN_PHONE } } });
  await tx.procurementCentre.deleteMany({ where: { isDemo: true } });
}

async function seedDemoData({ resetExistingDemo = false, tx: externalTx = null } = {}) {
  const today = getDateOffsetString(0);
  const tomorrow = getDateOffsetString(1);
  const dayAfter = getDateOffsetString(2);

  const runInTx = async (tx) => {
    if (resetExistingDemo) {
      await clearDemoRecords(tx);
    } else {
      const existingDemoCentre = await tx.procurementCentre.findFirst({
        where: { isDemo: true },
      });
      if (existingDemoCentre) {
        return { skipped: true, message: 'Demo data already exists.' };
      }
    }

    // 1. Create Demo Procurement Centres
    const indoreCentre = await tx.procurementCentre.create({
      data: {
        name: 'Indore Krishi Mandi (Demo)',
        code: 'KC-IND-01',
        village: 'Sanwer Road',
        district: 'Indore',
        state: 'Madhya Pradesh',
        address: 'Plot 14, Grain Market Yard, Indore',
        openTime: '09:00',
        closeTime: '17:00',
        dailyCapacity: 40,
        defaultAvgMinutes: 5,
        arrivalBufferMinutes: 15,
        isActive: true,
        isTemporarilyClosed: false,
        isDemo: true,
      },
    });

    const sehoreCentre = await tx.procurementCentre.create({
      data: {
        name: 'Sehore Procurement Hub (Demo)',
        code: 'KC-SEH-02',
        village: 'Ashta Yard',
        district: 'Sehore',
        state: 'Madhya Pradesh',
        address: 'Sector B, Mandi Complex, Sehore',
        openTime: '08:30',
        closeTime: '16:30',
        dailyCapacity: 32,
        defaultAvgMinutes: 6,
        arrivalBufferMinutes: 15,
        isActive: true,
        isTemporarilyClosed: false,
        isDemo: true,
      },
    });

    await upsertCentreCapacity(
      indoreCentre.id,
      {
        baselineDailyCapacity: 40,
        machineCapacity: 40,
        labourCapacity: 40,
        storageCapacity: 40,
        transportCapacity: 40,
        speedMultiplier: 1.0,
        machineOperational: true,
      },
      tx
    );

    // Give Sehore a realistic initial Storage constraint for bottleneck visibility
    await upsertCentreCapacity(
      sehoreCentre.id,
      {
        baselineDailyCapacity: 32,
        machineCapacity: 32,
        labourCapacity: 32,
        storageCapacity: 24,
        transportCapacity: 32,
        speedMultiplier: 1.0,
        machineOperational: true,
      },
      tx
    );

    const bhopalCentre = await tx.procurementCentre.upsert({
      where: { code: 'KC-BPL-03' },
      update: {
        name: 'Bhopal Procurement Hub (Demo)',
        village: 'Karond Yard (Demo)',
        district: 'Bhopal',
        state: 'Madhya Pradesh',
        address: 'Demo Agricultural Yard, Bhopal, Madhya Pradesh (Demo Location)',
        openTime: '09:00',
        closeTime: '17:00',
        dailyCapacity: 40,
        defaultAvgMinutes: 5,
        arrivalBufferMinutes: 15,
        isActive: true,
        isTemporarilyClosed: false,
        isDemo: true,
      },
      create: {
        name: 'Bhopal Procurement Hub (Demo)',
        code: 'KC-BPL-03',
        village: 'Karond Yard (Demo)',
        district: 'Bhopal',
        state: 'Madhya Pradesh',
        address: 'Demo Agricultural Yard, Bhopal, Madhya Pradesh (Demo Location)',
        openTime: '09:00',
        closeTime: '17:00',
        dailyCapacity: 40,
        defaultAvgMinutes: 5,
        arrivalBufferMinutes: 15,
        isActive: true,
        isTemporarilyClosed: false,
        isDemo: true,
      },
    });

    await upsertCentreCapacity(
      bhopalCentre.id,
      {
        baselineDailyCapacity: 40,
        machineCapacity: 40,
        labourCapacity: 40,
        storageCapacity: 40,
        transportCapacity: 40,
        speedMultiplier: 1.0,
        machineOperational: true,
      },
      tx
    );

    // 2. Generate Slots for 3 days
    for (const dateStr of [today, tomorrow, dayAfter]) {
      await ensureSlotsForDate(indoreCentre, dateStr, tx);
      await ensureSlotsForDate(sehoreCentre, dateStr, tx);
      await ensureSlotsForDate(bhopalCentre, dateStr, tx);
    }

    const indoreSlotsToday = await tx.slot.findMany({
      where: { centreId: indoreCentre.id, slotDate: today },
      orderBy: { startTime: 'asc' },
    });

    // 3. Create Demo Users (Admin, Operators, Farmers)
    const [adminHash, opHash, farmerHash] = await Promise.all([
      bcrypt.hash('Admin@123', 10),
      bcrypt.hash('Operator@123', 10),
      bcrypt.hash('Farmer@123', 10),
    ]);

    const admin = await tx.user.upsert({
      where: { phone: DEMO_ADMIN_PHONE },
      update: {
        fullName: 'Dr. Ananya Sharma (Demo Admin)',
        passwordHash: adminHash,
        role: 'ADMIN',
        assignedCentreId: null,
        isActive: true,
        isDemo: true,
      },
      create: {
        fullName: 'Dr. Ananya Sharma (Demo Admin)',
        phone: DEMO_ADMIN_PHONE,
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        isDemo: true,
      },
    });

    const indoreOp = await tx.user.create({
      data: {
        fullName: 'Vikram Singh (Indore Operator)',
        phone: '9000000002',
        passwordHash: opHash,
        role: 'OPERATOR',
        assignedCentreId: indoreCentre.id,
        isDemo: true,
      },
    });

    await tx.user.create({
      data: {
        fullName: 'Priya Nair (Sehore Operator)',
        phone: '9000000003',
        passwordHash: opHash,
        role: 'OPERATOR',
        assignedCentreId: sehoreCentre.id,
        isDemo: true,
      },
    });

    await tx.user.upsert({
      where: { phone: '9000000004' },
      update: {
        fullName: 'Amit Verma (Bhopal Operator)',
        passwordHash: opHash,
        role: 'OPERATOR',
        assignedCentreId: bhopalCentre.id,
        isActive: true,
        isDemo: true,
      },
      create: {
        fullName: 'Amit Verma (Bhopal Operator)',
        phone: '9000000004',
        passwordHash: opHash,
        role: 'OPERATOR',
        assignedCentreId: bhopalCentre.id,
        isActive: true,
        isDemo: true,
      },
    });

    const farmerDefs = [
      {
        fullName: 'Ramesh Patel',
        phone: '9800000001',
        village: 'Sonkatch',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-101',
        crop: 'Wheat',
        qty: 18,
      },
      {
        fullName: 'Sunita Verma',
        phone: '9800000002',
        village: 'Depalpur',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-102',
        crop: 'Soybean',
        qty: 12,
      },
      {
        fullName: 'Mahesh Yadav',
        phone: '9800000003',
        village: 'Ashta',
        district: 'Sehore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-103',
        crop: 'Wheat',
        qty: 22,
      },
      {
        fullName: 'Kavita Chouhan',
        phone: '9800000004',
        village: 'Sanwer',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-104',
        crop: 'Gram',
        qty: 15,
      },
      {
        fullName: 'Suresh Meena',
        phone: '9800000005',
        village: 'Mhow',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-105',
        crop: 'Wheat',
        qty: 20,
      },
      {
        fullName: 'Geeta Patidar',
        phone: '9800000006',
        village: 'Rau',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-106',
        crop: 'Wheat',
        qty: 14,
      },
      {
        fullName: 'Dinesh Solanki',
        phone: '9800000007',
        village: 'Hatod',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-107',
        crop: 'Soybean',
        qty: 16,
      },
      {
        fullName: 'Rekha Malviya',
        phone: '9800000008',
        village: 'Betma',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-108',
        crop: 'Wheat',
        qty: 19,
      },
      {
        fullName: 'Harish Thakur',
        phone: '9800000009',
        village: 'Kshipra',
        district: 'Indore',
        state: 'Madhya Pradesh',
        farmerIdCode: 'DEMO-MP-109',
        crop: 'Gram',
        qty: 11,
      },
    ];

    const farmers = [];
    for (const f of farmerDefs) {
      const created = await tx.user.create({
        data: {
          fullName: f.fullName,
          phone: f.phone,
          passwordHash: farmerHash,
          role: 'FARMER',
          isDemo: true,
          farmerProfile: {
            create: {
              village: f.village,
              district: f.district,
              state: f.state,
              farmerIdCode: f.farmerIdCode,
              isDemo: true,
            },
          },
        },
      });
      farmers.push({ user: created, meta: f });
    }

    // 4. Seed realistic today's queue at Indore (3 completed, 1 processing, 5 waiting)
    const now = new Date();
    const durations = [4.5, 5.5, 5.0];

    for (let i = 0; i < farmers.length; i += 1) {
      const { user, meta } = farmers[i];
      const slotIndex = i < 3 ? 0 : i < 7 ? 1 : 2;
      const slot = indoreSlotsToday[slotIndex] || indoreSlotsToday[0];
      const tokenNumber = i + 1;
      const tokenCode = `T-${String(tokenNumber).padStart(3, '0')}`;

      let bookingStatus = 'CONFIRMED';
      let tokenStatus = 'WAITING';
      if (i < 3) {
        bookingStatus = 'COMPLETED';
        tokenStatus = 'COMPLETED';
      } else if (i === 3) {
        bookingStatus = 'IN_PROGRESS';
        tokenStatus = 'PROCESSING';
      }

      const booking = await tx.booking.create({
        data: {
          farmerId: user.id,
          centreId: indoreCentre.id,
          slotId: slot.id,
          bookingDate: today,
          cropType: meta.crop,
          estimatedQuantityQuintals: meta.qty,
          status: bookingStatus,
          isDemo: true,
        },
      });

      await tx.slot.update({
        where: { id: slot.id },
        data: { bookedCount: { increment: 1 } },
      });

      const startedAt = new Date(now.getTime() - (60 - i * 8) * 60000);
      const completedAt = i < 3 ? new Date(startedAt.getTime() + durations[i] * 60000) : null;

      const token = await tx.queueToken.create({
        data: {
          bookingId: booking.id,
          centreId: indoreCentre.id,
          queueDate: today,
          tokenNumber,
          tokenCode,
          status: tokenStatus,
          calledAt: i <= 3 ? startedAt : null,
          startedAt: i <= 3 ? startedAt : null,
          completedAt,
          isDemo: true,
        },
      });

      if (i < 3) {
        await tx.processingRecord.create({
          data: {
            tokenId: token.id,
            centreId: indoreCentre.id,
            operatorId: indoreOp.id,
            startedAt,
            completedAt,
            durationMinutes: durations[i],
            notes: 'Demo historical procurement record',
            isDemo: true,
          },
        });

        for (const st of ['GATE', 'QUALITY_CHECK', 'WEIGHMENT', 'PROCUREMENT', 'PAYMENT']) {
          await tx.procurementTracking.create({
            data: {
              bookingId: booking.id,
              stage: st,
              status: 'COMPLETED',
              notes:
                st === 'PAYMENT'
                  ? '[Simulated Payment — Demo Only, not a real government payment]'
                  : `${st.replace('_', ' ')} completed (Demo).`,
              updatedById: indoreOp.id,
              isDemo: true,
            },
          });
        }
      } else if (i === 3) {
        await tx.procurementTracking.createMany({
          data: [
            {
              bookingId: booking.id,
              stage: 'GATE',
              status: 'COMPLETED',
              notes: 'Gate entry verified (Demo).',
              updatedById: indoreOp.id,
              isDemo: true,
            },
            {
              bookingId: booking.id,
              stage: 'QUALITY_CHECK',
              status: 'COMPLETED',
              notes: 'Moisture level 11.4% passed (Demo).',
              updatedById: indoreOp.id,
              isDemo: true,
            },
            {
              bookingId: booking.id,
              stage: 'WEIGHMENT',
              status: 'IN_PROGRESS',
              notes: 'Currently at digital weighbridge (Demo).',
              updatedById: indoreOp.id,
              isDemo: true,
            },
          ],
        });
      } else {
        await tx.procurementTracking.create({
          data: {
            bookingId: booking.id,
            stage: 'GATE',
            status: 'PENDING',
            notes: 'Slot booked; awaiting turn at gate (Demo).',
            updatedById: user.id,
            isDemo: true,
          },
        });

        await tx.notification.create({
          data: {
            userId: user.id,
            bookingId: booking.id,
            centreId: indoreCentre.id,
            type: 'BOOKING_CONFIRMED',
            title: `Demo Booking Confirmed — ${tokenCode}`,
            message: `Booked at ${indoreCentre.name} for ${today} (${slot.startTime}–${slot.endTime}).`,
            isDemo: true,
          },
        });
      }
    }

    await recalculateCentreQueueEtas(indoreCentre.id, today, { notifyOnShift: false }, tx);

    // 5. Seed at least 5 WAITING demo farmers at Sehore and Bhopal
    const sehoreAdded = await seedCentreWaitingQueue(tx, {
      centre: sehoreCentre,
      farmerDefs: SEHORE_FARMER_DEFS,
      farmerHash,
      today,
      targetWaiting: 5,
    });

    const bhopalAdded = await seedCentreWaitingQueue(tx, {
      centre: bhopalCentre,
      farmerDefs: BHOPAL_FARMER_DEFS,
      farmerHash,
      today,
      targetWaiting: 5,
    });

    const totalSeededFarmers = farmers.length + sehoreAdded + bhopalAdded;

    await tx.simulationEvent.create({
      data: {
        centreId: sehoreCentre.id,
        triggeredById: admin.id,
        eventType: 'STORAGE_REDUCED',
        description:
          '[SIMULATED DEMO SCENARIO] Sehore godown storage capacity set to 24/day to demonstrate bottleneck detection.',
        previousState: { storageCapacity: 32, effectiveCapacity: 32, limitingResource: 'NONE' },
        newState: { storageCapacity: 24, effectiveCapacity: 24, limitingResource: 'STORAGE' },
        isSimulated: true,
        isDemo: true,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: admin.id,
        role: 'ADMIN',
        action: 'DEMO_ENVIRONMENT_SEEDED',
        entityType: 'System',
        details: { today, centres: 3, farmers: totalSeededFarmers },
        isDemo: true,
      },
    });

    return {
      skipped: false,
      demoAdminId: admin.id,
      counts: {
        centres: 3,
        farmers: totalSeededFarmers,
        bookings: totalSeededFarmers,
      },
    };
  };

  if (externalTx) {
    return runInTx(externalTx);
  }
  return prisma.$transaction(runInTx);
}

module.exports = {
  seedDemoData,
  clearDemoRecords,
  seedCentreWaitingQueue,
  SEHORE_FARMER_DEFS,
  BHOPAL_FARMER_DEFS,
  DEMO_ADMIN_PHONE,
};
