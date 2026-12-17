import { type ComponentType, type ReactNode } from "react";
import type { Settings } from "@cabinet-studio/settings";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { installLine, sheetLine, MODE_LABEL } from "./copy";
import {
  BookOpenIcon,
  BotIcon,
  DatabaseIcon,
  DollarSignIcon,
  ListChecksIcon,
  SlidersHorizontalIcon,
  SwatchBookIcon,
  UsersIcon,
} from "./lib/icons";
import type { ClientRecord } from "./model";
import { Tip } from "./ui/Tip";

export type ShopTab = "setup" | "prices" | "materials" | "book" | "settings" | "agents" | "data" | "team";

const SHOP_TABS: Array<{ id: ShopTab; label: string; icon: ComponentType<{ className?: string }>; expert: boolean }> = [
  { id: "setup", label: "Setup", icon: ListChecksIcon, expert: false },
  { id: "prices", label: "Prices", icon: DollarSignIcon, expert: false },
  { id: "materials", label: "Materials", icon: SwatchBookIcon, expert: false },
  { id: "book", label: "Price book", icon: BookOpenIcon, expert: false },
  { id: "settings", label: "All settings", icon: SlidersHorizontalIcon, expert: true },
  { id: "agents", label: "AI agents", icon: BotIcon, expert: true },
  { id: "team", label: "Team", icon: UsersIcon, expert: false },
  { id: "data", label: "Data", icon: DatabaseIcon, expert: true },
];

export function Facts({ settings }: { settings: Settings }) {
  return (
    <dl className="grid gap-3">
      <div className="flex flex-col gap-0.5">
        <dt className="text-sm text-muted-foreground">Cutting</dt>
        <dd className="font-medium">{MODE_LABEL[settings.cutting.mode]}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-sm text-muted-foreground">Sheet</dt>
        <dd className="font-medium">{sheetLine(settings)}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-sm text-muted-foreground">Installation</dt>
        <dd className="font-medium">{installLine(settings)}</dd>
      </div>
    </dl>
  );
}

