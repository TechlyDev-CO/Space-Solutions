import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from "react";
import { cn } from "cn";
import { btnPrimary, btnQuiet, chip, focusRing } from "../ui/cls";
import { useAi } from "./context";
import { chatModels, pickModel } from "./model";
import { listOllamaModels, normalizeOllamaUrl, OLLAMA_ORIGINS } from "./ollama";
import {
  identityOf,
  keyHint,
  providerSnapshot,
  removeProvider,
  setRoute,
  subscribeProviders,
  TASKS,
  updateProvider,
  upsertProvider,
  type SavedProvider,
  type TaskId,
  type TestRecord,
} from "./providers";
import { PROVIDERS, type Connection, type ConnectionProvider, type ProviderId } from "./types";
import { reasonMessage, testConnection, validateKey } from "./validate";

const inputCls = "min-h-11 w-full rounded-xl border border-edge bg-panel px-3 " + focusRing;

type Choice = ProviderId | "ollama";

const CHOICES: ReadonlyArray<{ id: Choice; name: string; note: string }> = [
  { id: "anthropic", name: "Claude", note: "Anthropic API key" },
  { id: "openai", name: "OpenAI", note: "OpenAI API key" },
  { id: "google", name: "Gemini", note: "Google AI Studio key" },
  { id: "openrouter", name: "OpenRouter", note: "One key for many models" },
  { id: "ollama", name: "Ollama", note: "Runs on this computer" },
];

function providerName(provider: ConnectionProvider): string {
  return provider === "ollama" ? "Ollama" : PROVIDERS[provider].name;
}

function stamp(result: Awaited<ReturnType<typeof testConnection>>, note?: string): TestRecord {
  const at = new Date().toISOString();
  return result.ok
    ? { at, ok: true, ms: result.ms, ...(note ? { message: note } : {}) }
    : { at, ok: false, ...(result.ms !== undefined ? { ms: result.ms } : {}), message: result.message };
}

/**
 * Manage the AI providers this browser can use, and which one handles each task.
 * Keys stay in this browser and go only to their own provider. Render inside AiContext.Provider.
 */
