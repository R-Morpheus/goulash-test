CREATE TABLE purchases (
    owner_key text NOT NULL CHECK (owner_key <> ''),
    id uuid NOT NULL,
    name text NOT NULL CHECK (btrim(name) <> ''),
    query text NOT NULL,
    destination text NOT NULL,
    quantity bigint NOT NULL CHECK (quantity >= 0),
    unit text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_key, id)
);

CREATE INDEX purchases_updated_idx ON purchases (owner_key, updated_at DESC, id);

CREATE TABLE purchase_candidates (
    owner_key text NOT NULL,
    purchase_id uuid NOT NULL,
    supplier_id text NOT NULL,
    -- The catalog importer may replace or remove either record after it was saved.
    supplier_snapshot jsonb NOT NULL,
    offer_snapshot jsonb NOT NULL,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'awaiting_quote', 'declined')),
    note text NOT NULL DEFAULT '',
    version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
    PRIMARY KEY (owner_key, purchase_id, supplier_id),
    FOREIGN KEY (owner_key, purchase_id) REFERENCES purchases (owner_key, id) ON DELETE CASCADE
);
