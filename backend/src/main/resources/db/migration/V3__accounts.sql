-- Guests have neither column. Emails are stored in lower case, so UNIQUE ignores case.
ALTER TABLE app_user
    ADD COLUMN email         text UNIQUE CHECK (email = lower(email)),
    ADD COLUMN password_hash text,
    ADD CONSTRAINT app_user_password_needs_email CHECK (password_hash IS NULL OR email IS NOT NULL);
