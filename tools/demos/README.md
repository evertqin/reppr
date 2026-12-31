# REPPR exercise demo pipeline

Start at the repository root. Pilot outputs are optional: no animation is better than a wrong one. [ASSETS.md](ASSETS.md) describes the approved original trainer, the licensing review and the third-party compatibility test.

1. Use Blender 4.5 LTS. The previous local install is in ignored work/demos; do not put binaries or raw captures in public. The canonical scene.blend is checked against the input digests in ASSETS.md. To edit a scene, work on a copy.
2. From a shell with Blender on PATH, run `blender -b tools/demos/scene.blend --python-exit-code 1 -P tools/demos/render.py -- --preset pilot`. To render one entry, append `--exercise heavy-dumbbell-lateral-raise` (or another ID from actions.json). Large intermediates go under work/demos.
3. With ffmpeg/ffprobe on PATH, run `pwsh -File tools/demos/encode.ps1 -Preset pilot` and `python -B tools/demos/verify.py --preset pilot` (Pillow required). Confirm the contact sheet, full motion and equipment fit the named exercise. No soundtrack. No synthetic clips for public delivery.
4. Record explicit per-file approval digests in web-approvals.json. `npm run demos:stage-web -- <approved-id>` stages only approved content in public/demos; this command does not publish it. `npm run demos:coverage` lists exact variants/fallbacks. Never remove the last known working mapping merely to try a candidate. Check the 1.5 MiB per-clip / 5 MiB pilot budget.
5. Run `npm run check`, build the production preview, then exercise work/rest screens by remote navigation. Verify pause, end-of-loop, no duplicated set logging or additional decoders, missing media, offline reconnect, reduced motion and denied autoplay. Save timestamped review and media/network evidence. Keep sample clip URLs relative to the app base; a green renderer test alone is not release approval.

Three original pilot videos total 1,541,167 bytes including their posters. They cover bilateral lateral raises (four seconds per rep), one shared dumbbell overhead triceps extension (three seconds), and bilateral dumbbell curls (three seconds). Do not reuse these assets as unilateral variants.
