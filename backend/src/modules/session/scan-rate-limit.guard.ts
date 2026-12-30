import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { createHash } from 'crypto';
import type { Request, Response } from 'express';

const WINDOW_MS = 60_000;
const MAX_SCANS_PER_IP = 20;
const MAX_SCANS_PER_IP_AND_TOKEN = 10;
const MAX_TRACKED_KEYS = 2_000;

@Injectable()
export class ScanRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, number[]>();

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const now = Date.now();
    this.pruneIfNeeded(now);

    const ip = this.getClientIp(req);
    const body = req.body as { qrToken?: unknown } | undefined;
    const rawToken = typeof body?.qrToken === 'string' ? body.qrToken.trim() : '';

    const ipCheck = this.consume(`ip:${ip}`, MAX_SCANS_PER_IP, now);
    if (!ipCheck.allowed) {
      this.throwTooManyRequests(res, ipCheck.retryAfterSec);
    }

    if (rawToken) {
      const tokenHash = createHash('sha256').update(rawToken).digest('hex').slice(0, 16);
      const pairCheck = this.consume(`pair:${ip}:${tokenHash}`, MAX_SCANS_PER_IP_AND_TOKEN, now);
      if (!pairCheck.allowed) {
        this.throwTooManyRequests(res, pairCheck.retryAfterSec);
      }
    }

    return true;
  }

  private getClientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  private consume(
    key: string,
    limit: number,
    now: number,
  ): { allowed: boolean; retryAfterSec: number } {
    const cutoff = now - WINDOW_MS;
    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= limit) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
      this.buckets.set(key, recent);
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    this.buckets.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  }

  private pruneIfNeeded(now: number): void {
    if (this.buckets.size < MAX_TRACKED_KEYS) return;
    const cutoff = now - WINDOW_MS;
    for (const [key, timestamps] of this.buckets.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, recent);
      }
    }
  }

  private throwTooManyRequests(res: Response, retryAfterSec: number): never {
    res.setHeader('Retry-After', String(retryAfterSec));
    throw new HttpException(
      {
        code: 'RATE_LIMITED',
        message: 'Too many QR scan attempts. Please wait a moment and try again.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
