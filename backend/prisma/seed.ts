import { PrismaClient, TableStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();

function generateQrToken(): string {
  return randomBytes(16).toString('hex');
}

async function main() {
  console.log('Seeding SRMS demo restaurant...');

  const restaurant = await prisma.restaurant.upsert({
    where: { slug: 'spice-garden-main' },
    update: {},
    create: {
      name: 'Spice Garden Kitchen',
      slug: 'spice-garden-main',
      address: '14 MG Road, Indiranagar, Bengaluru 560038',
      phone: '+91 80 4123 4567',
      gstin: '29AABCS1429B1Z5',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      settings: {
        taxRatePercent: 5,
        serviceChargeEnabled: true,
        serviceChargePercent: 5,
        businessDayCutoffHour: 5,
        sessionIdleTimeoutMinutes: 60,
        alerts: {
          callWaiterEscalateSec: 90,
          requestBillEscalateSec: 120,
          longWaitNoOrderMin: 10,
          orderDelayWarnMin: 5,
          cleaningDelayMin: 5,
        },
        approvalLimits: {
          purchaseOrderInr: 10000,
          vendorPaymentInr: 10000,
          expenseInr: 5000,
          cashVarianceToleranceInr: 200,
          stockVariancePercent: 5,
        },
      },
    },
  });

  // Staff accounts (Owner, Manager, Waiter, Kitchen, Cleaner)
  const ownerHash = await argon2.hash('Owner@1234');
  const managerHash = await argon2.hash('Manager@1234');
  const pin1111 = await argon2.hash('1111');
  const pin2222 = await argon2.hash('2222');
  const pin3333 = await argon2.hash('3333');

  const owner = await prisma.user.upsert({
    where: { restaurantId_email: { restaurantId: restaurant.id, email: 'owner@spicegarden.in' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Aarav Mehta',
      email: 'owner@spicegarden.in',
      phone: '+919800000001',
      passwordHash: ownerHash,
      role: UserRole.OWNER,
    },
  });

  const manager = await prisma.user.upsert({
    where: { restaurantId_email: { restaurantId: restaurant.id, email: 'manager@spicegarden.in' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Sravani Rao',
      email: 'manager@spicegarden.in',
      phone: '+919800000002',
      passwordHash: managerHash,
      role: UserRole.MANAGER,
    },
  });

  const waiter = await prisma.user.upsert({
    where: { restaurantId_email: { restaurantId: restaurant.id, email: 'waiter@spicegarden.in' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Kiran Verma',
      email: 'waiter@spicegarden.in',
      phone: '+919800000003',
      pinHash: pin1111,
      role: UserRole.WAITER,
    },
  });

  const kitchen = await prisma.user.upsert({
    where: { restaurantId_email: { restaurantId: restaurant.id, email: 'kitchen@spicegarden.in' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Ravi Kumar',
      email: 'kitchen@spicegarden.in',
      phone: '+919800000004',
      pinHash: pin2222,
      role: UserRole.KITCHEN,
    },
  });

  const cleaner = await prisma.user.upsert({
    where: { restaurantId_email: { restaurantId: restaurant.id, email: 'cleaner@spicegarden.in' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Meena Devi',
      email: 'cleaner@spicegarden.in',
      phone: '+919800000005',
      pinHash: pin3333,
      role: UserRole.CLEANER,
    },
  });

  // 2 Floors: Indoor (10 tables) + Terrace (5 tables) = 15 tables total
  const indoorFloor = await prisma.floor.upsert({
    where: { restaurantId_name: { restaurantId: restaurant.id, name: 'Indoor' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Indoor',
      sortOrder: 1,
    },
  });

  const terraceFloor = await prisma.floor.upsert({
    where: { restaurantId_name: { restaurantId: restaurant.id, name: 'Terrace' } },
    update: {},
    create: {
      restaurantId: restaurant.id,
      name: 'Terrace',
      sortOrder: 2,
    },
  });

  const tableDefinitions = [
    // Indoor: T01 - T10
    { label: 'T01', floorId: indoorFloor.id, capacity: 2, shape: 'square', posX: 40, posY: 40 },
    { label: 'T02', floorId: indoorFloor.id, capacity: 4, shape: 'rect', posX: 180, posY: 40 },
    { label: 'T03', floorId: indoorFloor.id, capacity: 4, shape: 'rect', posX: 340, posY: 40 },
    { label: 'T04', floorId: indoorFloor.id, capacity: 2, shape: 'round', posX: 500, posY: 40 },
    { label: 'T05', floorId: indoorFloor.id, capacity: 4, shape: 'rect', posX: 640, posY: 40 },
    { label: 'T06', floorId: indoorFloor.id, capacity: 2, shape: 'square', posX: 40, posY: 180 },
    { label: 'T07', floorId: indoorFloor.id, capacity: 4, shape: 'rect', posX: 180, posY: 180 },
    { label: 'T08', floorId: indoorFloor.id, capacity: 6, shape: 'rect', posX: 340, posY: 180 },
    { label: 'T09', floorId: indoorFloor.id, capacity: 4, shape: 'round', posX: 500, posY: 180 },
    { label: 'T10', floorId: indoorFloor.id, capacity: 6, shape: 'rect', posX: 640, posY: 180 },
    // Terrace: T11 - T15
    { label: 'T11', floorId: terraceFloor.id, capacity: 4, shape: 'round', posX: 40, posY: 40 },
    { label: 'T12', floorId: terraceFloor.id, capacity: 4, shape: 'round', posX: 180, posY: 40 },
    { label: 'T13', floorId: terraceFloor.id, capacity: 2, shape: 'square', posX: 320, posY: 40 },
    { label: 'T14', floorId: terraceFloor.id, capacity: 6, shape: 'rect', posX: 460, posY: 40 },
    { label: 'T15', floorId: terraceFloor.id, capacity: 4, shape: 'rect', posX: 620, posY: 40 },
  ];

  for (const def of tableDefinitions) {
    await prisma.table.upsert({
      where: { restaurantId_label: { restaurantId: restaurant.id, label: def.label } },
      update: {},
      create: {
        restaurantId: restaurant.id,
        floorId: def.floorId,
        label: def.label,
        capacity: def.capacity,
        shape: def.shape,
        posX: def.posX,
        posY: def.posY,
        width: def.shape === 'rect' ? 120 : 90,
        height: 90,
        status: TableStatus.AVAILABLE,
        qrToken: generateQrToken(),
        assignedWaiterId: waiter.id,
      },
    });
  }

  console.log({
    restaurant: restaurant.name,
    floors: [indoorFloor.name, terraceFloor.name],
    tablesCount: tableDefinitions.length,
    staff: [owner.role, manager.role, waiter.role, kitchen.role, cleaner.role],
  });
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
