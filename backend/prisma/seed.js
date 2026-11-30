require('dotenv').config();
const prisma = require('../src/config/prisma');
const { seedDemoData } = require('./seedService');

async function main() {
  const forceReset = process.argv.includes('--reset');
  console.log(`Running KisanSathi Demo Seed (reset=${forceReset})...`);
  const result = await seedDemoData({ resetExistingDemo: forceReset });
  console.log('Seed result:', result);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
