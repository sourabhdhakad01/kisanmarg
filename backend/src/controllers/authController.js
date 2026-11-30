const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { env } = require('../config/env');
const { AppError } = require('../middleware/errorHandler');
const { recordAuditLog } = require('../utils/audit');

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9]{10,15}$/, 'Phone number must be 10 to 15 digits'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirmPassword: z.string().min(6, 'Confirm password is required'),
    village: z.string().trim().min(2, 'Village is required'),
    district: z.string().trim().min(2, 'District is required'),
    state: z.string().trim().min(2, 'State is required'),
    farmerIdCode: z.string().trim().optional().nullable(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  phone: z.string().trim().min(6, 'Phone number is required'),
  password: z.string().min(1, 'Password is required'),
});

function signToken(user) {
  return jwt.sign({ userId: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

function sanitizeUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    assignedCentreId: user.assignedCentreId,
    assignedCentre: user.assignedCentre || null,
    farmerProfile: user.farmerProfile || null,
    isActive: user.isActive,
    isDemo: user.isDemo,
    createdAt: user.createdAt,
  };
}

async function registerFarmer(req, res, next) {
  try {
    const data = req.validated;

    const existing = await prisma.user.findUnique({ where: { phone: data.phone } });
    if (existing) {
      throw new AppError('This phone number is already registered. Please log in.', 409);
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: data.fullName,
          phone: data.phone,
          passwordHash,
          role: 'FARMER',
          isDemo: false,
          farmerProfile: {
            create: {
              village: data.village,
              district: data.district,
              state: data.state,
              farmerIdCode: data.farmerIdCode || null,
              isDemo: false,
            },
          },
        },
        include: {
          farmerProfile: true,
        },
      });

      await recordAuditLog(
        {
          userId: user.id,
          role: user.role,
          action: 'FARMER_REGISTERED',
          entityType: 'User',
          entityId: user.id,
          details: { phone: user.phone, district: data.district, state: data.state },
          isDemo: false,
        },
        tx
      );

      return user;
    });

    const token = signToken(created);

    return res.status(201).json({
      success: true,
      message: 'Farmer account registered successfully. Note: Phone numbers are not OTP-verified in this standalone MVP.',
      token,
      user: sanitizeUser(created),
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { phone, password } = req.validated;

    const user = await prisma.user.findUnique({
      where: { phone },
      include: {
        farmerProfile: true,
        assignedCentre: {
          select: { id: true, name: true, code: true, district: true, state: true },
        },
      },
    });

    if (!user) {
      throw new AppError('Invalid phone number or password.', 401);
    }

    if (!user.isActive) {
      throw new AppError('This account has been deactivated by an administrator.', 403);
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      throw new AppError('Invalid phone number or password.', 401);
    }

    const token = signToken(user);

    await recordAuditLog({
      userId: user.id,
      role: user.role,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      details: { phone: user.phone },
      isDemo: user.isDemo,
    });

    return res.json({
      success: true,
      message: 'Login successful.',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        farmerProfile: true,
        assignedCentre: {
          select: { id: true, name: true, code: true, district: true, state: true },
        },
      },
    });

    if (!user) {
      throw new AppError('User not found.', 404);
    }

    return res.json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  registerSchema,
  loginSchema,
  registerFarmer,
  login,
  getMe,
};
