import type { makePlan } from "./plan";
import type { InheritedProgress } from "./progress";

/** A place in the guide: a cut, a piece, or one sheet enlarged. Sheets and cuts count from 0. */
export interface GuideSpot {
  sheet: number;
  step?: number;
  ref?: string;
  panel?: string;
  zoom?: boolean;
  view?: string;
  line?: number;
  big?: string;
}

export interface GuideOptions {
  /** Looking only: the previous version's checks show but are not claimed until a check changes. */
  layouts?: boolean;
  inherited?: InheritedProgress;
  /** Sheets, counted from 1, whose saved layout was replaced. */
  revised?: number[];
  embed?: (spot: GuideSpot) => void;
  at?: GuideSpot;
  close?: () => void;
}

export function mountGuide(plan: ReturnType<typeof makePlan>, id: string, options?: GuideOptions): void;
