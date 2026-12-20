import { describe, expect, it } from "vitest";
import { hashToken, last4, open, randomToken, seal } from "./crypto";

const validSecret = Buffer.alloc(32, 0xaa).toString("base64");

describe("crypto", () => {
  it("round-trips a plaintext", () => {
    const s = seal("sk-ant-my-key", validSecret);
    expect(open(s, validSecret)).toBe("sk-ant-my-key");
  });

  it("two seals of the same text differ", () => {
    const a = seal("hello", validSecret);
    const b = seal("hello", validSecret);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(a.keyIv).not.toBe(b.keyIv);
    expect(open(a, validSecret)).toBe("hello");
    expect(open(b, validSecret)).toBe("hello");
  });

  it("throws on wrong secret", () => {
    const s = seal("my-key", validSecret);
    const wrong = Buffer.alloc(32, 0xbb).toString("base64");
    expect(() => open(s, wrong)).toThrow("The stored key could not be read.");
  });

  it("throws on tampered data", () => {
    const s = seal("my-key", validSecret);
    const buf = Buffer.from(s.data, "base64");
    buf[0] ^= 0xff;
    expect(() => open({ ...s, data: buf.toString("base64") }, validSecret)).toThrow("The stored key could not be read.");
  });

  it("throws on short secret", () => {
    const short = Buffer.alloc(16, 0xaa).toString("base64");
    expect(() => seal("x", short)).toThrow("AI_SECRET is missing or too short.");
  });

  it("hashToken is stable and base64url", () => {
    const a = hashToken("my-token");
    const b = hashToken("my-token");
    expect(a).toBe(b);
    expect(a).not.toContain("+");
    expect(a).not.toContain("/");
    expect(a).not.toContain("=");
  });

  it("randomToken default length and uniqueness", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toHaveLength(43);
    expect(a).not.toBe(b);
    expect(a).not.toContain("=");
    expect(b).not.toContain("=");
  });

  it("randomToken with custom bytes", () => {
    const t = randomToken(16);
    expect(t).toHaveLength(22);
  });

  it("last4 returns last 4 chars", () => {
    expect(last4("sk-ant-my-key-abc")).toBe("-abc");
    expect(last4("   abcdefgh  ")).toBe("efgh");
  });

  it("last4 returns empty for short keys", () => {
    expect(last4("short")).toBe("");
    expect(last4("")).toBe("");
    expect(last4("   ")).toBe("");
  });
});
