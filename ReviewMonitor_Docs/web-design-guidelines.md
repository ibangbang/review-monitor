# UI Development Guidelines

本项目使用 shadcn/ui + Tailwind CSS。

## Core Principles

1. 优先使用 shadcn/ui 官方组件。
2. 优先从 shadcn/ui Blocks 中寻找成熟的页面和布局实现。
3. 不要从零设计 Sidebar、Dashboard、Settings 等常见页面。
4. 优先复用官方 Blocks 的结构、样式和交互方式。
5. 可以根据业务需求修改 Blocks，但保持整体设计语言一致。

## Layout

优先参考官方 Blocks：

- Dashboard：dashboard-01
- Sidebar：sidebar-01 ~ sidebar-16
- Authentication：官方 Login / Signup Blocks
- Settings：优先查找合适的官方页面示例

## Visual Quality

- 保持统一的间距、圆角、字体和颜色。
- 避免随意增加 Card、Border 和 Shadow。
- 不要混用多套 UI 设计体系。
- 不要仅使用基础组件拼装页面。
- 优先采用成熟的页面级设计。

## Implementation

开发前先检查项目已有组件。

需要新页面时，先搜索官方 Blocks，找到合适的参考实现，再结合业务逻辑进行改造。

完成后检查真实渲染效果，而不是只检查代码是否编译通过。