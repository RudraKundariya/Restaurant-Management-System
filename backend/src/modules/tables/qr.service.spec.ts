import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildQrDeepLink,
  generateSecureQrToken,
  isValidQrTokenFormat,
  maskQrToken,
  normalizeGuestBaseUrl,
  QrService,
} from './qr.service';

describe('QrService and QR token helpers', () => {
  let service: QrService;

  beforeEach(() => {
    const configService = {
      get: (key: string) => (key === 'GUEST_APP_URL' ? 'http://localhost:3000/' : undefined),
    } as ConfigService;
    service = new QrService(configService);
  });

  it('generates 64-char unique lowercase hex tokens (256-bit entropy)', () => {
    const t1 = generateSecureQrToken();
    const t2 = generateSecureQrToken();
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(t2).toMatch(/^[0-9a-f]{64}$/);
    expect(t1).not.toBe(t2);
    expect(isValidQrTokenFormat(t1)).toBe(true);
    expect(isValidQrTokenFormat('short')).toBe(false);
    expect(isValidQrTokenFormat('bad token with spaces!')).toBe(false);
  });

  it('normalizes valid http/https URLs and rejects unsafe schemes', () => {
    expect(normalizeGuestBaseUrl('https://menu.example.com/')).toBe('https://menu.example.com');
    expect(normalizeGuestBaseUrl('http://192.168.1.50:3000/app/')).toBe(
      'http://192.168.1.50:3000/app',
    );
    expect(service.resolveGuestBaseUrl()).toBe('http://localhost:3000');

    expect(() => normalizeGuestBaseUrl('javascript:alert(1)')).toThrow(BadRequestException);
    expect(() => normalizeGuestBaseUrl('not-a-url')).toThrow(BadRequestException);
  });

  it('builds /t/{token} deep links and masks tokens cleanly', () => {
    const token = 'abcdef1234567890abcdef1234567890';
    expect(buildQrDeepLink('http://localhost:3000', token)).toBe(
      `http://localhost:3000/t/${token}`,
    );
    expect(maskQrToken(token)).toBe('abcdef...7890');
  });

  it('renders a valid QR SVG string', async () => {
    const svg = await service.renderQrSvg(
      'http://localhost:3000/t/0123456789abcdef0123456789abcdef',
    );
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  it('generates valid PDF buffers for grid (odd & multi-page) and single layouts', async () => {
    const tables = Array.from({ length: 5 }, (_, idx) => ({
      id: `id-${idx + 1}`,
      label: `T0${idx + 1}`,
      floorName: idx < 3 ? 'Indoor' : 'Terrace',
      capacity: 4,
      qrToken: generateSecureQrToken(),
    }));

    const gridPdf = await service.buildQrSheetPdf({
      restaurantName: 'Spice Garden Kitchen',
      baseUrl: 'http://localhost:3000',
      layout: 'grid',
      tables,
    });
    expect(gridPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(gridPdf.length).toBeGreaterThan(1000);

    const singlePdf = await service.buildQrSheetPdf({
      restaurantName: 'Spice Garden Kitchen',
      baseUrl: 'http://localhost:3000',
      layout: 'single',
      tables: tables.slice(0, 2),
    });
    expect(singlePdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(singlePdf.length).toBeGreaterThan(1000);
  });
});
