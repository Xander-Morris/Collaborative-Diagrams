ALTER TABLE board ADD COLUMN description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000);
