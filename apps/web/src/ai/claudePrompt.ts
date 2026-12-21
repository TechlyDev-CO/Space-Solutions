/** The reusable setup prompt contains the shop name and MCP address, never a project or a secret. */
export function claudeConnectPrompt(input: { origin: string; shopId: string; shopName: string }): string {
  const url = `${input.origin}/mcp`;
  const shop = input.shopName.trim();
  return `Help me connect Claude to my whole shop${shop ? ` (${shop})` : ""} in Cabinet Studio. Use my existing permissions to read jobs, pieces and materials across the shop.

Server
- URL: ${url}
- Shop ID: ${input.shopId}
- Transport: Streamable HTTP

Step 1. If Cabinet Studio is already connected, verify it in step 3 before doing anything else. Otherwise, ask which Claude app I'm using if you're unsure. Show me only the setup that fits my app.

Step 2. Connect to Cabinet Studio.
- On claude.ai or Claude Desktop, open Connectors, choose Add, then Custom, then Web. Name it Cabinet Studio and enter ${url}. Choose Sign in now and, if asked about the OAuth client, Register automatically. Sign in to Cabinet Studio, select my shop and review the permissions. On mobile, use claude.ai for setup if needed. Skip API key creation for this sign-in flow.
- For Claude Code or a manual Claude Desktop configuration, ask me for my Cabinet Studio API key by guiding me to enter it locally in place of <KEY>. Never ask me to paste a secret into chat. If I need a key:
  1. Open Cabinet Studio (${input.origin}) and sign in.
  2. Open Ask AI, then Connect your AI, then Connect to Claude.
  3. Under "Create an API key if asked", choose whether Claude may suggest changes, then choose Create key.
  4. Copy the key starting with csk_ while it's visible. Cabinet Studio shows it only once. Use it only for this server.

For Claude Code, show me this command to run locally:
  claude mcp add --transport http cabinet-studio ${url} --header "Authorization: Bearer <KEY>"
Then check with claude mcp list.

For manual Claude Desktop setup with Node.js, show me how to open Settings, then Developer, then Edit Config. Add this inside "mcpServers" in claude_desktop_config.json and restart Claude Desktop:
  "cabinet-studio": {
    "command": "npx",
    "args": ["-y", "mcp-remote", "${url}", "--header", "Authorization:\${CABINET_STUDIO_AUTH}"],
    "env": { "CABINET_STUDIO_AUTH": "Bearer <KEY>" }
  }

Step 3. Call shop__identity on this connection. Verify that server matches ${url} and shopId matches "${input.shopId}". If either differs or cannot be verified, stop. Do not read jobs, suggest changes or claim success. Help me reconnect to the correct shop and verify again. Only after both match, call jobs__list on the same connection and tell me how many jobs you found.

If I allow suggestions, each change waits for my approval in Cabinet Studio under Ask AI. Tell me when a suggestion is ready for review.`;
}
