CREATE TABLE buyer_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    password_hash bytea NOT NULL,
    city text NOT NULL DEFAULT '' CHECK (city IN ('', 'kazan', 'moscow', 'saint-petersburg'))
);

CREATE TABLE buyer_sessions (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES buyer_accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX buyer_sessions_expiry ON buyer_sessions (expires_at);

-- Generated once in the application, shared by every server using this database.
CREATE TABLE buyer_signing_key (
    singleton boolean PRIMARY KEY CHECK (singleton),
    secret bytea NOT NULL CHECK (octet_length(secret) = 32)
);

CREATE TABLE buyer_searches (
    account_id uuid NOT NULL REFERENCES buyer_accounts(id) ON DELETE CASCADE,
    query text NOT NULL,
    category text NOT NULL,
    destination text NOT NULL,
    quantity bigint NOT NULL,
    unit text NOT NULL,
    offer_unit text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, query, category, destination, quantity, unit, offer_unit)
);

ALTER TABLE purchase_candidates DROP CONSTRAINT purchase_candidates_owner_key_purchase_id_fkey;
ALTER TABLE purchase_candidates ADD FOREIGN KEY (owner_key, purchase_id)
    REFERENCES purchases (owner_key, id) ON UPDATE CASCADE ON DELETE CASCADE;
