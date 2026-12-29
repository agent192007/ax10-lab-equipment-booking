INSERT INTO equipment (id, name, total_quantity)
VALUES
    ('2d068b66-cc21-43b9-9940-0f0edfef5906', 'Arduino Kit', 5),
    ('b1858221-530f-478a-97e9-b3786aaeeeec', 'Oscilloscope', 2)
ON CONFLICT (id) DO NOTHING;
