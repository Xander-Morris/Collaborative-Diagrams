-- When an AI last got in with the key, to the nearest minute. The setup page uses it to say that connecting worked.
ALTER TABLE access_key ADD COLUMN used_at timestamptz;
