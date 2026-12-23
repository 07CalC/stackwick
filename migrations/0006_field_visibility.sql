-- Convert the catalog without changing which existing field values are exposed.
UPDATE __collections
SET fields = (
  SELECT json_group_array(json(definition))
  FROM (
    SELECT json_remove(
      json_set(value, '$.hidden', json(
        CASE json_type(value, '$.public') WHEN 'true' THEN 'false' ELSE 'true' END
      )),
      '$.public'
    ) AS definition
    FROM json_each(__collections.fields)
    ORDER BY key
  )
);
