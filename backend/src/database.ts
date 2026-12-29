import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';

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

  onModuleDestroy(): Promise<void> {
    return this.pool.end();
  }
}
