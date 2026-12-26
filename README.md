# Cabinet Studio

Plan, cut, price and present cabinet jobs.

Start from a Cabinet Vision export, design a cabinet run with AI, or enter pieces by hand. Jump between steps as the job changes.

In **Projects**, search by job, client, stock or Joist number. Filter by stage to see jobs in design, awaiting review, ready for installation or complete. Open a job and use the project switcher to stay on the same step while changing jobs.

Each project has four tabs.

1. **Design** – floor plan, 3D walkthrough and renders, or design a cabinet run from wall measurements.
2. **Pieces** – import a Cabinet Vision CUT or Collada export, a CSV, or type pieces in. **List** and **Excel view** edit the same saved pieces. Excel view has one sheet with every piece and one per calculator section, and each can be copied to or pasted from a spreadsheet. Under **Hardware**, choose which piece types are joined with cams.
3. **Cut list** – a step-by-step cutting plan per sheet for a panel saw or CNC, or a subcontract estimate.
4. **Cost & Joist** – cost per piece, total cost of the job and a suggested sale price, plus a ready-to-copy Joist line. Missing rates are flagged.

Project details, files, tasks and the client quote link are under **More**.

- In **Design**, choose **Split view** to follow the walkthrough on the floor plan. You can save the floor plan or export the generated cabinet geometry as a FreeCAD macro or Blender script. Check dimensions in your CAD software before fabrication.
- In **Materials & rates → Prices**, choose Company, Client or Project before editing. A reset previews the inherited settings. Choose **Save changes** to apply them. Job-specific material prices remain on the job.
- In **Cost & Joist**, choose **Review quote** to check the client version before creating a link. A booking deposit and lead time appear on the quote and PDF when set. The deposit is part of the total. The client can review the checklist and accept or decline. Checklist ticks stay on the open page.
- In **Site Install**, schedule the visit, assign the lead technician and log punch list items. Check each installation step and resolve all open items to enable **Mark install complete**. In a hosted shop, the project stays under **Install** until the server confirms the save. If another session changes the installation, a stale save is blocked. Copy unsaved edits before reloading and reconcile them with the latest checklist.

## AI providers

Open **Menu → AI providers** to test a connection, choose a model and assign providers to chat, layout suggestions and estimate review. **Review with AI** sends the estimate line items, quantities, costs and missing rates to the chosen provider when you click it. Review suggestions leave your rates and totals unchanged.

If an assigned provider disappears, that task pauses until you choose another provider or **Default**. Chat history stays separate for each saved connection. Use **Load previous chat** to include a conversation from an older version in your next message to the selected provider.

Use a provider API key, OpenRouter sign-in or a local Ollama model. Personal subscriptions and CLI sessions cannot be used as API keys. Remembered keys are stored unencrypted in this browser. Sign out to clear the current shop’s saved connections. For Ollama, allow the app origin in `OLLAMA_ORIGINS` and use localhost or 127.0.0.1 on port 11434.

## Connect to Claude

Sign in and open **Ask AI → Connect your AI → Connect to Claude**. Copy the prompt into Claude first. The prompt asks Claude to check the server address and shop ID before reading jobs. It covers the whole shop within your existing permissions. If Claude offers sign-in, follow that flow. For manual setup, choose **Create key** when prompted, then copy the key into your local connector settings. Keep the key out of chat. You can remove a connection from this tab at any time.

Review suggested changes in **Ask AI**. Each change waits for your approval. To chat inside Cabinet Studio, open **Use my key** and either sign in with OpenRouter or enter a provider API key.

If a shop already has a shared provider key, **Materials & rates → Team → Shared AI** shows usage. Owners and admins can review history, replace the key, update the limit or remove access for everyone. Disconnecting a browser leaves the shop key active.

## Hand off to Joist

Cabinet Studio does not connect to Joist: Joist has no public API. When the price is complete, **Cost & Joist** shows one customer-facing line (item name, description, quantity 1, rate) with a Copy button per field and an **Open Joist** link. Paste it into a new or existing Joist estimate. If sales tax is already in the rate, leave tax off that line in Joist. Internal costs and the breakdown never appear in the copied text. Save the **Joist estimate #** on the project to find it again from the Projects search. Edits after copying do not reach Joist: copy again.

## Plan with your own materials

Choose **New project → Guided setup** to save work to a shop, or try `/?guide` without signing in. The public guide keeps the draft in memory until you leave. Describe a job such as “Design three open bookcases for a 90-inch wall”, paste a CS1 layout from Claude Desktop, import an export, or type “6 shelves 28.5 x 14.5”. Guided chat recognizes common descriptions locally. Claude Desktop runs separately under the user's account.

- **Answers** lets you change earlier choices and suggested settings, including dimensions, sheet size, grain, kerf and pricing. A generated run uses the measured thickness for sides, shelves and the applied back. Slab doors may use a different finish at the same thickness. Imported and typed pieces keep their dimensions.
- **Materials & rates → Prices → Cams** sets which piece types use cams, how many each and their price, for the company, a client or one project. None are used until you choose. A single piece can have its own number.
- **Materials & rates → New material** adds a reusable panel, finish and sheet size to the shop. Choose **Another sheet material** inside a job for one-off stock. Saving a guided job keeps its measured materials and prices with that project.
- Check direction before cutting. The guide preserves grain locks from imports. A direction lock does not match veneer patterns across neighboring parts. Check individual edge codes, face finishing, joinery, tool clearances and hardware allowances before quoting or machining.
- The optimizer works with rectangular panels. Individual boards need a separate lumber takeoff for usable widths, defects and milling losses. Allow for seasonal movement even on ready-made solid panels.

## At the saw

