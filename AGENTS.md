# AGENTS.md

给接手这个工程的人（或 AI）看的。目标：看完这一页就能改代码，不用先摸一遍编辑器。

## 这是什么

微信小游戏「星际修船匠」，Cocos Creator **3.8.8** + TypeScript。玩家扮演失落在棘原星的修船匠阿岚，把打散的船体零件拖回装配板。关卡由章节程序化生成：**10 章 × 24 关 = 240 关**，每关 6~10 个零件，槽位只提供尺寸线索，外星生物会随时间逼近。

引擎版本必须锁死 3.8.8：3.8.x 之间的 `.meta` 与构建参数不完全兼容，换版本会导致资源重新导入、UUID 漂移。

## 目录与职责

```
assets/game/scenes/game.scene      唯一场景，只挂 GameRoot 一个组件
assets/game/scripts/core/          启动、资源、存档、事件总线（依赖 cc）；rules.ts / levelgen.ts / progress.ts 例外，是纯逻辑
assets/game/scripts/config/        纯数据：零件、系统零件池、章节、文案（禁止 import 'cc'）
assets/game/scripts/game/          玩法：关卡控制器、拖拽、槽位、零件、道具、广告
assets/game/scripts/ui/            界面：全部代码动态创建，没有 prefab
assets/game/scripts/fx/            起飞演出、威胁层等特效
assets/game/res/                   运行时资源，配置为 Bundle（名 game-assets）
tools/                             素材流水线、测试、出包脚本
```

旧模板遗留的 `assets/scripts/`、`assets/textures/` 等不参与运行，只复用了 `ButtonScaler.ts`，不要在此基础上继续开发。

## 启动链路

`game.scene` → `GameRoot`（唯一入口组件）→ `LoadingView` → `AssetService.loadBundle('game-assets')` 预加载启动资源 → `ViewRouter` 切到营地主页 `HomeView` → 继续修船进入 `GameView`。

主页背景 `bg_story_home` 与关卡背景一样按需加载、离开即释放，不放进启动预加载。

新增界面时在 `ui/` 下写一个类，由 `ViewRouter` 创建，**不要新建场景或 prefab**。

## 常用命令

```powershell
# 类型检查（只要 assets/game 下没有输出就是通过）
npx -y -p typescript@5.6.3 tsc --noEmit -p tsconfig.json 2>&1 | Select-String "assets/game"

# 纯逻辑单测（rules + levelgen + progress + 槽位分行，共 64 项）
powershell -File tools/test-rules.ps1

# 出微信包并打印主包/分包体积（需关闭编辑器）
powershell -File tools/build-wechat.ps1

# 重新生成零件图与音频
python tools/process_parts.py --in tools/raw/parts --out assets/game/res/parts
python tools/gen_parts_extra.py      # 程序化生成 32 个新增零件的原图
python tools/process_parts.py --in tools/raw/extra_parts --out assets/game/res/parts
python tools/synth_audio.py --out assets/game/res/audio

# 重新生成营地主页 / 关卡背景 / 外星生物 / 暗角 / 地图 / 图鉴 / 面板 / 按钮 / 图标 / 徽章（程序化，固定种子）
python tools/gen_art.py
python tools/gen_art.py --only bg_story_home   # 只重出一张，调试用

# 给新增的 png / wav / ts 补 .meta（UUID 唯一；已有的会跳过）
python tools/gen_meta.py

# 把 pixelfx 特效雪碧图缩到 50% 并重排成单行（源图在 pixelfx-main/records）
python tools/bake_fx.py --src D:/gougou/claude/dev-games/pixelfx-main/records
```

没有热重载闭环：改完代码要在编辑器里等重新编译，再用浏览器预览。改玩法数值优先改 `config/`，那里不需要开编辑器也能改对。

## 关键约定

1. **单场景 + 全代码界面**。`.scene` 是数组下标 + 压缩 UUID，手改必断引用。除非万不得已不要动场景文件。
2. **`config/` 下禁止 import 'cc'**，只放纯数据与类型。这样数值可以脱离编辑器验证。
3. **运行时资源必须放在 `assets/game/res` 这个 Bundle 里**，路径通过 `config` 里的 helper 函数拼接，不要写裸字符串。
4. **一个节点只能挂一个渲染组件**（Sprite / Graphics / Label）。需要叠图就建子节点。
5. 所有界面文案集中在 `config/strings`、`config/levels` 的章节/日志与各 View 的常量里，不要在逻辑层拼中文。
6. **面板 / 按钮统一走九宫格**：`ViewRouter.createArtPanel` 与 `TextButton` 用 96×96 贴图 + `Sprite.Type.SLICED`，inset 分别是 `UI_PANEL_INSET=26`、按钮 24、`UI_SQUARE_INSET=20`。改圆角要同步改 `tools/gen_art.py` 的 `panel_asset` / `button_asset`，否则角会被拉伸。
7. **关卡是生成出来的，不要逐关加文件**。`core/levelgen.ts` 用「章节 + 关卡序号」确定性生成 240 个 `LevelPlan`；新增内容改 `config/levels.ts` 的章节或 `config/ship.ts` 的零件池。同一关号必须永远生成同一份计划（可复现、可测试）。
8. **没有跳关**：只有装好本关全部零件才会写入 `unlockedIndex`，失败面板只提供复活 / 重试 / 回营地。

