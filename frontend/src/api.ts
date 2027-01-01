import { useCallback, useEffect, useState } from 'react';

const apiOrigin = (import.meta.env.VITE_API_ORIGIN ?? '').replace(/\/$/, '');

export interface Equipment {
  id: string;
  name: string;
  totalQuantity: number;
}

export interface Slot {
  start: string;
  end: string;
  freeQuantity: number;
}

export interface DaySlots {
  date: string;
  timeZone: string;
  slotMinutes: number;
  slots: Slot[];
}

export interface Availability {
  freeQuantity: number;
}

export type BookingStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface BookingInput {
  equipmentId: string;
  studentRegNo: string;
  studentName: string;
  quantity: number;
  startTime: string;
  endTime: string;
}

export interface Booking extends BookingInput {
  id: string;
  status: BookingStatus;
  createdAt: string;
}

export interface Policy {
  maxBookingHours: number;
}

export const statusLabels = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };
export function bookingStatusUrl(id?: string) {
  const query = new URLSearchParams({ view: 'status' });
  if (id) query.set('id', id);
  return `?${query}`;
}

export const policyPath = '/settings/booking';

export function availabilityPath(id: string, start: string, end: string) {
  return `/equipment/${id}/availability?${new URLSearchParams({ start, end })}`;
}

export function slotsPath(id: string, date: string) {
  return `/equipment/${id}/availability/slots?${new URLSearchParams({ date })}`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly details?: { maxBookingHours?: number; available?: number; status?: BookingStatus },
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${apiOrigin}/api${path}`, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(data?.message ?? 'The booking service could not complete the request.', data?.code, data?.details);
  }
  return data;
}

export function json(method: 'POST' | 'PATCH', body: object): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach the booking service.';
}

export function useResource<T>(path: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; data?: T; error?: string }>();
  const key = path ? `${attempt}:${path}` : null;
  const refresh = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    if (!path || !key) return;
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setSettled({ key, data }); },
      (error) => { if (!controller.signal.aborted) setSettled({ key, error: errorMessage(error) }); },
    );
    return () => controller.abort();
  }, [path, key]);

  const current = settled?.key === key ? settled : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(key && !current), refresh };
}
