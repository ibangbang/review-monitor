# Menu bar / tray icons

No background, no rounding, no shadow — one ink colour plus alpha, auto-cropped to
the artwork and re-fitted so the glyph fills the status-bar box.

## macOS menu bar
`menu-bar/MenuBarIcon.imageset/` is a ready asset catalog entry with
`"template-rendering-intent": "template"`, so the system tints the icon for
light/dark menu bars and selection states. Drop the `MenuBarIcon.imageset` folder
into `Assets.xcassets`, then:

```swift
let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
item.button?.image = NSImage(named: "MenuBarIcon") // already a template
```

If you load a PNG manually, remember `image.isTemplate = true` — otherwise macOS
will not tint it.

## Windows tray
`tray/tray-black.ico` / `tray/tray-white.ico` — 16/24/32/48 px, 32-bit BGRA.
Use white on the dark Windows 11 taskbar, black on light.

## Linux panels
`tray/tray-{black,white}-{16,22,24,32}.png` — pick the size your panel asks for
(22 or 24 is the common default).
