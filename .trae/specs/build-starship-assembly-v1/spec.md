# 星际造船 v1（叙事装配版）Spec

## Why

微信小游戏赛道里"拖拽匹配"的技术门槛几乎为零，护城河只在可传播的爽点。收纳类爆款的爽点是"秩序恢复"，而造船题材天然多一个更强的爽点：**进度可见 + 起飞**。v1 的目标是：用最小架构跑通"拖拽装配 → 限时 → 结算 → 存档"的完整闭环，并把"每关修复一个飞船系统、最后点火升空"这条叙事线做出来，同时为后续接入广告变现留好接口。

## 方案选择记录

| 方案 | 结论 |
| --- | --- |
| A · 最小闭环（3 关，无叙事包装） | 作为阶段 1 的交付边界 |
| B · 叙事装配（8 关、分系统修复、工序化装配、完整起飞演出、蓝图图鉴） | **已选** |
| C · 内容工厂（配置化、素材流水线脚本化、广告 Provider 抽象） | 不做，仅保留素材流水线脚本 |

选 B 的理由：差异点在叙事与起飞演出，成本主要在内容而非架构；且 B 的阶段 1 就是 A，可按里程碑推进。

## What Changes

- 新增 `assets/game/**`：全新游戏代码、配置、素材、音频。不复用旧模板任何题材素材。
- 新增 `tools/**`：素材后处理与音效合成脚本（不在 `assets/` 下，Creator 不会导入）。
- 新增 1 个场景 `assets/game/scenes/game.scene`，由你在编辑器创建，只含 Canvas + Camera + 一个挂 `GameRoot` 的空节点。
- 把 `assets/game/res` 配置为 1 个 Bundle（名 `game-assets`），满足微信小游戏主包体积限制。
- 复用且不修改：`assets/scripts/ButtonScaler.ts`。
- 不引用、不修改、不删除：其余旧模板脚本、贴图、模型、场景。未引用资源不会进入构建包（Creator 按引用裁剪）。
- 构建面板 Included Scenes 由 `home.scene` 改为 `game.scene`。
- **BREAKING**：无。工程当前没有玩法代码，也没有既有 spec。

## Impact

- Affected specs: 无（首个 spec）。
- Affected code: 新增 `assets/game/**`；只读引用 `assets/scripts/ButtonScaler.ts`；构建场景列表变更。
- 需要你在编辑器执行的动作共 3 项：创建场景并挂 1 个组件、把 `assets/game/res` 设为 Bundle、设置构建场景列表。步骤写在 tasks.md 对应任务里。

## 目录约定

```
assets/game/
  scenes/game.scene          你在编辑器创建，只含 Canvas + Camera + GameRoot
  scripts/
    core/                    GameRoot、EventBus、SaveService、AssetService、AudioService、PlatformAdapter
    config/                  parts / ship / levels / tuning / strings（TS 常量表）
    game/                    LevelController、SlotNode、PartItem、DragController、PowerupService、AdService
    ui/                      UIKit、theme、LoadingView、HomeView、LevelSelectView、GameHud、ResultView、PauseView、SettingsView、CodexView、StoryView
    fx/                      TakeoffSequence、ScreenShake
  res/                       Bundle "game-assets"
    parts/  ui/  bg/  story/  audio/
tools/                       素材后处理与音效合成脚本（Python）
```

## 关键设计决策

