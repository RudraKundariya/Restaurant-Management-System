import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TableStatus } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/modules/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Week 2 E2E: QR, Table Sessions, Token Binding & Shared Cart', () => {
  jest.setTimeout(30000);

  let app: INestApplication;
  let prisma: PrismaService;

  const primarySlug = 'spice-garden-main';
  let primaryRestaurantId: string;
  let ownerToken: string;
  let managerToken: string;

  let testFloorId: string | undefined;
  let testTableId: string | undefined;
  let initialQrToken = '';
  let rotatedQrToken = '';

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

    // Clean leftover fixtures if a previous run stopped early
    await prisma.table.deleteMany({
      where: { restaurantId: primaryRestaurantId, label: 'W2E2E' },
    });
    await prisma.floor.deleteMany({
      where: { restaurantId: primaryRestaurantId, name: 'Week 2 E2E Floor' },
    });

    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-day14-e2e')
      .send({ email: 'owner@spicegarden.in', password: 'Owner@1234', restaurantSlug: primarySlug })
      .expect(200);
    ownerToken = ownerLogin.body.accessToken as string;

    const managerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-day14-e2e')
      .send({
        email: 'manager@spicegarden.in',
        password: 'Manager@1234',
        restaurantSlug: primarySlug,
      })
      .expect(200);
    managerToken = managerLogin.body.accessToken as string;

    const floorRes = await request(app.getHttpServer())
      .post('/api/v1/admin/floors')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Week 2 E2E Floor', sortOrder: 99 })
      .expect(201);
    testFloorId = floorRes.body.id as string;

    const tableRes = await request(app.getHttpServer())
      .post('/api/v1/admin/tables')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: testFloorId, label: 'W2E2E', capacity: 4, shape: 'square' })
      .expect(201);
    testTableId = tableRes.body.id as string;
    initialQrToken = tableRes.body.qrToken as string;
  });

  afterAll(async () => {
    if (prisma) {
      if (testTableId) {
        await prisma.table.deleteMany({ where: { id: testTableId } });
      }
      if (testFloorId) {
        await prisma.floor.deleteMany({ where: { id: testFloorId } });
      }
      await prisma.refreshToken.deleteMany({
        where: { restaurantId: primaryRestaurantId, userAgent: 'srms-day14-e2e' },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('serves health and database readiness probes', async () => {
    const health = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(health.body.status).toBe('ok');

    const ready = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(ready.body.status).toBe('ready');
    expect(ready.body.db).toBe('ok');
  });

  it('generates printable QR sheet PDFs and enforces Owner-only rotation', async () => {
    expect(initialQrToken).toMatch(/^[0-9a-f]{64}$/);

    const qrRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/tables/${testTableId}/qr?baseUrl=https://staging.example.com`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(qrRes.body.deepLink).toBe(`https://staging.example.com/t/${initialQrToken}`);
    expect(qrRes.body.qrSvg).toContain('<svg');

    // Manager can download QR sheet PDF, but cannot rotate QR token
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/tables/qr-sheet.pdf?tableIds=${testTableId}&layout=single`)
      .set('Authorization', `Bearer ${managerToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    await request(app.getHttpServer())
      .post(`/api/v1/admin/tables/${testTableId}/rotate-qr`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(403);
  });

  it('handles concurrent QR scans atomically, enforces binding, shares cart, and invalidates on rotation', async () => {
    // Public lookup before scan
    const lookup = await request(app.getHttpServer())
      .get(`/api/v1/public/tables/by-token/${initialQrToken}`)
      .expect(200);
    expect(lookup.body.table.label).toBe('W2E2E');
    expect(lookup.body.table.hasActiveSession).toBe(false);
    expect(lookup.body.table.qrToken).toBeUndefined();

    // Two concurrent scans at the same table must share ONE active session
    const [scanA, scanB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/sessions/scan')
        .send({ qrToken: initialQrToken, guestCount: 2, deviceId: 'e2e-phone-device-a' }),
      request(app.getHttpServer())
        .post('/api/v1/sessions/scan')
        .send({ qrToken: initialQrToken, guestCount: 4, deviceId: 'e2e-phone-device-b' }),
    ]);
    expect(scanA.status).toBe(201);
    expect(scanB.status).toBe(201);
    expect(scanA.body.session.id).toBe(scanB.body.session.id);

    const activeSessions = await prisma.tableSession.findMany({
      where: { tableId: testTableId, status: 'ACTIVE' },
    });
    expect(activeSessions).toHaveLength(1);

    const updatedTable = await prisma.table.findUniqueOrThrow({ where: { id: testTableId } });
    expect(updatedTable.status).toBe(TableStatus.OCCUPIED);

    const statusLogs = await prisma.tableStatusLog.findMany({
      where: { tableId: testTableId, reason: 'QR_SCAN' },
    });
    expect(statusLogs).toHaveLength(1);

    const tokenA = scanA.body.sessionToken as string;
    const tokenB = scanB.body.sessionToken as string;

    // Session token device binding check
    await request(app.getHttpServer())
      .get('/api/v1/sessions/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-phone-device-a')
      .expect(200);

    const missingDevice = await request(app.getHttpServer())
      .get('/api/v1/sessions/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(401);
    expect(missingDevice.body.error.code).toBe('DEVICE_MISMATCH');

    const wrongDevice = await request(app.getHttpServer())
      .get('/api/v1/sessions/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-wrong-device')
      .expect(401);
    expect(wrongDevice.body.error.code).toBe('DEVICE_MISMATCH');

    // Fetch seeded menu items for shared cart tests
    const menuRes = await request(app.getHttpServer())
      .get(`/api/v1/menu?restaurantSlug=${primarySlug}`)
      .expect(200);
    const allItems = (
      menuRes.body.categories as Array<{
        items: Array<{
          id: string;
          name: string;
          price: number;
          variants: Array<{ id: string; name: string; price: number }>;
          modifierGroups: Array<{
            id: string;
            minSelect: number;
            modifiers: Array<{ id: string; name: string }>;
          }>;
        }>;
      }>
    ).flatMap((c) => c.items);

    const paneerTikka = allItems.find((i) => i.name === 'Paneer Tikka')!;
    const butterNaan = allItems.find((i) => i.name === 'Butter Naan')!;
    const halfVariant = paneerTikka.variants.find((v) => v.name.toLowerCase().includes('half'))!;
    const spiceMod = paneerTikka.modifierGroups[0].modifiers[0];

    // Missing required modifier rejected
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-phone-device-a')
      .send({ menuItemId: paneerTikka.id, variantId: halfVariant.id })
      .expect(400);

    // Phone A adds Half Paneer Tikka (₹160)
    const addARes = await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-phone-device-a')
      .send({
        menuItemId: paneerTikka.id,
        variantId: halfVariant.id,
        modifierIds: [spiceMod.id],
        quantity: 1,
        addedByLabel: 'Phone A',
      })
      .expect(201);
    expect(addARes.body.subtotal).toBe(halfVariant.price);

    // Phone B sees Phone A's item immediately in shared cart
    const cartB = await request(app.getHttpServer())
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('X-Device-Id', 'e2e-phone-device-b')
      .expect(200);
    expect(cartB.body.count).toBe(1);
    expect(cartB.body.items[0].name).toBe('Paneer Tikka');
    expect(cartB.body.items[0].addedByLabel).toBe('Phone A');

    // Phone B adds 2× Butter Naan (₹50 each)
    const addBRes = await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('X-Device-Id', 'e2e-phone-device-b')
      .send({ menuItemId: butterNaan.id, quantity: 2, addedByLabel: 'Phone B' })
      .expect(201);
    expect(addBRes.body.count).toBe(3);
    expect(addBRes.body.subtotal).toBe(halfVariant.price + butterNaan.price * 2);

    // Update Butter Naan quantity to 3, then clear cart
    const naanLine = (addBRes.body.items as Array<{ id: string; name: string }>).find(
      (i) => i.name === 'Butter Naan',
    )!;
    const patched = await request(app.getHttpServer())
      .patch(`/api/v1/cart/items/${naanLine.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-phone-device-a')
      .send({ quantity: 3 })
      .expect(200);
    expect(patched.body.count).toBe(4);

    const cleared = await request(app.getHttpServer())
      .delete('/api/v1/cart')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('X-Device-Id', 'e2e-phone-device-b')
      .expect(200);
    expect(cleared.body.count).toBe(0);

    // Owner rotates QR token -> old public URL returns 404 & old session returns 401 QR_TOKEN_ROTATED
    const rotateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/tables/${testTableId}/rotate-qr`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    rotatedQrToken = rotateRes.body.table.qrToken as string;
    expect(rotatedQrToken).not.toBe(initialQrToken);

    await request(app.getHttpServer())
      .get(`/api/v1/public/tables/by-token/${initialQrToken}`)
      .expect(404);

    const staleSession = await request(app.getHttpServer())
      .get('/api/v1/sessions/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', 'e2e-phone-device-a')
      .expect(401);
    expect(staleSession.body.error.code).toBe('QR_TOKEN_ROTATED');

    await request(app.getHttpServer())
      .get(`/api/v1/public/tables/by-token/${rotatedQrToken}`)
      .expect(200);
  });
});
