-- Synthetic supplier history for demo profiles only. Published profiles keep their original data.
WITH demo AS (
    SELECT id, row_number() OVER (ORDER BY id COLLATE "C") AS n
    FROM suppliers
    WHERE profile @> '{"demo":true}'
)
UPDATE suppliers s
SET profile = jsonb_set(s.profile, '{orderCount}', to_jsonb(12 + (demo.n * 137) % 1859))
FROM demo
WHERE s.id = demo.id AND NOT (s.profile ? 'orderCount');
