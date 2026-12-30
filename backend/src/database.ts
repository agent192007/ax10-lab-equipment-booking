import { Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly logger = new Logger(Database.name);
  readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error('Set DATABASE_URL before starting the API.');
    }

    this.pool = new Pool({ connectionString, connectionTimeoutMillis: 5_000 });
    this.pool.on('error', () => this.logger.error('An idle PostgreSQL connection failed.'));
  }

  async transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let discardConnection = false;

    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (cause) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discardConnection = true;
      }
      throw cause;
    } finally {
      client.release(discardConnection);
    }
  }

  onModuleDestroy(): Promise<void> {
    return this.pool.end();
  }
}

@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
