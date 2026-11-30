const app = require('./app');
const { env, validateEnv } = require('./config/env');
const prisma = require('./config/prisma');

async function startServer() {
  validateEnv();
  await prisma.$connect();
  console.log('Connected to PostgreSQL successfully.');

  app.listen(env.port, () => {
    console.log(`KisanSathi Backend running on port ${env.port} (${env.nodeEnv})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KisanSathi server:', err.message);
  process.exit(1);
});
