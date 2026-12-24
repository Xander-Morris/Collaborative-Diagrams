-- Recent failed logins, counted per email and per network address. Rows are deleted 15 minutes after they start.
CREATE TABLE login_attempts (
    subject    text        PRIMARY KEY, -- 'email:' or 'address:', then which one.
    attempts   int         NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX login_attempts_started_at_idx ON login_attempts (started_at);