In **Cut list**, **All sheets** shows every sheet on the page with its sizes, ready cuts, cut measurements and progress. Mark cuts done there, tap a line to measure it, or switch to **Big cuts**. Tapping a piece or **Zoom** opens the guide at that spot. **One sheet** plays the cut queue for a single sheet and **Parts list** lists every size with its sheets. CNC jobs have no saw cuts, so they show the sheet drawings. **Open cut guide** resumes your last cut when you have progress. The cut queue is a preview and never records checks. For a saved guide, verify the cut count and any revised sheets. If the job changes, **Open recalculated guide** uses a separate checklist. When sheet grain is the only conflict, confirm the stock has no grain before switching back. Individual grain locks stay in effect. The cut list updates from your current pieces. **CSV** exports placements, **Cut steps** exports the sequence, and **DXF** exports sheet geometry. Each sheet shows finished sizes and the next available cuts. Tap a line to read the cut length, measurement from the indicated edge, input size and both outputs. **All cut measurements** lists every step on the sheet. Tap a piece to jump to the cut that releases it. The saw view turns horizontal cuts so the top of the map is on the left. The sheet preview and guide finish the full-span cuts on each sheet first. They then group repeated settings and prioritize longer cuts among the available branches. Each branch starts only after the cut that frees it. **Needs cut** takes you to the prerequisite. Back and Next only change the preview. Choose **Cut done** to record a finished cut. Undo clears its dependent checks. Full screen works in either orientation, and timed playback pauses when the page is hidden. Checks and the playback interval belong to this browser. The guide requires a complete layout with cuts on every sheet.

## Manage access

Open a hosted project and select **Manage access**. New projects are private. The shop owner and project creator retain management access while they belong to the shop. Administrators manage non-private projects.

- **People** controls the project and its saved guides, documents, estimates, quotes and unassigned tasks. Choose **Selected people** to grant individual designers access or **Company** for all designers. Editors can see costs. Enable external sharing separately for each designer. Shop owners can invite existing accounts by verified email or account ID under **Shop → Team**. The app grants access directly and sends no email.
- **Links** lists active external snapshots. On the relevant resource, choose Share, preview the snapshot, set an expiry and optionally require a password, enable comments or include downloads. A link expires after seven days by default. Changing project membership does not revoke these independent links. Choose **Make private and revoke all links** to remove designer access and disable every guest link in one step. Explicit task assignments remain active until canceled. Regeneration disables the old address and starts a fresh discussion. Revocation blocks future requests. Neither operation removes downloaded copies or content already open on a device.
- **Activity** shows the last 50 events for managers. Signed-out visitors appear as guests. Guest names and signatures are self-reported.

The private cut viewer needs both an authenticated project session and its encrypted plan reference. Only a trusted publisher can bind a saved guide to a project in the database. The project's cut list is always made from its current pieces and updates as pieces are added, edited or removed; a project with no pieces has no cut plan. When an original workbook is linked to editable rows, the studio replays its verified sequence only while all piece codes, labels, dimensions, quantities, material, sheet size, grain, edge settings and kerf match. A change produces a new layout. Keep keys, customer files and share URLs out of source control. The migration disables older anonymous guide, design and quote endpoints. For a pending quote, open **Manage access → Links → Reissue quote** to preview and share the original price and files, even after the job has been repriced. The old address stays disabled. Unbound guides stay inaccessible until the publisher verifies ownership and assigns a project.

## Try a workflow

Choose **Explore examples** on the sign-in screen or in the menu, or open `/?examples`. The seven examples use fictional data. Changes live in memory until you reload or reset the example. No account or API key is needed.

- **Utility room** — inspect a mapped Cabinet Vision CUT export, compare two finishes, change the markup and download a client quote or internal cost report.
- **Workshop shelving** — step through 30 panel saw cuts across four sheets, print the guide or compare CNC nesting. The layout CSV contains placements only. Verify toolpaths in CAM.
- **Reading room** — edit a prepared design suggestion, export a floor plan or a local Blender scene, download a 2D DXF elevation in millimetres, complete an installation task and try both sides of a client conversation. Each example starts from the original three-bay design.

The examples never call an AI provider, publish a link or send a message to another person. Check your own rates, stock and measurements before production.

## Work with a team

- **New project → More options** has **Plan team work**, which opens project tasks immediately, and **Share an existing design**, which takes you straight to the gallery. Both paths work without a cabinet layout or prices.
- **Work** brings shop tasks and direct assignments together. Choose a type, write a brief and set an optional due date. Leave the account ID blank for project work, or get an installer’s ID from their Work page. Direct assignment grants access to the task, shop and project names, and any attached scene. If a team member loses project access, their unassigned work returns to the queue with its drawing intact. The old claim ticket expires immediately. Shop membership grants much broader access, including costs.
- Open **Tasks** in a project to request a render with a snapshot of its current layout and finishes. A later edit does not silently change a queued render. Cancel and recreate a task to change that snapshot.
- [Desktop setup](apps/desktop/README.md) covers local Blender rendering and handoffs to other design tools. The web and desktop apps use the same Amplify Gen 3 backend. Task claims and preview publication are handled by database functions. Original CAD files and full-resolution renders stay on the workstation.
- In **Design**, choose the images to share. Links are view-only by default. Allow comments to open a discussion visible to anyone with that link. Guest names are unverified. Project members with sharing permission can reply from Manage access. Open **Work** to see active links awaiting a team reply in your current shop. Refresh for changes. Replacing or revoking a link closes access to that discussion. Each link allows up to 100 messages.
- The sample workspace runs in one browser. Cross-device sync requires a hosted shop. Apply all migrations in order before using the connected apps. Apply migrations through `20261222020000_installation_revisions.sql` before deploying this web build so hosted saves can check installation changes. Earlier picture requests remain visible in Design and can still be resolved by uploading images there.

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
