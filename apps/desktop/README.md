# Cabinet Studio Desktop

Run the workstation on the computer that owns the design tools. Rendering uses local CPU or GPU resources. The backend coordinates assignments, stores the cabinet scene and receives a compressed preview.

## Start the app

Install Node 22.12 or newer and run these commands from this directory. The web build does not install Electron.

```sh
npm ci
npm test
npm start
```

Run `npm run package` on the intended operating system to build a standalone folder in `dist/`. Keep its resources together. The build is unsigned. Blender and other design programs are separate installations.

## Connect a workstation

1. Sign in on the web. Under **Work**, choose **Download connection**. The JSON contains only the Amplify backend URL and publishable key.
2. On desktop choose **Import connection**. Use only a file from your own workspace. Check the displayed backend hostname before entering your shop email and password. Sign in each time you launch the app. Connection settings and locally chosen tool paths persist in the Electron user data folder.
3. Choose **Refresh** to see available shop tasks and your own assignments. **Start task** reserves one for your account. **Release** returns it to its original queue. For a task assigned to one person, only that account can take it.
4. For a render with an attached scene, choose **Render with Blender**. If Blender is missing from your PATH, select its executable in **Local tools**. On macOS choose the Blender app bundle. The renderer runs the bundled Python script in a new background process. Use **Cancel render** to stop Blender and keep the task open for a retry or release. Scene data never selects the executable, script or output path.
5. For a manual render or floor plan, open an installed application such as FreeCAD, BIM Craft or Cabinet Vision. Work on your local files, export a JPEG or PNG and choose **Choose exported image**. These launchers do not automate proprietary file formats. Use the web import for Cabinet Vision CUT and Collada exports.
6. Confirm the preview to save it to the project. If upload fails, retry with the local image. Work remains open until the backend saves the preview. Teammates can open **Tasks**, refresh, then choose **View project images**. Sharing with clients is a separate step.

## Local rendering without sign-in

Export a scene from **Design** on the web, then choose **Choose scene & render** on desktop. Generated scenes and full-resolution PNGs stay in a unique folder under `Documents/Cabinet Studio`. To render from a terminal, supply an exported scene and a new filename.

```sh
blender --background --factory-startup --python-exit-code 1 --python render_cabinets.py -- scene.json render.png
```

The renderer accepts Cabinet Studio version 1 scenes in inches, up to 500 panels and 512 KB. It creates a still image. The web app provides the interactive walkthrough.
