import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import type { Server, ServerOptions } from 'socket.io';

type RedisPubSubClient = ReturnType<typeof createClient>;

export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient?: RedisPubSubClient;
  private subClient?: RedisPubSubClient;

  constructor(
    app: INestApplicationContext,
    private readonly redisUrl?: string,
  ) {
    super(app);
  }

  async connectToRedis(): Promise<boolean> {
    const url = this.redisUrl?.trim();
    if (!url) {
      this.redisLogger.warn('REDIS_URL not set; Socket.IO will use in-memory adapter.');
      return false;
    }

    const pub = createClient({
      url,
      socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) => {
          if (retries > 3) return false;
          return Math.min(retries * 300, 1500);
        },
      },
    });
    const sub = pub.duplicate();

    pub.on('error', (err) => {
      this.redisLogger.warn(`Redis pub client error: ${err.message}`);
    });
    sub.on('error', (err) => {
      this.redisLogger.warn(`Redis sub client error: ${err.message}`);
    });

    try {
      await Promise.all([pub.connect(), sub.connect()]);
      this.pubClient = pub;
      this.subClient = sub;
      this.adapterConstructor = createAdapter(pub, sub);
      this.redisLogger.log('Socket.IO Redis adapter connected.');
      return true;
    } catch (err) {
      this.redisLogger.warn(
        `Unable to connect Socket.IO Redis adapter (${err instanceof Error ? err.message : String(err)}). Falling back to in-memory adapter.`,
      );
      await Promise.allSettled([
        pub.isOpen ? pub.quit() : Promise.resolve(),
        sub.isOpen ? sub.quit() : Promise.resolve(),
      ]);
      return false;
    }
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }

  async close(): Promise<void> {
    await Promise.allSettled([
      this.pubClient?.isOpen ? this.pubClient.quit() : Promise.resolve(),
      this.subClient?.isOpen ? this.subClient.quit() : Promise.resolve(),
    ]);
  }
}
