BEGIN;

CREATE TABLE IF NOT EXISTS booking_settings (
    id integer PRIMARY KEY CHECK (id = 1),
    max_booking_minutes integer NOT NULL CHECK (max_booking_minutes > 0 AND max_booking_minutes % 15 = 0)
);

INSERT INTO booking_settings (id, max_booking_minutes)
VALUES (1, 1440)
ON CONFLICT (id) DO NOTHING;

COMMIT;
