/**
 * 营地主页（scripts/ui/HomeView.ts）
 *
 * 结构（自上而下）：三个仪表盘（船体完整度 / 手册进度 / 今日印章）→ 打捞箱卡片（点箱子直接进当前箱）
 * → 次级「继续上次」→ 阿岚的日志便签（-2° 旋转 + 顶部胶带）→ 底部四个标签。
 * 打捞箱是主入口：整张卡片可点，直接进入当前解锁的那一箱；老玩家想复核进度走底部「星图」。
 *
 * 数据口径：只展示存档里真实存在的数据，统计统一走 core/progress.ts。
 *   - 船体完整度：已修复（有星）的箱数 / 240
 *   - 手册进度：已解锁零件数 / 零件总数
 *   - 今日印章：每日印章系统尚未实现，仪表保留位置但不填数字（显示「—」）
 * 背景是阿岚在棘原星的营地（圆窗外的异星夜空 + 工作台），按需加载、离开释放。
 */

import {
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Sprite,
    VerticalTextAlignment,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, FIELD_LOGS, LEVELS_PER_CHAPTER } from '../config/levels';
import { PART_IDS } from '../config/parts';
import { STRINGS } from '../config/strings';
import { LEVELS } from '../core/levelgen';
import {
    chapterStats,
    currentChapterIndex,
    hullRatio,
    unlockedLevelIndex,
} from '../core/progress';
import { services } from '../core/Services';
import { THEME } from './theme';
import {
    addButton,
    addLabel,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import type { CodexParams } from './CodexView';
import type { GameParams } from './GameView';
import { SettingsView } from './SettingsView';
import {
    createFullScreen,
    createIronPanel,
    createTape,
    place,
    TextButton,
    UI_ASSET,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;

/** 仪表：三块并排，宽度按 640 / 3 预留间距 */
const GAUGE_WIDTH = 184;
const GAUGE_HEIGHT = 178;
const GAUGE_STEP = 208;
const GAUGE_Y = THEME.design.height - 16 - GAUGE_HEIGHT / 2;
const GAUGE_TITLE_Y = GAUGE_HEIGHT / 2 - 26;
const DIAL_Y = 6;
/** 环形刻度：外圈半径与刻度长度 */
const DIAL_OUTER = 46;
const DIAL_INNER = 34;
const DIAL_MAJOR = 26;
const DIAL_TICK_COUNT = 20;
const NEEDLE_LENGTH = 30;
const NEEDLE_HUB = 4;
const GAUGE_VALUE_Y = -64;

/** 打捞箱卡片：主页唯一的「进入关卡」入口 */
const CRATE_CARD_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const CRATE_CARD_HEIGHT = 236;
const CRATE_CARD_Y = 594;
const CARD_PADDING = 30;
const CRATE_SIZE = 92;
const CRATE_X = -CRATE_CARD_WIDTH / 2 + CARD_PADDING + CRATE_SIZE / 2;
/** 文字从箱子右侧开始，整体在卡片内水平居中 */
const CARD_TEXT_WIDTH = CRATE_CARD_WIDTH - CARD_PADDING * 2 - CRATE_SIZE - THEME.spacing.lg;
const CARD_TEXT_X =
    -CRATE_CARD_WIDTH / 2 + CARD_PADDING + CRATE_SIZE + THEME.spacing.lg + CARD_TEXT_WIDTH / 2;
const CARD_BAR_WIDTH = CRATE_CARD_WIDTH - THEME.spacing.lg * 2;
const CARD_BAR_HEIGHT = 6;

/** 日志便签：-2° 旋转 + 顶部半透明胶带 */
const NOTE_WIDTH = 540;
const NOTE_HEIGHT = 188;
const NOTE_Y = 280;
const NOTE_ROTATION = -2;
const NOTE_TAPE_WIDTH = 148;
const NOTE_TAPE_ROTATION = 3;
const NOTE_TEXT_WIDTH = NOTE_WIDTH - THEME.spacing.lg * 2;
const NOTE_TITLE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const NOTE_BODY_LINE = THEME.fontSize.caption + THEME.spacing.xs;
const NOTE_LOG_LINE = THEME.fontSize.tiny + THEME.spacing.xs;

/** 打捞箱卡片与它下方的次级「继续上次」 */
const CONTINUE_WIDTH = 200;
const CONTINUE_HEIGHT = THEME.touch.min;
const CONTINUE_Y = 430;

/** 底部四个标签 */
const TAB_COUNT = 4;
const TAB_WIDTH = 140;
const TAB_HEIGHT = 88;
const TAB_STEP = TAB_WIDTH + THEME.spacing.sm;
const TAB_Y = 30 + TAB_HEIGHT / 2;

interface Gauge {
    readonly value: Label;
    /** 写入数值文案并让指针指向 ratio（null = 无数据，指针回零，文案按传入值显示） */
    set(text: string, ratio: number | null): void;
}

export class HomeView implements View {
    readonly id: ViewId = 'home';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly bgSprite: Sprite;
    private readonly gauges: Gauge[] = [];
    private readonly crateTitle: Label;
    private readonly crateStats: Label;
    private readonly crateBar: Graphics;
    private readonly noteTitle: Label;
    private readonly noteTagline: Label;
    private readonly noteLogs: Label;

    private settings: SettingsView | null = null;
    /** 本界面自己加载的主页背景：离开时成对释放 */
    private ownedBackground: string | null = null;
    private loadingToken = 0;

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;

        const root = createFullScreen('HomeView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgStoryHome', root);
        this.bgSprite = addSprite(bgNode, null);

        // 顶部三个仪表：船体完整度 / 手册进度 / 今日印章
        const gaugeSpecs: Array<{ title: string; color: Color }> = [
            { title: STRINGS.home_gauge_hull, color: THEME.color.primary },
            { title: STRINGS.home_gauge_codex, color: THEME.color.accent },
            { title: STRINGS.home_gauge_stamp, color: THEME.color.violet },
        ];
        for (let i = 0; i < gaugeSpecs.length; i++) {
            const spec = gaugeSpecs[i];
            const x = CENTER_X + (i - 1) * GAUGE_STEP;
            this.gauges.push(createGauge(root, x, GAUGE_Y, spec.title, spec.color));
        }

        // 打捞箱卡片：整张卡片可点，点箱子进选关
        const card = createIronPanel('crateCard', root, CRATE_CARD_WIDTH, CRATE_CARD_HEIGHT, {
            radius: THEME.radius.panel,
        });
        place(card, CENTER_X, CRATE_CARD_Y);

        const crate = createNode('crate', card);
        setSize(crate, CRATE_SIZE, CRATE_SIZE);
        setPos(crate, CRATE_X, 14);
        drawCrate(crate, CRATE_SIZE);

        const cardTitleNode = createNode('crateTitle', card);
        this.crateTitle = addLabel(cardTitleNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.sm,
        });
        setPos(cardTitleNode, CARD_TEXT_X, 56);

        const cardStatsNode = createNode('crateStats', card);
        this.crateStats = addLabel(cardStatsNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.caption + THEME.spacing.xs,
        });
        setPos(cardStatsNode, CARD_TEXT_X, 14);

        const cardHintNode = createNode('crateHint', card);
        addLabel(cardHintNode, STRINGS.home_crate_tip, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.accent,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(cardHintNode, CARD_TEXT_X, -22);

        const barNode = createNode('crateBar', card);
        setSize(barNode, CARD_BAR_WIDTH, CARD_BAR_HEIGHT);
        setPos(barNode, 0, -CRATE_CARD_HEIGHT / 2 + 26);
        this.crateBar = barNode.addComponent(Graphics);

        // 打捞箱卡片是主入口：整张卡片可点，直接进入当前解锁的那一箱（不再多跳一次星图）
        addButton(card, () => {
            this.enterCurrentBox();
        }, { scaleOnPress: true });

        // 次级入口「继续上次」：老玩家一眼可见的显式动作，指向同一箱
        const continueButton = new TextButton(
            root,
            STRINGS.home_continue,
            () => {
                this.enterCurrentBox();
            },
            {
                width: CONTINUE_WIDTH,
                height: CONTINUE_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        continueButton.place(CENTER_X, CONTINUE_Y);

        // 日志便签：暖色面板 + -2° 旋转 + 顶部胶带
        const note = createIronPanel('journal', root, NOTE_WIDTH, NOTE_HEIGHT, {
            radius: 10,
            fill: THEME.color.panelWarm,
            edge: THEME.color.panelWarmEdge,
            highlight: THEME.color.accent,
            rivets: false,
        });
        place(note, CENTER_X, NOTE_Y);
        note.angle = NOTE_ROTATION;

        const tape = createTape(note, NOTE_TAPE_WIDTH);
        setPos(tape, 0, NOTE_HEIGHT / 2 - 4);
        tape.angle = NOTE_TAPE_ROTATION;

        const noteTitleNode = createNode('journalTitle', note);
        this.noteTitle = addLabel(noteTitleNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: NOTE_TEXT_WIDTH,
            height: NOTE_TITLE_HEIGHT,
        });
        setPos(noteTitleNode, 0, 54);

        const noteTaglineNode = createNode('journalTagline', note);
        this.noteTagline = addLabel(noteTaglineNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            lineHeight: NOTE_BODY_LINE,
            overflow: Overflow.CLAMP,
            width: NOTE_TEXT_WIDTH,
            height: NOTE_BODY_LINE * 2,
        });
        setPos(noteTaglineNode, 0, 12);

        const noteLogsNode = createNode('journalLogs', note);
        this.noteLogs = addLabel(noteLogsNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            lineHeight: NOTE_LOG_LINE,
            overflow: Overflow.CLAMP,
            width: NOTE_TEXT_WIDTH,
            height: NOTE_LOG_LINE * 2,
        });
        setPos(noteLogsNode, 0, -46);

        // 底部四个标签：营地（当前）/ 关卡 / 图鉴 / 设置
        const tabs: Array<{ text: string; active: boolean; handler: () => void }> = [
            {
                text: STRINGS.home_nav_home,
                active: true,
                handler: () => {
                    this.refresh();
                },
            },
            {
                text: STRINGS.home_nav_levels,
                active: false,
                handler: () => this.router.show('levelSelect'),
            },
            {
                text: STRINGS.home_nav_codex,
                active: false,
                handler: () => this.openCodex(),
            },
            {
                text: STRINGS.home_nav_settings,
                active: false,
                handler: () => this.openSettings(),
            },
        ];
        for (let i = 0; i < tabs.length; i++) {
            const tab = tabs[i];
            const button = new TextButton(
                root,
                tab.text,
                () => {
                    tab.handler();
                },
                {
                    width: TAB_WIDTH,
                    height: TAB_HEIGHT,
                    variant: tab.active ? 'primary' : 'secondary',
                    textColor: tab.active ? THEME.color.panelDeep : THEME.color.textPrimary,
                    fontSize: THEME.fontSize.body,
                },
            );
            button.place(CENTER_X + (i - (TAB_COUNT - 1) / 2) * TAB_STEP, TAB_Y);
        }

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.refresh();
        this.loadBackground();
    }

    hide(): void {
        this.closeSettings();
        this.loadingToken += 1;
        this.releaseBackground();
        this.node.active = false;
    }

    dispose(): void {
        this.closeSettings();
        this.loadingToken += 1;
        this.releaseBackground();
        this.node.destroy();
    }

    /** 刷新仪表、卡片与日志：全部来自存档真实数据，没有每日印章就不填数 */
    private refresh(): void {
        const save = services().save.get();

        const hull = hullRatio(save);
        this.gauges[0].set(`${Math.round(hull * 100)}%`, hull);

        const totalParts = PART_IDS.length;
        const codexCount = Math.min(save.codex.length, totalParts);
        const codexRatio = totalParts === 0 ? 0 : codexCount / totalParts;
        this.gauges[1].set(`${Math.round(codexRatio * 100)}%`, codexRatio);

        // 每日印章系统尚未实现：保留仪表位置，不编造数字
        this.gauges[2].set(STRINGS.home_stamp_pending, null);

        const chapter = CHAPTERS[currentChapterIndex(save)];
        const progress = chapterStats(save, chapter.index);
        this.crateTitle.string = `${chapter.name}`;
        this.crateStats.string = `${STRINGS.home_crate_count} ${progress.cleared}/${LEVELS_PER_CHAPTER} · ${STRINGS.level_stars} ${progress.stars}/${LEVELS_PER_CHAPTER * 3}`;
        this.drawCrateBar(progress.cleared / LEVELS_PER_CHAPTER);

        const logStart = (chapter.index * 2) % FIELD_LOGS.length;
        this.noteTitle.string = `${STRINGS.home_journal_title} ${chapter.index * 3 + 4}`;
        this.noteTagline.string = chapter.tagline;
        this.noteLogs.string = `${FIELD_LOGS[logStart]}\n${FIELD_LOGS[(logStart + 1) % FIELD_LOGS.length]}`;
    }

    /** 进入当前解锁箱：存档的 unlockedIndex 直接映射到 LEVELS 里的那一关 */
    private enterCurrentBox(): void {
        const save = services().save.get();
        const level = LEVELS[unlockedLevelIndex(save)];
        if (level === undefined) {
            return;
        }
        const params: GameParams = { levelId: level.id };
        this.router.show('game', params);
    }

    private drawCrateBar(ratio: number): void {
        const g = this.crateBar;
        const clamped = Math.min(1, Math.max(0, ratio));
        g.clear();
        g.fillColor = THEME.color.panelDeep;
        g.roundRect(-CARD_BAR_WIDTH / 2, -CARD_BAR_HEIGHT / 2, CARD_BAR_WIDTH, CARD_BAR_HEIGHT, 3);
        g.fill();
        if (clamped <= 0) {
            return;
        }
        g.fillColor = THEME.color.primary;
        g.roundRect(
            -CARD_BAR_WIDTH / 2,
            -CARD_BAR_HEIGHT / 2,
            CARD_BAR_WIDTH * clamped,
            CARD_BAR_HEIGHT,
            3,
        );
        g.fill();
    }

    private openCodex(): void {
        const params: CodexParams = { back: 'home' };
        this.router.show('codex', params);
    }

    private openSettings(): void {
        if (this.settings !== null) {
            return;
        }
        this.settings = new SettingsView(this.node);
    }

    private closeSettings(): void {
        if (this.settings === null) {
            return;
        }
        this.settings.close();
        this.settings = null;
    }

    /** 背景按需加载：命中缓存直接用，否则加载后赋值；离开时先摘 spriteFrame 再释放 */
    private loadBackground(): void {
        const assets = services().assets;
        const path = UI_ASSET.storyHome;
        const cached = assets.getSpriteFrame(path);
        if (cached !== null) {
            this.bgSprite.spriteFrame = cached;
            return;
        }
        this.loadingToken += 1;
        const token = this.loadingToken;
        this.ownedBackground = path;
        void assets.preload([path]).then(
            () => {
                if (token !== this.loadingToken) {
                    // 加载期间已经离开：把刚拿到的引用还回去，避免泄漏
                    assets.release([path]);
                    return;
                }
                this.bgSprite.spriteFrame = assets.getSpriteFrame(path);
            },
            (err: unknown) => {
                warn('[HomeView] 主页背景加载失败', err);
            },
        );
    }

    private releaseBackground(): void {
        const path = this.ownedBackground;
        if (path === null) {
            return;
        }
        this.ownedBackground = null;
        this.bgSprite.spriteFrame = null;
        services().assets.release([path]);
    }
}

