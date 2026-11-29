# xinshi 原型工坊（Xinshi Prototype Workshop）

**白纸黑字的本地 AI 原型工坊 —— 让人与 AI 在同一块纯净白纸画布上协同画真原型，离线单文件直接交付。**

- 无需云端账号、零构建步骤、纯 Node.js 22+ 本地运行，Mac / Windows / Linux 全平台支持。
- 需要给 AI 或视频创作者撰写推广内容、做产品演示视频？请直接阅读 **[推广文案与视频导演指南](PROMO_GUIDE.md)**。
- 需要把 Claude / Codex / Gemini 等 AI Agent 接入同一份原型工程？请阅读 **[AI 操作指南 (AGENT.md)](AGENT.md)**。

---

## 为什么做原型工坊？

|  | 传统在线原型工具 | 流行 AI 写代码工具 | **xinshi 原型工坊** |
| --- | --- | --- | --- |
| **视觉干扰** | 界面与样板色臃肿，易被无关颜色带偏 | 默认风格同质化，难控制留白和尺度 | **白纸铅字美学**：个人版极简黑白纸感，也支持切回现代公开版 |
| **人机协同** | AI 最多出参考图，进不了你的画布图层 | 黑盒吐出成堆代码，改一处要重新问一轮 | **同源同画布实时同步**：AI 生成框架，人双击改字/拖拽精修 |
| **交付分享** | 依赖云端权限、付费席位或在线链接 | 需建仓部署才能给他人试用 | **单文件离线交付**：导出独立 HTML，含交互、热点提示与图钉批注 |

---

## 核心亮点

- **纯净白纸与铅笔感**：个人版（自用）默认采用纯粹的白纸黑字 / 铅笔线条美学（支持深浅色切换），消除无关杂色干扰；顶栏可随时切换至「公开版」（清冷现代设计器风格）。
- **厚实可视化资源库**：内置 85+ 业务与界面矢量图标并配可搜索网格选择器；23 套分类界面区块支持浅色/暗黑画布自动适配与简图预览；支持从多套项目模板和单页骨架起步，还能将主组件存入 **个人常备库（跨项目）**。
- **高效画布肌肉记忆**：空白处框选多选、按住空格拖拽平移画布、按住 Option/Alt 直接拖出副本、双击文字/按钮/卡片原地改字、⌘/Ctrl + 滚轮缩放、智能对齐参考线与方向键微调，以及右侧 **Design Tokens** 快捷预设与工程主色一键替换。
- **全局架构、批注与界面内 AI 生成**：
  - **流程总览**：全工程页面与弹层等比缩略图 + 连线鸟瞰视图，点击直达画板；
  - **原型批注**：在画板上钉图钉记录需求边界，并在导出 HTML 中随时开关查阅；
  - **AI 生成抽屉**：无需写代码，界面内可视化配结构或粘贴简报 JSON，`dryRun` 试算后可撤销一键成稿。
- **人机双引擎共享真工程**：AI 可通过 MCP Server、CLI 或 HTTP API 创建、检查与视觉审阅项目，所有外部写入都会通过 SSE 实时推送刷新你的浏览器画布。

---

## 快速开始

在 Mac 双击 [启动原型工坊.command](启动原型工坊.command)，在 Windows 双击 [启动原型工坊.cmd](启动原型工坊.cmd)，也可以在本目录执行以下命令：

```sh
npm ci
npm start
```

