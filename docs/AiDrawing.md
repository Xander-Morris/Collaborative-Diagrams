# Drawing with an AI

Give your AI app a link to an article, ask it to map out what it means, and watch the diagram appear on your board, one
shape at a time. Everyone on the board sees it happen, and can keep editing meanwhile.

## Connecting one

Choose **Connect an AI** on your boards page, or **Draw with your AI** on a board. The page walks through it:

1. Pick your AI app: Claude Code, the Claude app, Cursor, VS Code, Codex, Gemini CLI, or another one.
2. Make a key.
3. Add it to the app. The page has the exact command or settings with your key filled in, and a button that does it for
   you in Cursor and VS Code. It says **Your AI is connected** by itself, as soon as the AI gets in.
4. Ask for something. The page has examples to copy. When opened from a board, they name that board.

Any other app needs to support MCP servers over HTTP, with a header of your own. The Claude app connects from the
internet, so it can't reach a server on your own computer.

In Claude Code, `/mcp__diagrams__map_link <address>` asks for the same thing with more detailed instructions.

The AI appears as "Ada's AI", with its own pointer. Click its picture at the top to follow it around the board, until you
move the view yourself.

The key is shown once, and there is one for each person. Making another replaces it. It also stops working when you
remove it, link another login, or delete your account.

## How it works

```
AI app ── /mcp + key ──> tools ──> layout ──> room ──> everyone's screen
```

The server speaks [MCP](https://modelcontextprotocol.io), the standard way for AI apps to use other programs. It never
calls an AI or opens the link. The AI app does both, so this costs nothing to run.

| Tool            | What it does                                                          |
| --------------- | --------------------------------------------------------------------- |
| `list_boards`   | Lists the person's boards                                             |
| `create_board`  | Makes a board and returns its link                                    |
| `read_board`    | Returns the shapes, their positions, and what they connect to         |
| `draw_diagram`  | Draws up to 60 shapes, in groups if wanted, with connections          |
| `change_shapes` | Changes text, kinds, colors, positions, or sizes                      |
| `delete_shapes` | Deletes shapes or connections                                         |

**It takes part like a person does.** `sync/AgentSessions` puts the AI in the board's room next to everyone's browsers.
Its edits are checked, put in order, and limited in the same way, so there is only one set of rules. If someone deletes a
shape while the AI is connecting to it, the AI is told, and can read the board and carry on.

**The AI says what goes on the diagram, not where.** AIs are poor at coordinates. `agent/Arranger` measures each label
with the font the canvas uses, then has the [Eclipse Layout Kernel](https://eclipse.dev/elk/) place everything in layers.
A new diagram goes beside or below what is already on the board.

**It can add to a group that is already there**, such as when you ask it to go deeper into one part. The group grows into
free space if there is some. If not, `agent/Placement` moves whatever is in the way over by as much as the group grows, so
nothing ends up overlapping. The AI is told how many shapes moved.

**A mistake draws nothing.** The whole diagram is checked first, and the AI is told what to fix. After that, each shape is
its own edit, 120 ms apart, which is what makes it possible to watch.

**It stays for a minute** after its last edit, because it has no open connection that would show when it left.

## Keeping it safe

A web page can contain text meant to mislead an AI that reads it. The tools are told not to treat such text as
instructions, but no AI follows that perfectly. What limits the damage is what the tools can't do: delete a board,
share it, invite people, or see anything the person can't. Shapes that it changes or deletes can be brought back from the
board's [history](History.md).

The server remembers when a key was last used, to the nearest minute, which is how the page knows that connecting worked.

The key works only for `/mcp`, not for the rest of the API. The database has only a hash of it, so a leaked database gives
nobody access.

## Limits

- If two groups already partly overlap, adding to one can leave the new shapes under the other.
- Moving a group doesn't move the shapes inside it. Select them together to move them.
- Two arrows between the same two shapes cover each other, because connectors are straight lines.
- If access is lost partway, or the server restarts, what was drawn so far stays.
- Undo doesn't cover what your AI drew, because undo is only for edits from the same tab. Use the board's history.

## Settings

`AGENT_PACE` is the time between shapes, and `AGENT_STAY` is how long the AI stays after its last edit.

## Adding an app

Add it to `frontend/src/lib/aiApps.ts`. These describe the settings of the ones that are there:
[Claude Code](https://code.claude.com/docs/en/mcp),
[Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
[Cursor](https://cursor.com/docs/mcp/install-links),
[VS Code](https://code.visualstudio.com/api/extension-guides/ai/mcp),
[Codex](https://learn.chatgpt.com/docs/extend/mcp), and
[Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md).
