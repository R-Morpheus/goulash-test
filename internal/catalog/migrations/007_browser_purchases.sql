-- Remember which browser received each existing session's snapshot across retries.
ALTER TABLE buyer_sessions ADD COLUMN imported_purchase_owner text;
