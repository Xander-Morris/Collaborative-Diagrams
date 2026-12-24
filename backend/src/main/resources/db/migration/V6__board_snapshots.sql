-- The board as it was after operation `seq`, so opening it only needs the operations after that. Only a shortcut:
-- board_op is still the source of truth, and a missing or old snapshot just means more to replay.
CREATE TABLE board_snapshot (
    board_id   uuid        PRIMARY KEY REFERENCES board (id) ON DELETE CASCADE,
    seq        bigint      NOT NULL CHECK (seq > 0),
    elements   jsonb       NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
