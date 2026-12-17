import { useId, useState, type ReactNode } from "react";
import { ApprovalCard, type Decision } from "./ApprovalCard";
import { MaterialSwatch } from "./MaterialSwatch";
import { PriceHero } from "./PriceHero";
import { PriceNeeded } from "./PriceNeeded";
import { ProgressRing } from "./ProgressRing";
import { SheetPlayer, type SheetPlayerSheet } from "./SheetPlayer";
import { SourceChip } from "./SourceChip";
import { StepNav } from "./StepNav";
import { TotalBar } from "./TotalBar";
import { TypeTiles } from "./TypeTiles";
import { Link } from "./router";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d={d} /></svg>
);
const TILES = [
  { id: "h", label: "Horizontals", icon: icon("M3 8h18M3 16h18"), hint: "Shelves, tops, bottoms" },
  { id: "v", label: "Verticals", icon: icon("M8 3v18M16 3v18"), hint: "Sides, dividers" },
  { id: "d", label: "Doors and fronts", icon: icon("M6 3h12v18H6zM15 12h.01") },
];
const STEPS = [
  { id: "customer", label: "Customer" }, { id: "pieces", label: "Pieces" },
  { id: "cut", label: "Cut list" }, { id: "price", label: "Price" }, { id: "send", label: "Send" },
];
/** 96 x 48 sheet, 1/2 in trim, three parts, four cuts. Synthetic. */
const SHEET: SheetPlayerSheet = {
  lengthIn: 96, widthIn: 48, trimIn: 0.5,
  placements: [
    { id: "a", label: "Side", xIn: 0.5, yIn: 0.5, lengthIn: 30, widthIn: 23.5 },
    { id: "b", label: "Shelf", xIn: 30.125, yIn: 0.5, lengthIn: 30, widthIn: 23.5 },
    { id: "c", label: "Back", xIn: 0.5, yIn: 24.125, lengthIn: 95, widthIn: 23.375 },
  ],
  cuts: [
    { kind: "through", x1: 0.5, y1: 24.0625, x2: 95.5, y2: 24.0625, label: "rip at 24\"" },
    { kind: "part", x1: 30.0625, y1: 0.5, x2: 30.0625, y2: 24.0625, label: "cross at 30\"" },
    { kind: "part", x1: 60.1875, y1: 0.5, x2: 60.1875, y2: 24.0625, label: "cross at 60 1/8\"" },
    { kind: "part", x1: 0.5, y1: 24.1875, x2: 95.5, y2: 24.1875, label: "trim back" },
  ],
};

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-3"><h2>{title}</h2>{children}</section>;
}

function KitBody() {
  const [step, setStep] = useState("pieces");
  const [tile, setTile] = useState<string | null>("v");
  const [decision, setDecision] = useState<Decision>("pending");
  const [mat, setMat] = useState("white");
  return (
    <div className="grid gap-8">
      <Block title="StepNav"><StepNav steps={STEPS} current={step} onSelect={setStep} /></Block>
      <Block title="PriceHero"><PriceHero price={4280} cost={2910} missingPrices={2} /></Block>
      <Block title="TypeTiles"><TypeTiles name={useId()} legend="What are you adding?" tiles={TILES} value={tile} onChange={setTile} /></Block>
      <Block title="SourceChip and PriceNeeded">
        <div className="flex flex-wrap gap-2"><SourceChip source="Client: Demo Builders" /><SourceChip source="Shop" locked /><PriceNeeded /></div>
      </Block>
      <Block title="ApprovalCard">
        <ApprovalCard title="Set markup to 35%" detail="Changes the job markup from 30% to 35%. The price goes up by $214." decision={decision} onApprove={() => setDecision("approved")} onDecline={() => setDecision("declined")} />
        {decision !== "pending" && <button type="button" className="w-fit text-saw-ink underline" onClick={() => setDecision("pending")}>Reset the card</button>}
      </Block>
      <Block title="ProgressRing"><div className="flex gap-4"><ProgressRing value={0.35} label="Design progress" /><ProgressRing value={1} label="Done" /></div></Block>
      <Block title="MaterialSwatch">
        <div className="grid gap-2 sm:grid-cols-2">
          <MaterialSwatch name="White melamine" color="#f2f0ea" price={58.5} selected={mat === "white"} onSelect={() => setMat("white")} />
          <MaterialSwatch name="Folkstone grey" color="#8b8d90" price={null} selected={mat === "grey"} onSelect={() => setMat("grey")} />
          <MaterialSwatch name="Birch plywood (read only)" color="#d9b98a" price={92} />
        </div>
      </Block>
      <Block title="SheetPlayer"><SheetPlayer sheet={SHEET} name="Sheet 1" /></Block>
      <TotalBar total="$4,280.00" missingPrices={2} onBack={() => undefined} nextLabel="Next: Send" onNext={() => undefined} />
    </div>
  );
}

/** Component kit at #/kit: every shared component with synthetic props, light and dark. */
export function Kit() {
  return (
    <main>
      <div className="ss-ui p-4">
        <h1>Cabinet Studio kit</h1>
        <p className="text-mute">Synthetic data. <Link to="/kit" className="text-saw-ink underline">#/kit</Link></p>
      </div>
      {(["light", "dark"] as const).map((theme) => (
        <div key={theme} className="ss-ui p-4 pb-0" data-theme={theme}>
          <h2 className="mb-4">{theme === "light" ? "Light" : "Dark"}</h2>
          <KitBody />
        </div>
      ))}
    </main>
  );
}
