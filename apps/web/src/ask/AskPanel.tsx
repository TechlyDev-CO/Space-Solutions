import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  AttachmentPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  WebSpeechDictationAdapter,
  WebSpeechSynthesisAdapter,
  useLocalRuntime,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import type { Material, Settings } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import { createShopAdapter, type PendingChange } from "../ai/adapter";
import { attachmentAdapter } from "../ai/attachments";
import { useAi } from "../ai/context";
import { useRoutedConnection } from "../ai/useConnection";
import { ApprovalCard } from "../ui/ApprovalCard";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import type { Proposal } from "../ai/shopApi";
import { Proposals } from "./Proposals";
import { applyProposal, type ShopWriteback } from "./session";
import { argsInWords, plainCommand } from "./words";

export { argsInWords, plainCommand };

export interface AskPanelProps {
  projects: Array<{ id: string; name: string; customer: string }>;
  parts: Record<string, JobPart[]>;
  materials: Material[];
  settings: Settings | null;
  locks: string[];
  openJobId: string;
  /** The signed-in shop. Shows changes Claude proposed through the connector. */
  shopId?: string;
  onWrite: (change: ShopWriteback) => void;
  onClose: () => void;
}

/** Where the conversation is kept, per scope. Sign-out removes it. */
export function chatKey(scope: string): string {
  return `cabinet-studio-ai-chat:${scope}`;
}

