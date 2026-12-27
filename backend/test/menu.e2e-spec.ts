import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { rm } from 'fs/promises';
import { join } from 'path';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/modules/common/filters/http-exception.filter';
import { StorageService } from '../src/modules/menu/storage.service';
import { PrismaService } from '../src/prisma/prisma.service';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('Menu Module (e2e)', () => {
  jest.setTimeout(30000);

  let app: INestApplication;
  let prisma: PrismaService;
  let storageService: StorageService;

  const primarySlug = 'spice-garden-main';
  let primaryRestaurantId: string;
  let managerToken: string;
  let kitchenToken: string;
  let waiterToken: string;

  let otherRestaurantId: string;
  let otherCategoryId: string;
  let otherItemId: string;

  let createdCategoryId: string | undefined;
  let createdItemId: string | undefined;
  let uploadedFilePath: string | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    prisma = app.get(PrismaService);
    storageService = app.get(StorageService);

    const primary = await prisma.restaurant.findUniqueOrThrow({ where: { slug: primarySlug } });
    primaryRestaurantId = primary.id;

    await prisma.restaurant.deleteMany({ where: { slug: 'tenant-b-day5-e2e' } });
    const other = await prisma.restaurant.create({
      data: { name: 'Tenant B Menu', slug: 'tenant-b-day5-e2e' },
    });
    otherRestaurantId = other.id;

    const otherCat = await prisma.menuCategory.create({
      data: { restaurantId: otherRestaurantId, name: 'B Starters', sortOrder: 1 },
    });
    otherCategoryId = otherCat.id;

    const otherItem = await prisma.menuItem.create({
      data: {
        restaurantId: otherRestaurantId,
        categoryId: otherCategoryId,
        name: 'Tenant B Dish',
        price: 199,
      },
    });
    otherItemId = otherItem.id;

    const managerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-day5-e2e')
      .send({
        email: 'manager@spicegarden.in',
        password: 'Manager@1234',
        restaurantSlug: primarySlug,
      })
      .expect(200);
    managerToken = managerLogin.body.accessToken as string;

    const kitchenLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-day5-e2e')
      .send({ email: 'kitchen@spicegarden.in', pin: '2222', restaurantSlug: primarySlug })
      .expect(200);
    kitchenToken = kitchenLogin.body.accessToken as string;

    const waiterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-day5-e2e')
      .send({ email: 'waiter@spicegarden.in', pin: '1111', restaurantSlug: primarySlug })
      .expect(200);
    waiterToken = waiterLogin.body.accessToken as string;
  });

  afterAll(async () => {
    if (prisma) {
      if (createdItemId) {
        await prisma.menuItem.deleteMany({ where: { id: createdItemId } });
      }
      if (createdCategoryId) {
        await prisma.menuCategory.deleteMany({ where: { id: createdCategoryId } });
      }
      await prisma.refreshToken.deleteMany({
        where: { restaurantId: primaryRestaurantId, userAgent: 'srms-day5-e2e' },
      });
      if (otherRestaurantId) {
        await prisma.restaurant.deleteMany({ where: { id: otherRestaurantId } });
      }
    }
    if (uploadedFilePath) {
      await rm(uploadedFilePath, { force: true });
    }
    if (app) {
      await app.close();
    }
  });

  it('serves seeded public guest menu without auth and with zero cost fields', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/menu?restaurantSlug=${primarySlug}`)
      .expect(200);

    expect(res.body.restaurant.slug).toBe(primarySlug);
    expect(res.body.categories.length).toBeGreaterThanOrEqual(4);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/avgCost|unitCost|lastCost|cogs|autoUnavailable/i);

    // Filter veg only
    const vegRes = await request(app.getHttpServer())
      .get(`/api/v1/menu?restaurantSlug=${primarySlug}&isVeg=true`)
      .expect(200);
    const vegItems = (
      vegRes.body.categories as Array<{ items: Array<{ isVeg: boolean }> }>
    ).flatMap((c) => c.items);
    expect(vegItems.length).toBeGreaterThan(0);
    expect(vegItems.every((i) => i.isVeg === true)).toBe(true);
  });

  it('supports uploading valid images and rejects fake files', async () => {
    const uploadRes = await request(app.getHttpServer())
      .post('/api/v1/admin/menu/upload')
      .set('Authorization', `Bearer ${managerToken}`)
      .attach('file', VALID_PNG, { filename: 'dish.png', contentType: 'image/png' })
      .expect(201);

    expect(uploadRes.body.url).toMatch(/^\/uploads\/menu\/.+\.png$/);
    uploadedFilePath = join(
      storageService.getUploadsRoot(),
      'menu',
      primaryRestaurantId,
      `${uploadRes.body.fileId}.png`,
    );

    // Reject disguised executable/text file
    await request(app.getHttpServer())
      .post('/api/v1/admin/menu/upload')
      .set('Authorization', `Bearer ${managerToken}`)
      .attach('file', Buffer.from('not-actually-a-png-file-contents'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Reject waiter upload
    await request(app.getHttpServer())
      .post('/api/v1/admin/menu/upload')
      .set('Authorization', `Bearer ${waiterToken}`)
      .attach('file', VALID_PNG, { filename: 'dish.png', contentType: 'image/png' })
      .expect(403);
  });

  it('allows Manager to create/update/read/deactivate full menu items with variants & modifiers', async () => {
    // Create category
    const catRes = await request(app.getHttpServer())
      .post('/api/v1/admin/menu/categories')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Desserts E2E', sortOrder: 10 })
      .expect(201);
    createdCategoryId = catRes.body.id as string;

    // Validation: minSelect > maxSelect rejected
    await request(app.getHttpServer())
      .post('/api/v1/admin/menu/items')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        categoryId: createdCategoryId,
        name: 'Invalid Mod Item',
        price: 100,
        modifierGroups: [
          {
            name: 'Broken',
            minSelect: 3,
            maxSelect: 1,
            modifiers: [{ name: 'A' }],
          },
        ],
      })
      .expect(400);

    // Create item with variants & modifier groups
    const itemRes = await request(app.getHttpServer())
      .post('/api/v1/admin/menu/items')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        categoryId: createdCategoryId,
        name: 'Gulab Jamun E2E',
        description: 'Warm khoya dumplings in saffron syrup.',
        price: 90,
        taxRate: 5,
        isVeg: true,
        prepTimeMin: 5,
        tags: ['sweet', 'dessert'],
        variants: [
          { name: '2 pcs', price: 90 },
          { name: '4 pcs', price: 160 },
        ],
        modifierGroups: [
          {
            name: 'Serving',
            minSelect: 0,
            maxSelect: 1,
            modifiers: [{ name: 'With vanilla ice cream', priceDelta: 50 }],
          },
        ],
      })
      .expect(201);
    createdItemId = itemRes.body.id as string;
    expect(itemRes.body.variants).toHaveLength(2);
    expect(itemRes.body.modifierGroups[0].modifiers[0].priceDelta).toBe(50);

    // Visible on public guest item detail
    const publicDetail = await request(app.getHttpServer())
      .get(`/api/v1/menu/items/${createdItemId}`)
      .expect(200);
    expect(publicDetail.body.name).toBe('Gulab Jamun E2E');
    expect(publicDetail.body.autoUnavailable).toBeUndefined();

    // Update item & replace variants
    const updatedRes = await request(app.getHttpServer())
      .put(`/api/v1/admin/menu/items/${createdItemId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        price: 110,
        variants: [{ name: '3 pcs', price: 130 }],
      })
      .expect(200);
    expect(updatedRes.body.price).toBe(110);
    expect(updatedRes.body.variants).toHaveLength(1);
    expect(updatedRes.body.variants[0].name).toBe('3 pcs');

    // Kitchen can toggle availability sold out & back on
    const soldOutRes = await request(app.getHttpServer())
      .patch(`/api/v1/menu/items/${createdItemId}/availability`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ isAvailable: false })
      .expect(200);
    expect(soldOutRes.body.isAvailable).toBe(false);

    // Waiter cannot toggle availability
    await request(app.getHttpServer())
      .patch(`/api/v1/menu/items/${createdItemId}/availability`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ isAvailable: true })
      .expect(403);

    // Soft delete hides item from public menu
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/admin/menu/items/${createdItemId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(delRes.body.deactivated).toBe(true);

    await request(app.getHttpServer()).get(`/api/v1/menu/items/${createdItemId}`).expect(404);
  });

  it('blocks cross-tenant menu access with 403 CROSS_TENANT_ACCESS', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/admin/menu/items')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ categoryId: otherCategoryId, name: 'Cross Cat Dish', price: 50 })
      .expect(403);

    await request(app.getHttpServer())
      .put(`/api/v1/admin/menu/categories/${otherCategoryId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Hacked Cat' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/menu/items/${otherItemId}/availability`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ isAvailable: false })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/menu/items/${otherItemId}?restaurantSlug=${primarySlug}`)
      .expect(403);
  });
});
