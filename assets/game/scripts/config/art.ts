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

export const LEVEL_ART: Record<string, LevelArt> = {
    hull: { bg: 'bg/bg_hull/spriteFrame', accent: '#FFB84D' },
    engine: { bg: 'bg/bg_engine/spriteFrame', accent: '#FF7A3D' },
    cabin: { bg: 'bg/bg_cabin/spriteFrame', accent: '#7FE8FF' },
    fuel: { bg: 'bg/bg_fuel/spriteFrame', accent: '#8AFFB0' },
    armor: { bg: 'bg/bg_armor/spriteFrame', accent: '#9AB0D8' },
    bridge: { bg: 'bg/bg_bridge/spriteFrame', accent: '#8A7BFF' },
    life: { bg: 'bg/bg_life/spriteFrame', accent: '#4BE38A' },
    nav: { bg: 'bg/bg_nav/spriteFrame', accent: '#6AA8FF' },
    nest: { bg: 'bg/bg_nest/spriteFrame', accent: '#C46AFF' },
    gate: { bg: 'bg/bg_gate/spriteFrame', accent: '#FFD98A' },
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