const iconBtn = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm hover:bg-ply ${focusRing}`;

/** Conversation with the person's own AI. The tools are the same list the MCP server exposes. */
export function AskPanel(props: AskPanelProps) {
  const { scope } = useAi();
  const route = useRoutedConnection("ask");
  // A change of recipient gets a fresh runtime, including attachments and pending approvals.
  const historyKey = route.connection && route.providerId ? chatKey(scope) + ":" + route.providerId : null;
  return <Conversation key={historyKey ?? "disconnected"} {...props} route={route} historyKey={historyKey} />;
}

function Conversation(props: AskPanelProps & { route: ReturnType<typeof useRoutedConnection>; historyKey: string | null }) {
  const { historyKey, route: { connection, openConnect, missing } } = props;
  const { scope } = useAi();
  const [previous, setPrevious] = useState(() => !!historyKey && !!localStorage.getItem(chatKey(scope)));
  const latest = useRef(props);
  latest.current = props;
  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  const [pending, setPending] = useState<PendingChange | null>(null);

  const shopNow = () => ({
    projects: latest.current.projects,
    parts: latest.current.parts,
    materials: latest.current.materials,
    settings: latest.current.settings,
    locks: latest.current.locks,
    files: [],
    openJobId: latest.current.openJobId,
  });
  const [proposalError, setProposalError] = useState("");

  async function approveProposal(proposal: Proposal): Promise<boolean> {
    const applied = applyProposal(shopNow(), proposal.command, proposal.args);
    if (!applied.ok) {
      setProposalError(applied.error);
      return false;
    }
    setProposalError("");
    latest.current.onWrite(applied.change);
    return true;
  }

  const adapter = useMemo(
    () =>
      createShopAdapter({
        getConnection: () => connectionRef.current,
        getShop: shopNow,
        getMaterials: () => latest.current.materials,
        onWrite: (change) => latest.current.onWrite(change),
        onPending: setPending,
      }),
    [],
  );

  const adapters = useMemo(
    () => ({
      attachments: attachmentAdapter(),
      speech: new WebSpeechSynthesisAdapter(),
      ...(WebSpeechDictationAdapter.isSupported() ? { dictation: new WebSpeechDictationAdapter() } : {}),
    }),
    [],
  );

  const runtime = useLocalRuntime(adapter, { adapters });

  // Never send a previous provider's messages through a new connection.
  useEffect(() => {
    if (!historyKey) return;
    try {
      const saved = localStorage.getItem(historyKey);
      if (saved) runtime.thread.import(JSON.parse(saved));
      else if (runtime.thread.getState().messages.length) runtime.thread.reset();
    } catch {
      localStorage.removeItem(historyKey);
    }
    return runtime.thread.subscribe(() => {
      if (runtime.thread.getState().isRunning) return;
      try {
        localStorage.setItem(historyKey, JSON.stringify(runtime.thread.export()));
      } catch {
        // Too large to keep. The chat still works in this tab.
      }
    });
  }, [runtime, historyKey]);

  // Older chats do not identify their recipient. Let the user opt in before reusing one.
  function loadPrevious() {
    if (!historyKey || !connection) return;
    const saved = localStorage.getItem(chatKey(scope));
    if (!saved) return setPrevious(false);
    try {
      runtime.thread.import(JSON.parse(saved));
      localStorage.setItem(historyKey, saved);
      localStorage.removeItem(chatKey(scope));
      setPrevious(false);
    } catch {
      setProposalError("Couldn’t load the previous chat. The saved copy is still in this browser.");
    }
  }

  function decide(approved: boolean) {
    const decision = adapter.decide(approved);
    if (decision) runtime.thread.append(decision.shown);
  }

  function newChat() {
    adapter.reset();
    runtime.thread.reset();
    if (historyKey) localStorage.removeItem(historyKey);
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <aside className="ask-panel" aria-label="Ask AI">
        <header className="flex items-center gap-2 border-b border-edge px-3 py-2">
          <h2 className="text-lg font-semibold">Ask AI</h2>
          {connection ? (
            <button type="button" className={`${iconBtn} ml-auto text-mute`} onClick={openConnect} title="Change the AI connection">
              {connection.label}
            </button>
          ) : (
            <span className="ml-auto" />
          )}
          <button type="button" className={iconBtn} onClick={newChat}>New chat</button>
          <button type="button" className={iconBtn} onClick={props.onClose}>Close</button>
        </header>
        <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
          <ThreadPrimitive.Viewport className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 py-3">
            <AuiIf condition={(state) => state.thread.messages.length === 0}>
              <p className="text-sm text-mute">Ask about this job, or attach a cut list, a photo or a PDF. A change waits for your approval.</p>
              {previous && connection && (
                <div className="text-sm text-mute">
                  <p>Loading your previous chat will include its history in your next message to {connection.label}.</p>
                  <button type="button" className={btnQuiet} onClick={loadPrevious}>Load previous chat</button>
                </div>
              )}
            </AuiIf>
            {props.shopId ? <Proposals shopId={props.shopId} onApprove={approveProposal} /> : null}
            {proposalError ? <p role="alert" className="text-[15px] text-warn">{proposalError}</p> : null}
            <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage }} />
            {pending ? (
              <ApprovalCard
                title={`Approve ${plainCommand(pending.name)}?`}
                detail={argsInWords(pending.args)}
                decision="pending"
                onApprove={() => decide(true)}
                onDecline={() => decide(false)}
              />
            ) : null}
          </ThreadPrimitive.Viewport>
          {connection ? <Composer /> : missing ? (
            <button type="button" className={btnPrimary} onClick={openConnect}>Choose a chat provider</button>
          ) : <ConnectPrompt onConnect={openConnect} />}
        </ThreadPrimitive.Root>
      </aside>
    </AssistantRuntimeProvider>
  );
}

function ConnectPrompt({ onConnect }: { onConnect: () => void }) {
  return (
    <div className="flex flex-col gap-2 border-t border-edge px-3 py-3">
      <p className="text-[15px] text-mute">Connect your own AI to chat here. Your key stays in this browser.</p>
      <button type="button" className={btnPrimary} onClick={onConnect}>Connect your AI</button>
    </div>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root className="flex flex-col gap-2 border-t border-edge px-3 py-3">
      <ComposerPrimitive.AttachmentDropzone className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2 empty:hidden">
          <ComposerPrimitive.Attachments components={{ Attachment: ComposerAttachment }} />
        </div>
        <ComposerPrimitive.Input
          className="min-h-20 rounded-card border border-edge bg-panel px-3 py-2"
          aria-label="Message"
          placeholder="Add 6 shelves 14 x 36, in White"
          rows={3}
        />
      </ComposerPrimitive.AttachmentDropzone>
      <div className="flex flex-wrap items-center gap-2">
        <ComposerPrimitive.AddAttachment className={btnQuiet} aria-label="Attach files">Attach</ComposerPrimitive.AddAttachment>
        <AuiIf condition={(state) => state.thread.capabilities.dictation && state.composer.dictation == null}>
          <ComposerPrimitive.Dictate className={btnQuiet} aria-label="Speak">Speak</ComposerPrimitive.Dictate>
        </AuiIf>
        <AuiIf condition={(state) => state.composer.dictation != null}>
          <ComposerPrimitive.StopDictation className={btnQuiet} aria-label="Stop listening">Stop listening</ComposerPrimitive.StopDictation>
        </AuiIf>
        <span className="ml-auto" />
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send className={btnPrimary}>Send</ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel className={btnQuiet}>Stop</ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
  );
}

function ComposerAttachment() {
  return (
    <AttachmentPrimitive.Root className="inline-flex items-center gap-1 rounded-full border border-edge bg-ply px-3 py-1 text-[13px]">
      <AttachmentPrimitive.Name />
      <AttachmentPrimitive.Remove className={`ml-1 rounded-full px-1 ${focusRing}`} aria-label="Remove file">×</AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

function MessageAttachment() {
  return (
    <AttachmentPrimitive.Root className="inline-flex rounded-full bg-panel px-2 py-0.5 text-[13px] text-mute">
      <AttachmentPrimitive.Name />
    </AttachmentPrimitive.Root>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="rounded-card border border-edge bg-ply px-3 py-2">
      <div className="mb-1 flex flex-wrap gap-1 empty:hidden">
        <MessagePrimitive.Attachments components={{ Attachment: MessageAttachment }} />
      </div>
      <div className="whitespace-pre-wrap">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

function ToolLine({ toolName, result }: ToolCallMessagePartProps) {
  const state =
    result === undefined
      ? "working"
      : typeof result === "string" && result.startsWith("Waiting")
        ? "waits for you"
        : typeof result === "string" && result.startsWith("Not run")
          ? "not run"
          : "done";
  return <p className="text-[13px] text-mute">{`${plainCommand(toolName)} · ${state}`}</p>;
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="rounded-card border border-edge bg-panel px-3 py-2">
      <div className="flex flex-col gap-1 whitespace-pre-wrap">
        <MessagePrimitive.Parts components={{ tools: { Fallback: ToolLine } }} />
      </div>
      <MessagePrimitive.Error>
        <p role="alert" className="mt-1 text-sm text-warn">The AI did not answer. Check your connection and try again.</p>
      </MessagePrimitive.Error>
      <ActionBarPrimitive.Root hideWhenRunning autohide="not-last" className="mt-1 flex gap-1">
        <ActionBarPrimitive.Copy className={iconBtn}>Copy</ActionBarPrimitive.Copy>
        <AuiIf condition={(state) => state.message.speech == null}>
          <ActionBarPrimitive.Speak className={iconBtn}>Read aloud</ActionBarPrimitive.Speak>
        </AuiIf>
        <AuiIf condition={(state) => state.message.speech != null}>
          <ActionBarPrimitive.StopSpeaking className={iconBtn}>Stop reading</ActionBarPrimitive.StopSpeaking>
        </AuiIf>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}
