import { describe, expect, it } from "vitest";
import { claudeConnectPrompt } from "./claudePrompt";

describe("the Connect to Claude prompt", () => {
  const prompt = claudeConnectPrompt({ origin: "https://studio.test", shopName: "Oak & Co" });

  it("points Claude at this app's MCP server for this shop", () => {
    expect(prompt).toContain("Oak & Co");
    expect(prompt).toContain("- URL: https://studio.test/mcp");
    expect(prompt).toContain('"Authorization: Bearer <my Cabinet Studio API key>"');
  });

  it("asks for the key and says how to make one, without holding a key", () => {
    expect(prompt).toContain("Ask me for my Cabinet Studio API key");
    expect(prompt).toContain("Open Ask AI, then Connect your AI, then Connect to Claude");
    expect(prompt).not.toMatch(/csk_[A-Za-z0-9]/);
  });

  it("covers Claude Code, Claude Desktop and claude.ai", () => {
    expect(prompt).toContain('claude mcp add --transport http cabinet-studio https://studio.test/mcp --header "Authorization: Bearer <KEY>"');
    expect(prompt).toContain('"Authorization:${CABINET_STUDIO_AUTH}"');
    expect(prompt).toContain("Add custom connector");
  });

  it("is about the shop, not one job", () => {
    expect(prompt).not.toMatch(/job named/i);
    expect(claudeConnectPrompt({ origin: "https://studio.test", shopName: " " })).toContain("for my cabinet shop. Please");
  });
});
