# Tasks

> 状态说明：`[x]` 已完成并静态验证；`[ ]` 需要你在编辑器或真机里操作（我无法代做）。
> 静态验证结论：类型检查 `assets/game` 下 0 错误；checklist 39 条中 33 条 PASS、1 条 FAIL（Bundle 未配置）、5 条 BLOCKED（需运行时）。

## 需要你操作的 3 件事（做完游戏才能跑起来）

- [ ] **操作 A**：用 Cocos Creator 3.8.8 打开工程（首次打开会重新生成 `temp/tsconfig.cocos.json`，当前该文件里的 `db://assets/*` 仍指向旧工程 `ui-demos`）。
- [ ] **操作 B**：资源管理器选中 `assets/game/res` → Inspector 勾 **Is Bundle**，Bundle Name 填 `game-assets`。
- [ ] **操作 C**：项目设置 → 构建发布 → Included Scenes 只保留 `assets/game/scenes/game.scene`，移除 `home.scene`。

## 阶段 1：核心闭环

- [x] Task 1: 建立工程骨架与约定
  - [x] SubTask 1.1: 目录结构（`scenes`、`scripts/{core,config,game,ui,fx}`、`res/{parts,ui,bg,story,audio}`、`tools`）
  - [x] SubTask 1.2: `scripts/ui/theme.ts`
  - [x] SubTask 1.3: `scripts/ui/UIKit.ts`
  - [x] SubTask 1.4: `scripts/core/EventBus.ts`
  - [x] SubTask 1.5: `scripts/core/Services.ts` + `scripts/core/GameRoot.ts`
  - [x] SubTask 1.6: `assets/game/scenes/game.scene` 已生成（Canvas + Camera + GameRoot 节点），脚本 meta 的压缩 UUID 已自算校验。若编辑器打开后 GameRoot 组件显示丢失，删掉该场景按操作 A 手工重建即可

- [x] Task 2: 平台适配与基础服务
  - [x] SubTask 2.1: `scripts/core/PlatformAdapter.ts`
  - [x] SubTask 2.2: `scripts/core/SaveService.ts`
  - [x] SubTask 2.3: `scripts/core/AssetService.ts`
  - [x] SubTask 2.4: `scripts/core/AudioService.ts`
  - [x] SubTask 2.5: `scripts/game/AdService.ts`（含 `MockAdProvider`、`AD_DEV_OVERRIDE`）
  - [ ] SubTask 2.6: Bundle 配置 — 见「操作 B」

- [x] Task 3: 配置数据层
  - [x] SubTask 3.1: `scripts/config/parts.ts`（48 零件）
  - [x] SubTask 3.2: `scripts/config/ship.ts`（8 系统 × 6 槽位）
  - [x] SubTask 3.3: `scripts/config/levels.ts`（8 关 × 3 工序）
  - [x] SubTask 3.4: `scripts/config/tuning.ts`
  - [x] SubTask 3.5: `scripts/config/strings.ts`
  - [x] SubTask 3.6: `parts.ts` / `levels.ts` 头部「如何新增」注释

- [x] Task 4: 素材流水线与素材
  - [x] SubTask 4.1: `tools/process_parts.py`
  - [x] SubTask 4.2: 48 个零件原图全部生成（`tools/raw/parts/`）
  - [x] SubTask 4.3: 流水线校验 48/48 通过（`tools/raw/parts_report.json`）
  - [x] SubTask 4.4: `tools/synth_audio.py`，12 个音频已生成到 `res/audio/`
  - [x] SubTask 4.5: 背景 2 张 + 图标 8 张

- [x] Task 5: 核心装配玩法
  - [x] SubTask 5.1: `scripts/game/SlotNode.ts`
  - [x] SubTask 5.2: `scripts/game/PartItem.ts`
  - [x] SubTask 5.3: `scripts/game/DragController.ts`
  - [x] SubTask 5.4: `scripts/game/LevelController.ts`
  - [x] SubTask 5.5: `scripts/game/PowerupService.ts`
  - [x] SubTask 5.6: 正确/错误反馈（音效、闪光、红描边、振动）

- [x] Task 6: 关卡流程 UI
  - [x] SubTask 6.1: `scripts/ui/LoadingView.ts`
  - [x] SubTask 6.2: `scripts/ui/HomeView.ts`
  - [x] SubTask 6.3: `scripts/ui/LevelSelectView.ts`（阶段 2 已替换为飞船进度图）
  - [x] SubTask 6.4: `scripts/ui/GameHud.ts`
  - [x] SubTask 6.5: `scripts/ui/ResultView.ts`
  - [x] SubTask 6.6: `scripts/ui/PauseView.ts` + `SettingsView.ts`
  - [x] SubTask 6.7: `scripts/ui/CodexView.ts`

