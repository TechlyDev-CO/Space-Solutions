import { useRef, type ReactNode } from "react";
import { FolderIcon, GridIcon, ListChecksIcon, MenuIcon, SparklesIcon, SwatchBookIcon, UsersIcon } from "../lib/icons";

export type NavId = "projects" | "work" | "clients" | "shop";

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
}) {
  const menu = useRef<HTMLDivElement>(null);

  function choose(next: NavId) {
    menu.current?.hidePopover();
    onNavigate(next);
  }

  return (
    <div className="ss-ui flex min-h-svh flex-col">
      <header className="site-header">
        <div className="header-inner">
          <button type="button" className="site-logo" onClick={() => choose("projects")}>
            <span className="site-mark" aria-hidden="true">
              <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 6 12 2l10 4v12l-10 4-10-4zM2 6l10 4 10-4M12 10v12M2 12l10 4M17 8v12"/></svg>
            </span>
            <span className="brand-name">Cabinet Studio</span>
          </button>
          <nav aria-label="Primary" className="studio-nav">
            <button aria-current={section === "projects" ? "page" : undefined} onClick={() => choose("projects")}>
              <FolderIcon /> Projects
            </button>
            <button aria-current={section === "shop" ? "page" : undefined} onClick={() => choose("shop")}>
              <SwatchBookIcon /> Materials &amp; rates
            </button>
          </nav>
          <div className="header-tools">
            <button className="ask-trigger" onClick={onAsk}><SparklesIcon /> Ask AI</button>
            <button className="menu-button" aria-label="Menu" popoverTarget="site-menu"><MenuIcon /></button>
            <div className="studio-menu" id="site-menu" ref={menu} popover="auto">
              <button className="small-nav" onClick={() => choose("projects")}><FolderIcon /> Projects</button>
              <button className="small-nav" onClick={() => choose("shop")}><SwatchBookIcon /> Materials &amp; rates</button>
              <button onClick={() => choose("clients")}><UsersIcon /> Clients</button>
              <button onClick={() => choose("work")}><ListChecksIcon /> Work</button>
              <a href="?examples"><GridIcon /> Explore examples</a>
              <div className="detail-switch" role="group" aria-label="Detail level">
                <button aria-pressed={!expert} onClick={() => onExpert(false)}>Simple</button>
                <button aria-pressed={expert} onClick={() => onExpert(true)}>Expert</button>
              </div>
              {showSignOut && <button onClick={onSignOut}>Sign out</button>}
            </div>
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-1 flex-col gap-4 px-4 py-4 pb-16">{children}</main>
        {ask}
      </div>
    </div>
  );
}
