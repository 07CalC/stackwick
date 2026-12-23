-- Require names on creation while preserving existing unnamed accounts.
UPDATE __collections
SET fields = json_set(
  fields,
  (SELECT '$[' || key || '].required'
   FROM json_each(__collections.fields)
   WHERE json_extract(value, '$.name') = 'name'),
  json('true')
)
WHERE name = '__admins' AND kind = 'auth' AND is_system = 1;
