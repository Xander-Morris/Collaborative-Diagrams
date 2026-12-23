-- The board's history and source of truth: replaying changes in seq order produces the board.
CREATE TABLE board_op (
    board_id     uuid        NOT NULL REFERENCES board (id) ON DELETE CASCADE,
    seq          bigint      NOT NULL CHECK (seq > 0),
    -- Chosen by the client, so sending an operation again after a lost reply commits it only once.
    client_op_id uuid        NOT NULL,
    actor_id     uuid        NOT NULL REFERENCES app_user (id),
    changes      jsonb       NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (board_id, seq),
    UNIQUE (board_id, client_op_id)
);
