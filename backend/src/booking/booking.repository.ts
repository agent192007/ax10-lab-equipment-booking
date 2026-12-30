import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../database';
import type { BookingRequest, BookingStatus } from './booking-request';

interface Booking {
  id: string;
  equipmentId: string;
  studentRegNo: string;
  studentName: string;
  quantity: number;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  createdAt: Date;
}

interface PolicyRow {
  maxBookingMinutes: number;
}

const bookingFields = `id, equipment_id AS "equipmentId", student_reg_no AS "studentRegNo",
  student_name AS "studentName", quantity, start_time AS "startTime",
  end_time AS "endTime", status, created_at AS "createdAt"`;

function readBookingLimit(rows: PolicyRow[]): number {
  const [policy] = rows;
  if (!policy) {
    throw new Error('Booking settings are missing. Run the database migrations.');
  }
  return policy.maxBookingMinutes;
}

@Injectable()
export class BookingRepository {
  constructor(private readonly database: Database) {}

  async insert(request: BookingRequest, client: PoolClient): Promise<Booking> {
    const { rows } = await client.query<Booking>(
      `INSERT INTO booking (equipment_id, student_reg_no, student_name, quantity, start_time, end_time)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${bookingFields}`,
      [
        request.equipmentId, request.studentRegNo, request.studentName, request.quantity,
        new Date(request.start), new Date(request.end),
      ],
    );

    return rows[0];
  }

  async list(status?: BookingStatus): Promise<Booking[]> {
    const { rows } = await this.database.pool.query<Booking>(
      `SELECT ${bookingFields}
       FROM booking
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY created_at DESC, id DESC`,
      [status ?? null],
    );

    return rows;
  }

  async getMaxBookingMinutes(client?: PoolClient): Promise<number> {
    const connection = client ?? this.database.pool;
    const { rows } = await connection.query<PolicyRow>(
      `SELECT max_booking_minutes AS "maxBookingMinutes"
       FROM booking_settings
       WHERE id = 1${client ? ' FOR SHARE' : ''}`,
    );

    return readBookingLimit(rows);
  }

  async updateMaxBookingMinutes(minutes: number): Promise<number> {
    const { rows } = await this.database.pool.query<PolicyRow>(
      `UPDATE booking_settings
       SET max_booking_minutes = $1
       WHERE id = 1
       RETURNING max_booking_minutes AS "maxBookingMinutes"`,
      [minutes],
    );

    return readBookingLimit(rows);
  }
}
