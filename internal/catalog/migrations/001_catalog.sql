CREATE TABLE suppliers (
    id text PRIMARY KEY,
    name text NOT NULL,
    website text NOT NULL,
    contact_email text NOT NULL,
    delivery_scope text NOT NULL CHECK (delivery_scope IN ('RU', 'unknown')),
    source_url text NOT NULL,
    checked_at timestamptz NOT NULL
);

CREATE TABLE offers (
    id text PRIMARY KEY,
    supplier_id text NOT NULL REFERENCES suppliers(id),
    name text NOT NULL,
    search_name text NOT NULL,
    category text NOT NULL,
    search_category text NOT NULL,
    unit text NOT NULL,
    price_list_date date,
    source_url text NOT NULL,
    prices jsonb NOT NULL CHECK (jsonb_typeof(prices) = 'array'),
    checked_at timestamptz NOT NULL
);

CREATE INDEX offers_supplier_id_idx ON offers (supplier_id);
CREATE INDEX offers_category_idx ON offers (search_category);
