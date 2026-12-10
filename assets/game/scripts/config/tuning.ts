/**
 * 数值表（scripts/config/tuning.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 * 跨文件魔法数字一律集中在这里，不允许在玩法/界面代码里散落常量。
 */

/** 道具 id（不提供跳关：必须装好本关零件才能进入下一关） */
export type PowerupId = 'hint' | 'addTime' | 'assist';

/** 全局数值 */
export const TUNING: {
  initialPowerups: Record<PowerupId, number>;
  addTimeSeconds: number;
  reviveSeconds: number;
  urgentThreshold: number;
  hintDuration: number;
  snapDuration: number;
  lockFlashDuration: number;
  wrongShakeDuration: number;
} = {
  // 新存档的初始道具额度
  initialPowerups: { hint: 3, addTime: 2, assist: 1 },
  // 加时道具每次增加的秒数
  addTimeSeconds: 20,
  // 复活后增加的秒数
  reviveSeconds: 30,
  // 剩余时间低于该值进入紧迫状态（警示色 + 滴答音效）
  urgentThreshold: 10,
  // 提示高亮的持续秒数
  hintDuration: 2.5,
  // 吸附到槽位中心的补间秒数
  snapDuration: 0.12,
  // 正确锁定绿色闪光的持续秒数
  lockFlashDuration: 0.35,
  // 错误放置抖动的持续秒数
  wrongShakeDuration: 0.25,
};
