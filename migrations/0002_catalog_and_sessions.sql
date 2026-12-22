ALTER TABLE __collections ADD COLUMN fields TEXT NOT NULL DEFAULT '[]'
  CHECK (json_type(fields) = 'array');

ALTER TABLE __collections ADD COLUMN indexes TEXT NOT NULL DEFAULT '[]'
  CHECK (json_type(indexes) = 'array');

-- The verifier is private auth storage. Only email is a catalog field here.
UPDATE __collections
SET fields = '[{"name":"email","type":"text","required":true,"unique":true}]'
WHERE name = '__admins' AND kind = 'auth' AND is_system = 1;

CREATE TABLE __sessions (
  id TEXT PRIMARY KEY NOT NULL,
  collection_name TEXT NOT NULL REFERENCES __collections(name),
  record_id TEXT NOT NULL,
  token_verifier TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX idx_sessions_principal ON __sessions (collection_name, record_id);
CREATE INDEX idx_sessions_expiry ON __sessions (expires_at);
