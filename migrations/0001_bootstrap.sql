CREATE TABLE __collections (
  name TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('base', 'auth')),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1))
);

CREATE TABLE __migrations (
  sequence INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  parent_revision TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE __admins (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_verifier TEXT NOT NULL
);

INSERT INTO __collections (name, kind, is_system)
VALUES ('__admins', 'auth', 1);
