# Exercise demonstration assets

## Current pilot (no third-party media)

The three approved pilot motions are original REPPR work. build_scene.py creates the trainer, fitted clothes, studio and generic adjustable dumbbells. render.py poses that armature; actions.json defines the variants and tempo. No Mixamo, commercial model, third-party capture, or packaged music is used. The approvals in web-approvals.json cover only the listed video and poster digests. This document records provenance; it does not relicense the project.

| Input | SHA-256 |
|---|---|
| build_scene.py | cfe4f96fe91add762992930d546d1165a35590d56cd2d8508e8f72c6347e5007 |
| scene.blend (Blender 4.5.18 LTS) | 9cf2f6cec0deedc724c92caf5b8507c53a5eb3771cb5c83d2310b74859554c37 |
| actions.json | 8afb6ee442d69ea90adf61792dbf5daf76ee44ff13844baac3081bcc8011eb8c |
| render.py | a04e3bde8867736539bc5eb55814fd327df6ca0b2b22a8789740e03c33c17f44 |

## Reuse before creating (not bundled or approved)

- [OpenGym3D](https://github.com/AssiamahS/opengym3d) targets the same Blender 4.5 series. Reuse its movement and skeleton QA ideas first. Its [inventory](https://github.com/AssiamahS/opengym3d/blob/main/assets/ASSET_LIBRARY.json) distinguishes software (MIT) from each mesh, motion and prop. The example reverse lunge based on YouTube footage is marked non-commercial; do not import. A bodyweight squat is not the program's loaded goblet squat. No matching, cleared drop-in motion for the three exact pilot variants has been verified.
- [MakeHuman / MPFB](https://static.makehumancommunity.org/about/license.html): candidate replacement for the trainer mesh when more detailed shoulders or hips are needed. Core generated meshes and rigs are CC0, not the same license as the add-on. Check clothes, hair and community downloads individually. The current animation uses REPPR bone names; test a retarget on a separate scene, not a swap in the approved scene.
- [Mesh2Motion](https://github.com/mesh2motion/mesh2motion-app): OpenGym3D identifies the push-up, jumping-jack and other clips in its CC0 pack. Do not use a similar-looking motion as a substitute: none of those three is a lateral raise, overhead extension or curl.
- [RileyB3D dumbbell](https://rileyb3d.com/library/dumbell): free CC0 prop candidate; the existing adjustable dumbbell better represents this pilot. Check grip diameter, orientation and collisions at the start, midpoint and end if replacing it. [CC0 kettlebell](https://sketchfab.com/3d-models/cc0-kettlebell-801a68fa3ed449258bac6ee023446c15) is an option only for a later program that actually calls for one.
- [CMU motion capture](https://mocap.cs.cmu.edu/) permits use in commercial products with a restriction on directly reselling the data. An [exercise trial](https://mocap.cs.cmu.edu/search.php?maincat=4&subcat=9) is only a starting point: convert/retarget and verify the exact rep and equipment before rendering. [Mixamo](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) is a free, proprietary fallback for finished videos, not a source of freely redistributable raw animations. Keep raw FBX and extractable derivatives out of this project's public asset pack.

For each future candidate, record source URL, author, version or commit, license and attribution, hash, permitted deliverable (source vs. finished render), exercise ID/side/equipment/tempo, and a contact-sheet review before promotion. Prefer the existing scene for visual consistency. Only ship a clip after exact-variant, grip, range-of-motion, tempo and loop checks; otherwise show truthful text cues.

### Compatibility check, 2026-12-29

Fetched only the CC0 add-on animation GLB at OpenGym3D commit ea3a60130fdcfb3c4771e44d09f84ebab4ee9bae, motions/cc0/mesh2motion/human-addon-animations.glb, SHA-256 a0d64d555e0d492026b72d58bf8e16c5e86779295f9093e376dcc001915c2c95. The isolated background import in Blender 4.5.18 LTS (--factory-startup --disable-autoexec) produced a 66-bone armature with 75 actions. The only action labelled with a raise/curl/triceps/push/squat/lunge search term was Pushup. This verifies file compatibility, not trainer-rig retarget quality. It is an evaluation download in ignored work/demos/asset-audit only; none of it is in public/demos.
