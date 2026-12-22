import { useRef, type ReactNode } from "react";
import Dashboard from "lucide-react/icons/layout-dashboard";
import Wrench from "lucide-react/icons/hammer";
import Table from "lucide-react/icons/table-2";
import Settings from "lucide-react/icons/settings";
import {
  CuboidIcon,
  GridIcon,
  ListChecksIcon,
  MenuIcon,
  SparklesIcon,
  SwatchBookIcon,
  UsersIcon,
  PlusIcon,
  BotIcon,
} from "../lib/icons";

export type NavId = "projects" | "work" | "clients" | "shop" | "providers";
export type Destination = "cut" | "design" | "install";

export function Shell({
  section,
  onNavigate,
  showSignOut,
  onSignOut,
  onAsk,
  expert,
  onExpert,
  ask,
  children,
  onJob,
  onNew,
  active,
}: {
  section: NavId;
  onNavigate: (section: NavId) => void;
  showSignOut: boolean;
  onSignOut: () => void;
  onAsk: () => void;
  expert: boolean;
  onExpert: (expert: boolean) => void;
  ask?: ReactNode;
  children: ReactNode;
  onJob: (view: Destination) => void;
  onNew: () => void;
  active?: Destination;
}) {
  const menu = useRef<HTMLDivElement>(null);
  function choose(next: NavId) {
    menu.current?.hidePopover();
    onNavigate(next);
  }
  const views = [
    ["projects", "Projects", "Projects", Dashboard],
    ["cut", "Quotes & Cutlists", "Cutlist", Table],
    ["design", "3D & Floor Plans", "3D View", CuboidIcon],
    ["install", "Site Install", "Install", Wrench],
  ] as const;
  return (
    <div className="ss-ui studio-shell flex min-h-svh flex-col">
      <header className="site-header">
        <div className="header-inner">
          <button type="button" className="site-logo" aria-label="Cabinet Studio" onClick={() => choose("projects")}>
            <span className="site-mark" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M2 6 12 2l10 4v12l-10 4-10-4zM2 6l10 4 10-4M12 10v12M2 12l10 4M17 8v12" />
              </svg>
            </span>
            <span className="brand-name">
              Cabinet Studio<small>Millwork Studio</small>
            </span>
          </button>
          <nav aria-label="Primary" className="studio-nav">
            {views.map(([key, title, compact, Icon]) => (
              <button
                key={key}
                aria-current={(active ?? section) === key ? "page" : undefined}
                onClick={() => (key === "projects" ? choose(key) : onJob(key))}
              >
                <Icon />
                <span>{title}</span>
                <small>{compact}</small>
              </button>
            ))}
            <button
              className="config-link"
              aria-label="Materials & rates"
              title="Materials & rates"
              aria-current={section === "shop" ? "page" : undefined}
              onClick={() => choose("shop")}
            >
              <Settings />
            </button>
          </nav>
          <div className="header-tools">
            <button className="create-job" aria-label="New project" onClick={onNew}>
              <PlusIcon />
              <span>New project</span>
            </button>
            <button title="Ask AI" aria-label="Ask AI" onClick={onAsk}>
              <SparklesIcon />
            </button>
            <button className="menu-button" aria-label="Menu" popoverTarget="site-menu">
              <MenuIcon />
            </button>
            <div className="studio-menu" id="site-menu" ref={menu} popover="auto">
              <button className="small-nav" onClick={() => choose("shop")}>
                <SwatchBookIcon /> Materials &amp; rates
              </button>
              <button onClick={() => choose("providers")}>
                <BotIcon /> AI providers
              </button>
              <button onClick={() => choose("clients")}>
                <UsersIcon /> Clients
              </button>
              <button onClick={() => choose("work")}>
                <ListChecksIcon /> Work
              </button>
              <a href="?examples">
                <GridIcon /> Explore examples
              </a>
              <div className="detail-switch" role="group" aria-label="Detail level">
                <button aria-pressed={!expert} onClick={() => onExpert(false)}>
                  Simple
                </button>
                <button aria-pressed={expert} onClick={() => onExpert(true)}>
                  Expert
                </button>
              </div>
              {showSignOut && <button onClick={onSignOut}>Sign out</button>}
            </div>
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="mx-auto flex w-full min-w-0 max-w-7xl flex-1 flex-col gap-4 px-4 py-6 pb-24 md:px-6 md:py-8">
          {children}
        </main>
        {ask}
      </div>
    </div>
  );
}
