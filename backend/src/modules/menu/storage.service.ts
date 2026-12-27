import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join, resolve } from 'path';

export interface UploadedImageFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface StoredFileResult {
  fileId: string;
  url: string;
  mimeType: string;
  size: number;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function matchesMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) {
    return false;
  }

  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }

  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  return false;
}

@Injectable()
export class StorageService {
  private readonly uploadsRoot: string;

  constructor(private readonly configService: ConfigService) {
    const configured = this.configService.get<string>('UPLOADS_DIR')?.trim();
    this.uploadsRoot = configured ? resolve(configured) : resolve(process.cwd(), 'uploads');
  }

  getUploadsRoot(): string {
    return this.uploadsRoot;
  }

  async saveMenuImage(restaurantId: string, file?: UploadedImageFile): Promise<StoredFileResult> {
    if (!file) {
      throw new BadRequestException({
        code: 'FILE_REQUIRED',
        message: 'Image file is required (multipart field name: file)',
      });
    }

    const ext = ALLOWED_IMAGE_TYPES[file.mimetype];
    if (!ext) {
      throw new BadRequestException({
        code: 'INVALID_FILE_TYPE',
        message: 'Only JPEG, PNG, and WebP images are allowed',
      });
    }

    if (file.size <= 0 || file.size > MAX_IMAGE_SIZE_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: 'Image file must be non-empty and at most 5 MB',
      });
    }

    if (!matchesMagicBytes(file.buffer, file.mimetype)) {
      throw new BadRequestException({
        code: 'INVALID_FILE_CONTENT',
        message: 'Uploaded file content does not match its declared image type',
      });
    }

    // Never trust user-supplied filename; sanitize via UUID + verified extension
    const fileId = randomUUID();
    const safeTenantSegment = restaurantId.replace(/[^a-zA-Z0-9-]/g, '');
    const relativeDir = join('menu', safeTenantSegment);
    const filename = `${fileId}.${ext}`;
    const targetDir = resolve(this.uploadsRoot, relativeDir);
    const targetPath = resolve(targetDir, filename);

    if (!targetPath.startsWith(this.uploadsRoot)) {
      throw new BadRequestException({
        code: 'INVALID_UPLOAD_PATH',
        message: 'Invalid upload destination path',
      });
    }

    await mkdir(targetDir, { recursive: true });
    await writeFile(targetPath, file.buffer);

    return {
      fileId,
      url: `/uploads/menu/${safeTenantSegment}/${filename}`,
      mimeType: file.mimetype,
      size: file.size,
    };
  }
}
