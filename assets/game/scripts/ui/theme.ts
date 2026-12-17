import { Color } from 'cc';

function hex(value: string): Color {
    return Color.fromHEX(new Color(), value);
}

/**
 * 布局与视觉常量的唯一集中地。其他文件不得再出现布局魔法数字。
 * 坐标系：设计分辨率 640×960，原点在屏幕左下角，y 轴向上。
 *
 * 设计语言（阶段 A 落地）：
 *   - 冷色铁灰面板 panelIron #16203B + 边 #2A4570；暖色便签/木质面板 panelWarm #2A1E18 + 边 #C97A48
 *   - 锈色 rust #8A5A3C 只用在小面积点缀（铆钉、胶带压边）
 *   - 主色青 primary、强调橙 accent、正确绿 correct、错误红 wrong
 *   - 字号梯度固定为 56 / 44 / 36 / 28 / 24 / 20 / 16，不再出现中间值
 *   - 触控目标最小 72×72 设计像素（约 42pt），零件命中区按 1.35 倍放宽
 * 语义名称保持不变（bg / panel / textPrimary …），避免大面积改调用点。
 */
export const THEME = {
    design: { width: 640, height: 960 },

    color: {
        /** 页面底色 bgDeep */
        bg: hex('#070C1B'),
        /** 铁灰面板 panelIron */
        panel: hex('#16203B'),
        /** 更深的凹陷底色（旧的深面板，仍被 HUD / 槽位使用） */
        panelDeep: hex('#0A1224'),
        panelRaised: hex('#1B2A50'),
        /** 铁灰面板的边线 #2A4570 */
        line: hex('#2A4570'),
        primary: hex('#3FD6E0'),
        primaryDeep: hex('#177F92'),
        accent: hex('#FFB84D'),
        accentDeep: hex('#8A5A18'),
        gold: hex('#FFD98A'),
        violet: hex('#8A7BFF'),
        /** 锈色：铆钉、胶带压边等小面积点缀 */
        rust: hex('#8A5A3C'),
        /** 暖色面板（便签 / 卡片）与它的边 */
        panelWarm: hex('#2A1E18'),
        panelWarmEdge: hex('#C97A48'),
        correct: hex('#4BE38A'),
        wrong: hex('#FF5A6E'),
        textPrimary: hex('#EAF2FF'),
        textSecondary: hex('#9AAECB'),
        textDim: hex('#6B7F9E'),
        /** 面板外阴影 */
        shadow: hex('#03060F'),
        /** 2px 内高光 */
        highlight: hex('#C8DCF6'),
    },

    fontSize: {
        hero: 56,
        display: 44,
        title: 36,
        heading: 28,
        body: 24,
        caption: 20,
        tiny: 16,
        micro: 16,
    },

    radius: {
        panel: 20,
        button: 28,
        slot: 14,
        chip: 10,
    },

    spacing: {
        xs: 8,
        sm: 12,
        md: 20,
        lg: 32,
        xl: 48,
    },

    /** 触控：最小可点尺寸与零件命中区倍数 */
    touch: {
        min: 72,
        partHitScale: 1.35,
    },

    /** 动效：页面转场统一 0.25s，新页从下方 24px 上移 + 淡入（返回反向） */
    motion: {
        pageTransition: 0.25,
        pageOffset: 24,
    },

    hud: { x: 320, y: 912, width: 640, height: 96 },
    board: { x: 320, y: 545, width: 560, height: 450 },
    tray: { x: 320, y: 145, width: 600, height: 260 },
    dragLayer: { x: 320, y: 480, width: 640, height: 960 },

    // 3.8 的 Node 没有 zIndex，这里是 setSiblingIndex 用的层级顺序约定
    zIndex: {
        bg: 0,
        content: 10,
        hud: 20,
        popup: 100,
        drag: 200,
        toast: 300,
    },
};
