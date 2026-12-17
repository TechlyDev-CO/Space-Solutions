import { useLayoutEffect, useRef, type ComponentType, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BotIcon, FolderIcon, ListChecksIcon, StoreIcon, UsersIcon } from "../lib/icons";

export type NavId = "projects" | "work" | "clients" | "shop";

const NAV: Array<{ id: NavId; label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }> = [
  { id: "projects", label: "Projects", icon: FolderIcon },
  { id:"work", label:"Work", icon:ListChecksIcon },
  { id: "clients", label: "Clients", icon: UsersIcon },
  { id: "shop", label: "Shop", icon: StoreIcon },
];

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
  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const inner = innerRef.current;
    const menu = menuRef.current;
    if (!header || !inner || !menu) return;
    let lastWidth = 0;

    const measure = () => {
      const wasWide = header.classList.contains("is-wide");
      const width = header.clientWidth;
      if (!wasWide && width <= lastWidth && menu.hasAttribute("popover")) {
        lastWidth = width;
        return;
      }
      const wasOpen = menu.matches(":popover-open") || menu.classList.contains("is-open");
      header.classList.add("is-measuring", "is-wide");
      menu.removeAttribute("popover");
      const fits = inner.scrollWidth <= inner.clientWidth;
      header.classList.toggle("is-wide", fits);
      if (!fits) {
        menu.setAttribute("popover", "auto");
        if (wasOpen && !wasWide) menu.showPopover?.();
      }
      requestAnimationFrame(() => header.classList.remove("is-measuring"));
      lastWidth = header.clientWidth;
    };

    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(menu);
    measure();
    return () => observer.disconnect();
  }, [showSignOut]);

  function choose(next: NavId) {
    const menu = menuRef.current;
    if (menu?.matches(":popover-open")) menu.hidePopover();
    menu?.classList.remove("is-open");
    onNavigate(next);
  }

  return (
    <div className="ss-ui flex min-h-svh flex-col">
      <header ref={headerRef} className="site-header">
        <div ref={innerRef} className="header-inner">
          <button type="button" className="site-logo" onClick={() => choose("projects")}>
            <span className="site-mark" aria-hidden="true">
              <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 6 12 2l10 4v12l-10 4-10-4zM2 6l10 4 10-4M12 10v12M2 12l10 4M17 8v12"/></svg>
            </span>
            <span className="brand-name">Cabinet Studio</span>
          </button>
          <nav className="site-nav" aria-label="Primary">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="menu-button"
              popoverTarget="site-menu"
              popoverTargetAction="toggle"
              aria-controls="site-menu"
              onClick={() => {
                if (!("popover" in HTMLElement.prototype)) menuRef.current?.classList.toggle("is-open");
              }}
            >
              Menu
            </Button>
            <ul ref={menuRef} id="site-menu" className="site-menu">
              {NAV.map((item) => (
                <li key={item.id}>
                  <Button
                    type="button"
                    size="sm"
                    variant={section === item.id ? "secondary" : "ghost"}
                    aria-current={section === item.id ? "page" : undefined}
                    onClick={() => choose(item.id)}
                  >
                    <item.icon className="size-4" aria-hidden />
                    <span className="nav-label">{item.label}</span>
                  </Button>
                </li>
              ))}
              {showSignOut ? (
                <li>
                  <Button type="button" size="sm" variant="ghost" onClick={onSignOut}>
                    Sign out
                  </Button>
                </li>
              ) : null}
            </ul>
          </nav>
          <div className="header-tools">
            <Button type="button" size="sm" variant="ghost" aria-label="Ask Claude" onClick={onAsk}>
              <BotIcon className="size-4" aria-hidden />
              <span className="ask-label">Ask Claude</span>
            </Button>
            <div className="detail-switch" role="group" aria-label="Detail level">
              <button type="button" aria-pressed={!expert} onClick={() => onExpert(false)}>
                Simple
              </button>
              <button type="button" aria-pressed={expert} onClick={() => onExpert(true)}>
                Expert
              </button>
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