/** 仪表：铁灰面板 + 环形刻度 + 指针 + 数值 */
function createGauge(parent: Node, x: number, y: number, title: string, color: Color): Gauge {
    const node = createIronPanel('gauge', parent, GAUGE_WIDTH, GAUGE_HEIGHT, { radius: 18 });
    place(node, x, y);

    const titleNode = createNode('title', node);
    addLabel(titleNode, title, {
        fontSize: THEME.fontSize.caption,
        color: THEME.color.textSecondary,
        hAlign: HorizontalTextAlignment.CENTER,
        vAlign: VerticalTextAlignment.CENTER,
        width: GAUGE_WIDTH - THEME.spacing.md,
        height: THEME.fontSize.caption + THEME.spacing.xs,
    });
    setPos(titleNode, 0, GAUGE_TITLE_Y);

    const dialNode = createNode('dial', node);
    setSize(dialNode, DIAL_OUTER * 2, DIAL_OUTER * 2);
    setPos(dialNode, 0, DIAL_Y);
    const dial = dialNode.addComponent(Graphics);

    const valueNode = createNode('value', node);
    const value = addLabel(valueNode, '', {
        fontSize: THEME.fontSize.heading,
        color: THEME.color.textPrimary,
        bold: true,
        hAlign: HorizontalTextAlignment.CENTER,
        vAlign: VerticalTextAlignment.CENTER,
        width: GAUGE_WIDTH - THEME.spacing.md,
        height: THEME.fontSize.heading + THEME.spacing.xs,
    });
    setPos(valueNode, 0, GAUGE_VALUE_Y);

    const draw = (ratio: number | null): void => {
        const clamped = ratio === null ? 0 : Math.min(1, Math.max(0, ratio));
        dial.clear();

        // 底圈
        dial.strokeColor = THEME.color.line;
        dial.lineWidth = 2;
        dial.circle(0, 0, DIAL_INNER - 8);
        dial.stroke();

        // 刻度：从左下 225° 顺时针扫 270° 到右下 -45°
        for (let i = 0; i <= DIAL_TICK_COUNT; i++) {
            const angle = degreeToRadian(225 - (270 * i) / DIAL_TICK_COUNT);
            const major = i % 5 === 0;
            const inner = major ? DIAL_MAJOR : DIAL_INNER;
            dial.strokeColor = major ? color : THEME.color.textDim;
            dial.lineWidth = major ? 3 : 2;
            dial.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
            dial.lineTo(Math.cos(angle) * DIAL_OUTER, Math.sin(angle) * DIAL_OUTER);
            dial.stroke();
        }

        // 指针与中心轴
        const needle = degreeToRadian(225 - 270 * clamped);
        dial.strokeColor = ratio === null ? THEME.color.textDim : color;
        dial.lineWidth = 3;
        dial.moveTo(0, 0);
        dial.lineTo(Math.cos(needle) * NEEDLE_LENGTH, Math.sin(needle) * NEEDLE_LENGTH);
        dial.stroke();
        dial.fillColor = ratio === null ? THEME.color.textDim : color;
        dial.circle(0, 0, NEEDLE_HUB);
        dial.fill();
    };

    draw(null);

    return {
        value,
        set(text: string, ratio: number | null): void {
            value.string = text;
            value.color = ratio === null ? THEME.color.textDim : THEME.color.textPrimary;
            draw(ratio);
        },
    };
}