需要 Node.js 22+。工坊在 [127.0.0.1:4367](http://127.0.0.1:4367/) 监听。依赖装好后，画布、工程保存与导出都在本机运行。每个数据目录使用一个服务实例，界面和 CLI 可同时连接。用 `WORKSHOP_PORT` 和 `WORKSHOP_DATA_DIR` 可以开独立测试副本。

**推荐 3 分钟上手体验**：
1. 左上角点「**新建空白**」，挑一个「极简工作台」或「移动端 App」模板起步；
2. 在画布上**双击文案直接修改**、拉框选框、用空格拖画布，或在右侧样式顶部的 **Design Tokens** 换一套圆角与配色；
3. 点右上角「**流程总览**」查看页面与抽屉跳转，点「**批注**」在按钮旁钉一条说明，最后「**导出 → 独立 HTML**」在浏览器里双击打开，点击页面空白处体验可点击热点提示。

---

## 编辑原型参考

- **画板和断点。** 自由画板顶部可切「桌面」「手机」。第一次切手机会为当前页面或弹层建立手机画板。右侧可设置项目手机断点（默认宽度小于等于 600 px）以及当前画板的尺寸和背景。手机的位置、尺寸、样式和显隐可单独覆盖，文字和交互在两个断点共享。“清除手机覆盖”恢复继承，恢复后的尺寸按父容器约束计算。
- **组件。** 左侧点「组件」，把文字、按钮、图片、卡片、图标、形状、输入框、勾选框或容器拖到画板。也可点按插入，或直接插入 23 套「界面区块」骨架。
- **位置与样式。** 在画布直接拖动一个组件，拉选框手柄调整大小，或在右侧输入 X、Y、宽和高。设计栏有填充、文字或图标色、描边、圆角、不透明度、字体、文字排版、内边距、旋转、裁切和阴影，每种组件显示适用的属性。
- **右键菜单。** 在画板空白处右键可插入组件及打开画板属性。右键点对象可编辑、复制一份、调整叠放、锁定或删除。选中多个对象再右键可成组、对齐。右键点已成组的对象可解散分组。
- **跨页剪贴。** 右键选中的对象或分组，点「复制」或「剪切」。切到同一工程的另一个页面或弹层，在画板空白处右键点「粘贴」。对象或整组选区的左上角落在鼠标的位置。剪切移出源对象，可用撤销恢复。副本保留内部层级、图片、链接实例和按钮动作。纵向画板按内容顺序追加。
- **图层与对象。** 每个画板从一个默认图层开始。需要分层时用「＋」新增，再点图层旁的上移、下移调整叠放顺序。眼睛和锁作用于整层。选中图层后添加对象，或在对象属性的「所在图层」里把已有对象移过去。容器内的对象随容器移动。在「对象」页支持搜索对象树、调组内顺序。同一图层、同一容器的对象可多选、对齐、等距和成组。
- **组件实例与变体。** 选中自由画板上的普通对象或未含链接实例的容器，点「创建主组件」。原位置成为它的实例。打开左栏「组件」里的链接组件库，点名字在任意页面插入实例；点「编辑主组件」会同步修改所有实例，点「脱离主组件」可展开为独立图层，点「存常备」可保存至跨项目个人常备库。从主组件顶部「＋变体」新建命名变体，改过的属性会独立保存，其它属性继续继承默认主组件。每个实例可以单独选择变体。
- **常用键与手感。** Mac 下为 `⌘D` 复制一份、`⌘G` 成组、`⇧⌘G` 解散容器、`⌘Z` 撤销、`⇧⌘Z` 重做、方向键微调 1 px（`⇧` + 方向键 10 px）；Windows / Linux 对应为 `Ctrl+D`、`Ctrl+G`、`Ctrl+Shift+G`、`Ctrl+Z`、`Ctrl+Shift+Z`、`Del`。撤销记录属于当前运行中的服务，保存的工程可以重开，外部 AI / CLI 写入后编辑器实时同步。
- **工程管理与体检。** 左上角支持切换、复制、删除、导入与从模板新建工程；底栏「体检」按钮可一键检查画板越界、裁切与页面可达性，点击问题可直接定位到对应画板与对象。
- **交互。** 按钮、卡片、容器、图标、图片、形状、文字和组件实例均可设置点击动作。除跳页、返回、开弹层和关闭弹层外，还支持「切换组件变体」（做 Tab 切换、开关、展开收起）和「弹出轻量提示」（Toast）。弹层可设「居中弹窗」「右侧抽屉」和「底部抽屉」三种形态，可交互组件还支持设置悬停态样式。
- **自动布局。** 自由画板中的容器可启用自动布局，设置水平/垂直排列、间距、内外边距、对齐分布与自动换行；子元素可勾选「撑满容器剩余空间」，手机断点可独立覆盖排列方向与间距。
- **连线。** 打开右侧「连线」，从按钮旁的圆点拖到目标页面或弹层。也可以先点圆点，再点目标。实线标识跳页，虚线标识打开弹层。选中按钮可断开已有连线，直接点目标卡可打开画板。返回、关闭弹层等动作在「交互」里设置。
- **旧工程。** v1 和 v2 均可直接打开，每个画板会得到一个默认图层，旧对象、容器、素材和动作关系均保留。

属性选定或编辑后离开输入框，改动会自动存到本地项目。图片支持 PNG、JPEG、WebP、GIF，单张最多 8 MiB。

## 交付和继续编辑

| 导出项 | 打开方式 |
| --- | --- |
| 独立 HTML | 直接用浏览器打开，图片内嵌在文件中，含页选栏、手机框架预览、热点闪烁与批注开关 |
| 离线 ZIP | 解压后打开 `index.html`，保留相邻的 `assets/` |
| 可编辑工程包 | 在工坊点「导入工程包」，载入 `project.json` 和本地资产 |

导入生成新工程 ID，保留页面、图层、对象、主组件、变体、动作、批注和资产 ID。页面往返、窗口宽度跨断点时，预览中的表单和勾选状态保留，刷新预览后复位。

## 让另一个客户端改同一个工程

各 Agent 可通过本机 MCP 或 CLI 使用同一份项目数据，模型和账号由 Agent 自己提供。MCP 能把多页简报生成桌面和手机版，从浏览器返回实际截图，并按控件名点验。接入配置、最小简报和按 ID 修稿见 [AI 操作指南](AGENT.md)。

在画布选中一个或多个对象，点底栏「复制给 AI」，把工程位置和选中对象发给已接入的 Agent，并写明想改哪里。也可以在没有选中对象时复制整个当前画板的位置。

以下 CLI 流程适用于读取并修改已有工程。

```sh
node cli.mjs list
node cli.mjs read PROJECT_ID
node cli.mjs validate PROJECT_ID
node cli.mjs apply PROJECT_ID REVISION operations.json
node cli.mjs read PROJECT_ID
```

从 `read` 复制当前 `revision`、目标组件 ID 和目标页面或弹层的 ID。下面是分别修改图层样式与点击动作的示例。将所需操作保存为 JSON 数组，替换 ID 后执行。再次读回项目，在界面点「同步改动」。

```json
[
  {
    "op": "component.edit",
    "componentId": "c-example-button",
    "frame": { "x": 120, "width": 180 },
    "style": { "background-color": "#18181b" }
  },
  {
    "op": "action.set",
    "componentId": "c-example-button",
    "kind": "openOverlay",
    "targetId": "overlay-example"
  }
]
```

动作类型是 `navigate`、`openOverlay`、`back`、`closeOverlay`、`setVariant` 和 `showToast`，还可用 `null` 清除。跳转动作需要匹配类型的目标 ID，`setVariant` 需要实例 ID（或 `'self'`）和 `variantId`，`showToast` 需要 `message` 与可选 `tone`（`neutral` / `success` / `warning`），返回和关闭传 `null` 目标。改已有动作时保留动作 ID。目标无效返回 422，旧版本写入返回 409。一组操作整体校验和保存。

`node cli.mjs --help` 包含上传本地图、导入、导出的用法。CLI 通过 `WORKSHOP_URL` 连接指定本机实例，默认是 `http://127.0.0.1:4367`。

### 数据格式与操作

`schemaVersion: 3` 记录 `revision`、`phoneBreakpoint`、`startPageId`、`surfaces`、`definitions` 和 `assets`。画板的 `canvas` 是桌面画布，`phone.canvas` 是启用后的手机画布。对象可以有独立的 `phone` 样式、位置和显隐覆盖。画板的 `layers` 自下而上排列，顶层对象的 `layerId` 指向所在图层，省略时为 `base`。容器内对象通过 `parentId` 继承层归属，`frame` 记录相对位置和尺寸。`surface.annotations` 记录画板上的需求批注图钉。

`definition.master` 是主组件的对象树，命名变体只记录覆盖的属性。实例记录 `kind: "instance"`、`definitionId` 和 `variantId`（默认值 `base`），实例外框的位置和大小独立。工程包保存这些引用，普通 HTML 和离线 ZIP 渲染解析后的实例。

| 操作 | 字段 |
| --- | --- |
| `project.rename`, `project.setStart` | `name` 或 `surfaceId` |
| `surface.add` | `id`, `kind`, `name`，可选 `layout`、`canvas`、`presentation`（`modal`/`drawer`/`sheet`） |
| `surface.rename`, `surface.remove`, `surface.duplicate` | `surfaceId`，重命名加 `name`，复制可传 `id` 与 `name` |
| `surface.edit` | `surfaceId`, `canvas` 或弹层 `presentation` 里要修改的字段 |
| `surface.setLayout` | `surfaceId`, `layout`，可选 `canvas`、按组件 ID 键入的 `frames` |
| `component.add` | `surfaceId`, `id`, `kind`，可选 `text`、`parentId`、`index`、`name`、`frame`、`style`、`hoverStyle`、`autoLayout`、`layoutGrow`、组件专属属性 |
| `component.edit` | `componentId`，以及待修改的 `name`、`text`、`frame`、`style`、`hoverStyle`、`autoLayout`、`layoutGrow`、`locked`、`hidden` 或组件专属属性 |
| `component.setAutoLayout` | `componentId`、`autoLayout`（或 `null` 关闭），可选 `device`（`desktop`/`phone`） |
| `project.setPhoneBreakpoint` | `maxWidth` |
| `surface.enablePhone`、`surface.editPhone` | `surfaceId`、`canvas` |
| `component.editPhone`、`component.resetPhone`、`component.setConstraints` | `componentId`，以及手机 `frame`、`style`、`hidden` 或父级 `constraints` |
| `layer.add`、`layer.edit`、`layer.move`、`layer.remove`、`layer.assign` | `surfaceId`、`id` 或 `layerId`，按操作传名称、显隐锁定、目标 `index` 或 `componentIds` |
| `definition.capture`, `definition.import` | 捕获传源 `componentId`、新主组件 `id` 和 `name`；导入传 `id`、`name`、`master`、`variants` 及可选实例化 `surfaceId` |
| `definition.remove` | 未被引用的主组件 `definitionId` |
| `definition.addVariant`、`definition.editVariant`、`definition.resetVariantNode` | `definitionId`，新增带 `id` 和 `name`，编辑或恢复带 `variantId` 和主组件内部 `componentId` |
| `instance.insert`、`instance.chooseVariant`、`instance.detach` | 插入传 `surfaceId`、实例 `id`、`definitionId`、可选 `variantId` 和 `frame`，切换传 `componentId` 与 `variantId`，脱离传 `componentId` |
| `component.move` | `componentId`, `surfaceId`，可选 `parentId`、同级 `index` |
| `component.remove`, `component.ungroup`, `component.duplicate` | `componentId`，复制可传入新 `id` |
| `component.paste` | 目标 `surfaceId`，来源 `sourceSurfaceId`、`componentIds`。可选 `device`、当前位置 `point`、目标 `layerId` 和新根对象 `rootIds`。画布剪贴板也可传所保存的 `fragment` |
| `component.group` | `surfaceId`、分组 `id`、同级 `componentIds`，可选 `name` |
| `action.set` | `componentId`, `kind`, `targetId`，首次设动作可传入 `actionId` |
| `annotation.add`, `annotation.edit`, `annotation.remove` | `surfaceId`，新增传 `x`、`y`、`title`、可选 `body`，编辑传 `id` 与修改字段，删除传 `id` |

`style` 的字段见 [样式定义](public/design.js)，传单个字段的 `null` 可清除该样式。容器是 `group`，其它组件为 `button`、`text`、`card`、`image`、`check`、`icon`、`shape` 和 `input`。新增组件或页面的 ID 为 1–80 个 ASCII 字符，首位为字母或数字，其余可用连字符与下划线。

HTTP 客户端可用 `GET /api/projects/:id` 读取，`POST /api/projects/:id/operations` 写入 `{"revision":0,"operations":[...]}`。已保存的改动也可用 `POST /api/projects/:id/undo` 或 `/redo` 撤销或重做，参数为当前 `revision`。
