const prisma = require('../config/prisma');

async function createNotification(
  { userId, bookingId = null, centreId = null, type, title, message, isDemo = false },
  tx = prisma
) {
  return tx.notification.create({
    data: {
      userId,
      bookingId,
      centreId,
      type,
      title,
      message,
      isDemo,
    },
  });
}

module.exports = { createNotification };