| 决策 | 取值 | 理由 |
| --- | --- | --- |
| 架构 | 单场景 + 代码驱动 UI + TS 常量表配置 | 只做这一款；Theme Bundle、多广告模式、Inspector 配置化对单款游戏是负债 |
| 屏幕 | 竖屏 640×960，`view.setDesignResolutionSize(640, 960, ResolutionPolicy.FIXED_WIDTH)` | 固定宽度、高度自适应；不依赖编辑器 Fit 选项，避免设置状态不明导致布局差异 |
| 安全区 | 顶层交互节点挂内置 `cc.SafeArea`（需同节点有 `Widget`） | 引擎已内置，无需自写 |
| 槽位对位 | 每个零件额外产出纯色剪影 `*_mask.png`，槽位显示半透明剪影 | 零额外素材、100% 精确对位；难度由"是否显示剪影/透明度"配置 |
| 放错处理 | 零件留在槽位、不锁定、可拖出重放；槽位红描边；不额外扣时间 | 你的选择：允许放错 + 限时。时间成本即惩罚。关卡配置提供 `wrongPlacement: 'stay' \| 'bounce'` 开关，默认 `stay` |
| 放对处理 | 完成锁定（不可再拖）+ 绿色闪光 + 音效 + 解锁图鉴 | 与 PRD 的"正确放置后的完成锁定"一致 |
| 工序化装配 | 每关 2–4 个工序步骤，零件按步骤投放 | 一次给全部零件会让认知负荷过高，玩家直接放弃 |
| 广告 | v1 用 `MockAdProvider` 本地发放；接口按 `Completed / Cancelled / Failed` 三态 + 单次发奖令牌 | 你还没拿到广告代码；不写未验证的微信/抖音实现 |
| 资源 | 美术与音频进 1 个 Bundle，启动加载显示进度，失败可重试 | 微信小游戏主包有体积限制 |
| 音效 | Python 程序化合成 WAV | 无版权风险、风格统一 |
| 字体 | 动态文本用系统字体，不引入位图字体 | 位图字体字符集固定，缺字风险高 |
| 事件 | 应用级事件用自建 `EventTarget` 总线，订阅与反订阅成对 | 3.8 手册不推荐用 Node 承载自定义事件 |
| 存档 | `sys.localStorage`，key 前缀 `starship.v1.`，带版本号与迁移钩子 | 小游戏平台由引擎适配层提供，不直接调平台 API |
| 旧模板 | 只复用 `ButtonScaler`，其余不引用不删除 | 降低断链风险；清理另行确认 |

## ADDED Requirements

### Requirement: 核心装配循环

系统 SHALL 提供"从零件托盘拖动零件到飞船槽位"的装配玩法。

#### Scenario: 拖动零件
- **WHEN** 玩家按住托盘中的可用零件并移动
- **THEN** 零件跟随指针移动（用 `event.getUILocation()` 加父节点 `UITransform.convertToNodeSpaceAR` 换算），并被提升到顶层拖拽层，显示层级高于所有槽位与其他零件

#### Scenario: 放到正确槽位
- **WHEN** 玩家松手，零件中心落在某槽位命中范围内，且该槽位期望的零件 id 与该零件一致
- **THEN** 零件吸附到槽位中心、进入完成锁定状态（不再响应拖动）、播放正确音效与绿色闪光，并把该零件记入图鉴解锁

#### Scenario: 放到错误槽位
- **WHEN** 玩家松手，零件中心落在某槽位命中范围内，但零件 id 不匹配
- **THEN** 零件留在该槽位且保持可拖动，槽位显示红色描边并播放错误音效，不扣除时间

#### Scenario: 放到空白处
- **WHEN** 玩家松手，零件中心不在任何槽位命中范围内
- **THEN** 零件回到被拿起前的位置（托盘原位或原槽位）

#### Scenario: 从槽位取回
- **WHEN** 玩家按住一个处于错误放置状态的零件并拖动
- **THEN** 该零件可被拖到其他槽位，或放回托盘

#### Scenario: 完成锁定不可逆
- **WHEN** 玩家尝试拖动已完成锁定的零件
- **THEN** 不产生任何拖动响应

#### Scenario: 触摸取消
- **WHEN** 拖动过程中收到 `TOUCH_CANCEL`
- **THEN** 零件回到被拿起前的位置，拖拽状态被清理，不残留半拖拽状态

### Requirement: 工序化装配

#### Scenario: 步骤推进
- **WHEN** 当前工序步骤的所有零件都已完成锁定
- **THEN** 播放步骤完成反馈，并投放下一步骤的零件到托盘；最后一步完成时触发关卡胜利

#### Scenario: 未开始步骤的零件
- **WHEN** 某工序步骤尚未开始
- **THEN** 该步骤的零件不出现在托盘中；对应槽位是否显示剪影由关卡配置决定

### Requirement: 限时、失败与复活

#### Scenario: 倒计时
- **WHEN** 关卡进行中
- **THEN** 顶部显示剩余时间并按秒递减；暂停、结算、弹窗期间不计时

#### Scenario: 时间紧迫提示
- **WHEN** 剩余时间低于配置阈值（默认 10 秒）
- **THEN** 计时器变为警示色并播放滴答音效

