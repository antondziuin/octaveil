# Copyright 2026 Anton Dziuin
# SPDX-License-Identifier: Apache-2.0
"""Convert trusted native scenes to static GLB using the installed Blender."""
import sys
import bpy

source, target = sys.argv[-2:]
if source.lower().endswith(".blend"):
    bpy.ops.wm.open_mainfile(filepath=source, load_ui=False, use_scripts=False)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if source.lower().endswith('.abc'):
        bpy.ops.wm.alembic_import(filepath=source, as_background_job=False)
    else:
        bpy.ops.wm.usd_import(filepath=source)
bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_animations=False,
                          export_apply=True, use_visible=True)
