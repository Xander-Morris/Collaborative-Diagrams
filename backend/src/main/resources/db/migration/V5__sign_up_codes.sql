-- Sign ups waiting for the code sent to their email. The account is created once the code is entered, so an email in
-- app_user always belongs to the person who signed up with it.
CREATE TABLE pending_sign_up (
    id            uuid        PRIMARY KEY,
    email         text        NOT NULL CHECK (email = lower(email)),
    display_name  text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 60),
    password_hash text        NOT NULL,
    code_hash     text        NOT NULL,
    attempts      int         NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- Not unique: two people may be trying the same address, and only one of them can read its email.
CREATE INDEX pending_sign_up_email_idx ON pending_sign_up (email);
CREATE INDEX pending_sign_up_created_at_idx ON pending_sign_up (created_at);