#### Scenario: 时间耗尽
- **WHEN** 剩余时间归零且本关仍有未完成零件
- **THEN** 弹出失败面板，提供"复活（看广告，+配置秒数，每关限配置次数）""重试""跳过本关（看广告）"三个选项

#### Scenario: 复活次数用尽
- **WHEN** 本关复活次数已用完
- **THEN** 复活按钮不可用，仅保留重试与跳过

### Requirement: 道具与广告位预留

系统 SHALL 提供提示、加时、跳过、复活、协助安装五种能力，v1 由本地 Mock 广告发放。

#### Scenario: 提示
- **WHEN** 玩家使用提示
- **THEN** 高亮一个未完成槽位及其对应零件（闪烁），并消耗 1 次额度

#### Scenario: 加时
- **WHEN** 玩家使用加时
- **THEN** 剩余时间增加配置秒数（默认 +20 秒）

#### Scenario: 协助安装
- **WHEN** 玩家使用协助安装
- **THEN** 自动把一个未完成零件放到它的正确槽位并完成锁定

#### Scenario: 跳过
- **WHEN** 玩家使用跳过
- **THEN** 本关直接判定为完成，记一星，不解锁本关未安装的零件

#### Scenario: 额度为 0 时走广告
- **WHEN** 玩家某项道具额度为 0 并点击该道具
- **THEN** 触发一次激励广告流程；`Completed` 时额度 +1 并立即生效；`Cancelled` 或 `Failed` 时不发放任何奖励并给出提示

#### Scenario: 单次发奖保护
- **WHEN** 同一次广告流程的回调被触发多次
- **THEN** 只发放一次奖励（用请求令牌去重）

#### Scenario: 正式包不走 Mock
- **WHEN** 游戏以正式平台模式运行（平台 API 可用且已配置广告位）
- **THEN** 不使用 Mock 的 `Completed` 结果

### Requirement: 关卡、进度与星级

#### Scenario: 飞船修复进度图
- **WHEN** 玩家进入关卡选择
- **THEN** 显示飞船轮廓与 8 个系统分区；已通关的系统显示彩色，未通关的显示剪影，未解锁的系统不可点击

#### Scenario: 顺序解锁
- **WHEN** 玩家通关第 N 关
- **THEN** 第 N+1 关解锁并写入存档

#### Scenario: 星级
- **WHEN** 关卡胜利
- **THEN** 按剩余时间与配置阈值给出 1–3 星（一星为完成；二星与三星为剩余时间达到配置阈值），并保留历史最高星级

### Requirement: 零件蓝图图鉴

#### Scenario: 已解锁零件
- **WHEN** 玩家打开图鉴
- **THEN** 已解锁零件显示彩色贴图、名称、所属系统与一句说明

#### Scenario: 未解锁零件
- **WHEN** 玩家打开图鉴
- **THEN** 未解锁零件显示剪影与"???"

#### Scenario: 解锁时机
- **WHEN** 玩家首次把某零件正确安装到槽位
- **THEN** 该零件在图鉴中解锁并持久化

### Requirement: 起飞演出与叙事

#### Scenario: 关卡开场
- **WHEN** 玩家进入某一关
- **THEN** 显示该系统的名称与一句故事文本（可配置），可点击跳过

#### Scenario: 最后一关通关
- **WHEN** 最后一关完成
- **THEN** 播放完整起飞演出：点火、倒计时、升空、尾焰拖尾、屏幕震动与起飞音效，随后显示结语

#### Scenario: 中间关卡通关
- **WHEN** 非最后一关完成
- **THEN** 播放简版完成演出（飞船整体上移淡出加完成音效）后进入结算

### Requirement: 结算、暂停与设置

#### Scenario: 胜利结算
- **WHEN** 关卡胜利
- **THEN** 显示星级、剩余时间、本关新解锁零件，并提供"下一关""重玩""图鉴""返回"入口

#### Scenario: 暂停
- **WHEN** 玩家在关卡中点击暂停
- **THEN** 计时停止并显示暂停面板（继续、重新开始、设置、退出）

#### Scenario: 设置
- **WHEN** 玩家打开设置
- **THEN** 可切换 BGM 开关、SFX 开关与音量、振动开关，立即生效并持久化

### Requirement: 资源加载与失败重试

