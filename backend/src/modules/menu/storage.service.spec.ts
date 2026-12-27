import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdtemp, rm, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { MAX_IMAGE_SIZE_BYTES, StorageService } from './storage.service';

// Minimal valid 1x1 PNG header + bytes
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

// Minimal JPEG SOI + marker bytes (>= 12 bytes)
const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

// Minimal RIFF/WEBP header bytes
const VALID_WEBP = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

describe('StorageService', () => {
  let tempDir: string;
  let service: StorageService;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'srms-upload-test-'));
    const configService = {
      get: (key: string) => (key === 'UPLOADS_DIR' ? tempDir : undefined),
    } as ConfigService;
    service = new StorageService(configService);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('saves valid PNG, JPEG, and WebP images with safe UUID filenames', async () => {
    const pngRes = await service.saveMenuImage('rest-123', {
      originalname: '../../../evil.php.png',
      mimetype: 'image/png',
      size: VALID_PNG.length,
      buffer: VALID_PNG,
    });
    expect(pngRes.url).toMatch(/^\/uploads\/menu\/rest-123\/[0-9a-f-]+\.png$/);
    const saved = await stat(join(tempDir, 'menu', 'rest-123', `${pngRes.fileId}.png`));
    expect(saved.size).toBe(VALID_PNG.length);

    const jpgRes = await service.saveMenuImage('rest-123', {
      originalname: 'dish.jpg',
      mimetype: 'image/jpeg',
      size: VALID_JPEG.length,
      buffer: VALID_JPEG,
    });
    expect(jpgRes.url).toMatch(/\.jpg$/);

    const webpRes = await service.saveMenuImage('rest-123', {
      originalname: 'dish.webp',
      mimetype: 'image/webp',
      size: VALID_WEBP.length,
      buffer: VALID_WEBP,
    });
    expect(webpRes.url).toMatch(/\.webp$/);
  });

  it('rejects unsupported MIME types', async () => {
    await expect(
      service.saveMenuImage('rest-123', {
        originalname: 'script.svg',
        mimetype: 'image/svg+xml',
        size: 16,
        buffer: Buffer.from('<svg></svg>12345'),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects files whose magic bytes do not match declared MIME type', async () => {
    await expect(
      service.saveMenuImage('rest-123', {
        originalname: 'fake.png',
        mimetype: 'image/png',
        size: 20,
        buffer: Buffer.from('<?php echo "hack"; ?>'),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects files larger than 5 MB', async () => {
    await expect(
      service.saveMenuImage('rest-123', {
        originalname: 'huge.png',
        mimetype: 'image/png',
        size: MAX_IMAGE_SIZE_BYTES + 1,
        buffer: VALID_PNG,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
