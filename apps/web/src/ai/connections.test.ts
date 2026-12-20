import { describe, it, expect } from "vitest";
import { loadConnection, saveConnection, clearConnection, migrateLegacyKey, connectionKey } from "./connections";
import type { Connection, ConnectionStores } from "./types";

class FakeStorage implements Storage {
  private _data = new Map<string, string>();
  get length() {
    return this._data.size;
  }
  clear() {
    this._data.clear();
  }
  getItem(key: string) {
    return this._data.get(key) ?? null;
  }
  key(index: number) {
    return [...this._data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this._data.delete(key);
  }
  setItem(key: string, value: string) {
    this._data.set(key, value);
  }
  entries() {
    return [...this._data.entries()];
  }
}

function stores(): ConnectionStores {
  return { session: new FakeStorage(), local: new FakeStorage() };
}

const testConn: Connection = {
  provider: "anthropic",
  key: "sk-ant-test",
  model: "claude-opus-5-5",
  label: "Test key",
  remember: false,
};

describe("connectionKey", () => {
  it("scopes the storage key", () => {
    expect(connectionKey("alice:shop1")).toBe("cabinet-studio-ai:alice:shop1");
    expect(connectionKey("local")).toBe("cabinet-studio-ai:local");
  });
});

describe("saveConnection / loadConnection", () => {
  it("saves to session by default", () => {
    const s = stores();
    saveConnection("scope1", { ...testConn, remember: false }, s);

    expect(s.local.getItem("cabinet-studio-ai:scope1")).toBeNull();
    expect(s.session.getItem("cabinet-studio-ai:scope1")).not.toBeNull();

    const loaded = loadConnection("scope1", s);
    expect(loaded).not.toBeNull();
    expect(loaded!.provider).toBe("anthropic");
    expect(loaded!.key).toBe("sk-ant-test");
  });

  it("remember writes local only and removes session copy", () => {
    const s = stores();
    const conn = { ...testConn, remember: true };

    saveConnection("r1", conn, s);

    expect(s.session.getItem("cabinet-studio-ai:r1")).toBeNull();
    expect(s.local.getItem("cabinet-studio-ai:r1")).not.toBeNull();

    const loaded = loadConnection("r1", s);
    expect(loaded).not.toBeNull();
    expect(loaded!.remember).toBe(true);
  });

  it("load prefers session over local", () => {
    const s = stores();
    s.session.setItem("cabinet-studio-ai:dual", JSON.stringify({ ...testConn, model: "from-session" }));
    s.local.setItem("cabinet-studio-ai:dual", JSON.stringify({ ...testConn, model: "from-local" }));

    const loaded = loadConnection("dual", s);
    expect(loaded!.model).toBe("from-session");
  });

  it("clear wipes both", () => {
    const s = stores();
    s.session.setItem("cabinet-studio-ai:c1", JSON.stringify({ ...testConn, remember: false }));
    s.local.setItem("cabinet-studio-ai:c1", JSON.stringify({ ...testConn, remember: true }));
    expect(s.session.getItem("cabinet-studio-ai:c1")).not.toBeNull();
    expect(s.local.getItem("cabinet-studio-ai:c1")).not.toBeNull();

    clearConnection("c1", s);

    expect(s.session.getItem("cabinet-studio-ai:c1")).toBeNull();
    expect(s.local.getItem("cabinet-studio-ai:c1")).toBeNull();
    expect(loadConnection("c1", s)).toBeNull();
  });

  it("scopes don't leak", () => {
    const s = stores();
    const aConn = { ...testConn, provider: "anthropic" as const };
    const bConn = { ...testConn, provider: "openai" as const, key: "sk-openai-test" };

    saveConnection("alice", aConn, s);
    saveConnection("bob", bConn, s);

    const alice = loadConnection("alice", s);
    expect(alice!.provider).toBe("anthropic");

    const bob = loadConnection("bob", s);
    expect(bob!.provider).toBe("openai");
  });

  it("corrupt value reads as null", () => {
    const s = stores();
    s.session.setItem("cabinet-studio-ai:bad", "not-json-at-all");

    expect(loadConnection("bad", s)).toBeNull();
  });

  it("missing required fields reads as null", () => {
    const s = stores();
    s.session.setItem("cabinet-studio-ai:partial", JSON.stringify({ provider: "anthropic" }));
    expect(loadConnection("partial", s)).toBeNull();

    s.session.setItem("cabinet-studio-ai:nokey", JSON.stringify({ provider: "anthropic", key: "", model: "x", label: "x", remember: false }));
    expect(loadConnection("nokey", s)).toBeNull();
  });
});

describe("migrateLegacyKey", () => {
  it("legacy key migrates once", () => {
    const s = stores();
    s.local.setItem("cabinet-studio-claude-key", "sk-legacy-abc");

    const result = migrateLegacyKey("local", s);
    expect(result).not.toBeNull();
    expect(result!.provider).toBe("anthropic");
    expect(result!.key).toBe("sk-legacy-abc");
    expect(result!.model).toBe("claude-opus-5-5");
    expect(result!.label).toBe("Claude API key");
    expect(result!.remember).toBe(true);

    expect(s.local.getItem("cabinet-studio-claude-key")).toBeNull();

    const second = migrateLegacyKey("local", s);
    expect(second).toBeNull();
  });

  it("returns null when no legacy key", () => {
    const s = stores();
    expect(migrateLegacyKey("local", s)).toBeNull();
  });

  it("returns null for empty legacy key", () => {
    const s = stores();
    s.local.setItem("cabinet-studio-claude-key", "   ");
    expect(migrateLegacyKey("local", s)).toBeNull();
  });
});