-- Pictures and videos that people put on boards.
CREATE TABLE media (
    id          uuid        PRIMARY KEY,
    uploaded_by uuid        NOT NULL REFERENCES app_user (id),
    type        text        NOT NULL,
    size        int         NOT NULL,
    bytes       bytea       NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Not compressed, since these formats already are. That lets Postgres read part of a video without the rest.
ALTER TABLE media ALTER COLUMN bytes SET STORAGE EXTERNAL;

CREATE INDEX media_uploaded_by_idx ON media (uploaded_by);

-- Which boards can show a file. Copying a picture to another board adds a row here instead of storing it twice.
CREATE TABLE board_media (
    board_id uuid NOT NULL REFERENCES board (id) ON DELETE CASCADE,
    media_id uuid NOT NULL REFERENCES media (id),
    PRIMARY KEY (board_id, media_id)
);

CREATE INDEX board_media_media_idx ON board_media (media_id);
