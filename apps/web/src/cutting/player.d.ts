import type { makePlan } from "./plan";
import type { InheritedProgress } from "./progress";
export function mountGuide(
  plan: ReturnType<typeof makePlan>,
  id: string,
  showLayouts?: boolean,
  inherited?: InheritedProgress,
): void;
