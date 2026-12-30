BEGIN;

CREATE TABLE IF NOT EXISTS booking (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    equipment_id uuid NOT NULL REFERENCES equipment (id),
    student_reg_no text NOT NULL CHECK (student_reg_no ~ '[^[:space:]]'),
    student_name text NOT NULL CHECK (student_name ~ '[^[:space:]]'),
    quantity integer NOT NULL CHECK (quantity > 0),
    start_time timestamptz NOT NULL,
    end_time timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (start_time < end_time)
);

CREATE INDEX IF NOT EXISTS booking_approved_equipment_times_idx
    ON booking (equipment_id, start_time, end_time)
    WHERE status = 'APPROVED';

COMMIT;