#### Scenario: 启动加载
- **WHEN** 游戏启动
- **THEN** 显示 Loading 界面与进度，加载 `game-assets` Bundle 完成后进入主界面

#### Scenario: 加载失败
- **WHEN** Bundle 加载失败
- **THEN** 显示失败提示与"重试"按钮，重试成功后才进入主界面

#### Scenario: 资源所有权
- **WHEN** 视图动态加载并持有 SpriteFrame
- **THEN** 每次成功加载都成对 `addRef()` / `decRef()`，请求令牌拒绝过期结果，视图销毁时释放自己持有的引用

### Requirement: 平台适配（微信小游戏）

#### Scenario: 存档
- **WHEN** 任何进度数据需要持久化
- **THEN** 通过统一存档服务写入 `sys.localStorage`，不直接调用平台 API

#### Scenario: 振动
- **WHEN** 设置中振动开关为开且发生错误放置
- **THEN** 通过平台适配层触发短振动；平台 API 不可用时静默忽略

#### Scenario: 平台 API 不可用
- **WHEN** 运行在非小游戏环境（浏览器预览）
- **THEN** 广告、振动、分享等能力安全降级，不抛异常

### Requirement: 素材规格与流水线

#### Scenario: 零件素材规格
- **WHEN** 生产零件贴图
- **THEN** 统一为正交俯视、扁平科幻插画、统一色板（深空蓝底、青色主体、橙黄强调）、左上光源、透明背景、256×256 画布、主体占画布约 80%、统一投影

#### Scenario: 后处理
- **WHEN** 一张零件原图进入流水线脚本
- **THEN** 脚本裁切透明边界、统一到 256×256、主体居中、输出 `part_<id>.png` 与纯色剪影 `part_<id>_mask.png`，并产出校验报告（尺寸、非透明占比、锚点偏差）

#### Scenario: 规格不符
- **WHEN** 校验报告发现非透明占比或锚点偏差超阈值
- **THEN** 脚本以非零退出码失败并列出不合格文件，不写入配置

#### Scenario: 素材来源
- **WHEN** 交付 v1
- **THEN** 所有贴图、音频均为本项目新产出，不包含旧模板的埃及、亚特兰蒂斯、印第安题材素材与 3D 模型

### Requirement: 程序化音效

#### Scenario: 音效产出
- **WHEN** 生成音频
- **THEN** 由脚本合成 16bit / 44.1kHz 单声道 WAV，覆盖点击、拿起、放下、正确、错误、步骤完成、倒计时滴答、胜利、失败、起飞与引擎，以及一段可循环的环境 BGM

### Requirement: 可维护性

#### Scenario: 新增一关
- **WHEN** 新工程师需要新增一关
- **THEN** 只需在 `config/levels.ts` 增加一条关卡配置（系统、工序、零件、槽位、限时、阈值、复活次数、剪影显示），无需修改任何逻辑代码；该文件头部注释写明步骤

#### Scenario: 新增一个零件
- **WHEN** 新工程师需要新增一个零件
- **THEN** 只需把素材放进 `res/parts/`、跑一次流水线脚本、在 `config/parts.ts` 增加一条记录；该文件头部注释写明步骤

#### Scenario: 无隐式约定
- **WHEN** 新工程师阅读代码
- **THEN** 不存在硬编码的动画名字符串、跨文件魔法数字或未类型化的全局状态；布局常量集中在 `ui/theme.ts`

## MODIFIED Requirements

无。工程当前没有玩法代码，也没有既有 spec。

## REMOVED Requirements

无。v1 不删除任何旧模板资源；如需清理以减小仓库体积，另行确认。

## 非目标（v1 不做）

- 微信与抖音真实激励视频接入（等广告代码与广告位）
- 分享、排行榜、每日任务、成就、商店、充值
- Shuffle 道具、主题换皮（Theme Bundle）、关卡编辑器
- 多语言
- 3D 表现与粒子系统（起飞用 tween 加 Sprite 实现）
- 旧模板资源清理

## 开放项

- 需求梳理.md 引用的 5 张参考图未上传成功。若有请补发，会影响关卡布局与零件数量。
- 8 个系统的划分与槽位布局坐标尚未定稿，阶段 2 开始前需你确认飞船外观草图，或由我先出布局图给你确认。
- 微信小游戏 AppID、广告位、软著与版号、隐私合规材料由你提供。

