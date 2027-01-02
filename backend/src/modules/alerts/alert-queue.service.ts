import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';

export const ALERTS_QUEUE_NAME = 'srms-alerts';

export interface EscalateAlertJobData {
  alertId: string;
  restaurantId: string;
}

export interface CheckOrderDelayJobData {
  orderId: string;
  restaurantId: string;
}

export interface AlertQueueHandlers {
  onEscalateAlert: (data: EscalateAlertJobData) => Promise<void>;
  onCheckOrderDelay: (data: CheckOrderDelayJobData) => Promise<void>;
}

function parseRedisConnection(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace('/', '').trim();
  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(dbPath && Number.isFinite(Number(dbPath)) ? { db: Number(dbPath) } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 2500,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}

@Injectable()
export class AlertQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertQueueService.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private handlers: AlertQueueHandlers | null = null;
  private readonly fallbackTimers = new Map<string, NodeJS.Timeout>();
  private useFallback = true;

  constructor(private readonly configService: ConfigService) {}

  registerHandlers(handlers: AlertQueueHandlers): void {
    this.handlers = handlers;
  }

  get mode(): 'bullmq' | 'memory-fallback' {
    return this.useFallback ? 'memory-fallback' : 'bullmq';
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = this.configService.get<string>('REDIS_URL')?.trim();
    if (!redisUrl) {
      this.logger.warn('REDIS_URL not set; alert timers will use in-memory fallback.');
      return;
    }

    let candidateQueue: Queue | null = null;
    let candidateWorker: Worker | null = null;

    try {
      const connection = parseRedisConnection(redisUrl);
      candidateQueue = new Queue(ALERTS_QUEUE_NAME, {
        connection,
        defaultJobOptions: {
          removeOnComplete: true,
          removeOnFail: 100,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
        },
      });
      candidateQueue.on('error', (err) => {
        this.logger.warn(`BullMQ queue error: ${err.message}`);
      });

      candidateWorker = new Worker(
        ALERTS_QUEUE_NAME,
        async (job: Job) => {
          if (!this.handlers) return;
          if (job.name === 'escalate-alert') {
            await this.handlers.onEscalateAlert(job.data as EscalateAlertJobData);
          } else if (job.name === 'check-order-delay') {
            await this.handlers.onCheckOrderDelay(job.data as CheckOrderDelayJobData);
          }
        },
        { connection, concurrency: 5 },
      );
      candidateWorker.on('error', (err) => {
        this.logger.warn(`BullMQ worker error: ${err.message}`);
      });

      // Short startup readiness check so unreachable Redis never blocks boot
      await Promise.race([
        Promise.all([candidateQueue.waitUntilReady(), candidateWorker.waitUntilReady()]),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('BullMQ Redis connection timeout')), 2500),
        ),
      ]);

      this.queue = candidateQueue;
      this.worker = candidateWorker;
      this.useFallback = false;
      this.logger.log('BullMQ alerts queue and worker connected.');
    } catch (err) {
      this.logger.warn(
        `BullMQ unavailable (${err instanceof Error ? err.message : String(err)}); using in-memory timer fallback.`,
      );
      await Promise.allSettled([
        candidateWorker ? candidateWorker.close() : Promise.resolve(),
        candidateQueue ? candidateQueue.close() : Promise.resolve(),
      ]);
      this.useFallback = true;
    }
  }

  async scheduleEscalation(alertId: string, restaurantId: string, delayMs: number): Promise<void> {
    const jobId = `escalate-${alertId}`;
    const safeDelay = Math.max(100, Math.round(delayMs));

    if (!this.useFallback && this.queue) {
      try {
        await this.queue.add(
          'escalate-alert',
          { alertId, restaurantId } satisfies EscalateAlertJobData,
          { jobId, delay: safeDelay },
        );
        return;
      } catch (err) {
        this.logger.warn(
          `Failed to enqueue escalation for ${alertId}: ${err instanceof Error ? err.message : String(err)}. Using memory timer.`,
        );
      }
    }

    this.scheduleFallbackTimer(jobId, safeDelay, async () => {
      await this.handlers?.onEscalateAlert({ alertId, restaurantId });
    });
  }

  async cancelEscalation(alertId: string): Promise<void> {
    const jobId = `escalate-${alertId}`;
    this.clearFallbackTimer(jobId);

    if (!this.useFallback && this.queue) {
      try {
        const job = await this.queue.getJob(jobId);
        if (job) {
          await job.remove();
        }
      } catch (err) {
        this.logger.warn(
          `Failed to cancel escalation job ${jobId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  async scheduleOrderDelayCheck(
    orderId: string,
    restaurantId: string,
    delayMs: number,
  ): Promise<void> {
    const safeDelay = Math.max(1000, Math.round(delayMs));
    const jobId = `order-delay-${orderId}-${Date.now()}`;

    if (!this.useFallback && this.queue) {
      try {
        await this.queue.add(
          'check-order-delay',
          { orderId, restaurantId } satisfies CheckOrderDelayJobData,
          { jobId, delay: safeDelay },
        );
        return;
      } catch (err) {
        this.logger.warn(
          `Failed to enqueue order-delay check for ${orderId}: ${err instanceof Error ? err.message : String(err)}. Using memory timer.`,
        );
      }
    }

    this.scheduleFallbackTimer(`order-delay-${orderId}`, safeDelay, async () => {
      await this.handlers?.onCheckOrderDelay({ orderId, restaurantId });
    });
  }

  private scheduleFallbackTimer(key: string, delayMs: number, fn: () => Promise<void>): void {
    this.clearFallbackTimer(key);
    const timer = setTimeout(() => {
      this.fallbackTimers.delete(key);
      void fn().catch((err) => {
        this.logger.error(
          `Fallback alert timer ${key} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }, delayMs);
    timer.unref?.();
    this.fallbackTimers.set(key, timer);
  }

  private clearFallbackTimer(key: string): void {
    const existing = this.fallbackTimers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.fallbackTimers.delete(key);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.fallbackTimers.values()) {
      clearTimeout(timer);
    }
    this.fallbackTimers.clear();
    await Promise.allSettled([
      this.worker ? this.worker.close() : Promise.resolve(),
      this.queue ? this.queue.close() : Promise.resolve(),
    ]);
  }
}
