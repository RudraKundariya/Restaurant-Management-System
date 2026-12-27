import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/modules/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Tenant Isolation, Restaurant, Floors & Tables APIs (e2e)', () => {
  jest.setTimeout(30000);

  let app: INestApplication;
  let prisma: PrismaService;

  const primarySlug = 'spice-garden-main';
  let primaryRestaurantId: string;
  let originalSettings: Prisma.JsonValue;
  let originalName: string;
  let ownerToken: string;
  let managerToken: string;
  let waiterToken: string;

  let otherRestaurantId: string;
  let otherFloorId: string;
  let otherTableId: string;
  let otherWaiterId: string;

  let createdFloorId: string | undefined;
  let createdTableId: string | undefined;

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

    const primary = await prisma.restaurant.findUniqueOrThrow({ where: { slug: primarySlug } });
    primaryRestaurantId = primary.id;
    originalSettings = primary.settings;
    originalName = primary.name;

    // Clean up any leftover tenant from an interrupted test run
    await prisma.restaurant.deleteMany({ where: { slug: 'tenant-b-day4-e2e' } });

    // Create Tenant B with a floor, table, and waiter for cross-tenant tests
    const other = await prisma.restaurant.create({
      data: {
        name: 'Tenant B Restaurant',
        slug: 'tenant-b-day4-e2e',
      },
    });
    otherRestaurantId = other.id;

    const otherWaiter = await prisma.user.create({
      data: {
        restaurantId: otherRestaurantId,
        name: 'Tenant B Waiter',
        email: 'waiter@tenantb.test',
        pinHash: await argon2.hash('9999'),
        role: UserRole.WAITER,
      },
    });
    otherWaiterId = otherWaiter.id;

    const otherFloor = await prisma.floor.create({
      data: {
        restaurantId: otherRestaurantId,
        name: 'Tenant B Rooftop',
        sortOrder: 1,
      },
    });
    otherFloorId = otherFloor.id;

    const otherTable = await prisma.table.create({
      data: {
        restaurantId: otherRestaurantId,
        floorId: otherFloorId,
        label: 'B01',
        capacity: 4,
        qrToken: 'tenant-b-e2e-qr-token-0001',
      },
    });
    otherTableId = otherTable.id;

    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-day4-e2e')
      .send({ email: 'owner@spicegarden.in', password: 'Owner@1234', restaurantSlug: primarySlug })
      .expect(200);
    ownerToken = ownerLogin.body.accessToken as string;

    const managerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-day4-e2e')
      .send({
        email: 'manager@spicegarden.in',
        password: 'Manager@1234',
        restaurantSlug: primarySlug,
      })
      .expect(200);
    managerToken = managerLogin.body.accessToken as string;

    const waiterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-day4-e2e')
      .send({ email: 'waiter@spicegarden.in', pin: '1111', restaurantSlug: primarySlug })
      .expect(200);
    waiterToken = waiterLogin.body.accessToken as string;
  });

  afterAll(async () => {
    if (prisma) {
      if (createdTableId) {
        await prisma.table.deleteMany({ where: { id: createdTableId } });
      }
      if (createdFloorId) {
        await prisma.floor.deleteMany({ where: { id: createdFloorId } });
      }
      await prisma.restaurant.update({
        where: { id: primaryRestaurantId },
        data: {
          name: originalName,
          settings: originalSettings as Prisma.InputJsonObject,
        },
      });
      await prisma.refreshToken.deleteMany({
        where: { restaurantId: primaryRestaurantId, userAgent: 'srms-day4-e2e' },
      });
      if (otherRestaurantId) {
        await prisma.restaurant.deleteMany({ where: { id: otherRestaurantId } });
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('builds a valid Swagger OpenAPI document covering Day 4 routes', () => {
    const config = new DocumentBuilder()
      .setTitle('SRMS Backend API')
      .setVersion('1.1')
      .addBearerAuth()
      .build();
    const doc = SwaggerModule.createDocument(app, config);

    expect(doc.paths['/api/v1/admin/settings']).toBeDefined();
    expect(doc.paths['/api/v1/admin/floors']).toBeDefined();
    expect(doc.paths['/api/v1/admin/tables']).toBeDefined();
    expect(doc.paths['/api/v1/floor']).toBeDefined();
  });

  it('supports reading and updating restaurant profile and settings with RBAC', async () => {
    // OWNER & MANAGER can read
    const restRes = await request(app.getHttpServer())
      .get('/api/v1/admin/restaurant')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(restRes.body.slug).toBe(primarySlug);

    await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);

    // WAITER cannot read admin settings; MANAGER cannot mutate settings
    await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ taxRatePercent: 12 })
      .expect(403);

    // Validation rejects out-of-range settings
    const invalidRes = await request(app.getHttpServer())
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ taxRatePercent: 150, businessDayCutoffHour: 29 })
      .expect(400);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');

    // Partial deep-merge update preserves sibling keys
    const updatedRes = await request(app.getHttpServer())
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ alerts: { callWaiterEscalateSec: 75 } })
      .expect(200);
    expect(updatedRes.body.settings.alerts.callWaiterEscalateSec).toBe(75);
    expect(updatedRes.body.settings.alerts.requestBillEscalateSec).toBe(120);
  });

  it('supports Floors CRUD and prevents deleting a non-empty floor', async () => {
    // MANAGER cannot create floors
    await request(app.getHttpServer())
      .post('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Blocked Floor' })
      .expect(403);

    // OWNER creates a floor
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Rooftop Test', sortOrder: 9 })
      .expect(201);
    createdFloorId = createRes.body.id as string;
    expect(createRes.body.restaurantId).toBe(primaryRestaurantId);

    // Duplicate floor name rejected with 409
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Rooftop Test' })
      .expect(409);
    expect(dupRes.body.error.code).toBe('FLOOR_ALREADY_EXISTS');

    // Update floor
    const updateRes = await request(app.getHttpServer())
      .put(`/api/v1/admin/floors/${createdFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Rooftop Renamed', sortOrder: 10 })
      .expect(200);
    expect(updateRes.body.name).toBe('Rooftop Renamed');

    // Cannot delete seeded Indoor floor with active tables
    const floorsList = await request(app.getHttpServer())
      .get('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const indoor = (floorsList.body.floors as Array<{ id: string; name: string }>).find(
      (f) => f.name === 'Indoor',
    );
    expect(indoor).toBeDefined();

    const conflictDel = await request(app.getHttpServer())
      .delete(`/api/v1/admin/floors/${indoor!.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(409);
    expect(conflictDel.body.error.code).toBe('FLOOR_HAS_TABLES');
  });

  it('supports Tables CRUD, hides qrToken from staff snapshot, and blocks direct status writes', async () => {
    expect(createdFloorId).toBeDefined();

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        floorId: createdFloorId,
        label: 'T99',
        capacity: 4,
        shape: 'round',
        posX: 120,
        posY: 80,
      })
      .expect(201);
    createdTableId = createRes.body.id as string;
    expect(createRes.body.qrToken).toBeDefined();
    expect(createRes.body.posX).toBe(120);

    // Direct status mutation must be rejected by ValidationPipe (owned by state engine)
    const badStatusRes = await request(app.getHttpServer())
      .put(`/api/v1/admin/tables/${createdTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'OCCUPIED' })
      .expect(400);
    expect(badStatusRes.body.error.code).toBe('VALIDATION_ERROR');

    // Duplicate label rejected
    await request(app.getHttpServer())
      .post('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: createdFloorId, label: 'T99', capacity: 2 })
      .expect(409);

    // Waiter floor snapshot includes T99 without exposing qrToken
    const floorRes = await request(app.getHttpServer())
      .get(`/api/v1/floor?floorId=${createdFloorId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(200);
    const snapshotTable = floorRes.body.floors[0].tables[0];
    expect(snapshotTable.label).toBe('T99');
    expect(snapshotTable.qrToken).toBeUndefined();

    // Waiter cannot access admin table listing
    await request(app.getHttpServer())
      .get('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    // Soft delete table and confirm floor can now be deleted after cleanup
    const delTable = await request(app.getHttpServer())
      .delete(`/api/v1/admin/tables/${createdTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(delTable.body.deactivated).toBe(true);
    expect(delTable.body.table.isActive).toBe(false);

    // Excluded from active floor snapshot, included with includeInactive=true
    const afterFloor = await request(app.getHttpServer())
      .get(`/api/v1/floor?floorId=${createdFloorId}`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(200);
    expect(afterFloor.body.floors[0].tables).toHaveLength(0);

    const inactiveList = await request(app.getHttpServer())
      .get(`/api/v1/admin/tables?floorId=${createdFloorId}&includeInactive=true`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(inactiveList.body.tables).toHaveLength(1);
  });

  it('returns 403 CROSS_TENANT_ACCESS on every cross-restaurant access attempt', async () => {
    // Header override
    const headerRes = await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-restaurant-id', otherRestaurantId)
      .expect(403);
    expect(headerRes.body.error.code).toBe('CROSS_TENANT_ACCESS');

    // Query restaurantId override
    const queryRes = await request(app.getHttpServer())
      .get(`/api/v1/floor?restaurantId=${otherRestaurantId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);
    expect(queryRes.body.error.code).toBe('CROSS_TENANT_ACCESS');

    // Body restaurantId override
    const bodyRes = await request(app.getHttpServer())
      .post('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Cross Tenant', restaurantId: otherRestaurantId })
      .expect(403);
    expect(bodyRes.body.error.code).toBe('CROSS_TENANT_ACCESS');

    // Direct resource UUID access (floors & tables)
    await request(app.getHttpServer())
      .get(`/api/v1/admin/floors/${otherFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .put(`/api/v1/admin/floors/${otherFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Hacked' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/floors/${otherFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/admin/tables/${otherTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .put(`/api/v1/admin/tables/${otherTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ capacity: 8 })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/tables/${otherTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/tables/${otherTableId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/floor?floorId=${otherFloorId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    // Cross-tenant foreign keys in body
    await request(app.getHttpServer())
      .post('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: otherFloorId, label: 'HACK1', capacity: 4 })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        floorId: createdFloorId,
        label: 'HACK2',
        capacity: 4,
        assignedWaiterId: otherWaiterId,
      })
      .expect(403);
  });
});
