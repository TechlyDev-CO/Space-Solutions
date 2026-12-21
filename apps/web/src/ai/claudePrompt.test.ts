import { describe, expect, it } from "vitest";
import { claudeConnectPrompt } from "./claudePrompt";

describe("the Connect to Claude prompt", () => {
  const prompt = claudeConnectPrompt({ origin: "https://studio.test", shopId: "42", shopName: "Oak & Co" });

  it("points Claude at this app's MCP server for this shop", () => {
    expect(prompt).toContain("Oak & Co");
    expect(prompt).toContain("- URL: https://studio.test/mcp");
    expect(prompt).toContain("my whole shop (Oak & Co)");
    expect(prompt).toContain("shop__identity");
    expect(prompt).toContain('server matches https://studio.test/mcp and shopId matches "42"');
    expect(prompt).toContain("If either differs or cannot be verified, stop");
    expect(prompt.indexOf("shop__identity")).toBeLessThan(prompt.indexOf("jobs__list"));
  });

  it("asks for the key and says how to make one, without holding a key", () => {
    expect(prompt).toContain("ask me for my Cabinet Studio API key");
    expect(prompt).toContain("Never ask me to paste a secret into chat");
    expect(prompt).toContain("Create an API key if asked");
    expect(prompt).toContain("Open Ask AI, then Connect your AI, then Connect to Claude");
    expect(prompt).not.toMatch(/csk_[A-Za-z0-9]/);
  });

  it("covers Claude Code, Claude Desktop and claude.ai", () => {
    expect(prompt).toContain('claude mcp add --transport http cabinet-studio https://studio.test/mcp --header "Authorization: Bearer <KEY>"');
    expect(prompt).toContain('"Authorization:${CABINET_STUDIO_AUTH}"');
    expect(prompt).toContain("Register automatically");
    expect(prompt).toContain("Skip API key creation for this sign-in flow");
    expect(prompt.indexOf("Sign in now")).toBeLessThan(prompt.indexOf("ask me for my Cabinet Studio API key"));
  });

  it("is about the shop, not one job", () => {
    expect(prompt).not.toMatch(/job named/i);
    expect(claudeConnectPrompt({ origin: "https://studio.test", shopId: "42", shopName: " " })).toContain("my whole shop in Cabinet Studio.");
  });
});