export function AiProviders(): JSX.Element {
  const { scope, connection: active, setConnection, openConnect, openOpenRouter } = useAi();
  const state = useSyncExternalStore(
    subscribeProviders,
    () => providerSnapshot(scope),
    () => providerSnapshot(scope),
  );
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState("");
  const [announce, setAnnounce] = useState("");

  const activeId = active ? identityOf(active) : "";
  const effective = (p: SavedProvider): Connection =>
    identityOf(p.connection) === activeId && active ? active : p.connection;
  const isDefault = (p: SavedProvider) => identityOf(p.connection) === activeId;
  const label = (p: SavedProvider) => `${effective(p).label} · ${effective(p).model}`;

  async function test(p: SavedProvider): Promise<void> {
    setBusy((b) => new Set(b).add(p.id));
    const connection = effective(p);
    const result = await testConnection(connection);
    const models = result.ok ? chatModels(connection.provider, result.models) : undefined;
    const local = connection.provider === "ollama";
    const missing = models && (local || models.length > 0) && !models.includes(connection.model);
    const record = stamp(
      result,
      local && models?.length === 0
        ? "No local chat models installed. Install a model and test again."
        : missing
          ? `${connection.model} is not in the provider's list. Pick another model.`
          : undefined,
    );
    if (local && missing) record.ok = false;
    updateProvider(scope, p.id, { test: record, ...(models && (local || models.length) ? { models } : {}) });
    setBusy((b) => {
      const next = new Set(b);
      next.delete(p.id);
      return next;
    });
    setAnnounce(`${connection.label}: ${record.ok ? "connected" : "check failed"}`);
  }

  async function testAll(): Promise<void> {
    await Promise.all(state.providers.filter((p) => !p.connection.via).map(test));
  }

  function makeDefault(p: SavedProvider): void {
    setConnection(effective(p));
  }

  function remove(p: SavedProvider): void {
    if (confirming !== p.id) return setConfirming(p.id);
    setConfirming("");
    if (isDefault(p)) setConnection(null);
    removeProvider(scope, p.id);
  }

  function changeModel(p: SavedProvider, model: string): void {
    const next = model.trim();
    if (!next) return;
    updateProvider(scope, p.id, { model: next });
    if (isDefault(p)) setConnection({ ...effective(p), model: next });
  }

  const testable = state.providers.filter((p) => !p.connection.via);

  return (
    <div className="provider-page">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AI providers</h1>
          <p className="text-sm text-mute">Keys stay in this browser and go only to the selected provider.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {testable.length > 0 && (
            <button type="button" className={btnQuiet} disabled={busy.size > 0} onClick={() => void testAll()}>
              Test all connections
            </button>
          )}
          <button type="button" className={btnPrimary} onClick={openOpenRouter}>
            Connect with OpenRouter
          </button>
        </div>
        <p role="status" className="sr-only">
          {announce}
        </p>
      </header>

      <AddProvider
        key={scope}
        existing={state.providers}
        onAdded={(connection, models, test) => {
          const first = !active || identityOf(active) === identityOf(connection);
          upsertProvider(scope, connection, { models, test });
          if (first) setConnection(connection);
          setAnnounce(`${connection.label} connected`);
        }}
      />

      <div className="min-w-0 space-y-5">
        {state.providers.length > 0 && (
          <section aria-label="Saved providers" className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">Your providers</h3>
            <ul className="flex flex-col gap-3">
              {state.providers.map((p) => (
                <ProviderCard
                  key={p.id}
                  saved={p}
                  connection={effective(p)}
                  isDefault={isDefault(p)}
                  busy={busy.has(p.id)}
                  confirming={confirming === p.id}
                  onTest={() => void test(p)}
                  onDefault={() => makeDefault(p)}
                  onRemove={() => remove(p)}
                  onCancel={() => setConfirming("")}
                  onModel={(model) => changeModel(p, model)}
                />
              ))}
            </ul>
          </section>
        )}

        <Routing
          providers={state.providers}
          routes={state.routes}
          label={label}
          failed={(p) => p.test?.ok === false}
          defaultLabel={active ? `${active.label} · ${active.model}` : "Not connected"}
          onRoute={(task, id) => setRoute(scope, task, id)}
        />

        {scope.startsWith("shop:") && (
          <button type="button" className={btnQuiet} onClick={openConnect}>
            Connect to Claude
          </button>
        )}
        <p className="text-sm text-mute">
          Cloud providers bill API usage separately. Personal subscriptions and CLI logins aren’t supported here.
        </p>
      </div>
    </div>
  );
}

function ProviderCard(props: {
  saved: SavedProvider;
  connection: Connection;
  isDefault: boolean;
  busy: boolean;
  confirming: boolean;
  onTest: () => void;
  onDefault: () => void;
  onRemove: () => void;
  onCancel: () => void;
  onModel: (model: string) => void;
}): JSX.Element {
  const { saved, connection, isDefault, busy, confirming } = props;
  const hint = keyHint(connection);
  const test = saved.test;
  const where = connection.via
    ? "Shared key, managed in Team"
    : connection.provider === "ollama"
      ? `On this computer · ${connection.baseUrl}`
      : `${hint ? `Key ending ${hint} · ` : ""}${connection.remember ? "Kept on this device" : "Forgotten when this tab closes"}`;
  const local = connection.provider === "ollama";
  const models = local || saved.models.includes(connection.model) ? saved.models : [connection.model, ...saved.models];
  return (
    <li className="studio-panel flex flex-col gap-3" aria-label={connection.label}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[17px] font-semibold">{connection.label}</h4>
        <span className="text-sm text-mute">{providerName(connection.provider)}</span>
        {isDefault && <span className={cn(chip, "bg-saw text-on-saw")}>Default</span>}
        <span
          className={cn(chip, "ml-auto border border-edge", test ? (test.ok ? "text-good" : "text-warn") : "text-mute")}
        >
          {test
            ? test.ok
              ? `Connected${test.ms !== undefined ? ` · ${test.ms} ms` : ""}`
              : "Check failed"
            : "Not checked"}
        </span>
      </div>
      <p className="text-sm text-mute">{where}</p>
      {test?.message && (
        <p role={test.ok ? "status" : "alert"} className={cn("text-[15px]", test.ok ? "text-mute" : "text-warn")}>
          {test.message}
        </p>
      )}
      <ModelField
        id={saved.id}
        model={local && !models.includes(connection.model) ? "" : connection.model}
        models={models}
        disabled={busy || !!connection.via || (local && !models.length)}
        free={connection.provider !== "ollama" && saved.models.length === 0}
        onChange={props.onModel}
      />
      <div className="flex flex-wrap gap-2">
        {!connection.via && (
          <button type="button" className={btnQuiet} disabled={busy} onClick={props.onTest}>
            {busy ? "Testing…" : "Test connection"}
          </button>
        )}
        {!isDefault && (
          <button type="button" className={btnQuiet} onClick={props.onDefault}>
            Make default
          </button>
        )}
        <button type="button" className={btnQuiet} onClick={props.onRemove}>
          {confirming ? "Confirm remove" : connection.via ? "Disconnect this browser" : "Remove"}
        </button>
        {confirming && (
          <button type="button" className={btnQuiet} onClick={props.onCancel}>
            Cancel
          </button>
        )}
      </div>
    </li>
  );
}

