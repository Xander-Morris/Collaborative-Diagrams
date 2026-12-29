# The editor

The board is a canvas with a floating toolbar. Viewers see the canvas without the toolbar.

## Tools

| Tool       | Shortcut              | What it does                                                    |
| ---------- | --------------------- | --------------------------------------------------------------- |
| Select     | `V` or `Esc`          | Click to select, drag to move, drag the handles to resize       |
| Text box   | `T`                   | Click the canvas, then type. A text box left empty is removed   |
| Sticky note | `N`                   | Click the canvas, then type                                     |
| Shapes     | `R` for a rectangle   | Pick a shape, then click where it should go                     |
| Connectors | `C` for a solid arrow | Drag from one shape to another, or click each in turn. Stays on |

You can also drag a text box or shape from the toolbar, including from the open shapes menu, and drop it on the canvas.
An outline shows where it will land. Drop it outside the canvas or press `Esc` to cancel. Drop a connector on a shape to
start it there, then click the shape it should point to.

Double-click empty canvas to start a text box there.

Double-click a shape or connector to edit its text, or select it and press `Enter`. Click away or press `Esc` to save.
`Delete` or `Backspace` removes the selection. Deleting a shape also deletes its connectors.

## Formatting text

A bar above the text sets its style (normal or heading 1 to 6), font, size, bold, italic, underline, colour, and
highlight. While you type, it changes the selected words, or what you type next if nothing is selected. The text style
always applies to whole lines. When shapes are selected but not being typed in, it changes all of their text.

While typing, `Ctrl+B`, `Ctrl+I`, and `Ctrl+U` make text bold, italic, and underlined, and `Ctrl+Z` undoes typing.
Connector labels are always plain.

## Changing what is there

A bar appears by whatever is selected. It changes the colour of shapes, moves them to the front or back, and makes
connectors solid or dashed. It can also duplicate and delete. Hold `Shift` and drag to select several things.

| Keys                             | What they do                                      |
| -------------------------------- | ------------------------------------------------- |
| `Ctrl+Z`                         | Undo                                              |
| `Ctrl+Shift+Z` or `Ctrl+Y`       | Redo                                              |
| `Ctrl+C`, `Ctrl+X`, and `Ctrl+V` | Copy, cut, and paste, including to another board  |
| `Ctrl+D`                         | Duplicate                                         |
| `Ctrl+A`                         | Select everything                                 |
| `]` and `[`                      | Bring to front and send to back                   |

On a Mac, use `Cmd` in place of `Ctrl`. Copying shapes also copies the connectors between them. Pasting plain text makes a
text box. Pasting or dropping a picture, GIF, or video adds it to the board, and so does pasting a YouTube link, as [Media.md](Media.md) describes.

The history button in the header shows earlier versions of the board. See [History.md](History.md).

The settings button in the header moves the toolbar to the left, right, top, or bottom. The choice is saved in the
browser and applies to every board. Other people keep their own.

## Sounds and effects

Shapes pop in when they are added and burst when they are deleted, and arrows draw themselves. Each shape that appears
soon after another plays the next note of a tune, so an AI's diagram plays one as it grows. There are also small sounds
for deleting, connecting, moving, someone arriving, and an edit being refused.

The speaker button in the header turns sounds off, which is remembered in the browser. A board in a hidden tab is always
silent. People whose system asks for less motion see changes at once, without the animation.

`arrivals.ts` compares each version of the board with the last to find what is new. It ignores opening a board and
looking at its history. `sound.ts` makes every sound from plain tones with the Web Audio API, so there are no sound files.

## How it works

Everything on a board is an _element_: a node (a shape or text box) or a connector between two nodes. Selection,
half-finished drags, and text still being typed belong to one person, so `BoardCanvas` keeps them out of the shared
document. When a drag, resize, or edit ends, it is sent as one operation.

Connectors store only the two shapes they join. `geometry.ts` works out where the line meets each outline, so arrows
stay attached while shapes move or change size.

Dragging from the toolbar uses pointer events rather than the browser's drag and drop, so it works with touch.
`toolDrag.ts` notices the drag, `ToolGhost.tsx` draws the outline, and `BoardCanvas` handles the drop.

New elements get a `z` above everything else on the board, which puts them in front.

Colours are stored by name. `shape-colors.css` gives each name a light and a dark version, so a board suits whichever theme
the person looking at it uses.

Text is stored as two properties. `label` has the words, and `format` says how they look, as a short string such as
`0:1 0-5:b,s-24`: line 0 is a heading 1, and the first five characters are bold and 24 pixels. `richText.ts` reads and
writes it. Keeping the words plain means that names, copying, and undo needn't know about formatting. If two people
change the same text at once, the last one to finish wins.

`RichEditor.tsx` is where text is typed. It uses [ProseMirror](https://prosemirror.net), and turns its document back into
the two properties when typing ends. `FormattedText.tsx` draws the text the rest of the time.

Undo is described in [History.md](History.md).

## Adding a shape

1. Add its name to `NodeShape` in `frontend/src/sync/protocol.ts`, and to the `shape` list in the backend's
   `ElementSchema.java`. The server rejects shapes it doesn't know.
2. Describe it in `frontend/src/canvas/shapes.ts`: its name, starting size, and corners, plus a path if it has curves.
   Corners must form a convex outline.
3. Add it to `MENU_SHAPES` in the same file.

## Adding a font

1. Add it to `FONTS` in `frontend/src/canvas/richText.ts`.
2. Put a free font with the same widths in `backend/src/main/resources/fonts`, in regular, bold, italic, and bold
   italic, and add it to `FAMILIES` in `Typeface.java`. Exports use Geist for fonts they don't know.