---

# 接口契约（实现前必读）

本节是所有实现者的唯一约定来源。跨模块协作只允许通过这里声明的接口，不要私自新增或修改。

## 1. 全局约定

- 引擎：Cocos Creator 3.8.8，TypeScript，`tsconfig` 为 `strict: true`，ESM 从 `cc` 导入。
- 所有新代码只允许写在 `assets/game/**` 与 `tools/**`。**禁止修改** `assets/` 下其他既有文件（`assets/scripts/ButtonScaler.ts` 只读复用）。
- 禁止使用预制体与手工连线：所有 UI 由代码创建，统一走 `scripts/ui/UIKit.ts`。
- 禁止硬编码动画名字符串、跨文件魔法数字。布局常量放 `ui/theme.ts`，数值放 `config/tuning.ts`。
- 禁止用 Node 承载应用级自定义事件，统一走 `core/EventBus.ts`。
- 禁止未类型化的全局状态。服务通过 `core/Services.ts` 的类型化单例访问。
- 资源路径一律相对 Bundle `game-assets` 根目录，不带扩展名。图片的 SpriteFrame 子资源路径为 `<路径>/spriteFrame`。
- 动态持有的资源必须成对 `addRef()` / `decRef()`，异步结果用请求令牌拒绝过期值。
- 组件脚本用 `@ccclass('唯一名字')`；`@property` 只给需要 Inspector 序列化的字段（本项目几乎不需要）。
- 文本统一用系统字体，不使用位图字体。

## 2. 目录与文件所有权

| 路径 | 所有者 | 内容 |
| --- | --- | --- |
| `scripts/core/` | 骨架/服务 | EventBus、Services、GameRoot、PlatformAdapter、SaveService、AssetService、AudioService、App |
| `scripts/config/` | 配置 | parts、ship、levels、tuning、strings |
| `scripts/game/` | 玩法 | AdService、PowerupService、LevelController、SlotNode、PartItem、DragController |
| `scripts/ui/` | 界面 | UIKit、theme、ViewRouter、各 View |
| `scripts/fx/` | 演出 | TakeoffSequence、ScreenShake |
| `res/` | 资源 | parts、ui、bg、story、audio（Bundle `game-assets`） |
| `tools/` | 工具 | process_parts.py、synth_audio.py |

## 3. 配置类型（`scripts/config/`）

```ts
// parts.ts
export interface PartDef { id: string; name: string; systemId: string; desc: string; size: number; }
export const PARTS: Record<string, PartDef>;      // key = id
export const PART_IDS: string[];                  // 顺序即图鉴顺序
export function partSpritePath(id: string): string; // 'parts/part_<id>/spriteFrame'
export function partMaskPath(id: string): string;   // 'parts/part_<id>_mask/spriteFrame'

// ship.ts
export interface SlotDef { id: string; partId: string; x: number; y: number; hitW: number; hitH: number; }
export interface SystemDef { id: string; name: string; desc: string; slots: SlotDef[]; }
export const SYSTEMS: Record<string, SystemDef>;
export const SYSTEM_ORDER: string[];               // 8 个系统的解锁顺序

// levels.ts
export interface LevelStep { partIds: string[]; }
export interface LevelDef {
  id: string; index: number; systemId: string; steps: LevelStep[];
  timeLimit: number; star3: number; star2: number;   // star3/star2 为剩余秒数阈值
  reviveLimit: number; showMask: boolean; maskOpacity: number;
  wrongPlacement: 'stay' | 'bounce';
  story: string;
}
export const LEVELS: LevelDef[];
export const LEVEL_ORDER: string[];

// tuning.ts
export type PowerupId = 'hint' | 'addTime' | 'assist' | 'skip';
export const TUNING: {
  initialPowerups: Record<PowerupId, number>;
  addTimeSeconds: number; reviveSeconds: number; urgentThreshold: number;
  hintDuration: number; snapDuration: number; lockFlashDuration: number; wrongShakeDuration: number;
};

// strings.ts
export const STRINGS: Record<string, string>;
```

## 4. 内容数据（8 系统 × 6 零件 = 48 零件）

系统解锁顺序与零件（id / 中文名）：

