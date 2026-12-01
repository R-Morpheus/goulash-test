CREATE TABLE purchase_dispatch_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_key text NOT NULL,
    purchase_id uuid NOT NULL,
    supplier_id text NOT NULL,
    request_text text NOT NULL CHECK (char_length(request_text) BETWEEN 1 AND 8000),
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed')),
    queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    published_at timestamptz,
    started_at timestamptz,
    completed_at timestamptz,
    UNIQUE (owner_key, purchase_id),
    FOREIGN KEY (owner_key, purchase_id) REFERENCES purchases (owner_key, id) ON DELETE CASCADE
);

CREATE INDEX purchase_dispatch_pending ON purchase_dispatch_jobs (queued_at)
    WHERE status <> 'completed';
