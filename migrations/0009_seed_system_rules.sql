-- Install the built-in __admins policy once with the migration ledger rather
-- than a separate deployment step. Migration 0008 allows the all-NULL to
-- all-set transition and rejects later edits to this system metadata.
UPDATE __collections
SET
  list_rule = '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  view_rule = '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  create_rule = '{"source":"@auth.is_admin = true || empty(__admins)","compiled":{"compilerVersion":1,"sql":"((? = ?) OR (NOT EXISTS (SELECT 1 FROM \"__admins\")))","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[{"collection":"__admins"}]}}',
  update_rule = '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  delete_rule = '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}'
WHERE name = '__admins' AND kind = 'auth' AND is_system = 1;