- [ ] Task 7: 阶段 1 联调与验证
  - [x] SubTask 7.1: 3 关闭环代码已打通（拖拽、限时、结算、存档、下一关）
  - [x] SubTask 7.2: 类型检查已执行，`assets/game` 下 0 错误（引擎声明自身约 106 条噪音）。编辑器重新生成 tsconfig 后建议再跑一次
  - [ ] SubTask 7.3: 编辑器预览 + 微信开发者工具跑通 — 需要你操作
  - [x] SubTask 7.4: 联调修复已完成（广告三态提示、跳过道具行为统一、STRINGS 补齐、按钮点击音效）

## 阶段 2：叙事与起飞

- [x] Task 8: 飞船分系统与 8 关内容
  - [x] SubTask 8.1: 8 系统与 48 槽位布局已定稿（3×2 装配板，坐标在 `config/ship.ts`）。飞船外观尚未经你确认，进度图是代码绘制的分区船形
  - [x] SubTask 8.2: 48 个零件素材全部产出并通过校验
  - [x] SubTask 8.3: 8 关配置、故事文本与结语已写全
  - [x] SubTask 8.4: 故事插画 `story_open.png` / `story_end.png`

- [x] Task 9: 工序化装配与叙事包装
  - [x] SubTask 9.1: 步骤化投放与步骤完成反馈
  - [x] SubTask 9.2: `scripts/ui/StoryView.ts`（含开场插画）
  - [x] SubTask 9.3: 飞船修复进度图（`LevelSelectView` 已重写）
  - [x] SubTask 9.4: 蓝图图鉴（未解锁显示剪影与「???」）

- [x] Task 10: 起飞演出
  - [x] SubTask 10.1: `scripts/fx/TakeoffSequence.ts`（倒数、点火、升空、尾焰、拖尾）
  - [x] SubTask 10.2: `scripts/fx/ScreenShake.ts`
  - [x] SubTask 10.3: 简版/完整版按关卡切换；最后一关播完整版并显示结语（`scripts/ui/EpilogueView.ts`）

- [ ] Task 11: 阶段 2 验证
  - [x] SubTask 11.1: 8 关静态前提已核对（48 零件资源齐全、关卡与槽位自洽、末关走完整演出）
  - [ ] SubTask 11.2: 微信开发者工具真机验证 — 需要你操作
  - [ ] SubTask 11.3: 主包与 `game-assets` 体积记录 — 需要构建后才能记录

## 阶段 3：上架准备（不在 v1 范围）

- [ ] Task 12: 广告接入与上架合规（占位，等你提供广告代码与账号）
  - [ ] SubTask 12.1: 微信激励视频 Provider 实现与真机验证
  - [ ] SubTask 12.2: 广告位配置、失败与取消路径验证、单次发奖保护验证
  - [ ] SubTask 12.3: 分享、隐私合规、审核清单

# Task Dependencies

- Task 2 依赖 Task 1（已完成）
- Task 3 依赖 Task 1（已完成）
- Task 4 依赖 Task 3（已完成）
- Task 5 依赖 Task 2、Task 3、Task 4（已完成）
- Task 6 依赖 Task 2、Task 3（已完成）
- Task 7 依赖 Task 5、Task 6（静态部分已完成，运行验证待你操作）
- Task 8 依赖 Task 7（已完成）
- Task 9 依赖 Task 8（已完成）
- Task 10 依赖 Task 9（已完成）
- Task 11 依赖 Task 10（静态部分已完成）
- Task 12 依赖 Task 11，以及你提供的广告代码与平台账号

# 已知偏差与待确认

- 新增一关除了改 `config/levels.ts`，还需要在 `ui/theme.ts` 的 `shipMap.sections` 补一条分区几何常量（常量表，不是逻辑代码）。
- 契约扩展：`LevelEvents` 增加了 `ad-result` 事件与 `won.skipped` 字段，已同步写入 spec.md。
- 新增文件 `scripts/ui/EpilogueView.ts`（结语界面），契约 §2 的文件清单未列出。
- 8 个系统的装配板统一为 3×2 网格，飞船外观尚未经你确认。
