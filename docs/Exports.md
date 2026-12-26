# Exports

Anyone who can see a board can export it as PNG, SVG, or PDF. The server draws the whole board as it was last saved, in
light colours on white, cropped to what is on it.

Drawing a large board takes a while, so it happens in the background. The browser asks for an export, checks on it every
second, and downloads the file when it is done.

| Request                                         | Answer                                              |
| ----------------------------------------------- | --------------------------------------------------- |
| `POST /api/boards/{id}/exports`                 | 202 and an id. The body says the `format`           |
| `GET /api/boards/{id}/exports/{exportId}`       | `queued`, `running`, `done`, or `failed` with a why |
| `GET /api/boards/{id}/exports/{exportId}/file`  | The file                                            |

Every request checks access to the board again, and only the person who asked for an export can see it.

## The queue

The queue is a table in Postgres, `board_export`. That means there is nothing else to run, and any number of servers can
share the work.

- **Each server has one worker** (`ExportWorker`), which draws one board at a time. That keeps memory use down, and the
  thread has low priority so that live editing comes first.
- **Workers take jobs with `FOR UPDATE SKIP LOCKED`**, so two servers never take the same one or wait for each other.
- **Nothing polls the queue.** A worker looks for jobs when its server starts, when someone asks for an export, and when
  someone checks on one that isn't finished. A database that scales to zero can still go idle.
- **A job remembers which edit was the newest** when it was asked for. Trying again draws the same board.

## When something goes wrong

- **A server that shuts down normally** puts its job back in the queue.
- **A server that crashes** leaves its job marked as running. After 5 minutes (`EXPORT_LEASE`) another worker may take it.
  The browser that is still waiting is what wakes that worker.
- **A job is tried 3 times**, so one that crashes the server can't keep doing so. An empty or too large board fails at
  once, since trying again wouldn't help.
- **A worker that was only slow** can't overwrite a newer try. Each save checks that its try is still the current one.

## Limits

- 3 unfinished exports per person, and 30 an hour.
- Files can be downloaded for an hour. An hourly cleanup then deletes them.
- Files can be up to 20 MB, because they are held in memory and in the database.
- PNGs are twice the size on screen, but at most 16 megapixels. Text on a very spread out board gets too small to read, so
  use SVG or PDF for those.

## Drawing

The canvas is drawn by the browser, which the server doesn't have. `Drawing` works out the same picture as a list of
outlines and lines of text, and `Renderer` writes that list as each kind of file.

So shapes are described twice, in `shapes.ts` and `Shapes.java`. Both must pass the cases in `protocol/drawing.json`, and
a test compares the colours in `Palette.java` with the stylesheets. Formatted text is read twice too, in `richText.ts` and
`RichText.java`, which share the cases in `protocol/format.json`. A change to how the canvas looks needs the same
change here.

Exports differ from the screen in a few ways:

- **Videos and some pictures are grey boxes.** [Media.md](Media.md#in-exports) says which.
- **Lines of text can break in slightly different places**, because Java and the browser measure text differently.
- **Arial, Times New Roman, and Courier New become Liberation fonts**, which are free and have letters of the same width.
- **Characters that a font lacks use the server's fonts** in PNG and PDF, so emoji aren't in colour. A minimal Linux image
  needs `fontconfig` and some fonts, such as Noto, or Java can't draw text at all.
- **An SVG has the fonts it uses inside it**, which browsers use. Some drawing programs ignore it and pick another font.
- **In a PDF, text can be selected**, apart from characters that its font lacks.
