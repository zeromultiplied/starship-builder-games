/**
 * 关卡美术配置（config/art.ts）
 *
 * 纯数据：只放路径与色值字符串，不 import 'cc'。
 * 关卡背景按需加载，进入某关只占一张 640×960 的显存，离开时释放。
 */

export interface LevelArt {
    /** Bundle 内的背景路径（SpriteFrame 子资源） */
    readonly bg: string;
    /** 该关的主题色，用于地图分区高亮与图鉴徽章底色 */
    readonly accent: string;
}

/**
 * 关卡背景：key 与 CHAPTERS.regionSystemId 对应。
 * 前 8 章用 8 个系统的场景，第 9 章「暗潮巢穴」与第 10 章「归途星门」是独立场景
 * （bg_nest / bg_gate），此前缺 key 会掉进 FALLBACK，导致最后两章显示太空背景。
 */
export const LEVEL_ART: Record<string, LevelArt> = {
    hull: { bg: 'bg/bg_hull/spriteFrame', accent: '#FFB84D' },
    engine: { bg: 'bg/bg_engine/spriteFrame', accent: '#FF7A3D' },
    cabin: { bg: 'bg/bg_cabin/spriteFrame', accent: '#7FE8FF' },
    fuel: { bg: 'bg/bg_fuel/spriteFrame', accent: '#8AFFB0' },
    armor: { bg: 'bg/bg_armor/spriteFrame', accent: '#9AB0D8' },
    bridge: { bg: 'bg/bg_bridge/spriteFrame', accent: '#8A7BFF' },
    life: { bg: 'bg/bg_life/spriteFrame', accent: '#4BE38A' },
    nav: { bg: 'bg/bg_nav/spriteFrame', accent: '#6AA8FF' },
    // 巢穴：锈蚀铁与暗红兽群的压迫感，用工作台的暖锈色而不是霓虹
    nest: { bg: 'bg/bg_nest/spriteFrame', accent: '#C97A48' },
    // 星门：充能完毕的主色青光，是全篇唯一的「出口」色
    gate: { bg: 'bg/bg_gate/spriteFrame', accent: '#3FD6E0' },
};

const FALLBACK: LevelArt = { bg: 'bg/bg_space/spriteFrame', accent: '#3FD6E0' };

export function levelArt(systemId: string): LevelArt {
    return LEVEL_ART[systemId] ?? FALLBACK;
}

/**
 * 剧情插画从关卡背景上裁一块（原图左上角为原点）：
 * 取中景地标（残骸 / 试车台 / 穹顶都在 320~760 这一段），正好是 640×440 的宽幅。
 */
export const STORY_CROP = { x: 0, y: 320, width: 640, height: 440 } as const;
