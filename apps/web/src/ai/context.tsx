import { createContext, useContext } from "react";
import type { Connection } from "./types";

/** The person's AI connection, shared by the Ask AI panel, Suggest a layout and the Connect sheet. */
export interface AiContextValue {
  /** `${userId}:${shopId}`, or "local" without a backend. Connections are stored per scope. */
  scope: string;
  connection: Connection | null;
  /** Save (or with null, clear) the connection for this scope. */
  setConnection: (connection: Connection | null) => void;
  /** Open the Connect your AI sheet. */
  openConnect: () => void;
  openOpenRouter: () => void;
  openRouting: () => void;
}

export const AiContext = createContext<AiContextValue>({
  scope: "local",
  connection: null,
  setConnection: () => {},
  openConnect: () => {},
  openOpenRouter: () => {},
  openRouting: () => {},
});

export function useAi(): AiContextValue {
  return useContext(AiContext);
}
