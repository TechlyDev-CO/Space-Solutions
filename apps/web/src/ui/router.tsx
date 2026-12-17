import { useEffect, useMemo, useSyncExternalStore, type AnchorHTMLAttributes, type ComponentType, type ReactNode } from "react";

/** Hash router: "#/jobs/42?tab=price" -> path "/jobs/42", query { tab: "price" }. No dependencies. */
export interface Route {
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
}

/** Pattern -> screen. Patterns are "/", "/jobs/:id", "/kit". The first match wins. */
export type RouteTable = Record<string, ComponentType<{ route: Route }>>;

function subscribe(cb: () => void): () => void {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
const snapshot = () => location.hash;

export function parseHash(hash: string): Pick<Route, "path" | "query"> {
  const raw = hash.replace(/^#/, "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const path = "/" + pathPart.split("/").filter(Boolean).map(decodeURIComponent).join("/");
  return { path, query: Object.fromEntries(new URLSearchParams(queryPart)) };
}

/** Returns params when `pattern` matches `path`, else null. */
export function matchPattern(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) params[a[i].slice(1)] = b[i];
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  const hash = "#" + (to.startsWith("/") ? to : "/" + to);
  if (opts.replace) history.replaceState(null, "", hash);
  else location.hash = hash;
  if (opts.replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Current route. `params` is empty here; <Router> fills it from the matching pattern. */
export function useRoute(table?: RouteTable): Route & { pattern: string | null } {
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return useMemo(() => {
    const { path, query } = parseHash(hash);
    for (const pattern of Object.keys(table ?? {})) {
      const params = matchPattern(pattern, path);
      if (params) return { path, query, params, pattern };
    }
    return { path, query, params: {}, pattern: null };
  }, [hash, table]);
}

/** Renders the screen for the current hash and scrolls to the top when the path changes. */
export function Router({ table, fallback = null }: { table: RouteTable; fallback?: ReactNode }) {
  const route = useRoute(table);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.path]);
  const Screen = route.pattern ? table[route.pattern] : null;
  return Screen ? <Screen route={route} /> : <>{fallback}</>;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "prefix"> {
  to: string;
  /** Active for sub-paths too ("/jobs" is active on "/jobs/42"). */
  prefix?: boolean;
}

/** Anchor to a route. Sets aria-current="page" when it points at the current path. */
export function Link({ to, prefix, children, ...rest }: LinkProps) {
  const { path } = useRoute();
  const target = parseHash(to).path;
  const active = path === target || (!!prefix && target !== "/" && path.startsWith(target + "/"));
  return (
    <a {...rest} href={"#" + (to.startsWith("/") ? to : "/" + to)} aria-current={active ? "page" : undefined}>
      {children}
    </a>
  );
}
