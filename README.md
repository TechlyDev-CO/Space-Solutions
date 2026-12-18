# Cabinet Studio

Plan, cut, price and present cabinet jobs.

Start from a Cabinet Vision export, design a cabinet run with AI, or enter pieces by hand. Jump between steps as the job changes.

1. **Pieces** – import a Cabinet Vision CUT or Collada export, a CSV, or type pieces in.
2. **Cut list** – a step-by-step cutting plan per sheet for a panel saw or CNC, or a subcontract estimate.
3. **Price** – cost per piece, total cost of the job, and a suggested sale price. Missing rates are flagged.
4. **Present** – floor plan, 3D walkthrough, renders and separate design and quote links.

## Try a workflow

Choose **Explore examples** on the sign-in or Projects screen, or open `/?examples`. The seven examples use fictional data. Changes live in memory until you reload or reset the example. No account or API key is needed.

- **Utility room** — inspect a mapped Cabinet Vision CUT export, compare two finishes, change the markup and download a client quote or internal cost report.
- **Workshop shelving** — step through 30 panel saw cuts across four sheets, print the guide or compare CNC nesting. The layout CSV contains placements only. Verify toolpaths in CAM.
- **Reading room** — edit a prepared design suggestion, export a floor plan or a local Blender scene, download a 2D DXF elevation in millimetres, complete an installation task and try both sides of a client conversation. Each example starts from the original three-bay design.

The examples never call an AI provider, publish a link or send a message to another person. Check your own rates, stock and measurements before production.

## Work with a team

- **Plan team work** opens project tasks immediately. **Share an existing design** takes you straight to the gallery. Both paths work without a cabinet layout or prices.
- **Work** brings shop tasks and direct assignments together. Choose a type, write a brief and set an optional due date. Leave the account ID blank for shop work, or get an installer’s ID from their Work page. Direct assignment grants access to the task, shop and project names, and any attached scene. Shop membership grants much broader access, including costs.
- Open **Tasks** in a project to request a render with a snapshot of its current layout and finishes. A later edit does not silently change a queued render. Cancel and recreate a task to change that snapshot.
- [Desktop setup](apps/desktop/README.md) covers local Blender rendering and handoffs to other design tools. The web and desktop apps use the same Amplify Gen 3 backend. Task claims and preview publication are handled by database functions. Original CAD files and full-resolution renders stay on the workstation.
- In **Design**, choose the images to share. Links are view-only by default. Allow comments to open a discussion visible to anyone with that link. Guest names are unverified. Only shop members can reply as the project team. Open **Work** to see active links awaiting a team reply in your current shop. Refresh for changes. Replacing or revoking a link closes access to that discussion. Each link allows up to 100 messages.
- The sample workspace runs in one browser. Cross-device sync requires a hosted shop. Apply all migrations in order before using the connected apps. Earlier picture requests remain visible in Design and can still be resolved by uploading images there.

## Layout

| Path | What it is |
|---|---|
| `apps/web` | Web app (React, Vite, TypeScript) for shops, designers, installers and their clients |
| `apps/desktop` | Electron workstation with a task queue, local Blender renderer and preview upload |
| `packages/settings` | Settings layers (app defaults, shop, client, project) and the resolver |
| `packages/cutlist` | Cut-list optimizer: panel saw (guillotine), CNC (MaxRects), subcontract |
| `packages/shop` | Jobs, imports, estimates, quotes and the command catalog shared by the UI and the MCP server |
| `migrations` | Postgres schema and row-level security for the backend |
| `amplify.jsonc` | AWS Amplify Gen 3 app: build, environments, database and auth |
| `tools` | MCP server for Claude (`mcp-server.mjs`), database tests, tenant isolation check |

## Develop

Requires Node 22 and pnpm 9.

```
pnpm install
pnpm --filter @cabinet-studio/web dev        # http://localhost:5173, sample data in the browser
pnpm build                                   # unit tests for every package, then the web build
pnpm --filter @cabinet-studio/web e2e        # database tests and Playwright
```

Without `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` the web app keeps everything in the browser.

## Contributing

Branch from `dev` and open pull requests against `dev`. CI must pass and every pull request is reviewed before it
merges. `main` is the release branch.
