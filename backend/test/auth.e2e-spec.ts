import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/modules/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

interface LoginResponseBody {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: {
    id: string;
    restaurantId: string;
    name: string;
    email: string | null;
    role: UserRole;
  };
}

describe('Auth & RBAC (e2e)', () => {
  jest.setTimeout(30000);

  let app: INestApplication;
  let prisma: PrismaService;

  const restaurantSlug = 'spice-garden-main';
  let primaryRestaurantId: string;
  let lockoutUserId: string;
  let otherRestaurantId: string;
  let otherUserId: string;

  const roleTokens = {} as Record<UserRole, LoginResponseBody>;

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

    const restaurant = await prisma.restaurant.findUniqueOrThrow({
      where: { slug: restaurantSlug },
    });
    primaryRestaurantId = restaurant.id;

    // Ensure idempotent setup in case a previous run timed out before afterAll
    await prisma.user.deleteMany({
      where: { restaurantId: primaryRestaurantId, email: 'lockout-test@spicegarden.in' },
    });
    await prisma.restaurant.deleteMany({
      where: { slug: 'other-tenant-test-e2e' },
    });

    // Create a temporary user for lockout testing (keeps seeded users clean)
    const lockoutUser = await prisma.user.create({
      data: {
        restaurantId: primaryRestaurantId,
        name: 'Lockout Test User',
        email: 'lockout-test@spicegarden.in',
        passwordHash: await argon2.hash('CorrectPass@1'),
        role: UserRole.WAITER,
      },
    });
    lockoutUserId = lockoutUser.id;

    // Create a temporary second restaurant & user for cross-tenant isolation test
    const otherRestaurant = await prisma.restaurant.create({
      data: {
        name: 'Other Tenant Test',
        slug: 'other-tenant-test-e2e',
      },
    });
    otherRestaurantId = otherRestaurant.id;

    const otherUser = await prisma.user.create({
      data: {
        restaurantId: otherRestaurantId,
        name: 'Other Owner',
        email: 'owner@othertenant.in',
        passwordHash: await argon2.hash('OtherPass@1'),
        role: UserRole.OWNER,
      },
    });
    otherUserId = otherUser.id;
  });

  afterAll(async () => {
    if (prisma) {
      // Clean up test refresh tokens for seeded users created during this suite
      await prisma.refreshToken.deleteMany({
        where: {
          restaurantId: primaryRestaurantId,
          userAgent: 'srms-e2e-suite',
        },
      });
      if (lockoutUserId) {
        await prisma.user.deleteMany({ where: { id: lockoutUserId } });
      }
      if (otherRestaurantId) {
        await prisma.restaurant.deleteMany({ where: { id: otherRestaurantId } });
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('allows public GET /api/v1/health without auth', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated GET /api/v1/auth/me with standard error body', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: expect.any(String),
      },
    });
  });

  it('logs in OWNER and MANAGER via email/password', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({
        email: 'owner@spicegarden.in',
        password: 'Owner@1234',
        restaurantSlug,
      })
      .expect(200);
    roleTokens[UserRole.OWNER] = ownerRes.body as LoginResponseBody;
    expect(roleTokens[UserRole.OWNER].user.role).toBe(UserRole.OWNER);
    expect(roleTokens[UserRole.OWNER].tokenType).toBe('Bearer');

    const managerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({
        email: 'manager@spicegarden.in',
        password: 'Manager@1234',
        restaurantSlug,
      })
      .expect(200);
    roleTokens[UserRole.MANAGER] = managerRes.body as LoginResponseBody;
    expect(roleTokens[UserRole.MANAGER].user.role).toBe(UserRole.MANAGER);
  });

  it('logs in WAITER, KITCHEN, and CLEANER via quick PIN login', async () => {
    const waiterRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'waiter@spicegarden.in', pin: '1111', restaurantSlug })
      .expect(200);
    roleTokens[UserRole.WAITER] = waiterRes.body as LoginResponseBody;
    expect(roleTokens[UserRole.WAITER].user.role).toBe(UserRole.WAITER);

    const kitchenRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ staffId: roleTokens[UserRole.WAITER].user.id, pin: '1111' })
      .expect(200);
    expect(kitchenRes.body.user.role).toBe(UserRole.WAITER);

    const realKitchenRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'kitchen@spicegarden.in', pin: '2222', restaurantSlug })
      .expect(200);
    roleTokens[UserRole.KITCHEN] = realKitchenRes.body as LoginResponseBody;
    expect(roleTokens[UserRole.KITCHEN].user.role).toBe(UserRole.KITCHEN);

    const cleanerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'cleaner@spicegarden.in', pin: '3333', restaurantSlug })
      .expect(200);
    roleTokens[UserRole.CLEANER] = cleanerRes.body as LoginResponseBody;
    expect(roleTokens[UserRole.CLEANER].user.role).toBe(UserRole.CLEANER);
  });

  it('rejects malformed PIN and missing identifier on pin-login', async () => {
    const missingId = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .send({ pin: '1111' })
      .expect(400);
    expect(missingId.body.error.code).toBe('VALIDATION_ERROR');

    const badPin = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .send({ email: 'waiter@spicegarden.in', pin: 'abcd' })
      .expect(400);
    expect(badPin.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a refresh token used as a Bearer access token', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${roleTokens[UserRole.OWNER].refreshToken}`)
      .expect(401);
    expect(res.body.error.code).toBe('INVALID_ACCESS_TOKEN');
  });

  it('enforces RBAC matrix across all 5 roles', async () => {
    const allRoles = [
      UserRole.OWNER,
      UserRole.MANAGER,
      UserRole.WAITER,
      UserRole.KITCHEN,
      UserRole.CLEANER,
    ];

    // /auth/me: allowed for every authenticated role
    for (const role of allRoles) {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${roleTokens[role].accessToken}`)
        .expect(200);
      expect(res.body.role).toBe(role);
    }

    // /auth/sessions: allowed for OWNER and MANAGER only
    for (const role of [UserRole.OWNER, UserRole.MANAGER]) {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${roleTokens[role].accessToken}`)
        .expect(200);
      expect(Array.isArray(res.body.sessions)).toBe(true);
    }
    for (const role of [UserRole.WAITER, UserRole.KITCHEN, UserRole.CLEANER]) {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${roleTokens[role].accessToken}`)
        .expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // /auth/unlock/:userId: allowed for OWNER only
    for (const role of [UserRole.MANAGER, UserRole.WAITER, UserRole.KITCHEN, UserRole.CLEANER]) {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/auth/unlock/${lockoutUserId}`)
        .set('Authorization', `Bearer ${roleTokens[role].accessToken}`)
        .expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // Cross-tenant unlock must return 404
    const crossTenant = await request(app.getHttpServer())
      .post(`/api/v1/auth/unlock/${otherUserId}`)
      .set('Authorization', `Bearer ${roleTokens[UserRole.OWNER].accessToken}`)
      .expect(404);
    expect(crossTenant.body.error.code).toBe('USER_NOT_FOUND');
  });

  it('rotates refresh tokens and revokes entire family on reuse', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'manager@spicegarden.in', password: 'Manager@1234', restaurantSlug })
      .expect(200);

    const firstRefresh = (loginRes.body as LoginResponseBody).refreshToken;

    const rotatedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ refreshToken: firstRefresh })
      .expect(200);

    const secondRefresh = (rotatedRes.body as LoginResponseBody).refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Replaying firstRefresh must trigger reuse detection
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(401);
    expect(replayRes.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Family should now be revoked so secondRefresh is also rejected
    const familyRevokedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: secondRefresh })
      .expect(401);
    expect(familyRevokedRes.body.error.code).toBe('REFRESH_TOKEN_REUSED');
  });

  it('revokes session on logout', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'cleaner@spicegarden.in', pin: '3333', restaurantSlug })
      .expect(200);

    const { accessToken, refreshToken } = loginRes.body as LoginResponseBody;

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(200);

    const refreshAfterLogout = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
    expect(refreshAfterLogout.body.error.code).toBe('REFRESH_TOKEN_REUSED');
  });

  it('locks account after 5 failed attempts and lets OWNER unlock it', async () => {
    for (let i = 1; i <= 4; i++) {
      const failRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'lockout-test@spicegarden.in', password: 'WrongPassword', restaurantSlug })
        .expect(401);
      expect(failRes.body.error.code).toBe('INVALID_CREDENTIALS');
    }

    const fifthFail = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'lockout-test@spicegarden.in', password: 'WrongPassword', restaurantSlug })
      .expect(423);
    expect(fifthFail.body.error.code).toBe('ACCOUNT_LOCKED');

    // Correct password is still rejected while locked
    const blockedCorrect = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'lockout-test@spicegarden.in', password: 'CorrectPass@1', restaurantSlug })
      .expect(423);
    expect(blockedCorrect.body.error.code).toBe('ACCOUNT_LOCKED');

    // OWNER unlocks the account
    const unlockRes = await request(app.getHttpServer())
      .post(`/api/v1/auth/unlock/${lockoutUserId}`)
      .set('Authorization', `Bearer ${roleTokens[UserRole.OWNER].accessToken}`)
      .expect(200);
    expect(unlockRes.body.unlocked).toBe(true);

    // Now correct password succeeds
    const successRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', 'srms-e2e-suite')
      .send({ email: 'lockout-test@spicegarden.in', password: 'CorrectPass@1', restaurantSlug })
      .expect(200);
    expect(successRes.body.user.id).toBe(lockoutUserId);
  });
});
