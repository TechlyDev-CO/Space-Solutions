import { useMemo, useSyncExternalStore } from "react";
import { useAi } from "./context";
import { providerSnapshot, routedConnection, subscribeProviders, type TaskId } from "./providers";
import type { Connection } from "./types";

/** The connection a task uses: the provider routed to it in AI providers, else the default connection. */
export function useRoutedConnection(task: TaskId): Connection | null {
  const { scope, connection } = useAi();
  const state = useSyncExternalStore(
    subscribeProviders,
    () => providerSnapshot(scope),
    () => providerSnapshot(scope),
  );
  return useMemo(() => routedConnection(state, task, connection), [state, task, connection]);
}
