-- Goes up when a password is reset. Sessions and tickets remember the number they were made with, so older ones can be
-- told apart.
ALTER TABLE app_user ADD COLUMN login_version int NOT NULL DEFAULT 0;
