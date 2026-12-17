# Cabinet Studio

Plan, cut, price and present cabinet jobs.

Start from a Cabinet Vision export, or design a cabinet run with AI. Either way the job goes through the same steps:

1. **Pieces** – import a Cabinet Vision CUT or Collada export, a CSV, or type pieces in.
2. **Cut list** – a step-by-step cutting plan per sheet for a panel saw or CNC, or a subcontract estimate.
3. **Price** – cost per piece, total cost of the job, and a suggested sale price. Missing rates are flagged.
4. **Present** – floor plan, 3D view, renders and a view-only or quote link for installers and clients.

## Layout

| Path | What it is |
|---|---|
| `apps/web` | Web app (React, Vite, TypeScript) for shops, designers, installers and their clients |
| `apps/desktop` | Blender renderer for scenes exported from the web app |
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