export function ProjectScreen({
  projectName,
  clientName,
  settings,
  partCount,
  onSetup,
  onImport,
  onCutlist,
  onEstimate,
  onQuote,
  onDesign,
  onAsk,
  onExpert,
}: {
  projectName: string;
  clientName: string;
  settings: Settings;
  partCount: number;
  onSetup: () => void;
  onImport: () => void;
  onCutlist: () => void;
  onEstimate: () => void;
  onQuote: () => void;
  onDesign: () => void;
  onAsk: () => void;
  onExpert: () => void;
}) {
  const steps = [
    ["Import parts", partCount === 0 ? "None yet" : `${partCount} parts`, onImport],
    ["Cut list", "", onCutlist],
    ["Estimate", "", onEstimate],
    ["Quote", "", onQuote],
    ["Design", "", onDesign],
  ] as const;
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{projectName}</h1>
        <p className="text-sm text-muted-foreground">{clientName}</p>
      </div>
      <Facts settings={settings} />
      <ul className="flex flex-col gap-2">
        {steps.map(([label, detail, onOpen]) => (
          <li key={label}>
            <button type="button" className="row-button" onClick={onOpen}>
              <span className="font-medium">{label}</span>
              {detail ? <span className="text-sm text-muted-foreground">{detail}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onSetup}>
          Set up this job
        </Button>
        <Button type="button" variant="outline" onClick={onAsk}>
          Ask
        </Button>
      </div>
      <Button type="button" variant="link" className="self-start px-0" onClick={onExpert}>
        All settings
      </Button>
    </div>
  );
}

export function ClientsScreen({
  clients,
  onOpen,
  onCreate,
}: {
  clients: Array<{ client: ClientRecord; line: string; projects: number }>;
  onOpen: (clientId: string) => void;
  onCreate: (name: string) => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
      {clients.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No clients yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-4">
          {clients.map(({ client, line, projects }) => (
            <li key={client.id}>
              <button type="button" className="flex h-full w-full flex-col overflow-hidden rounded-card border border-edge bg-panel text-left" onClick={() => onOpen(client.id)}>
                <span className="relative block aspect-[16/10] bg-ply">
                  <span className="absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-panel text-lg font-semibold">
                    {initials(client.name)}
                  </span>
                  <UsersIcon aria-hidden className="absolute right-3 bottom-3 size-5 text-mute" />
                </span>
                <span className="flex items-end justify-between gap-2 p-3">
                  <span>
                    <span className="block font-semibold">{client.name}</span>
                    <span className="block text-sm text-mute">{projects} {projects === 1 ? "project" : "projects"}</span>
                  </span>
                  <span className="text-right text-sm text-mute">{line}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <details className="rounded-lg border px-3 py-2" open={clients.length === 0}>
        <summary className="cursor-pointer text-sm font-medium">New client</summary>
        <form
          className="pt-3"
          aria-label="New client"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
            if (!name) return;
            onCreate(name);
            event.currentTarget.reset();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="client-name">Client name</FieldLabel>
              <Input id="client-name" name="name" required />
            </Field>
            <Button type="submit">Add client</Button>
          </FieldGroup>
        </form>
      </details>
    </div>
  );
}

export function ClientScreen({
  name,
  settings,
  onSetup,
  onExpert,
}: {
  name: string;
  settings: Settings;
  onSetup: () => void;
  onExpert: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
      </div>
      <Facts settings={settings} />
      <Button type="button" className="self-start" onClick={onSetup}>
        Set this client's defaults
      </Button>
      <Button type="button" variant="link" className="self-start px-0" onClick={onExpert}>
        All settings
      </Button>
    </div>
  );
}

export function ShopScreen({
  name,
  expert,
  tab,
  onTab,
  children,
}: {
  name: string;
  expert: boolean;
  tab: ShopTab;
  onTab: (tab: ShopTab) => void;
  children: ReactNode;
}) {
  const tabs = SHOP_TABS.filter((item) => expert || !item.expert);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
        <Tip expert={expert}>Used for every job, unless a client or a job sets its own.</Tip>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-edge" role="tablist" aria-label="Shop">
        {tabs.map((item) => {
          const Icon = item.icon;
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-3 font-semibold ${selected ? "border-saw text-ink" : "border-transparent text-mute"}`}
              onClick={() => onTab(item.id)}
            >
              <Icon className="size-4" />
              {item.label}
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}

export function ShopPrices({ settings, expert }: { settings: Settings; expert: boolean }) {
  return (
    <div className="flex max-w-lg flex-col gap-3">
      <h2 className="text-xl font-semibold">Prices</h2>
      <Facts settings={settings} />
      <dl className="grid gap-3">
        <div className="flex flex-col gap-0.5">
          <dt className="text-sm text-muted-foreground">Markup</dt>
          <dd className="font-medium">{settings.pricing.markup == null ? "Price needed" : `${settings.pricing.markup}%`}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-sm text-muted-foreground">Sales tax</dt>
          <dd className="font-medium">{settings.quote.taxPct == null ? "Price needed" : `${settings.quote.taxPct}%`}</dd>
        </div>
      </dl>
      <Tip expert={expert} label="About these prices">
        A blank price is not zero. Set a number in All settings when you know it.
      </Tip>
    </div>
  );
}

export function AgentsPanel() {
  return (
    <section className="flex max-w-lg flex-col gap-2">
      <h2 className="text-xl font-semibold">AI agents</h2>
      <details>
        <summary className="cursor-pointer text-sm">How they connect</summary>
        <p className="pt-2 text-sm text-mute">Same commands as these screens. A token is issued per person.</p>
      </details>
    </section>
  );
}

function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const second = parts[1]?.[0] ?? "";
  return `${first}${second}`.toUpperCase();
}
