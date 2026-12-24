-- NULL preserves the admin-only default until a rule is explicitly saved.
ALTER TABLE __collections ADD COLUMN list_rule TEXT
  CHECK (list_rule IS NULL OR json_type(list_rule) = 'object');

ALTER TABLE __collections ADD COLUMN view_rule TEXT
  CHECK (view_rule IS NULL OR json_type(view_rule) = 'object');

ALTER TABLE __collections ADD COLUMN create_rule TEXT
  CHECK (create_rule IS NULL OR json_type(create_rule) = 'object');

ALTER TABLE __collections ADD COLUMN update_rule TEXT
  CHECK (update_rule IS NULL OR json_type(update_rule) = 'object');

ALTER TABLE __collections ADD COLUMN delete_rule TEXT
  CHECK (delete_rule IS NULL OR json_type(delete_rule) = 'object');
