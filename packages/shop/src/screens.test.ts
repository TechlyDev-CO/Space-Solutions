import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMANDS } from "./commands.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

// Every action the web app's job screens take goes through the command catalog, so agents can do it too.
describe("web app screens", () => {
  it("requires every screen action the job uses to be a command", () => {
    const files = [
      "apps/web/src/job/PiecesStep.tsx",
      "apps/web/src/job/ImportPanel.tsx",
      "apps/web/src/job/CutStep.tsx",
      "apps/web/src/job/SendStep.tsx",
      "apps/web/src/job/JobFlow.tsx",
      "apps/web/src/job/MaterialsScreen.tsx",
      "apps/web/src/expert.tsx",
    ].map((file) => readFileSync(join(root, file), "utf8")).join("\n");
    const used = [...files.matchAll(/checkCommand\("([^"]+)"/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(5);
    for (const name of used) expect(COMMANDS.map((command) => command.name)).toContain(name);
    for (const required of ["pieces.add", "pieces.remove", "materials.set_price", "settings.set", "quote.send", "cutlist.run", "import.file"]) {
      expect(used).toContain(required);
    }
  });
});
