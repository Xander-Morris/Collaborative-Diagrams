-- A code takes its place in the limits before anything is hashed, because hashing is slow on purpose. Null until then.
ALTER TABLE pending_sign_up
    ALTER COLUMN password_hash DROP NOT NULL,
    ALTER COLUMN code_hash DROP NOT NULL;
ALTER TABLE password_reset ALTER COLUMN code_hash DROP NOT NULL;
