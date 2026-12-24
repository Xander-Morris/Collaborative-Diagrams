-- Codes emailed to people who forgot their password. Also has a row when the email has no account, so that asking
-- looks and counts the same.
CREATE TABLE password_reset (
    id              uuid        PRIMARY KEY,
    email           text        NOT NULL CHECK (email = lower(email)),
    code_hash       text        NOT NULL,
    network_address text        NOT NULL,
    attempts        int         NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX password_reset_email_idx ON password_reset (email);
CREATE INDEX password_reset_network_address_idx ON password_reset (network_address);
CREATE INDEX password_reset_created_at_idx ON password_reset (created_at);
