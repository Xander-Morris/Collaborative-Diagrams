-- Everyone needs an account now. Sessions that belong to guests end here.
DELETE FROM spring_session s USING app_user u
WHERE s.principal_name = u.id::text AND u.github_id IS NULL AND u.email IS NULL;

-- Only guests' boards expired. Those already past their time were hidden, and must not come back.
-- The rest stay, for people with accounts who had joined them, and so do the guests' rows in app_user, which the
-- history of those boards refers to.
DELETE FROM board WHERE expires_at <= now();
ALTER TABLE board DROP COLUMN expires_at;
