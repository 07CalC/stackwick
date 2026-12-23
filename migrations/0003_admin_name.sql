ALTER TABLE __admins ADD COLUMN name TEXT;

UPDATE __collections
SET fields = json_insert(
  fields,
  '$[#]',
  json('{"name":"name","type":"text","required":false,"public":true}')
)
WHERE name = '__admins' AND kind = 'auth' AND is_system = 1;
