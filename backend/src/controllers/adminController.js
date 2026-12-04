const bcrypt = require('bcryptjs');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { AppError } = require('../middleware/errorHandler');
const { parsePositiveIntId } = require('../middleware/validate');
const { calculateEffectiveCapacity } = require('../services/capacityService');
const { getTodayDateString } = require('../utils/dateTime');
const { recordAuditLog } = require('../utils/audit');
const { seedDemoData } = require('../../prisma/seedService');

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2),
  phone: z.string().trim().regex(/^[0-9]{10,15}$/),
  password: z.string().min(6),
  role: z.enum(['OPERATOR', 'ADMIN']),
  assignedCentreId: z.coerce.number().int().positive().optional().nullable(),
});

async function getAdminDashboardStats(req, res, next) {
  try {
    const today = getTodayDateString();

    const [
      totalFarmers,
      totalCentres,
      totalBookings,
      activeQueueTokens,
      completedProcurements,
      centres,
      bookingsByStatus,
      recentAuditLogs,
      recentSimulations,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'FARMER' } }),
      prisma.procurementCentre.count(),
      prisma.booking.count(),
      prisma.queueToken.count({
        where: { queueDate: today, status: { in: ['WAITING', 'CALLED', 'PROCESSING'] } },
      }),
      prisma.booking.count({ where: { status: 'COMPLETED' } }),
      prisma.procurementCentre.findMany({
        include: {
          capacity: true,
          _count: {
            select: { bookings: true },
          },
        },
        orderBy: { id: 'asc' },
      }),
      prisma.booking.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          user: { select: { fullName: true, phone: true } },
        },
      }),
      prisma.simulationEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          centre: { select: { name: true, code: true } },
          triggeredBy: { select: { fullName: true } },
        },
      }),
    ]);

    const centreStats = await Promise.all(
      centres.map(async (c) => {
        const cap = c.capacity || {
          baselineDailyCapacity: c.dailyCapacity,
          machineCapacity: c.dailyCapacity,
          labourCapacity: c.dailyCapacity,
          storageCapacity: c.dailyCapacity,
          transportCapacity: c.dailyCapacity,
        };
        const analysis = calculateEffectiveCapacity(cap);

        const [todayWaiting, todayCompleted, avgDurationAgg] = await Promise.all([
          prisma.queueToken.count({
            where: {
              centreId: c.id,
              queueDate: today,
              status: { in: ['WAITING', 'CALLED', 'PROCESSING'] },
            },
          }),
          prisma.queueToken.count({
            where: { centreId: c.id, queueDate: today, status: 'COMPLETED' },
          }),
          prisma.processingRecord.aggregate({
            where: { centreId: c.id },
            _avg: { durationMinutes: true },
          }),
        ]);

        return {
          id: c.id,
          name: c.name,
          code: c.code,
          district: c.district,
          state: c.state,
          isActive: c.isActive,
          isTemporarilyClosed: c.isTemporarilyClosed,
          dailyCapacity: c.dailyCapacity,
          effectiveCapacity: analysis.effectiveCapacity,
          limitingResource: analysis.limitingResourceLabel,
          isConstrained: analysis.isConstrained,
          warnings: analysis.warnings,
          totalBookings: c._count.bookings,
          todayWaiting,
          todayCompleted,
          avgProcessingMinutes: avgDurationAgg._avg.durationMinutes
            ? Number(avgDurationAgg._avg.durationMinutes.toFixed(1))
            : c.defaultAvgMinutes,
        };
      })
    );

    const capacityWarnings = centreStats.flatMap((cs) =>
      cs.warnings.map((w) => ({
        centreId: cs.id,
        centreName: cs.name,
        code: cs.code,
        warning: w,
      }))
    );

    return res.json({
      success: true,
      summary: {
        totalFarmers,
        totalCentres,
        totalBookings,
        activeQueues: activeQueueTokens,
        completedProcurements,
      },
      bookingStats: bookingsByStatus.map((b) => ({ status: b.status, count: b._count.id })),
      centreStats,
      capacityWarnings,
      recentSimulations,
      recentAuditLogs,
    });
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        phone: true,
        role: true,
        assignedCentreId: true,
        assignedCentre: { select: { id: true, name: true, code: true } },
        farmerProfile: true,
        isActive: true,
        isDemo: true,
        createdAt: true,
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    });

    return res.json({ success: true, users });
  } catch (err) {
    next(err);
  }
}

async function createStaffUser(req, res, next) {
  try {
    const data = req.validated;

    if (data.role === 'OPERATOR') {
      if (!data.assignedCentreId) {
        throw new AppError('Operators must be assigned to a procurement centre.', 400);
      }
      const assignedCentre = await prisma.procurementCentre.findUnique({
        where: { id: data.assignedCentreId },
        select: { id: true },
      });
      if (!assignedCentre) {
        throw new AppError('Assigned procurement centre not found.', 404);
      }
    }

    const existing = await prisma.user.findUnique({ where: { phone: data.phone } });
    if (existing) {
      throw new AppError('Phone number already registered.', 409);
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const user = await prisma.user.create({
      data: {
        fullName: data.fullName,
        phone: data.phone,
        passwordHash,
        role: data.role,
        assignedCentreId: data.role === 'OPERATOR' ? data.assignedCentreId : null,
        isDemo: false,
      },
      select: {
        id: true,
        fullName: true,
        phone: true,
        role: true,
        assignedCentreId: true,
        isActive: true,
      },
    });

    await recordAuditLog({
      userId: req.user.id,
      role: req.user.role,
      action: 'STAFF_USER_CREATED',
      entityType: 'User',
      entityId: user.id,
      details: { role: user.role, assignedCentreId: user.assignedCentreId },
    });

    return res.status(201).json({
      success: true,
      message: `${user.role} account created successfully.`,
      user,
    });
  } catch (err) {
    next(err);
  }
}

async function toggleUserStatus(req, res, next) {
  try {
    const userId = parsePositiveIntId(req.params.id, 'user ID');
    if (userId === req.user.id) {
      throw new AppError('You cannot deactivate your own admin account.', 400);
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      throw new AppError('User not found.', 404);
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: !target.isActive },
      select: { id: true, fullName: true, role: true, isActive: true },
    });

    await recordAuditLog({
      userId: req.user.id,
      role: req.user.role,
      action: updated.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: updated.id,
      details: { fullName: updated.fullName, role: updated.role },
      isDemo: target.isDemo,
    });

    return res.json({
      success: true,
      message: `User ${updated.fullName} is now ${updated.isActive ? 'Active' : 'Inactive'}.`,
      user: updated,
    });
  } catch (err) {
    next(err);
  }
}

async function resetDemoEnvironment(req, res, next) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const seeded = await seedDemoData({ resetExistingDemo: true, tx });

      // Verify actor exists in DB after reset (supports real admins, preserved demo admin, or null if system)
      const actor = req.user?.id
        ? await tx.user.findUnique({ where: { id: req.user.id }, select: { id: true, role: true } })
        : null;

      await recordAuditLog(
        {
          userId: actor ? actor.id : null,
          role: actor ? actor.role : req.user?.role || 'SYSTEM',
          action: 'DEMO_DATA_RESET',
          entityType: 'System',
          details: seeded.counts,
          isDemo: Boolean(req.user?.isDemo),
        },
        tx
      );

      return seeded;
    });

    return res.json({
      success: true,
      message: 'Demo data reset cleanly without affecting real user accounts.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createStaffSchema,
  getAdminDashboardStats,
  listUsers,
  createStaffUser,
  toggleUserStatus,
  resetDemoEnvironment,
};
