import { useState, type FormEvent } from 'react';
import { errorMessage, json, request, statusLabels, type BookingStatus } from './api';

const lookupLabels = { ...statusLabels, EXPIRED: 'Expired' };

export function BookingStatusPage({ initialId }: { initialId: string }) {
  const [status, setStatus] = useState<keyof typeof lookupLabels>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const id = String(form.get('bookingId')).trim();

    setLoading(true);
    setStatus(undefined);
    setError('');
    try {
      const result = await request<{ status: BookingStatus | 'EXPIRED' }>(
        `/bookings/${encodeURIComponent(id)}/status`,
        json('POST', {
          studentName: form.get('studentName'),
          studentRegNo: form.get('studentRegNo'),
        }),
      );
      setStatus(result.status);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="status-page">
      <h1>Check booking status</h1>
      <p className="page-description">Enter the details you used to submit your request.</p>
      <section className="card review" aria-label="Booking lookup">
        <form className="review-form" onSubmit={submit} onChange={() => { setStatus(undefined); setError(''); }}>
          <label>Booking ID<input name="bookingId" defaultValue={initialId} required disabled={loading} /></label>
          <label>Student name<input name="studentName" autoComplete="name" required disabled={loading} /></label>
          <label>Registration number<input name="studentRegNo" required disabled={loading} /></label>
          <button className="button primary" disabled={loading}>{loading ? 'Checking…' : 'Check status'}</button>
        </form>
        {status && <p className="notice" role="status">Booking status <strong>{lookupLabels[status]}</strong></p>}
        {error && <p className="notice" role="alert">{error}</p>}
      </section>
    </div>
  );
}
