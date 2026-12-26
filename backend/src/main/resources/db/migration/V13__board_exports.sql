-- Files made from boards by a background worker. Both the queue and the results, for an hour.
CREATE TABLE board_export (
    id           uuid        PRIMARY KEY,
    board_id     uuid        NOT NULL REFERENCES board (id) ON DELETE CASCADE,
    requested_by uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- The board's newest operation when this was asked for, so that trying again draws the same board.
    seq          bigint      NOT NULL,
    format       text        NOT NULL CHECK (format IN ('png', 'svg', 'pdf')),
    status       text        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    -- Counts how often it was started, which also tells one try from the next.
    attempts     int         NOT NULL DEFAULT 0,
    started_at   timestamptz,
    error        text,
    file         bytea,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX board_export_unfinished_idx ON board_export (created_at) WHERE status IN ('queued', 'running');
CREATE INDEX board_export_requested_by_idx ON board_export (requested_by, created_at);
CREATE INDEX board_export_board_idx ON board_export (board_id);
CREATE INDEX board_export_created_at_idx ON board_export (created_at);
