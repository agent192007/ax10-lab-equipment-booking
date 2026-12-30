import { Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import type { ApprovedBooking } from '../booking/availability-calculator';
import type { BookingInterval } from '../booking/booking-interval';
import { Database } from '../database';

export interface Equipment {
  id: string;
  name: string;
  totalQuantity: number;
}

type ScheduleRow = { equipmentId: string; totalQuantity: number } & (
  | { startTime: Date; endTime: Date; quantity: number }
  | { startTime: null; endTime: null; quantity: null }
);

interface EquipmentSchedule {
  equipmentId: string;
  totalQuantity: number;
  bookings: ApprovedBooking[];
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

  async findTotalQuantity(equipmentId: string, client: PoolClient): Promise<number | null> {
    const { rows } = await client.query<{ totalQuantity: number }>(
      'SELECT total_quantity AS "totalQuantity" FROM equipment WHERE id = $1',
      [equipmentId],
    );
    return rows[0]?.totalQuantity ?? null;
  }

  async findApprovedSchedule(
    equipmentId: string,
    interval: BookingInterval,
    connection: Pool | PoolClient = this.database.pool,
  ): Promise<EquipmentSchedule | null> {
    const { rows } = await connection.query<ScheduleRow>(
      `SELECT e.id AS "equipmentId", e.total_quantity AS "totalQuantity",
              b.start_time AS "startTime", b.end_time AS "endTime", b.quantity
       FROM equipment e
       LEFT JOIN booking b
         ON b.equipment_id = e.id
        AND b.status = 'APPROVED'
        AND b.start_time < $3::timestamptz
        AND b.end_time > $2::timestamptz
       WHERE e.id = $1`,
      [equipmentId, new Date(interval.start), new Date(interval.end)],
    );

    const [equipment] = rows;
    if (!equipment) {
      return null;
    }

    const bookings: ApprovedBooking[] = [];
    for (const row of rows) {
      if (row.quantity !== null) {
        bookings.push({ start: row.startTime.getTime(), end: row.endTime.getTime(), quantity: row.quantity });
      }
    }

    return { equipmentId: equipment.equipmentId, totalQuantity: equipment.totalQuantity, bookings };
  }
}
