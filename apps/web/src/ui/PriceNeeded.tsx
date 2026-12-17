import type { ReactNode } from "react";
import { chip } from "./cls";
import { cn } from "cn";

/** Warn chip for a missing price. Missing is never $0. */
export function PriceNeeded({ children = "Price needed", className }: { children?: ReactNode; className?: string }) {
  return <span className={cn(chip, "bg-warn-soft text-warn", className)}>{children}</span>;
}
