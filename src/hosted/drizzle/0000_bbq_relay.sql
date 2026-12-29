CREATE TABLE bbq_relay (
  test_key TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  returned INTEGER NOT NULL DEFAULT 0 CHECK (returned IN (0, 1))
);
