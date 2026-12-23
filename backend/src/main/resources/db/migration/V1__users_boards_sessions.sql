CREATE TABLE app_user (
    id           uuid PRIMARY KEY,
    github_id    bigint UNIQUE,
    display_name text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 60),
    color        text        NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE board (
    id          uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    title       text        NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    link_access text        NOT NULL DEFAULT 'none' CHECK (link_access IN ('none', 'viewer', 'editor')),
    -- Sequence number of the newest committed operation. Locking this row orders all writes to the board.
    head_seq    bigint      NOT NULL DEFAULT 0,
    -- Set for boards owned by guests, which are cleaned up.
    expires_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX board_owner_idx ON board (owner_id);
CREATE INDEX board_expires_idx ON board (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE board_member (
    board_id  uuid        NOT NULL REFERENCES board (id) ON DELETE CASCADE,
    user_id   uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    role      text        NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (board_id, user_id)
);

CREATE INDEX board_member_user_idx ON board_member (user_id);
CREATE UNIQUE INDEX board_single_owner_idx ON board_member (board_id) WHERE role = 'owner';

-- Spring Session's own schema (org/springframework/session/jdbc/schema-postgresql.sql).
CREATE TABLE spring_session (
    primary_id            char(36) NOT NULL,
    session_id            char(36) NOT NULL,
    creation_time         bigint   NOT NULL,
    last_access_time      bigint   NOT NULL,
    max_inactive_interval int      NOT NULL,
    expiry_time           bigint   NOT NULL,
    principal_name        varchar(100),
    CONSTRAINT spring_session_pk PRIMARY KEY (primary_id)
);

CREATE UNIQUE INDEX spring_session_ix1 ON spring_session (session_id);
CREATE INDEX spring_session_ix2 ON spring_session (expiry_time);
CREATE INDEX spring_session_ix3 ON spring_session (principal_name);

CREATE TABLE spring_session_attributes (
    session_primary_id char(36)     NOT NULL,
    attribute_name     varchar(200) NOT NULL,
    attribute_bytes    bytea        NOT NULL,
    CONSTRAINT spring_session_attributes_pk PRIMARY KEY (session_primary_id, attribute_name),
    CONSTRAINT spring_session_attributes_fk FOREIGN KEY (session_primary_id)
        REFERENCES spring_session (primary_id) ON DELETE CASCADE
);