function ModelField(props: {
  id: string;
  model: string;
  models: string[];
  free: boolean;
  disabled: boolean;
  onChange: (model: string) => void;
}): JSX.Element {
  const [text, setText] = useState(props.model);
  useEffect(() => setText(props.model), [props.model]);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[15px] font-medium">Model</span>
      {props.free ? (
        <input
          className={inputCls}
          value={text}
          disabled={props.disabled}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text.trim() !== props.model && props.onChange(text)}
          onKeyDown={(e) => e.key === "Enter" && props.onChange(text)}
        />
      ) : (
        <select
          className={inputCls}
          value={props.model}
          disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.value)}
        >
          {!props.model && (
            <option value="" disabled>
              {props.models.length ? "Choose a model" : "No local models"}
            </option>
          )}
          {props.models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}

function Routing(props: {
  providers: SavedProvider[];
  routes: Partial<Record<TaskId, string>>;
  defaultLabel: string;
  label: (p: SavedProvider) => string;
  failed: (p: SavedProvider) => boolean;
  onRoute: (task: TaskId, id: string | null) => void;
}): JSX.Element {
  return (
    <section aria-label="Task routing" className="flex flex-col gap-3">
      <h3 className="text-lg font-semibold">Task routing</h3>
      <p className="text-sm text-mute">Choose a provider for each task. No automatic switching on failure.</p>
      <ul className="flex flex-col gap-3">
        {TASKS.map((task) => {
          const routed = props.providers.find((p) => p.id === props.routes[task.id]);
          const unavailable = !!props.routes[task.id] && !routed;
          return (
            <li key={task.id} className="rounded-xl border border-line bg-panel p-4">
              <label className="flex flex-col gap-1">
                <span className="text-[15px] font-medium">{task.title}</span>
                <span className="text-sm text-mute">{task.note}</span>
                <select
                  className={inputCls}
                  value={props.routes[task.id] ?? ""}
                  onChange={(e) => props.onRoute(task.id, e.target.value || null)}
                >
                  {unavailable && <option value={props.routes[task.id]} disabled>Provider removed · Choose a provider</option>}
                  <option value="">Default ({props.defaultLabel})</option>
                  {props.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {props.label(p)}
                    </option>
                  ))}
                </select>
              </label>
              {unavailable && <p role="alert">This task is paused. Choose a provider or select Default to resume.</p>}
              {routed && props.failed(routed) && (
                <p role="alert" className="text-sm text-warn">
                  The last check of this provider failed. Test it before relying on it.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AddProvider(props: {
  existing: SavedProvider[];
  onAdded: (connection: Connection, models: string[], test: TestRecord) => void;
}): JSX.Element {
  const [choice, setChoice] = useState<Choice>("anthropic");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [address, setAddress] = useState<string>(OLLAMA_ORIGINS[0]);
  const [remember, setRemember] = useState(false);
  const [checking, setChecking] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function add(): Promise<void> {
    setChecking(true);
    setError("");
    setDone("");
    try {
      const taken = new Set(props.existing.map((p) => p.connection.label));
      const named = (base: string, hint: string) => {
        const wanted = name.trim() || base;
        return taken.has(wanted) && hint ? `${wanted} · ${hint}` : wanted;
      };
      if (choice === "ollama") {
        const base = normalizeOllamaUrl(address);
        if (!base) return setError("Ollama must run on this computer (localhost:11434).");
        const found = await listOllamaModels(base);
        if (!mounted.current) return;
        if (!found.ok) {
          return setError(
            found.reason === "offline"
              ? "Couldn't reach Ollama on this computer. Start it, and allow this site with OLLAMA_ORIGINS."
              : "Ollama didn't accept the check. Allow this site with OLLAMA_ORIGINS, then try again.",
          );
        }
        const models = chatModels("ollama", found.models);
        if (models.length === 0)
          return setError("No local chat models found. Run “ollama pull” for one, then try again.");
        const connection: Connection = {
          provider: "ollama",
          key: "",
          baseUrl: base,
          model: models[0],
          label: named("Ollama (this computer)", new URL(base).hostname),
          remember: true,
        };
        props.onAdded(connection, models, { at: new Date().toISOString(), ok: true });
        setDone(`${connection.label} is ready.`);
        return;
      }
      const trimmed = key.trim();
      const started = Date.now();
      const result = await validateKey(choice, trimmed);
      if (!mounted.current) return;
      if (!result.ok) return setError(reasonMessage(choice, result.reason));
      const models = chatModels(choice, result.models);
      const preferred = pickModel(choice, models);
      const connection: Connection = {
        provider: choice,
        key: trimmed,
        model: models.length && !models.includes(preferred) ? models[0] : preferred,
        label: named(PROVIDERS[choice].name, trimmed.slice(-4)),
        remember,
      };
      props.onAdded(connection, models, { at: new Date().toISOString(), ok: true, ms: Date.now() - started });
      setKey("");
      setName("");
      setDone(`${connection.label} is ready.`);
    } finally {
      setChecking(false);
    }
  }

  const local = choice === "ollama";
  return (
    <section aria-label="Add a provider" className="studio-panel studio-form flex flex-col gap-3">
      <h3 className="text-lg font-semibold">Add a provider</h3>
      <fieldset disabled={checking} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <legend className="sr-only">Provider</legend>
        {CHOICES.map((c) => (
          <label
            key={c.id}
            className={cn(
              "flex min-h-20 cursor-pointer flex-col justify-center rounded-xl border p-3",
              choice === c.id ? "border-saw-ink bg-ply" : "border-edge bg-panel",
            )}
          >
            <span className="flex items-center gap-2 text-[15px] font-medium">
              <input
                type="radio"
                name="provider-choice"
                disabled={checking}
                checked={choice === c.id}
                onChange={() => {
                  setChoice(c.id);
                  setKey("");
                  setName("");
                  setError("");
                  setDone("");
                }}
              />
              {c.name}
            </span>
            <span className="text-sm text-mute">
              {props.existing.some((p) => p.connection.provider === c.id) ? "Saved" : c.note}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-[15px] font-medium">Name (optional)</span>
        <input
          className={inputCls}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={local ? "Ollama (this computer)" : PROVIDERS[choice as ProviderId].name}
        />
      </label>
      {local ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-medium">Where Ollama runs</span>
            <select className={inputCls} value={address} onChange={(e) => setAddress(e.target.value)}>
              {OLLAMA_ORIGINS.map((origin) => (
                <option key={origin} value={origin}>
                  {origin}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-mute">
            Choose an installed local model. Cloud-backed Ollama models are excluded. Start Ollama with OLLAMA_ORIGINS
            set to this site ({typeof location === "undefined" ? "" : location.origin}). Local models can be weaker at
            changing the shop, and some can't read photos or PDFs.
          </p>
        </>
      ) : (
        <>
          <a
            href={PROVIDERS[choice as ProviderId].keysUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[15px] text-saw-ink underline"
          >
            Get a key
          </a>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-medium">API key</span>
            <input
              type="password"
              className={inputCls}
              autoComplete="off"
              disabled={checking}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4"
              disabled={checking}
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span className="text-[15px]">Remember on this device</span>
          </label>
          <p className="text-sm text-mute">
            Remembered keys are stored unencrypted in this browser. Otherwise, closing the tab clears the key.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-[15px] text-warn">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="text-[15px] text-good">
          {done}
        </p>
      )}
      <div>
        <button
          type="button"
          className={btnPrimary}
          disabled={checking || (!local && !key.trim())}
          onClick={() => void add()}
        >
          {checking ? "Checking…" : local ? "Check Ollama and save" : "Check and save"}
        </button>
      </div>
    </section>
  );
}
