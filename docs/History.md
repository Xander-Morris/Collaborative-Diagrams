# Undo and history

There are two ways back. Undo reverses your own recent edits. History returns the whole board to an earlier point,
whoever made the edits.

## Undo

Undo covers your last 100 edits since you opened the board. Reloading the page clears them, but history remains.

On a shared board, undo must not take back someone else's work. `history.ts` remembers each thing you edited as it was
before and after. When you undo, it compares that with the board as it is now:

- **A property goes back only if it still has the value you gave it.** If you move and rename a shape, and someone then
  renames it again, undo moves it back and keeps their name.
- **Something you deleted comes back** with the connectors you saw go with it. A connector whose shape is gone stays
  gone.
- **Something you added is removed**, even if someone has edited it since. Any connectors they drew to it go too.
- **A step with nothing left to reverse is skipped**, and undo moves on to the one before.

Undoing is sent as an ordinary edit, so other people see it happen and it works offline. Redo is the undo of an undo.

Placing a sticky note and typing in it count as one step. So does an edit too large for one message, such as pasting a
thousand shapes, which is sent in parts.

## Earlier versions

The history button lists versions, newest first, with who edited. Picking one shows it on the canvas without changing
anything. **Restore this version** then makes the board match it.

- **Nothing extra is saved.** Every edit is already in `board_op`, so a version is just a position in that list. All the
  edits within the same ten minutes of the clock are shown as one version, which is the board after the last of them.
  To get back something from a moment ago, use undo.
- **Opening a version replays the edits up to it**, starting from the snapshot if the version is newer than that. Older
  ones start from the beginning, which took about a quarter of a second for 50,000 edits in
  [these measurements](Performance.md#opening-a-board).
- **Restoring is an ordinary edit.** The browser works out the difference between the two boards and submits it. The
  usual permission checks apply, nothing is erased from the history, and it can be undone.
- **Only editors can see history**, because it can show things deleted before the board was shared.

| Request                                        | Answer                                             |
| ---------------------------------------------- | -------------------------------------------------- |
| `GET /api/boards/{id}/versions?before=&limit=` | A page of versions, and `nextBefore` for the next  |
| `GET /api/boards/{id}/versions/{seq}`          | Everything on the board right after edit `seq`     |
