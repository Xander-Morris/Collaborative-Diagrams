# Pictures and videos

Editors can paste or drop PNG, JPEG, GIF, WebP, MP4, and WebM files of up to 20 MB onto a board.

| What you paste                        | What happens                                                              |
| ------------------------------------- | ------------------------------------------------------------------------- |
| Files copied on your computer         | Each is uploaded and placed under the pointer                             |
| A screenshot, or "Copy image"         | The same                                                                  |
| A GIF copied from a website           | The browser only copies a still picture, so the app tries to fetch the GIF |
| The address of a picture or video     | The app tries to fetch it, and makes a text box with the address if it can't |
| A link to a YouTube video             | It becomes the video                                                      |
| Shapes and pictures from a board      | They are copied, including to another board                               |

Websites decide whether other sites may fetch their files. When one refuses a GIF, the still picture is used and a note
says so. Saving the GIF and dropping the file always works.

A YouTube link becomes the video, with the picture YouTube has for it until you press play. It always starts from the
beginning, and each person plays it for themselves. Links to pages on other video websites become text.

Press the play button to start a video. While it is selected you can use its controls, and dragging it doesn't move it. Click elsewhere first to move it.

## How it works

A YouTube video is a node with the shape `video` and a `youtube` property, the id of the video there. The player is a frame
from `youtube-nocookie.com`, loaded only once someone presses play. Its picture comes from YouTube as soon as the board is
opened, so YouTube can tell that someone did.

For files, a picture is an ordinary node with the shape `image` or `video` and a `media` property, the id of the file. Moving,
stacking, connecting, undo, and history work as they do for any shape. The file is uploaded first, and the element is
created once that is done, so nobody sees a picture that isn't there yet.

| Request                               | What it does                                                          |
| ------------------------------------- | --------------------------------------------------------------------- |
| `POST /api/boards/{id}/media`         | Saves the file in the body and answers with its id. For editors       |
| `GET /api/boards/{id}/media/{fileId}` | The file. For anyone who can see the board                            |
| `PUT /api/boards/{id}/media/{fileId}` | Lets this board show a file from another board that you can see       |

- **The server decides what a file is** from its first bytes, not from what the browser says. SVG isn't allowed because it
  can hold scripts.
- **Files are kept in Postgres**, in `media`. That needs no other service, and suits a small site. `MediaStore` is the only
  class that knows, so moving them to something like S3 later would change little else.
- **Videos are sent a part at a time**, at most 1 MB. Browsers ask for more as they play, so the server never holds a whole
  video to play it. The column is stored uncompressed so that Postgres can read just that part.
- **Other files are read a part at a time too**, so sending one never takes more than about 1 MB of memory.
- **Uploads share a limited amount of memory**, enough for two of the largest files or many small ones. Others wait up to
  20 seconds for room, and are then asked to try again. Files are saved one at a time, and those waiting don't hold a
  database connection, so uploads can't stop people from drawing. `Uploads` does this.
- **Browsers keep files for a year.** A file never changes, so there is no need to ask again.
- **Copying to another board doesn't copy the file.** `board_media` says which boards can show it.
- **The website is asked by the browser, never by the server.** A server that fetches any address it is given can be
  tricked into reading private ones.

## Space

Each person can upload 100 MB (`MEDIA_PER_PERSON`), and everyone together 500 MB (`MEDIA_TOTAL`).

Taking a picture off a board doesn't free its space, because undo and earlier versions can bring it back. A file is
deleted within an hour of the last board that has it being deleted.

## In exports

- PNG and PDF show the first frame of a GIF. SVG files have the whole GIF inside them.
- Videos, including from YouTube, are a grey box with a play button.
- WebP pictures are a grey box in PNG and PDF, because Java can't read them. They do work in SVG.
- Photos that rely on a rotation setting, as some phones save them, can come out sideways in PNG and PDF.
