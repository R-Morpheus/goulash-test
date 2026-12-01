ALTER TABLE offers
    ADD COLUMN pack_quantity bigint NOT NULL DEFAULT 0 CHECK (pack_quantity >= 0),
    ADD COLUMN order_note text NOT NULL DEFAULT '',
    ADD COLUMN quote_restriction text NOT NULL DEFAULT '',
    ADD COLUMN quote_on_request_from bigint NOT NULL DEFAULT 0 CHECK (quote_on_request_from >= 0),
    ADD COLUMN terms_urls text[] NOT NULL DEFAULT '{}',
    ADD CONSTRAINT offers_quote_restriction_check
        CHECK (quote_on_request_from = 0 OR quote_restriction ~ '[^[:space:]]');
