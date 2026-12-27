-- Lets someone's AI act as them, see docs/AiDrawing.md. One each, and only a hash, so the key can't be read back.
CREATE TABLE access_key (
    user_id       uuid        PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    key_hash      bytea       NOT NULL UNIQUE,
    -- The account's when the key was made. Whatever ends earlier logins ends the key too.
    login_version int         NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);
