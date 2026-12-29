CREATE TABLE IF NOT EXISTS equipment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (name ~ '[^[:space:]]'),
    total_quantity integer NOT NULL CHECK (total_quantity >= 0)
);
