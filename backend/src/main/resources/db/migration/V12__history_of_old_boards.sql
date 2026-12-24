-- Some older snapshots are kept too, so that opening an old version doesn't replay everything before it.
ALTER TABLE board_snapshot
    DROP CONSTRAINT board_snapshot_pkey,
    ADD PRIMARY KEY (board_id, seq);

-- Finds the stretches of editing that one page of the version list shows, without reading the rest of the history.
CREATE INDEX board_op_created_at_idx ON board_op (board_id, created_at);