| 系统 id | 系统名 | 零件（按槽位 1→6 顺序） |
| --- | --- | --- |
| `hull` | 龙骨与船体 | keel_beam 龙骨梁 / bow_cone 船首锥 / stern_block 船尾段 / rib_frame 肋框 / hull_plate 船体蒙皮 / hull_rivet 铆接板 |
| `engine` | 推进引擎 | engine_mount 引擎支架 / engine_core 引擎核心 / turbine 涡轮 / fuel_pipe 燃料管 / nozzle 喷口 / exhaust_ring 排气环 |
| `cabin` | 舷窗与舱门 | cabin_panel 舱壁板 / window_frame 窗框 / porthole 舷窗 / hatch_door 舱门 / airlock_seal 气密圈 / ladder 舷梯 |
| `fuel` | 燃料系统 | fuel_tank 燃料罐 / fuel_valve 阀门 / fuel_pump 燃料泵 / pressure_gauge 压力表 / coolant_pipe 冷却管 / fuel_cap 加油口 |
| `armor` | 装甲外壳 | armor_plate 装甲板 / shield_emitter 护盾发生器 / bumper 缓冲块 / heat_shield 隔热罩 / armor_bolt 装甲螺栓 / wing_fin 尾翼 |
| `bridge` | 舰桥 | bridge_console 控制台 / pilot_seat 驾驶座椅 / monitor 显示屏 / control_lever 操纵杆 / bridge_dome 舰桥穹顶 / antenna_mast 天线桅 |
| `life` | 维生系统 | oxygen_tank 氧气罐 / air_filter 空气滤芯 / water_recycler 水循环器 / grow_light 植物灯 / med_pod 医疗舱 / heater 加热器 |
| `nav` | 导航与通信 | radar_dish 雷达天线 / nav_gyro 陀螺仪 / star_map 星图仪 / radio_unit 电台 / beacon 信标 / thruster_rcs 姿态推进器 |

槽位布局：每个系统一块独立装配板，板中心为坐标原点，3 列 × 2 行，槽位 id 为 `<systemId>_slot_1` … `<systemId>_slot_6`。

| 槽位序号 | x | y |
| --- | --- | --- |
| 1 | -160 | 95 |
| 2 | 0 | 95 |
| 3 | 160 | 95 |
| 4 | -160 | -95 |
| 5 | 0 | -95 |
| 6 | 160 | -95 |

命中尺寸统一 `hitW = 120`、`hitH = 120`。零件显示边长 `size = 104`。

关卡（每关 3 个工序，每工序 2 个零件，对应槽位 1-2 / 3-4 / 5-6）：

| 关卡 | 系统 | timeLimit | star3 | star2 | showMask | maskOpacity |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | hull | 60 | 30 | 15 | true | 0.55 |
| 2 | engine | 65 | 32 | 16 | true | 0.55 |
| 3 | cabin | 70 | 35 | 17 | true | 0.4 |
| 4 | fuel | 75 | 37 | 18 | true | 0.4 |
| 5 | armor | 80 | 40 | 20 | true | 0.25 |
| 6 | bridge | 85 | 42 | 21 | true | 0.25 |
| 7 | life | 90 | 45 | 22 | false | 0 |
| 8 | nav | 100 | 50 | 25 | false | 0 |

每关 `reviveLimit = 1`、`wrongPlacement = 'stay'`。

关卡开场故事文本（`story`）：

1. 飞船坠落在这颗陌生星球。龙骨断裂，船体千疮百孔，先把它扶正。
2. 引擎熄火已久。重新点燃它，我们才有离开这里的可能。
3. 舱门变形，舷窗碎裂。给船员一个能呼吸的空间。
4. 燃料泄漏了一路。封住每一个接口。
5. 大气层会撕裂裸露的船体。披上装甲。
6. 舰桥一片漆黑。重新接上控制台，让飞船听你指挥。
7. 维生系统停摆。氧气、水、温暖，一样都不能少。
8. 导航失灵，星图空白。找到回家的方向。

结语：引擎轰鸣，飞船离开地面。无论前方是什么，我们已经在路上。

阶段 1 只实现前 3 关可玩；配置里 8 关数据一次写全，后续只需补素材。

## 5. 布局常量（`scripts/ui/theme.ts`）

设计分辨率 640 × 960，固定宽度适配。

