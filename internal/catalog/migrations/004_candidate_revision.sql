ALTER TABLE purchases ADD COLUMN candidate_revision bigint NOT NULL DEFAULT 0;

UPDATE purchases p
SET candidate_revision = c.max_version
FROM (
    SELECT owner_key, purchase_id, max(version) AS max_version
    FROM purchase_candidates
    GROUP BY owner_key, purchase_id
) c
WHERE p.owner_key = c.owner_key AND p.id = c.purchase_id;
