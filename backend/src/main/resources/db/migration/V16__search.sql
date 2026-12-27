-- How far each board has got on its way into the search below. Boards get a row the first time they are indexed.
CREATE TABLE board_search (
    board_id      uuid   PRIMARY KEY REFERENCES board (id) ON DELETE CASCADE,
    -- The newest operation sent to Kafka. Stays 0 without it.
    published_seq bigint NOT NULL DEFAULT 0,
    -- The newest operation that board_text includes.
    indexed_seq   bigint NOT NULL DEFAULT 0
);

-- The text on each board as it is now. Only a copy, made from board_op a moment after each edit. Emptying board_search
-- and restarting the server makes it again.
CREATE TABLE board_text (
    -- Not a reference to board, because adding text would then have to wait for edits to that board, and they for it.
    board_id   uuid     NOT NULL REFERENCES board_search (board_id) ON DELETE CASCADE,
    element_id text     NOT NULL,
    label      text     NOT NULL,
    words      tsvector NOT NULL,
    PRIMARY KEY (board_id, element_id)
);

CREATE INDEX board_text_words_idx ON board_text USING gin (words);
