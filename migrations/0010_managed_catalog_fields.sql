-- Store built-in and auth-managed columns in the catalog like other fields.
-- Migration 0008 locks system metadata, so temporarily replace its update
-- trigger for this one-time catalog normalization.
DROP TRIGGER lock_system_collection_update;

UPDATE __collections
SET fields = (
  SELECT json_group_array(json(value) ORDER BY position)
  FROM (
    SELECT CAST(managed.key AS INTEGER) AS position,
      managed.value AS value
    FROM json_each(json('[
      {"name":"id","type":"text","required":true,"hidden":false},
      {"name":"created_at","type":"text","required":true,"hidden":false,"generated":"onCreate"},
      {"name":"updated_at","type":"text","required":true,"hidden":false,"generated":"onCreateAndUpdate"},
      {"name":"email","type":"text","required":true,"hidden":true},
      {"name":"password_verifier","type":"text","required":true,"hidden":true}
    ]')) AS managed
    WHERE __collections.kind = 'auth'
      OR json_extract(managed.value, '$.name') NOT IN ('email', 'password_verifier')
    UNION ALL
    SELECT 10 + CAST(existing.key AS INTEGER) AS position,
      json_object(
        'name', json_extract(existing.value, '$.name'),
        'type', json_extract(existing.value, '$.type'),
        'required', json(CASE
          WHEN json_extract(existing.value, '$.required') = 1 THEN 'true'
          ELSE 'false'
        END),
        'hidden', json(CASE
          WHEN json_extract(existing.value, '$.hidden') = 1 THEN 'true'
          ELSE 'false'
        END)
      ) AS value
    FROM json_each(__collections.fields) AS existing
    WHERE NOT (
      json_extract(existing.value, '$.name') IN ('id', 'created_at', 'updated_at')
      OR (
        __collections.kind = 'auth'
        AND json_extract(existing.value, '$.name') IN ('email', 'password_verifier')
      )
    )
  )
);

CREATE TRIGGER lock_system_collection_update
BEFORE UPDATE ON __collections
WHEN NEW.is_system IS NOT OLD.is_system
  OR (NEW.name IS NOT OLD.name AND EXISTS (
    SELECT 1 FROM __collections WHERE name = NEW.name AND is_system = 1
  ))
  OR (OLD.is_system = 1 AND (
    NEW.name IS NOT OLD.name OR NEW.kind IS NOT OLD.kind
    OR NEW.fields IS NOT OLD.fields OR NEW.indexes IS NOT OLD.indexes
    OR ((
      NEW.list_rule IS NOT OLD.list_rule OR NEW.view_rule IS NOT OLD.view_rule
      OR NEW.create_rule IS NOT OLD.create_rule OR NEW.update_rule IS NOT OLD.update_rule
      OR NEW.delete_rule IS NOT OLD.delete_rule
    ) AND NOT (
      OLD.name = '__admins' AND OLD.kind = 'auth'
      AND OLD.list_rule IS NULL AND OLD.view_rule IS NULL AND OLD.create_rule IS NULL
      AND OLD.update_rule IS NULL AND OLD.delete_rule IS NULL
      AND NEW.list_rule IS NOT NULL AND NEW.view_rule IS NOT NULL AND NEW.create_rule IS NOT NULL
      AND NEW.update_rule IS NOT NULL AND NEW.delete_rule IS NOT NULL
    ))
  ))
BEGIN
  SELECT RAISE(ABORT, 'System collection metadata is read-only');
END;
