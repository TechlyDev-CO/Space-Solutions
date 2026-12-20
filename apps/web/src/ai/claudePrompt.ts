/**
 * The prompt a person pastes into Claude so Claude connects itself to Cabinet Studio's MCP server. It never holds the
 * key: Claude asks for it, and the prompt says how to make one.
 */
export function claudeConnectPrompt(input: { origin: string; shopName: string }): string {
  const url = `${input.origin}/mcp`;
  const shop = input.shopName.trim();
  return `I use Cabinet Studio for my cabinet shop${shop ? `, ${shop}` : ""}. Please connect yourself to it through its MCP server, so you can read my jobs, pieces and materials, and suggest changes that I approve in Cabinet Studio.

Server
- URL: ${url}
- Transport: Streamable HTTP
- Authentication: the header "Authorization: Bearer <my Cabinet Studio API key>". Keys start with csk_.

Step 1. Ask me for my Cabinet Studio API key. If I don't have one, tell me how to make it:
  1. Open Cabinet Studio (${input.origin}) and sign in.
  2. Open Ask AI, then Connect your AI, then Connect to Claude.
  3. Under "Create an API key", choose whether you may suggest changes, then choose Create key.
  4. Copy the key. Cabinet Studio shows it only once.
Treat the key like a password: use it only in the setup below. Don't repeat it back to me or save it anywhere else.

Step 2. Add the server. Use the option that fits the app I'm using you in:
- Claude Code, or anywhere you can run commands: run
  claude mcp add --transport http cabinet-studio ${url} --header "Authorization: Bearer <KEY>"
  then check it with: claude mcp list
- Claude Desktop: tell me to open Settings, then Developer, then Edit Config, and to add this inside "mcpServers" in claude_desktop_config.json. It needs Node.js. Then I quit and reopen Claude Desktop.
  "cabinet-studio": {
    "command": "npx",
    "args": ["-y", "mcp-remote", "${url}", "--header", "Authorization:\${CABINET_STUDIO_AUTH}"],
    "env": { "CABINET_STUDIO_AUTH": "Bearer <KEY>" }
  }
- claude.ai on the web, or the Claude mobile app: no key is needed. Tell me to open Settings, then Connectors, then Add custom connector, name it Cabinet Studio, paste ${url}, choose Connect, sign in to Cabinet Studio and allow it.

Step 3. Check the connection: list my jobs with the Cabinet Studio tool jobs__list and tell me how many you found.

After that
- Reading is safe: use the list and get tools.
- A change (adding pieces, renaming a job, a price) doesn't happen right away. It waits in Cabinet Studio, under Ask AI, until I approve it. Tell me when something is waiting for me.`;
}
