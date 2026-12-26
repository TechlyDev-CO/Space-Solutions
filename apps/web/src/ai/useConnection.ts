import { useSyncExternalStore } from "react";
import { useAi } from "./context";
import { identityOf, providerSnapshot, routedConnection, subscribeProviders, type TaskId } from "./providers";

/** An assigned task is managed in routing, even if its provider is no longer available. */
export function useRoutedConnection(task: TaskId) {
  const ai = useAi();
  const state = useSyncExternalStore(subscribeProviders, () => providerSnapshot(ai.scope), () => providerSnapshot(ai.scope));
  const connection = routedConnection(state, task, ai.connection);
  const assigned = state.routes[task];
  const providerId = assigned ?? (connection && state.providers.find(p => identityOf(p.connection) === identityOf(connection))?.id);
  return {
    connection,
    providerId,
    missing: !!assigned && !connection,
    openConnect: assigned ? ai.openRouting : ai.openConnect,
  };
}
