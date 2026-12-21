import { describe, it, expect } from "vitest";
import { buildCsp, cspPlugin } from "./csp";

describe("buildCsp", () => {
  it("includes all required directives", () => {
    const csp = buildCsp("");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("https://api.anthropic.com");
    expect(csp).toContain("https://api.openai.com");
    expect(csp).toContain("https://generativelanguage.googleapis.com");
    expect(csp).toContain("https://openrouter.ai");
    expect(csp).toContain("http://localhost:11434");
    expect(csp).toContain("http://127.0.0.1:11434");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'self'");
  });

  it("adds backend origin without path", () => {
    const csp = buildCsp("https://abc.example.com/rest/v1");
    expect(csp).toContain("https://abc.example.com");
    expect(csp).not.toContain("/rest/v1");
  });

  it("adds nothing for empty backend URL and no double spaces", () => {
    const csp = buildCsp("");
    expect(csp).not.toMatch(/\s{2,}/);
    expect(csp.match(/connect-src/g)?.length).toBe(1);
  });

  it("adds nothing for garbage URL", () => {
    const csp = buildCsp("not a url");
    expect(csp).not.toMatch(/\s{2,}/);
    expect(csp.match(/connect-src/g)?.length).toBe(1);
  });
});

describe("cspPlugin", () => {
  it("apply is build", () => {
    const plugin = cspPlugin();
    expect(plugin.apply).toBe("build");
  });

  it("transformIndexHtml contains CSP meta with openrouter", () => {
    const plugin = cspPlugin();
    const html = plugin.transformIndexHtml("<head></head><body>");
    expect(html).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(html).toContain("https://openrouter.ai");
  });
});