| 区域 | 位置 |
| --- | --- |
| HUD 区 | 顶部，高 96 |
| 装配板（board） | 中心 (320, 520)，尺寸 560 × 460 |
| 托盘（tray） | 中心 (320, 130)，尺寸 600 × 200 |
| 拖拽层（dragLayer） | 全屏，位于所有 UI 之上 |

色板：背景深空蓝 `#0B1026`，面板底 `#141C3D`，主色青 `#3FD6E0`，强调橙黄 `#FFB84D`，正确绿 `#4BE38A`，错误红 `#FF5A6E`，文本主色 `#EAF2FF`，文本次色 `#8FA3C8`。

## 6. EventBus（`scripts/core/EventBus.ts`）

自建 `EventTarget` 实例 + 类型化包装。事件表固定如下：

```ts
export interface GameEvents {
  'app:view': { view: ViewId };
  'app:settings': { bgm: boolean; sfx: boolean; vibrate: boolean; volume: number };
  'app:save': {};
  'app:progress': {};              // 关卡解锁或星级变化
  'assets:progress': { progress: number };
  'assets:ready': {};
  'assets:error': { message: string };
  'codex:unlocked': { partId: string };
}
export type ViewId = 'loading' | 'home' | 'levelSelect' | 'game' | 'codex';
export const bus: { on<K extends keyof GameEvents>(type: K, cb: (p: GameEvents[K]) => void, target?: unknown): void;
                  off<K extends keyof GameEvents>(type: K, cb: (p: GameEvents[K]) => void, target?: unknown): void;
                  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void; };
```

## 7. 服务（`scripts/core/`）

```ts
// PlatformAdapter.ts
export class PlatformAdapter {
  isMiniGame(): boolean; isWeChat(): boolean; isDouyin(): boolean;
  vibrateShort(): void;                      // 不可用时静默
  share(payload?: { title?: string; imageUrl?: string }): void;   // 占位，不抛异常
}

// SaveService.ts
export interface SettingsData { bgm: boolean; sfx: boolean; vibrate: boolean; volume: number; }
export interface SaveData {
  version: number;
  stars: Record<string, number>;            // levelId -> 1..3
  unlockedIndex: number;                     // 已解锁的最大关卡序号（从 0 起）
  codex: string[];                           // 已解锁零件 id
  powerups: Record<PowerupId, number>;
  settings: SettingsData;
}
export class SaveService { get(): SaveData; update(mutator: (d: SaveData) => void): void; reset(): void; }

// AssetService.ts
export class AssetService {
  loadBundle(onProgress: (p: number) => void): Promise<void>;   // 失败时 reject
  preload(paths: string[]): Promise<void>;                        // 预加载并缓存
  getSpriteFrame(path: string): SpriteFrame | null;              // 仅从缓存同步取
  getAudioClip(path: string): AudioClip | null;
  release(paths: string[]): void;                                // 成对释放
}

// AudioService.ts
export type SfxId = 'click' | 'pick' | 'drop' | 'correct' | 'wrong' | 'step' | 'tick' | 'win' | 'fail' | 'takeoff' | 'engine';
export class AudioService {
  init(): void;
  playSfx(id: SfxId): void;
  playBgm(): void; stopBgm(): void;
  applySettings(s: SettingsData): void;
}

// AdService.ts（位于 scripts/game/）
export type AdResult = 'Completed' | 'Cancelled' | 'Failed';
export interface AdProvider { showRewarded(placement: string): Promise<AdResult>; }
export class AdService {
  setProvider(p: AdProvider): void;
  requestRewarded(placement: string): Promise<AdResult>;   // 内部做单次发奖令牌去重
  isProduction(): boolean;                                  // 正式平台模式
}
```

`services()` 单例（`scripts/core/Services.ts`）：

```ts
export interface Services { platform: PlatformAdapter; save: SaveService; assets: AssetService; audio: AudioService; ads: AdService; }
export function initServices(): Services;
export function services(): Services;   // 未初始化时抛错
```

## 8. 玩法接口（`scripts/game/LevelController.ts`）

