# Icon assets

One folder per platform. Everything was rendered locally; nothing is uploaded.

Exports are rendered with the **Classic** treatment — the Liquid mode in the editor is a
preview of iOS 27's renderer and is deliberately never baked into anything you download.

## ios/ and macos/
- `<name>.icon` (zip root) — an Icon Composer document. Add it to an Xcode 26
  project and set it as the App Icon. It covers iOS/iPadOS 26+ and macOS 26+, and
  Xcode derives the older-OS icons from it. **One document serves both platforms.**
  It carries no material parameters (no specular/translucency/refraction/blur) — the
  glass is authored in Icon Composer, where you can actually see it.
- `*-1024-final.png` — 1024², the finished icon with rounded corners (transparent
  outside the shape).
- `*-1024-final-square.png` — the same rendering squared off: opaque, no alpha, which
  is what an App Store / Mac App Store master needs.
- `ios/<name>-1024-final.png` / `macos/…` — the rounded master again, next to the
  platform files, for convenience.

## splash/
- `<name>-1024.png` — launch-screen artwork: a transparent 1024² canvas holding the
  layers only (no background, no mask), scaled so the content fits inside a centred
  circle of diameter 680 (a 481 px box). Drop it into a launch storyboard / splash
  screen and scale it to taste.
- `legacy/AppIcon.appiconset` (optional) — only when you ticked the legacy catalog:
  every size × light/dark/tinted with `Contents.json`. macOS ones have baked
  rounding + shadow because macOS 11–15 do not mask app icons.

## android/
- `res/mipmap-*/ic_launcher_foreground.png` — adaptive icon foreground (108dp with
  the artwork inside the 72dp safe zone)
- `res/mipmap-*/ic_launcher_monochrome.png` — Android 13+ themed icon
- `res/mipmap-*/ic_launcher.png` / `_round.png` — legacy launchers
- `res/drawable/ic_launcher_background.xml` — gradient or solid background
- `res/drawable-*/ic_notification.png` — **status-bar notification icon**
  (24dp, white, transparent — Android tints it itself)

Merge `res/` into `app/src/main/res/`, then:

```xml
<application android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
```

## tray/
Menu-bar (macOS template imageset), Windows `.ico` and Linux PNGs.
