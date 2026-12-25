-- Both field types use TEXT storage. Update metadata without changing records or rules.
DROP TRIGGER lock_system_collection_update;

UPDATE __collections
SET fields = (
  SELECT json_group_array(
    json(CASE
      WHEN json_extract(value, '$.type') = 'text'
        AND json_extract(value, '$.generated') IN ('onCreate', 'onCreateAndUpdate')
      THEN json_set(value, '$.type', 'timestamp')
      ELSE value
    END) ORDER BY CAST(key AS INTEGER)
  )
  FROM json_each(__collections.fields)
)
WHERE EXISTS (
  SELECT 1 FROM json_each(__collections.fields)
  WHERE json_extract(value, '$.type') = 'text'
    AND json_extract(value, '$.generated') IN ('onCreate', 'onCreateAndUpdate')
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
