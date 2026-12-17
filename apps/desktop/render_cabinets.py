"""Render a Cabinet Studio cabinet scene in a fresh background Blender process."""
from pathlib import Path
import json
import math
import re
import sys

INCH = 0.0254


def read_scene(path):
    if path.stat().st_size > 512_000:
        raise ValueError("Choose a Cabinet Studio scene under 512 KB")
    data = json.loads(path.read_text(encoding="utf-8"))
    if data["version"] != 1 or data["units"] != "in" or not 1 <= len(data["panels"]) <= 500:
        raise ValueError("Unsupported scene")
    for key in ("box", "front"):
        if not re.fullmatch(r"#[a-fA-F0-9]{6}", data[key]["color"]):
            raise ValueError("Invalid finish")
    for panel in data["panels"]:
        for key in ("x", "y", "z", "w", "h", "d"):
            n = panel[key]
            if type(n) not in (float, int) or not math.isfinite(n) or not 0 < n <= 2400:
                raise ValueError("Invalid panel dimensions")
    return data


def render(path, output):
    import bpy
    from mathutils import Vector

    data = read_scene(path)
    if output.exists() or output.suffix.lower() != ".png":
        raise ValueError("Select a new PNG output")
    if not bpy.app.background:
        raise RuntimeError("Run as a background job")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.view_settings.exposure = -1.2
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.world = bpy.data.worlds.new("Daylight")
    scene.world.color = (0.32, 0.36, 0.4)

    def material(name, color):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        rgb = [(int(color[i:i+2], 16) / 255) ** 2.2 for i in (1, 3, 5)]
        shader.inputs["Base Color"].default_value = (*rgb, 1)
        shader.inputs["Roughness"].default_value = 0.42
        return mat

    def block(name, x, y, z, w, h, d, mat):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x*INCH, -z*INCH, y*INCH))
        obj = bpy.context.object
        obj.name = name
        obj.dimensions = (w*INCH, d*INCH, h*INCH)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        obj.data.materials.append(mat)
        bevel = obj.modifiers.new("Edge highlights", "BEVEL")
        bevel.width = 0.001
        bevel.segments = 3

    finishes = {k: material(k, data[k]["color"]) for k in ("box", "front")}
    panels = data["panels"]
    for p in panels:
        block(str(p["label"])[:60], p["x"], p["y"], p["z"], p["w"], p["h"], p["d"],
              finishes["front" if p["section"] == "doors" else "box"])
    width, height, depth = (max(p[k]+p[s]/2 for p in panels)
                            for k, s in (("x", "w"), ("y", "h"), ("z", "d")))
    extent = max(width, height*1.6, 32)
    block("Wall", width/2, extent, -1, extent*6, extent*2, 2, material("Plaster", "#e7e4dc"))
    block("Floor", width/2, -1, 0, extent*6, 2, extent*6, material("Floor", "#b79976"))
    target = Vector((width*.5, -depth*.6, height*.48))*INCH
    for side, energy, size in ((-0.4, 115, .65), (1.3, 46, .85)):
        bpy.ops.object.light_add(type="AREA", location=Vector((width*side, -depth-extent*.55, height+extent*.45))*INCH)
        light = bpy.context.object
        light.rotation_euler = (target-light.location).to_track_quat("-Z", "Y").to_euler()
        light.data.energy = energy * (extent*INCH)**2
        light.data.size = size * extent * INCH
    bpy.ops.object.camera_add(location=Vector((width*.5+extent*.26, -depth-extent*1.14, height*.56+extent*.13))*INCH)
    camera = bpy.context.object
    camera.rotation_euler = (target-camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 32
    scene.camera = camera
    scene.render.filepath = str(output.resolve())
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    source, dest = sys.argv[sys.argv.index("--")+1:]
    render(Path(source), Path(dest))
