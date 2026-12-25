-- Publish the existing session table as a system collection. The auth module still
-- issues and stores the verifier; the record API never returns or accepts it.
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
    {"name":"created_at","type":"integer","required":true,"hidden":false},
    {"name":"expires_at","type":"integer","required":true,"hidden":false},
    {"name":"revoked_at","type":"integer","required":false,"hidden":false}
  ]',
  '[]',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}',
  '{"source":"@auth.is_admin = true","compiled":{"compilerVersion":1,"sql":"(? = ?)","bindings":[{"kind":"auth","field":"is_admin"},{"kind":"literal","value":1}],"dependencies":[]}}'
);
