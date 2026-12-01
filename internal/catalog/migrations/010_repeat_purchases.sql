-- Keep the origin ID after source deletion so a lost acknowledgement can be retried.
ALTER TABLE purchases ADD COLUMN repeat_source_id uuid;
