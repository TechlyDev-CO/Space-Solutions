# Cabinet Studio Desktop (renderer)

`render_cabinets.py` renders a cabinet scene exported from the web app with Blender, in a background process.

1. In the web app, open a project, choose **Present**, then **Export for Cabinet Studio Desktop**. You get a JSON scene
   (inches, panel boxes and two finishes).
2. Run Blender headless:

   ```
   blender --background --python apps/desktop/render_cabinets.py -- scene.json render.png
   ```

3. Upload the PNG under **Present** in the web app to share it with the client.

The full desktop app (guided pipeline, plans and walkthroughs) is not in this repository yet.
