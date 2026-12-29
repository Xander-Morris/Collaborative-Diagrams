export type AiApp = {
  id: string
  name: string
  /** Opens the app and offers to add everything. */
  link?: string
  /** What to do with `code`. */
  how: string
  code: string
  /** Where the app says whether it worked. */
  check: string
}

/** In place of the key, until there is one to show. */
export const NO_KEY = 'YOUR_KEY'

const json = (value: unknown) => JSON.stringify(value, null, 2)

/** How to connect each app. Their own documentation is linked from docs/AiDrawing.md. */
export function aiApps(address: string, key: string): AiApp[] {
  const authorization = `Bearer ${key}`
  const headers = { Authorization: authorization }
  const server = { url: address, headers }
  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      how: 'Run this in a terminal, then start Claude Code again.',
      code: `claude mcp add --transport http --scope user diagrams ${address} --header "Authorization: ${authorization}"`,
      check: 'Type /mcp in Claude Code. It should list diagrams as connected.'
    },
    {
      id: 'claude',
      name: 'Claude app',
      how: 'In Settings, open Connectors and add a custom connector with this address. Sign in with an API key, paste your key, and choose to send it as “Authorization: Bearer”.',
      code: address,
      check: 'In a chat, open the + menu, then Connectors. Diagrams should be there and switched on.'
    },
    {
      id: 'cursor',
      name: 'Cursor',
      link: `cursor://anysphere.cursor-deeplink/mcp/install?name=diagrams&config=${encodeURIComponent(btoa(JSON.stringify(server)))}`,
      how: 'To add it by hand, put this in the file .cursor/mcp.json in your home folder.',
      code: json({ mcpServers: { diagrams: server } }),
      check: 'Open Cursor’s settings, then Tools & MCP. Diagrams should have a green dot.'
    },
    {
      id: 'vscode',
      name: 'VS Code',
      link: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'diagrams', type: 'http', ...server }))}`,
      how: 'To add it by hand, run “MCP: Open User Configuration” from the command palette, and put this in the file.',
      code: json({ servers: { diagrams: { type: 'http', ...server } } }),
      check: 'Run “MCP: List Servers” from the command palette. Diagrams should be running.'
    },
    {
      id: 'codex',
      name: 'Codex',
      how: 'Add this to the end of the file .codex/config.toml in your home folder, then start Codex again.',
      code: `[mcp_servers.diagrams]\nurl = "${address}"\nhttp_headers = { "Authorization" = "${authorization}" }`,
      check: 'Type /mcp in Codex. It should list diagrams.'
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      how: 'Run this in a terminal, then start Gemini CLI again.',
      code: `gemini mcp add --transport http --header "Authorization: ${authorization}" -s user diagrams ${address}`,
      check: 'Type /mcp in Gemini CLI. It should list diagrams.'
    },
    {
      id: 'other',
      name: 'Another app',
      how: 'It has to support MCP servers over HTTP with a header of your own. Give it this address and header.',
      code: `Address: ${address}\nHeader: Authorization: ${authorization}`,
      check: 'Look for diagrams in the app’s list of MCP servers or tools.'
    }
  ]
}

/** Things to ask for, about one board when there is a link to it. */
export const requests = (board?: string) => {
  const place = board ? `on this board: ${board}` : 'on a new board'
  return [
    { about: 'From an article', text: `Map out https://en.wikipedia.org/wiki/Coffee_production ${place}` },
    { about: 'From your code', text: `Read this project and draw how its parts fit together ${place}` },
    { about: 'From an idea', text: `Draw the steps for planning a surprise birthday party ${place}` }
  ]
}