```ts
export interface LevelSnapshot {
  levelId: string; systemId: string; stepIndex: number; totalSteps: number;
  remaining: number; timeLimit: number; urgent: boolean;
  powerups: Record<PowerupId, number>; reviveLeft: number;
}
export interface LevelEvents {
  'snapshot': LevelSnapshot;                       // 状态变化即推送
  'part-placed': { partId: string; slotId: string; correct: boolean };
  'part-locked': { partId: string; slotId: string };
  'step-advanced': { stepIndex: number; totalSteps: number };
  'hint': { partId: string; slotId: string };
  'won': { levelId: string; stars: number; remaining: number; newParts: string[]; skipped: boolean };
  'failed': { levelId: string; canRevive: boolean };
  'revived': { remaining: number };
  'ad-result': { placement: string; result: 'Completed' | 'Cancelled' | 'Failed' };
}
export class LevelController {
  constructor(board: Node, tray: Node, dragLayer: Node);
  on<K extends keyof LevelEvents>(type: K, cb: (p: LevelEvents[K]) => void, target?: unknown): void;
  off<K extends keyof LevelEvents>(type: K, cb: (p: LevelEvents[K]) => void, target?: unknown): void;
  start(levelId: string): Promise<void>;   // 预加载本关资源后开始计时
  pause(): void; resume(): void;
  usePowerup(id: PowerupId): void;          // 内部处理额度与广告
  revive(): void;                           // 走广告
  retry(): void;                            // 重新开始本关
  skip(): void;                             // 走广告，直接完成
  getSnapshot(): LevelSnapshot;
  dispose(): void;
}
```

## 9. 界面接口（`scripts/ui/`）

```ts
export interface View { readonly id: ViewId; readonly node: Node; show(params?: unknown): void; hide(): void; dispose(): void; }
export class ViewRouter {
  constructor(root: Node);
  register(view: View): void;
  show(id: ViewId, params?: unknown): void;
  current(): View | null;
}
export function startApp(uiRoot: Node, bgLayer: Node, dragLayer: Node): void;  // 位于 scripts/core/App.ts
```

`GameRoot`（场景唯一组件）职责：设置设计分辨率、创建 `bgLayer` / `uiRoot`（含 `SafeArea` + `Widget`）/ `dragLayer`、调用 `initServices()`、调用 `startApp()`。

## 10. UIKit（`scripts/ui/UIKit.ts`）

```ts
export function createNode(name: string, parent?: Node | null): Node;
export function setSize(node: Node, w: number, h: number): void;
export function setAnchor(node: Node, ax: number, ay: number): void;
export function setPos(node: Node, x: number, y: number): void;
export function addSprite(node: Node, frame: SpriteFrame | null, opts?: { color?: Color; opacity?: number }): Sprite;
export function addLabel(node: Node, text: string, opts?: { fontSize?: number; color?: Color; bold?: boolean; hAlign?: number; vAlign?: number; lineHeight?: number; overflow?: number; width?: number; height?: number }): Label;
export function addRoundedRect(node: Node, w: number, h: number, radius: number, color: Color, opts?: { opacity?: number; strokeColor?: Color; strokeWidth?: number }): Graphics;
export function addButton(node: Node, onClick: () => void, opts?: { scaleOnPress?: boolean }): Button;
export function bringToFront(node: Node): void;
```

`addButton` 内部复用 `assets/scripts/ButtonScaler.ts`（导入路径 `../../../scripts/ButtonScaler`）。

## 11. 资源命名

| 类型 | 路径（相对 Bundle 根） |
| --- | --- |
| 零件贴图 | `parts/part_<id>.png` → SpriteFrame `parts/part_<id>/spriteFrame` |
| 零件剪影 | `parts/part_<id>_mask.png` → SpriteFrame `parts/part_<id>_mask/spriteFrame` |
| 音效 | `audio/sfx_<SfxId>.wav` → AudioClip `audio/sfx_<SfxId>` |
| BGM | `audio/bgm_space.wav` → AudioClip `audio/bgm_space` |
| 背景 | `bg/bg_space.png`、`bg/bg_board.png` |
| 界面 | `ui/panel.png`、`ui/btn_primary.png`、`ui/btn_secondary.png`、`ui/icon_hint.png`、`ui/icon_addtime.png`、`ui/icon_assist.png`、`ui/icon_skip.png`、`ui/icon_pause.png`、`ui/icon_star_on.png`、`ui/icon_star_off.png`、`ui/icon_lock.png` |
| 故事插画 | `story/story_open.png`、`story/story_end.png` |
