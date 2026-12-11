# 星际修船匠

微信小游戏，Cocos Creator 3.8.8 + TypeScript。

货运船「归雁号」坠毁在棘原星，修船匠阿岚必须把散落在十个区域里的船体零件拖回破损的船体。
关卡由章节程序化生成：10 章 × 24 关 = 240 关，每关 6~10 个零件；
零件一进关就堆在一起，船体上的破口只显示尺寸线索，外星生物会随时间逼近。
装好本关全部零件才会解锁下一关，船体也会随之点亮。

## 玩法

- 从下方堆叠的零件里拖出零件，放进破损船体上尺寸合适的破口。
- 放对累积连击，每 3 连击奖励 1 秒；放错按关卡扣时并清零连击。
- 剩余时间决定星级；时间归零失败，可看广告复活一次。
- 失败面板没有跳关，只能复活、重试或回营地。

## 目录

- `assets/game/scripts/core/`：启动、资源、存档、事件总线；`rules.ts` / `levelgen.ts` 是纯逻辑
- `assets/game/scripts/config/`：零件、系统零件池、章节、文案等纯数据
- `assets/game/scripts/game/`：拖拽、槽位、零件、关卡控制、道具
- `assets/game/scripts/ui/`：全部代码界面（主页营地、关卡选择、游戏、图鉴）
- `assets/game/scripts/fx/`：起飞演出与威胁层
- `assets/game/res/`：运行时资源 Bundle（`game-assets`）

更详细的开发约定见 [AGENTS.md](AGENTS.md)。

## 常用命令

```powershell
# 类型检查
npx -y -p typescript@5.6.3 tsc --noEmit -p tsconfig.json

# 纯逻辑单测
powershell -File tools/test-rules.ps1

# 重新生成营地主页 / 关卡背景 / 特效 / UI
python tools/gen_art.py

# 重新生成新增零件原图并处理
python tools/gen_parts_extra.py
python tools/process_parts.py --in tools/raw/extra_parts --out assets/game/res/parts

# 重新合成音频
python tools/synth_audio.py --out assets/game/res/audio

# 给新资源补 .meta
python tools/gen_meta.py

# 出微信包
powershell -File tools/build-wechat.ps1
```
