# demo-video

A [Remotion](https://www.remotion.dev) project that renders the launch film shown
first on the landing page (`src/LaunchVideo.tsx`, 1920x1080, about 47 seconds).

It is motion graphics in the site's pixel style, cut together with real recordings
of the app. Those recordings are not copied here: the scripts point Remotion's
public folder at `apps/web/public`, and the film reads `demo/step-*.mp4` from there.

This folder is **not** part of the pnpm workspace, so CI and `pnpm install` at
the repo root never touch it.

```bash
cd tools/demo-video
pnpm install --ignore-workspace
pnpm studio    # preview and scrub in the browser
pnpm render    # writes out/launch.mp4
```

After rendering, optimize it and copy it into the web app:

```bash
ffmpeg -i out/launch.mp4 -an -c:v libx264 -crf 24 -preset slow \
  -pix_fmt yuv420p -movflags +faststart ../../apps/web/public/demo/launch.mp4
ffmpeg -ss 7.2 -i ../../apps/web/public/demo/launch.mp4 -frames:v 1 -q:v 3 \
  ../../apps/web/public/demo/launch.jpg
```

If the step clips are filmed again, check the `trimBefore` and `playbackRate`
values in `LaunchVideo.tsx`, because they point at moments inside those clips.

Check [Remotion's license](https://www.remotion.dev/license) before using it in a
company with more than a few people.
