-- People log in through Google or GitHub, which say who someone is and that their email is theirs. Nothing is emailed
-- and no passwords are kept. An older account is matched by its email the first time its owner comes back.
ALTER TABLE app_user ALTER COLUMN github_id TYPE text;
ALTER TABLE app_user ADD COLUMN google_id text UNIQUE;

ALTER TABLE app_user DROP COLUMN password_hash;
DROP TABLE pending_sign_up;
DROP TABLE password_reset;
DROP TABLE login_attempts;
