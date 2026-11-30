const prisma = require('../config/prisma');

async function recordAuditLog(
  { userId = null, role = 'SYSTEM', action, entityType, entityId = null, details = null, isDemo = false },
  tx = prisma
) {
  return tx.auditLog.create({
    data: {
      userId,
      role,
      action,
      entityType,
      entityId: entityId !== null && entityId !== undefined ? String(entityId) : null,
      details,
      isDemo,
    },
  });
}

module.exports = { recordAuditLog };
