# .icon document

This folder **is** an Icon Composer document: `icon.json` + one 1024² transparent
PNG per group in `Assets/`. You can

- drop it straight into an Xcode 26 project (Add Files → set it as the App Icon), or
- open it in Icon Composer to tweak the material and re-save.

Nothing here bakes the enclosure mask, specular highlights, refraction or the
icon shadow — those are supplied by the system at render time (that is why the
PNGs are unmasked and have clean alpha edges).

```
AppIcon.icon/
  icon.json          groups[0] is the FRONT-most layer
  Assets/01-*.png    1024×1024, transparent, unmasked
```

Verify with:

```bash
xcrun actool AppIcon.icon --compile out --platform iphoneos \
  --minimum-deployment-target 26.0 --app-icon AppIcon \
  --output-partial-info-plist out/info.plist
```

If `actool` cannot find the icon, the `.icon` filename must match
`ASSETCATALOG_COMPILER_APPICON_NAME`.
