-- Initial system schema, catalog, and bootstrap data. System metadata is
-- protected after seeding, and every timestamp column uses canonical UTC ISO
-- strings stored as TEXT.
CREATE TABLE __collections (
  name TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('base', 'auth')),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  fields TEXT NOT NULL DEFAULT '[]' CHECK (json_type(fields) = 'array'),
  indexes TEXT NOT NULL DEFAULT '[]' CHECK (json_type(indexes) = 'array'),
  list_rule TEXT CHECK (list_rule IS NULL OR json_type(list_rule) = 'object'),
  view_rule TEXT CHECK (view_rule IS NULL OR json_type(view_rule) = 'object'),
  create_rule TEXT CHECK (create_rule IS NULL OR json_type(create_rule) = 'object'),
  update_rule TEXT CHECK (update_rule IS NULL OR json_type(update_rule) = 'object'),
  delete_rule TEXT CHECK (delete_rule IS NULL OR json_type(delete_rule) = 'object')
) STRICT;

CREATE TABLE __migrations (
  sequence INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  parent_revision TEXT NOT NULL
) STRICT;

CREATE TABLE __admins (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_verifier TEXT NOT NULL,
  name TEXT
) STRICT;

CREATE TABLE __sessions (
  id TEXT PRIMARY KEY NOT NULL,
  collection_name TEXT NOT NULL REFERENCES __collections(name),
  record_id TEXT NOT NULL,
  token_verifier TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
) STRICT;

CREATE INDEX idx_sessions_principal ON __sessions (collection_name, record_id);
CREATE INDEX idx_sessions_expiry ON __sessions (expires_at);

INSERT INTO __collections (
  name, kind, is_system, fields, indexes,
  list_rule, view_rule, create_rule, update_rule, delete_rule
)
VALUES (
  '__admins',
  'auth',
  1,
  '[
    {"name":"id","type":"text","required":true,"hidden":false},
    {"name":"created_at","type":"timestamp","required":true,"hidden":false,"generated":"onCreate"},
    {"name":"updated_at","type":"timestamp","required":true,"hidden":false,"generated":"onCreateAndUpdate"},
    {"name":"email","type":"text","required":true,"hidden":true,"checks":{"maxLength":254}},
    {"name":"password_verifier","type":"text","required":true,"hidden":true},
    {"name":"name","type":"text","required":true,"hidden":false,"checks":{"maxLength":120}},
    {"name":"password","type":"text","required":true,"hidden":true,"checks":{"minLength":6,"maxLength":256}}
  ]',
  '[]',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true || empty(__admins)","compiled":{"compilerVersion":1,"sql":"((? = ?) OR (NOT EXISTS (SELECT 1 FROM \"__admins\")))","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[{"collection":"__admins"}]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}'
);

INSERT INTO __collections (
  name, kind, is_system, fields, indexes,
  list_rule, view_rule, create_rule, update_rule, delete_rule
)
VALUES (
  '__sessions',
  'base',
  1,
  '[
    {"name":"id","type":"text","required":true,"hidden":false},
    {"name":"collection_name","type":"text","required":true,"hidden":false},
    {"name":"record_id","type":"text","required":true,"hidden":false},
    {"name":"token_verifier","type":"text","required":true,"hidden":true},
    {"name":"created_at","type":"timestamp","required":true,"hidden":false,"generated":"onCreate"},
    {"name":"expires_at","type":"timestamp","required":true,"hidden":false},
    {"name":"revoked_at","type":"timestamp","required":false,"hidden":false}
  ]',
  '[]',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}'
);

CREATE TRIGGER lock_system_collection_insert
BEFORE INSERT ON __collections
WHEN NEW.is_system = 1
  OR EXISTS (
    SELECT 1 FROM __collections WHERE name = NEW.name AND is_system = 1
  )
BEGIN
  SELECT RAISE(ABORT, 'System collection metadata is read-only');
END;

CREATE TRIGGER lock_system_collection_update
BEFORE UPDATE ON __collections
WHEN OLD.is_system = 1
  OR NEW.is_system IS NOT OLD.is_system
  OR (NEW.name IS NOT OLD.name AND EXISTS (
    SELECT 1 FROM __collections WHERE name = NEW.name AND is_system = 1
  ))
BEGIN
  SELECT RAISE(ABORT, 'System collection metadata is read-only');
END;

CREATE TRIGGER lock_system_collection_delete
BEFORE DELETE ON __collections
WHEN OLD.is_system = 1
BEGIN
  SELECT RAISE(ABORT, 'System collection metadata is read-only');
END;
