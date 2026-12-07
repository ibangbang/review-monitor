# icon-starter — Icon Composer starter kit

This folder is meant to be finished in **Apple's Icon Composer**, so the glass is rendered
by Apple's own engine instead of an approximation.

## Steps

1. Open `icon-starter.icon` in Icon Composer (double-click).
   It already contains the background fill and one group per layer, positioned and at the
   right opacity — with the *glass switched off*, on purpose.
2. Select a group in the layer list and enable **Liquid Glass** (the "Enable or disable
   glass effects" switch), then tune Blur / Translucency / Specular / Shadow to taste.
3. If you would rather use the loose artwork instead of the embedded PNGs, drag the files
   from `assets/` into the document (SVG for crisp edges, PNG for photos).
   `assets/background.svg` is the background on its own, if you want it as an image layer
   instead of the built-in gradient fill.
4. Switch between Default / Dark / Tinted in Icon Composer and check each rendition.
5. Save (⌘S) — that .icon is then ready for Xcode: drag it into the app target's icon slot.

---

这个文件夹需要在 **Apple 官方 Icon Composer** 里完成，这样玻璃效果由 Apple 的引擎渲染，
而不是我们的近似。

1. 双击打开 `icon-starter.icon`：里面已有背景填充 + 每个图层一个分组（位置、不透明度已经设好，
   **玻璃默认关闭**，这是故意的）。
2. 在图层面板选中分组 → 打开 **Liquid Glass** 开关，然后按喜好调 Blur / Translucency /
   Specular / Shadow。
3. 想换成素材原件：把 `assets/` 里的文件拖进文档（SVG 边缘更锐利，PNG 适合照片）。
   `assets/background.svg` 是单独的背景，可作为图片图层替代内置渐变填充。
4. 在 Icon Composer 里切换 Default / Dark / Tinted，逐一确认三种外观。
5. ⌘S 保存，得到的 .icon 就能直接拖进 Xcode 的 App Icon 位置。
