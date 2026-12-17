/**
 * 存档进度统计（scripts/core/progress.ts）
 *
 * 纯逻辑，禁止 import 'cc'：营地主页的仪表、星图的章节行与顶部总进度都从这里取数，
 * 不允许界面各自再遍历一遍存档 —— 一个数值只能有一个来源（AGENTS 约定）。
 *
 * 口径：
 *   - 通关 = 该关星数 > 0（存档只会记录 >= 1 星的结果）
 *   - 三星箱位 = 该关星数 >= 3
 *   - 星章 = 星数之和，每关上限 3
 * 统计只读存档，不读运行时状态，因此可以脱离编辑器用单测验证。
 */

import { LEVELS_PER_CHAPTER } from '../config/levels';
import { LEVELS } from './levelgen';

/** 统计只需要存档里的这两个字段，界面把自己的 SaveData 传进来即可 */
export interface ProgressSave {
    readonly stars: Record<string, number>;
    readonly unlockedIndex: number;
}

export interface ChapterStats {
    /** 已通关箱数 */
    cleared: number;
    /** 已获得星章总数 */
    stars: number;
    /** 三星箱位数 */
    threeStar: number;
}

function emptyStats(): ChapterStats {
    return { cleared: 0, stars: 0, threeStar: 0 };
}

/** 单章统计：越界的章节返回全 0，不抛异常 */
export function chapterStats(save: ProgressSave, chapterIndex: number): ChapterStats {
    const stats = emptyStats();
    if (!Number.isFinite(chapterIndex) || chapterIndex < 0) {
        return stats;
    }
    const start = Math.floor(chapterIndex) * LEVELS_PER_CHAPTER;
    for (let i = 0; i < LEVELS_PER_CHAPTER; i++) {
        const level = LEVELS[start + i];
        if (level === undefined) {
            continue;
        }
        const value = save.stars[level.id] ?? 0;
        if (value <= 0) {
            continue;
        }
        stats.cleared += 1;
        stats.stars += value;
        if (value >= 3) {
            stats.threeStar += 1;
        }
    }
    return stats;
}

/** 全船统计（240 关） */
export function overallStats(save: ProgressSave): ChapterStats {
    const stats = emptyStats();
    for (let i = 0; i < LEVELS.length; i++) {
        const value = save.stars[LEVELS[i].id] ?? 0;
        if (value <= 0) {
            continue;
        }
        stats.cleared += 1;
        stats.stars += value;
        if (value >= 3) {
            stats.threeStar += 1;
        }
    }
    return stats;
}

/** 船体完整度 0~1：已修复箱数 / 总箱数 */
export function hullRatio(save: ProgressSave): number {
    if (LEVELS.length === 0) {
        return 0;
    }
    return overallStats(save).cleared / LEVELS.length;
}

/** 当前可打的箱序号（0 起，收敛到合法范围） */
export function unlockedLevelIndex(save: ProgressSave): number {
    const raw = Number.isFinite(save.unlockedIndex) ? Math.floor(save.unlockedIndex) : 0;
    return Math.min(Math.max(0, raw), Math.max(0, LEVELS.length - 1));
}

/** 当前所属章节序号 */
export function currentChapterIndex(save: ProgressSave): number {
    const level = LEVELS[unlockedLevelIndex(save)];
    return level === undefined ? 0 : level.chapterIndex;
}
