import { app, BrowserWindow, ipcMain, dialog, nativeImage, shell } from "electron";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { spawn } from "node:child_process";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compress, connection, readJSON, render } from "./workstation.mjs";

app
  .whenReady()
  .then(async () => {
    const local = (name) => fileURLToPath(new URL(name, import.meta.url));
    const prefs = join(app.getPath("userData"), "workstation.json");
    const tools = ["Blender", "FreeCAD", "BIM Craft", "Cabinet Vision", "Other"];
    const settings = await readFile(prefs, "utf8")
      .then(JSON.parse)
      .catch(() => ({ paths: {} }));
    const save = () => writeFile(prefs, JSON.stringify(settings), { mode: 0o600 });
    let client;
    const win = new BrowserWindow({
      width: 1120,
      height: 800,
      minWidth: 640,
      minHeight: 520,
      autoHideMenuBar: true,
      webPreferences: { preload: local("preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    const pick = async (title, extensions) =>
      (
        await dialog.showOpenDialog(win, {
          title,
          properties: ["openFile"],
          filters: extensions ? [{ name: title, extensions }] : [],
        })
      ).filePaths[0];
    async function rpc(name, args = {}) {
      if (!client) throw Error("Sign in to your shop again.");
      const { data, error } = await client.rpc(name, args);
      if (error || data == null)
        throw Error("Could not sync this task. Refresh the queue and check your connection and assignment.");
      return data;
    }
    async function preview(file) {
      if ((await stat(file)).size > 50000000) throw Error("Choose an image under 50 MB.");
      return compress(nativeImage.createFromPath(file));
    }
    let running;
    win.on("closed", () => running?.abort());
    async function localRender(scene) {
      if (running) throw Error("Wait for the current render to finish.");
      running = new AbortController();
      win.webContents.send("rendering", true);
      try {
        const configured = settings.paths.Blender;
        const blender =
          process.platform === "darwin" && configured?.endsWith(".app")
            ? join(configured, "Contents", "MacOS", "Blender")
            : configured;
        const script = app.isPackaged ? join(process.resourcesPath, "render_cabinets.py") : local("render_cabinets.py");
        const output = await render(
          scene,
          blender || "blender",
          join(app.getPath("documents"), "Cabinet Studio"),
          script,
          running.signal,
        );
        shell.showItemInFolder(output);
        return output;
      } finally {
        running = undefined;
        if (!win.isDestroyed()) win.webContents.send("rendering", false);
      }
    }
    const handlers = {
      cancelRender: () => running?.abort(),
      info: () => ({ url: settings.config?.url, tools, paths: settings.paths, signedIn: !!client }),
      connect: async () => {
        if (client) throw Error("Sign out before switching shops.");
        const file = await pick("Connection from Work", ["json"]);
        if (file) {
          settings.config = connection(await readJSON(file));
          await save();
        }
      },
      login: async ({ email, password }) => {
        const { url, key } = connection(settings.config);
        const next = createClient(url, key, { auth: { authMode: "token" } });
        const result = await next.auth.signIn.email({ email, password });
        if (result.error) throw Error("Check your shop email and password.");
        client = next;
      },
      logout: async () => {
        const previous = client;
        client = undefined;
        await previous?.auth.signOut().catch(() => {});
      },
      list: () => rpc("work_inbox"),
      choose: async (name) => {
        if (!tools.includes(name)) return;
        const file = await pick("Choose the " + name + " executable", process.platform === "win32" ? ["exe"] : undefined);
        if (file) {
          settings.paths[name] = file;
          await save();
        }
      },
      open: async (name) => {
        if (!tools.includes(name) || !settings.paths[name]) throw Error("Choose a local tool first.");
        const path = settings.paths[name];
        if (process.platform === "darwin" && path.endsWith(".app")) {
          if (await shell.openPath(path)) throw Error("Could not open this app.");
          return;
        }
        await new Promise((resolve, reject) => {
          const child = spawn(path, [], { shell: false, detached: true, stdio: "ignore" });
          child.once("error", () => reject(Error("Check the executable in Local tools.")));
          child.once("spawn", () => {
            child.unref();
            resolve();
          });
        });
      },
      offline: async () => {
        const file = await pick("Cabinet scene", ["json"]);
        if (file) return localRender(await readJSON(file));
      },
      change: async ({ id, ticket, action, note }) => {
        const args = { item: id, claim: ticket };
        let image = null;
        if (action === "render" || action === "upload") {
          const file =
            action === "render"
              ? await localRender(await rpc("work_scene", args))
              : await pick("Exported image", ["png", "jpg", "jpeg"]);
          if (!file) return false;
          image = await preview(file);
          const confirm = await dialog.showMessageBox(win, {
            type: "question",
            message: "Save this preview to the project?",
            detail: "Only the compressed image goes to your team. Share with clients separately on the web.",
            icon: nativeImage.createFromDataURL(image).resize({ width: 160 }),
            buttons: ["Save to project", "Keep local"],
            cancelId: 1,
          });
          if (confirm.response !== 0) return false;
          action = "finish";
        }
        if (!["take", "release", "finish"].includes(action)) throw Error("Unknown action.");
        return rpc("change_work", { ...args, action, note, preview: image });
      },
    };
    ipcMain.handle("station", async (event, key, payload) => {
      if (event.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(handlers, key)) return;
      try {
        return { value: await handlers[key](payload) };
      } catch (e) {
        return { error: e instanceof SyntaxError ? "Choose a valid JSON file." : e.message || "Try again." };
      }
    });
    await win.loadFile(local("index.html"));
    app.on("window-all-closed", () => app.quit());
  })
  .catch((error) => {
    console.error(error);
    app.quit();
  });
