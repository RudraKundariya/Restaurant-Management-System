import { Prisma, PrismaClient, TableStatus, UserRole } from '@prisma/client';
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

  // Starter Menu (Day 5: Categories, items, variants, modifier groups & modifiers)
  const categoryNames = ['Starters', 'Main Course', 'Breads', 'Beverages'];
  const categoriesByName = new Map<string, string>();
  for (let i = 0; i < categoryNames.length; i++) {
    const category = await prisma.menuCategory.upsert({
      where: { restaurantId_name: { restaurantId: restaurant.id, name: categoryNames[i] } },
      update: {},
      create: {
        restaurantId: restaurant.id,
        name: categoryNames[i],
        sortOrder: i + 1,
      },
    });
    categoriesByName.set(category.name, category.id);
  }

  const starterItems: Array<{
    category: string;
    name: string;
    description: string;
    price: number;
    taxRate: number;
    isVeg: boolean;
    prepTimeMin: number;
    tags: string[];
    sortOrder: number;
    variants?: Array<{ name: string; price: number }>;
    modifierGroups?: Array<{
      name: string;
      minSelect: number;
      maxSelect: number;
      modifiers: Array<{ name: string; priceDelta: number }>;
    }>;
  }> = [
    {
      category: 'Starters',
      name: 'Paneer Tikka',
      description: 'Char-grilled cottage cheese cubes marinated in spiced yogurt.',
      price: 260,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 15,
      tags: ['bestseller', 'tandoor'],
      sortOrder: 1,
      variants: [
        { name: 'Half (4 pcs)', price: 160 },
        { name: 'Full (8 pcs)', price: 260 },
      ],
      modifierGroups: [
        {
          name: 'Spice level',
          minSelect: 1,
          maxSelect: 1,
          modifiers: [
            { name: 'Mild', priceDelta: 0 },
            { name: 'Medium', priceDelta: 0 },
            { name: 'Spicy', priceDelta: 0 },
          ],
        },
      ],
    },
    {
      category: 'Starters',
      name: 'Chicken 65',
      description: 'Crispy spiced chicken tossed with curry leaves and green chillies.',
      price: 280,
      taxRate: 5,
      isVeg: false,
      prepTimeMin: 14,
      tags: ['spicy'],
      sortOrder: 2,
    },
    {
      category: 'Main Course',
      name: 'Dal Makhani',
      description: 'Slow-cooked black lentils finished with cream and cultured butter.',
      price: 220,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 18,
      tags: ['bestseller'],
      sortOrder: 1,
      variants: [
        { name: 'Half', price: 140 },
        { name: 'Full', price: 220 },
      ],
      modifierGroups: [
        {
          name: 'Extras',
          minSelect: 0,
          maxSelect: 2,
          modifiers: [
            { name: 'Extra butter', priceDelta: 30 },
            { name: 'Extra cream', priceDelta: 25 },
          ],
        },
      ],
    },
    {
      category: 'Main Course',
      name: 'Chicken Biryani',
      description: 'Aromatic basmati rice layered with marinated chicken and saffron.',
      price: 310,
      taxRate: 5,
      isVeg: false,
      prepTimeMin: 20,
      tags: ['bestseller'],
      sortOrder: 2,
      modifierGroups: [
        {
          name: 'Add-ons',
          minSelect: 0,
          maxSelect: 2,
          modifiers: [
            { name: 'Extra raita', priceDelta: 40 },
            { name: 'Boiled egg', priceDelta: 25 },
          ],
        },
      ],
    },
    {
      category: 'Breads',
      name: 'Butter Naan',
      description: 'Soft tandoori flatbread brushed with melted butter.',
      price: 50,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 6,
      tags: [],
      sortOrder: 1,
    },
    {
      category: 'Breads',
      name: 'Garlic Naan',
      description: 'Tandoori naan topped with roasted garlic and coriander.',
      price: 65,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 7,
      tags: ['bestseller'],
      sortOrder: 2,
    },
    {
      category: 'Beverages',
      name: 'Masala Chaas',
      description: 'Chilled spiced buttermilk with roasted cumin and mint.',
      price: 60,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 4,
      tags: ['cooling'],
      sortOrder: 1,
    },
    {
      category: 'Beverages',
      name: 'Fresh Lime Soda',
      description: 'Refreshing lime fizz served sweet, salted, or mixed.',
      price: 75,
      taxRate: 5,
      isVeg: true,
      prepTimeMin: 4,
      tags: [],
      sortOrder: 2,
      modifierGroups: [
        {
          name: 'Preference',
          minSelect: 1,
          maxSelect: 1,
          modifiers: [
            { name: 'Sweet', priceDelta: 0 },
            { name: 'Salted', priceDelta: 0 },
            { name: 'Sweet & Salted', priceDelta: 0 },
          ],
        },
      ],
    },
  ];

  for (const itemDef of starterItems) {
    const existingItem = await prisma.menuItem.findUnique({
      where: { restaurantId_name: { restaurantId: restaurant.id, name: itemDef.name } },
      select: { id: true },
    });

    if (existingItem) {
      continue;
    }

    const categoryId = categoriesByName.get(itemDef.category);
    if (!categoryId) {
      continue;
    }

    await prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        categoryId,
        name: itemDef.name,
        description: itemDef.description,
        price: new Prisma.Decimal(itemDef.price),
        taxRate: new Prisma.Decimal(itemDef.taxRate),
        isVeg: itemDef.isVeg,
        prepTimeMin: itemDef.prepTimeMin,
        tags: itemDef.tags,
        sortOrder: itemDef.sortOrder,
        ...(itemDef.variants
          ? {
              variants: {
                create: itemDef.variants.map((v, idx) => ({
                  restaurantId: restaurant.id,
                  name: v.name,
                  price: new Prisma.Decimal(v.price),
                  sortOrder: idx + 1,
                })),
              },
            }
          : {}),
        ...(itemDef.modifierGroups
          ? {
              modifierGroups: {
                create: itemDef.modifierGroups.map((mg, mgIdx) => ({
                  restaurantId: restaurant.id,
                  name: mg.name,
                  minSelect: mg.minSelect,
                  maxSelect: mg.maxSelect,
                  sortOrder: mgIdx + 1,
                  modifiers: {
                    create: mg.modifiers.map((m, mIdx) => ({
                      restaurantId: restaurant.id,
                      name: m.name,
                      priceDelta: new Prisma.Decimal(m.priceDelta),
                      sortOrder: mIdx + 1,
                    })),
                  },
                })),
              },
            }
          : {}),
      },
    });
  }

  console.log({
    restaurant: restaurant.name,
    floors: [indoorFloor.name, terraceFloor.name],
    tablesCount: tableDefinitions.length,
    menuCategories: categoryNames.length,
    menuItemsSeeded: starterItems.length,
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