## 已经踩过的坑（别再踩一遍）

**1. 资源加载成功时 `err` 可能是 `undefined`，不是 `null`**
判断加载结果要看资源本身是否有效，不能写 `if (err !== null)`，否则会把成功当失败，并在 `undefined.message` 上抛异常。

**2. 图片按 `texture` 类型导入，没有 `spriteFrame` 子资源**
本工程的图片默认导入类型是 `texture`，所以 `bundle.load('xxx/spriteFrame')` 一定失败。正确做法是加载根资源 `ImageAsset`，再用 `SpriteFrame.createWithImage()` 构造。`AssetService` 已经统一这么做了。

**3. Bundle 必须在编辑器里勾选，写 `.meta` 不生效**
`assets/game/res` 的 Is Bundle 只能在 Inspector 勾选并填 Bundle Name = `game-assets`。编辑器会缓存 meta，外部改文件可能被覆盖回去。没配 Bundle 时的报错是 `Get .../assets/game-assets/index.js failed`。

**4. 剪影贴图会整张进显存**
80 张剪影每张解码后约 256KB。关卡关闭 `showMask` 时不要创建剪影节点、也不要预加载；图鉴也改成只加载当前页的 10 张（`CodexView.loadPage`），切页先摘 `spriteFrame` 再 `assets.release`。

**5. PowerShell 5 读 UTF-8 无 BOM 的脚本会把中文按 ANSI 解析**
`tools/` 下的 `.ps1` 必须存成带 BOM 的 UTF-8，否则中文字符串会破坏引号配对，报 `Unexpected token ')'` 这种假语法错。

**6. 关卡背景不能一起预加载**
每张 640×960 解码后约 2.4MB。`GameView.beginLevel` 只加载当前章节那一张，`teardown` 里先摘 `spriteFrame` 再 `assets.release`，顺序反了会指着已销毁的贴图。主页营地背景同理。

**7. 特效切帧复用缓存帧的纹理**
`fx/Flipbook.ts` 从 `AssetService.getSpriteFrame()` 拿纹理再切 `rect`，不要对每个特效 `createWithImage`，否则每张雪碧图都会多上一份 GPU 纹理。

**8. 槽位不再有黑底**
`SlotNode` 只画内凹阴影与一圈暗线，不再填充深色圆角块、也没有四角括号；整个装配板也不再是一块面板，而是 `fx/ship_wreck` 的破损船体。想调难度改 `core/levelgen.ts` 的 `slotTolerance`，不要把面板和括号加回来。

**9. 威胁层要放在背景与装配板之间**
`ThreatLayer` 的节点插在 `bgLevel` 之后、`board` 之前；警告文字停在装配板上沿（y≈776），不要压到连击行与 HUD。

**10. 全屏节点里的 Graphics 以节点中心为原点**
`createFullScreen` 的锚点是 (0.5, 0.5)，直接 `graphics.circle(110, 476, ...)` 会整体偏到左下。关卡地图的虚线路线要先减去 `(320, 480)`；用 `place()` 摆节点则不需要换算。

## 改数值去哪

| 想改什么 | 改哪里 |
|---|---|
| 零件大小、名称、描述 | `config/parts.ts`（尺寸档位在 `PART_SIZES`） |
| 系统零件池、槽位布局 | `config/ship.ts`（框由零件尺寸与关卡容差推导，不要手写） |
| 章节、章节故事、每章关卡数 | `config/levels.ts` 的 `CHAPTERS` / `LEVELS_PER_CHAPTER` |
| 关卡难度曲线（零件数、限时、容差、扣时、威胁） | `core/levelgen.ts` 顶部具名常量 + `config/levels.ts` |
| 关卡生成算法 / 星级 / 托盘排布 | `core/rules.ts`、`core/levelgen.ts`，纯函数，改完跑 `tools/test-rules.ps1` |
| 扣时秒数、连击奖励 | 每关扣时在 `levelgen.ts`；连击常量在 `game/LevelController.ts` 顶部 |
| 主页剧情场景 / 外星生物 | `tools/gen_art.py` 的 `scene_story_home` / `alien_stalker`，UI 在 `ui/HomeView.ts` |
| 星球地图与着陆点 | `ui/LevelSelectView.ts` 的 `SITES`（10 个坐标）+ `tools/gen_art.py` 的 `bg_planet_map` |
| 破损船体 / 点亮辉光 | `tools/gen_art.py` 的 `ship_wreck` / `ship_glow`，UI 在 `ui/GameView.ts` |
| 界面配色、间距 | `ui/theme.ts` |

## 不要做

- 不要用编辑器拖一个新的 prefab 来搭界面，会和「全代码界面」的约定冲突。
- 不要把 `assets/game/res` 移出 Bundle，移出后运行时按路径就加载不到了。
- 不要为某一关单独写一份布局 / 一份脚本；240 关共用 `core/levelgen.ts` 与 4 种槽位布局。
- 不要为了兼容而保留双份数值：一个数值只能有一个来源。
- 不要再给装配板和托盘加回面板底图：关卡的核心表现是「场景 + 零件嵌入」，面板会破坏沉浸感。
