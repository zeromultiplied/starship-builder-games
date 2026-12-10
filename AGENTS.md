# AGENTS.md

给接手这个工程的人（或 AI）看的。目标：看完这一页就能改代码，不用先摸一遍编辑器。

## 这是什么

微信小游戏「星际修船匠」，Cocos Creator **3.8.8** + TypeScript。玩家把零件拖到装配板的空框里拼飞船，每关 6 个零件一次性给出，槽位只提供尺寸线索。

引擎版本必须锁死 3.8.8：3.8.x 之间的 `.meta` 与构建参数不完全兼容，换版本会导致资源重新导入、UUID 漂移。

## 目录与职责

```
assets/game/scenes/game.scene      唯一场景，只挂 GameRoot 一个组件
assets/game/scripts/core/          启动、资源、存档、事件总线（依赖 cc）；rules.ts 例外，是纯逻辑
assets/game/scripts/config/        纯数据：零件、槽位、关卡、文案（禁止 import 'cc'）
assets/game/scripts/game/          玩法：关卡控制器、拖拽、槽位、零件、道具、广告
assets/game/scripts/ui/            界面：全部代码动态创建，没有 prefab
assets/game/scripts/fx/            起飞演出等特效
assets/game/res/                   运行时资源，配置为 Bundle（名 game-assets）
tools/                             素材流水线、测试、出包脚本
```

旧模板遗留的 `assets/scripts/`、`assets/textures/` 等不参与运行，只复用了 `ButtonScaler.ts`，不要在此基础上继续开发。

## 启动链路

`game.scene` → `GameRoot`（唯一入口组件）→ `LoadingView` → `AssetService.loadBundle('game-assets')` 预加载本关资源 → `ViewRouter` 切换各界面。

新增界面时在 `ui/` 下写一个类，由 `ViewRouter` 创建，**不要新建场景或 prefab**。

## 常用命令

```powershell
# 类型检查（只要 assets/game 下没有输出就是通过）
npx -y -p typescript@5.6.3 tsc --noEmit -p tsconfig.json 2>&1 | Select-String "assets/game"

# 纯逻辑单测
powershell -File tools/test-rules.ps1

# 出微信包并打印主包/分包体积（需关闭编辑器）
powershell -File tools/build-wechat.ps1

# 重新生成零件图与音频
python tools/process_parts.py
python tools/synth_audio.py --out assets/game/res/audio

# 重新生成关卡背景 / 地图 / 图鉴 / 面板 / 按钮 / 图标 / 徽章（程序化，固定种子）
python tools/gen_art.py
python tools/gen_art.py --only bg_hull   # 只重出一张，调试用

# 把 pixelfx 特效雪碧图缩到 50% 并重排成单行（源图在 pixelfx-main/records）
python tools/bake_fx.py --src D:/gougou/claude/dev-games/pixelfx-main/records
```

没有热重载闭环：改完代码要在编辑器里等重新编译，再用浏览器预览。改玩法数值优先改 `config/`，那里不需要开编辑器也能改对。

## 关键约定

1. **单场景 + 全代码界面**。`.scene` 是数组下标 + 压缩 UUID，手改必断引用。除非万不得已不要动场景文件。
2. **`config/` 下禁止 import 'cc'**，只放纯数据与类型。这样数值可以脱离编辑器验证。
3. **运行时资源必须放在 `assets/game/res` 这个 Bundle 里**，路径通过 `config` 里的 helper 函数拼接，不要写裸字符串。
4. **一个节点只能挂一个渲染组件**（Sprite / Graphics / Label）。需要叠图就建子节点。
5. 所有界面文案集中在 `config/strings` 与各 View 的常量里，不要在逻辑层拼中文。
6. **面板 / 按钮统一走九宫格**：`ViewRouter.createArtPanel` 与 `TextButton` 用 96×96 贴图 + `Sprite.Type.SLICED`，inset 分别是 `UI_PANEL_INSET=26`、按钮 24、`UI_SQUARE_INSET=20`。改圆角要同步改 `tools/gen_art.py` 的 `panel_asset` / `button_asset`，否则角会被拉伸。

## 已经踩过的坑（别再踩一遍）

**1. 资源加载成功时 `err` 可能是 `undefined`，不是 `null`**
判断加载结果要看资源本身是否有效，不能写 `if (err !== null)`，否则会把成功当失败，并在 `undefined.message` 上抛异常。

**2. 图片按 `texture` 类型导入，没有 `spriteFrame` 子资源**
本工程的图片默认导入类型是 `texture`，所以 `bundle.load('xxx/spriteFrame')` 一定失败。正确做法是加载根资源 `ImageAsset`，再用 `SpriteFrame.createWithImage()` 构造。`AssetService` 已经统一这么做了。

**3. Bundle 必须在编辑器里勾选，写 `.meta` 不生效**
`assets/game/res` 的 Is Bundle 只能在 Inspector 勾选并填 Bundle Name = `game-assets`。编辑器会缓存 meta，外部改文件可能被覆盖回去。没配 Bundle 时的报错是 `Get .../assets/game-assets/index.js failed`。

**4. 剪影贴图会整张进显存**
48 张剪影每张解码后约 256KB。关卡关闭 `showMask` 时不要创建剪影节点、也不要预加载，否则每关白占约 1.5MB。

**5. PowerShell 5 读 UTF-8 无 BOM 的脚本会把中文按 ANSI 解析**
`tools/` 下的 `.ps1` 必须存成带 BOM 的 UTF-8，否则中文字符串会破坏引号配对，报 `Unexpected token ')'` 这种假语法错。

**6. 8 张关卡背景不能一起预加载**
每张 640×960 解码后约 2.4MB。`GameView.beginLevel` 只加载当前关，`teardown` 里先摘 `spriteFrame` 再 `assets.release`，顺序反了会指着已销毁的贴图。

**7. 特效切帧复用缓存帧的纹理**
`fx/Flipbook.ts` 从 `AssetService.getSpriteFrame()` 拿纹理再切 `rect`，不要对每个特效 `createWithImage`，否则每张雪碧图都会多上一份 GPU 纹理。

## 改数值去哪

| 想改什么 | 改哪里 |
|---|---|
| 零件大小、名称、描述 | `config/parts.ts`（尺寸档位在 `PART_SIZES`） |
| 槽位位置与命中区 | `config/ship.ts`（框由零件尺寸推导，不要手写） |
| 关卡限时、星级、故事 | `config/levels.ts` |
| 扣时秒数、连击奖励 | `game/LevelController.ts` 顶部具名常量 |
| 玩法规则（星级、连击、托盘排布、放置裁决） | `core/rules.ts`，纯函数，改完跑 `tools/test-rules.ps1` |
| 界面配色、间距 | `ui/theme.ts` |

## 不要做

- 不要用编辑器拖一个新的 prefab 来搭界面，会和「全代码界面」的约定冲突。
- 不要把 `assets/game/res` 移出 Bundle，移出后运行时按路径就加载不到了。
- 不要为了兼容而保留双份数值：一个数值只能有一个来源。
