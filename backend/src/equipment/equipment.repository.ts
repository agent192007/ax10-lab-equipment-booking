import { Injectable } from '@nestjs/common';
import { Database } from '../database';

export interface Equipment {
  id: string;
  name: string;
  totalQuantity: number;
}

@Injectable()
export class EquipmentRepository {
  constructor(private readonly database: Database) {}

  async list(): Promise<Equipment[]> {
    const result = await this.database.pool.query<Equipment>(
      `SELECT id, name, total_quantity AS "totalQuantity"
       FROM equipment
       ORDER BY name, id`,
    );

    return result.rows;
  }
}
