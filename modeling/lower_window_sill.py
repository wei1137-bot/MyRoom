"""Only translate the existing sill in the delivered V6 editable source. No bake."""
import bpy,json
from pathlib import Path
root=Path(__file__).resolve().parent.parent
cfg=json.loads((root/'modeling/window-sill-02.json').read_text(encoding='utf8'))
bpy.ops.wm.open_mainfile(filepath=str(root/'assets/source/v6/room-v6.blend'))
parent=bpy.data.objects['object.window-blinds']
sills=[ob for ob in parent.children_recursive if ob.name.startswith('Window sill')]
assert len(sills)==1
sills[0].location.z+=cfg['deltaYM'] # Blender Z = project Y; root and white components untouched.
out=root/'assets/source/v6/sill02';out.mkdir(parents=True,exist_ok=True)
bpy.data.libraries.write(str(out/'window-blinds.blend'),{parent.users_collection[0]},fake_user=True,compress=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out/'room-v6-sill02.blend'))
print('SILL_ONLY_LOWERED',cfg['deltaYM'],flush=True)