function degreeToRadian(degree: number): number {
    return (degree * Math.PI) / 180;
}

/** 打捞箱：用 Graphics 画一只带包角的木箱，不新增美术资源 */
function drawCrate(node: Node, size: number): void {
    const half = size / 2;
    const g = node.addComponent(Graphics);

    g.fillColor = THEME.color.rust;
    g.roundRect(-half, -half, size, size, 10);
    g.fill();
    g.strokeColor = THEME.color.panelWarmEdge;
    g.lineWidth = 2;
    g.roundRect(-half, -half, size, size, 10);
    g.stroke();

    // 交叉木板
    g.strokeColor = THEME.color.panelWarmEdge;
    g.lineWidth = 5;
    g.moveTo(-half + 8, -half + 8);
    g.lineTo(half - 8, half - 8);
    g.stroke();
    g.moveTo(-half + 8, half - 8);
    g.lineTo(half - 8, -half + 8);
    g.stroke();

    // 四角金属包边
    g.fillColor = THEME.color.panelWarm;
    const brace = 18;
    const inset = 6;
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            const x = sx === -1 ? -half + inset : half - inset - brace;
            const y = sy === -1 ? -half + inset : half - inset - brace;
            g.roundRect(x, y, brace, brace, 4);
            g.fill();
        }
    }

    // 中央锁扣
    g.fillColor = THEME.color.accent;
    g.circle(0, 0, 7);
    g.fill();
}
