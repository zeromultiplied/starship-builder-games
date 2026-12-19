/**
 * 星图（scripts/ui/LevelSelectView.ts）
 *
 * 顶部是整船进度（船体 % + 星章 /720），下面一张棘原星的星球地图：
 * 10 个章节对应 10 个打捞点，每个点显示本章打捞箱数（x/24）与星章数，
 * 点击已解锁的打捞点弹出该章节的 24 个「编号箱位」（6×4）。
 *
 * 面板里还有本章三条目标（箱位 / 星章 / 三星箱位）：三项全部由存档真实数据算出并标注达成态，
 * 不编造阈值——奖励等到阶段 C 再接。
 *
 * 统计口径统一走 core/progress.ts，首页仪表与这里共用同一份实现。
 */

import {
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    Tween,
    UIOpacity,
    Vec3,
    VerticalTextAlignment,
    tween,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, ChapterDef, LEVELS_PER_CHAPTER, TOTAL_LEVELS } from '../config/levels';
import { SYSTEMS } from '../config/ship';
import { levelArt } from '../config/art';
import { LEVELS } from '../core/levelgen';
import {
    chapterStats,
    currentChapterIndex,
    overallStats,
} from '../core/progress';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { colorFromHex, THEME, withAlpha } from './theme';
import {
    addButton,
    addLabel,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import type { GameParams } from './GameView';
import {
    createFullScreen,
    createPopupFrame,
    place,
    systemEmblem,
    TextButton,
    UI_ASSET,
    UI_STROKE_WIDTH,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const TITLE_Y = THEME.design.height - THEME.spacing.xl;
/** 顶部总进度：一行文字 + 一条细进度条 */
const OVERALL_Y = 858;
const OVERALL_BAR_Y = 830;
const OVERALL_BAR_WIDTH = 400;
const OVERALL_BAR_HEIGHT = 6;
const SITE_RADIUS = 32;
const SITE_EMBLEM = 38;
const SITE_NAME_Y = -50;
const SITE_BAR_Y = -70;
const SITE_BAR_WIDTH = 76;
const SITE_BAR_HEIGHT = 5;
const SITE_STATS_Y = -90;
const SITE_STATS_WIDTH = 120;
const SITE_BUTTON_SIZE = THEME.touch.min;
const BOTTOM_Y = 76;
const BOTTOM_WIDTH = 186;
const BOTTOM_HEIGHT = THEME.touch.min;

/** 10 个着陆点：蜿蜒的路线，落在地形上（坐标与 bg_planet_map 的地标对齐，不要随意挪） */
const SITES: ReadonlyArray<{ x: number; y: number }> = [
    { x: 110, y: 476 },
    { x: 250, y: 496 },
    { x: 390, y: 496 },
    { x: 530, y: 476 },
    { x: 520, y: 376 },
    { x: 380, y: 352 },
    { x: 240, y: 376 },
    { x: 120, y: 282 },
    { x: 260, y: 258 },
    { x: 400, y: 282 },
];

/** 章节面板 */
const PANEL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
/** 660 → 720：箱位步长提到 80 后需要更高的纵向空间，屏幕 960 仍有余量 */
const PANEL_HEIGHT = 720;
const PANEL_PADDING = 28;
const PANEL_TEXT_WIDTH = PANEL_WIDTH - PANEL_PADDING * 2;
const PANEL_TITLE_Y = PANEL_HEIGHT / 2 - PANEL_PADDING - 20;
const PANEL_TAGLINE_Y = PANEL_TITLE_Y - 40;
const PANEL_STATS_Y = PANEL_TAGLINE_Y - 32;
/** 三条本章目标：label 左、数值右、底部细条 */
const OBJECTIVE_TOP_Y = PANEL_STATS_Y - 40;
const OBJECTIVE_ROW_HEIGHT = 36;
const OBJECTIVE_ROW_STEP = 36;
const OBJECTIVE_BAR_HEIGHT = 4;
const OBJECTIVE_BAR_INSET = 12;
/** 24 个编号箱位：6×4，最上一行的中心 y，向下递减。
 *  步长 80 = 命中区 72 + 8 间隙：相邻箱位的命中区不重叠（C1/C2 要求间隙 ≥8）。 */
const GRID_COLS = 6;
const GRID_ROWS = 4;
const GRID_COL_STEP = 80;
const GRID_ROW_STEP = 80;
/** 52：首行命中区顶 = 88，距最后一条目标的底（114）还有 26 */
const GRID_FIRST_ROW_Y = 52;
const BOX_SIZE = 44;
const BOX_HIT = THEME.touch.min;
const BOX_RADIUS = THEME.radius.chip;
const BOX_STAR_SIZE = 9;
const BOX_STAR_GAP = 2;
/** 编号上移、小星贴在箱位底部，避免相邻两行的箱位互相压住 */
const BOX_NUMBER_Y = 5;
const BOX_STAR_Y = -BOX_SIZE / 2 + 8;
const PANEL_BUTTON_WIDTH = 220;
const PANEL_BUTTON_HEIGHT = THEME.touch.min;

/** 三条本章目标的标题（顺序与 refreshChapter 里 values 的顺序一致） */
const OBJECTIVE_TITLES: readonly string[] = [
    STRINGS.select_obj_boxes,
    STRINGS.select_obj_stars,
    STRINGS.select_obj_three,
];

type NodeState = 'cleared' | 'next' | 'playable' | 'locked';

interface SiteView {
    readonly chapter: number;
    readonly badge: Graphics;
    readonly emblem: ChapterEmblem;
    readonly progress: Graphics;
    readonly stats: Label;
    readonly lock: Node;
    readonly lockSprite: Sprite;
    readonly pulse: Node;
    readonly pulseOpacity: UIOpacity;
}

interface LevelNode {
    readonly slot: number;
    readonly root: Node;
    readonly box: Graphics;
    readonly number: Label;
    readonly stars: Sprite[];
    readonly lock: Node;
    readonly lockSprite: Sprite;
}

interface ObjectiveRow {
    readonly bar: Graphics;
    readonly label: Label;
    readonly value: Label;
}

/** 章节徽章：贴图类系统徽章，或第 9/10 章用 Graphics 画的专属记号 */
interface ChapterEmblem {
    /** 解锁状态变化时重新上色 */
    paint(unlocked: boolean): void;
}

/**
 * 章节徽章：前 8 章有系统徽章贴图（emblem_<system>），第 9/10 章的巢穴与星门没有独立贴图。
 * 这两章用配置里的主题色（config/art.ts 的 LEVEL_ART.accent）画专属记号，
 * 不再回退到 hull / engine 的徽章（F4）。贴图待美术补，替换时只改本函数。
 */
function createChapterEmblem(parent: Node, chapter: ChapterDef): ChapterEmblem {
    const systemId = chapter.regionSystemId;
    const node = createNode('emblem', parent);
    setSize(node, SITE_EMBLEM, SITE_EMBLEM);
    const accent = colorFromHex(levelArt(systemId).accent);

    if (SYSTEMS[systemId] !== undefined) {
        const sprite = addSprite(node, services().assets.getSpriteFrame(systemEmblem(systemId)));
        return {
            paint(unlocked: boolean): void {
                sprite.color = unlocked
                    ? withAlpha(THEME.color.white, 235)
                    : withAlpha(THEME.color.textDim, 140);
            },
        };
    }

    const graphics = node.addComponent(Graphics);
    const paint = (unlocked: boolean): void => {
        const color = unlocked ? accent : withAlpha(THEME.color.textDim, 140);
        const half = SITE_EMBLEM / 2;
        graphics.clear();
        graphics.strokeColor = color;
        graphics.fillColor = color;
        graphics.lineWidth = 3;
        if (systemId === 'nest') {
            // 巢穴：三层同心「窝」+ 三道爪痕
            for (const radius of [17, 11, 5]) {
                graphics.circle(0, 0, radius);
                graphics.stroke();
            }
            for (const degree of [90, 210, 330]) {
                const angle = (degree * Math.PI) / 180;
                graphics.moveTo(Math.cos(angle) * 5, Math.sin(angle) * 5);
                graphics.lineTo(Math.cos(angle) * (half + 6), Math.sin(angle) * (half + 6));
                graphics.stroke();
            }
            return;
        }
        // 星门：外环 + 四向辐条 + 中心菱形
        graphics.circle(0, 0, 16);
        graphics.stroke();
        for (const degree of [0, 90, 180, 270]) {
            const angle = (degree * Math.PI) / 180;
            graphics.moveTo(Math.cos(angle) * 16, Math.sin(angle) * 16);
            graphics.lineTo(Math.cos(angle) * (half + 5), Math.sin(angle) * (half + 5));
            graphics.stroke();
        }
        graphics.moveTo(0, 6);
        graphics.lineTo(6, 0);
        graphics.lineTo(0, -6);
        graphics.lineTo(-6, 0);
        graphics.close();
        graphics.fill();
    };
    return { paint };
}

function nodeState(stars: number, unlocked: boolean, isNext: boolean): NodeState {
    if (stars > 0) {
        return 'cleared';
    }
    if (isNext) {
        return 'next';
    }
    return unlocked ? 'playable' : 'locked';
}

export class LevelSelectView implements View {
    readonly id: ViewId = 'levelSelect';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly sites: SiteView[] = [];
    private readonly levelNodes: LevelNode[] = [];
    private readonly objectives: ObjectiveRow[] = [];
    private readonly overallLabel: Label;
    private readonly overallBar: Graphics;
    private chapterLayer!: Node;
    private chapterTitle!: Label;
    private chapterTagline!: Label;
    private chapterStats!: Label;
    private chapterIndex = 0;

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;

        const root = createFullScreen('LevelSelectView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgPlanet', root);
        addSprite(bgNode, services().assets.getSpriteFrame(UI_ASSET.bgPlanetMap));

        const title = createNode('title', root);
        addLabel(title, STRINGS.title_level_select, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.title + THEME.spacing.sm,
        });
        place(title, CENTER_X, TITLE_Y);

        // 顶部总进度：船体 % + 星章 /720
        const overallNode = createNode('overall', root);
        this.overallLabel = addLabel(overallNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.caption + THEME.spacing.xs,
        });
        place(overallNode, CENTER_X, OVERALL_Y);

        const barNode = createNode('overallBar', root);
        setSize(barNode, OVERALL_BAR_WIDTH, OVERALL_BAR_HEIGHT);
        place(barNode, CENTER_X, OVERALL_BAR_Y);
        this.overallBar = barNode.addComponent(Graphics);

        this.buildRoute(root);
        this.buildSites(root);
        this.chapterIndex = currentChapterIndex(services().save.get());
        this.buildChapterLayer(root);

        const backButton = new TextButton(
            root,
            STRINGS.btn_back,
            () => {
                this.router.show('home');
            },
            {
                width: BOTTOM_WIDTH,
                height: BOTTOM_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        backButton.place(CENTER_X, BOTTOM_Y);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.closeChapter();
        this.chapterIndex = currentChapterIndex(services().save.get());
        this.refresh();
    }

    hide(): void {
        // 隐藏即停脉冲：否则当前打捞点的 repeatForever 会在页面不可见时继续跑（S-1）
        this.stopPulses();
        this.closeChapter();
        this.node.active = false;
    }

    dispose(): void {
        this.stopPulses();
        this.node.destroy();
    }

    /** 着陆点之间的虚线路线（Graphics 以节点中心为原点，这里换算成设计坐标） */
    private buildRoute(root: Node): void {
        const route = createNode('route', root);
        setSize(route, THEME.design.width, THEME.design.height);
        const g = route.addComponent(Graphics);
        g.fillColor = withAlpha(THEME.color.primary, 90);
        g.lineWidth = 2;
        const ox = -THEME.design.width / 2;
        const oy = -THEME.design.height / 2;
        for (let i = 0; i < SITES.length - 1; i++) {
            const from = SITES[i];
            const to = SITES[i + 1];
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const length = Math.hypot(dx, dy);
            const dots = Math.max(3, Math.floor(length / 16));
            for (let d = 1; d < dots; d++) {
                const t = d / dots;
                g.circle(ox + from.x + dx * t, oy + from.y + dy * t, 2);
            }
        }
        g.fill();
    }

    private buildSites(root: Node): void {
        for (let i = 0; i < CHAPTERS.length; i++) {
            const site = SITES[i];
            if (site === undefined) {
                continue;
            }
            const chapter = CHAPTERS[i];
            const siteNode = createNode(`site_${i}`, root);
            setSize(siteNode, SITE_BUTTON_SIZE, SITE_BUTTON_SIZE);
            place(siteNode, site.x, site.y);

            const pulse = createNode('pulse', siteNode);
            const pulseGraphics = pulse.addComponent(Graphics);
            pulseGraphics.strokeColor = THEME.color.accent;
            pulseGraphics.lineWidth = 3;
            pulseGraphics.circle(0, 0, SITE_RADIUS + 7);
            pulseGraphics.stroke();
            const pulseOpacity = pulse.addComponent(UIOpacity);
            pulseOpacity.opacity = 160;
            pulse.active = false;

            const badgeNode = createNode('badge', siteNode);
            setSize(badgeNode, SITE_BUTTON_SIZE, SITE_BUTTON_SIZE);
            const badge = badgeNode.addComponent(Graphics);

            const emblem = createChapterEmblem(siteNode, chapter);

            const nameNode = createNode('name', siteNode);
            addLabel(nameNode, chapter.name, {
                fontSize: THEME.fontSize.tiny,
                color: THEME.color.textPrimary,
                bold: true,
                hAlign: HorizontalTextAlignment.CENTER,
                vAlign: VerticalTextAlignment.CENTER,
                width: 120,
                height: THEME.fontSize.tiny + THEME.spacing.xs,
            });
            setPos(nameNode, 0, SITE_NAME_Y);

            const progressNode = createNode('progress', siteNode);
            const progress = progressNode.addComponent(Graphics);
            progressNode.setPosition(0, SITE_BAR_Y, 0);

            // 箱数 / 星章：打捞点上的两行小字合为一行
            const statsNode = createNode('stats', siteNode);
            const stats = addLabel(statsNode, '', {
                fontSize: THEME.fontSize.tiny,
                color: THEME.color.textSecondary,
                hAlign: HorizontalTextAlignment.CENTER,
                vAlign: VerticalTextAlignment.CENTER,
                width: SITE_STATS_WIDTH,
                height: THEME.fontSize.tiny + THEME.spacing.xs,
            });
            setPos(statsNode, 0, SITE_STATS_Y);

            const lockNode = createNode('lock', siteNode);
            setSize(lockNode, 20, 20);
            setPos(lockNode, SITE_RADIUS - 8, SITE_RADIUS - 8);
            const lockSprite = addSprite(lockNode, null);
            lockNode.active = false;

            addButton(badgeNode, () => {
                this.openChapter(i);
            }, { scaleOnPress: true });

            this.sites.push({
                chapter: i,
                badge,
                emblem,
                progress,
                stats,
                lock: lockNode,
                lockSprite,
                pulse,
                pulseOpacity,
            });
        }
    }

    /** 章节面板：24 个编号箱位 + 三条本章目标 */
    private buildChapterLayer(root: Node): void {
        const frame = createPopupFrame('chapterPanel', root, PANEL_WIDTH, PANEL_HEIGHT);
        this.chapterLayer = frame.root;
        this.chapterLayer.active = false;

        const titleNode = createNode('chapterTitle', frame.panel);
        this.chapterTitle = addLabel(titleNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });
        setPos(titleNode, 0, PANEL_TITLE_Y);

        const taglineNode = createNode('chapterTagline', frame.panel);
        this.chapterTagline = addLabel(taglineNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH,
            height: THEME.fontSize.caption + THEME.spacing.xs,
        });
        setPos(taglineNode, 0, PANEL_TAGLINE_Y);

        const statsNode = createNode('chapterStats', frame.panel);
        this.chapterStats = addLabel(statsNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(statsNode, 0, PANEL_STATS_Y);

        const objectiveSpecs: readonly string[] = OBJECTIVE_TITLES;
        for (let i = 0; i < objectiveSpecs.length; i++) {
            this.objectives.push(
                this.createObjectiveRow(
                    frame.panel,
                    OBJECTIVE_TOP_Y - i * OBJECTIVE_ROW_STEP,
                    objectiveSpecs[i],
                ),
            );
        }

        for (let row = 0; row < GRID_ROWS; row++) {
            for (let col = 0; col < GRID_COLS; col++) {
                const slot = row * GRID_COLS + col;
                this.levelNodes.push(this.createBox(frame.panel, slot, col, row));
            }
        }

        const back = new TextButton(
            frame.panel,
            STRINGS.btn_back,
            () => {
                this.closeChapter();
            },
            {
                width: PANEL_BUTTON_WIDTH,
                height: PANEL_BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        setPos(back.node, 0, -PANEL_HEIGHT / 2 + PANEL_PADDING + PANEL_BUTTON_HEIGHT / 2);
    }

    /** 本章目标的一行：左标签 + 右数值 + 底部细进度条 */
    private createObjectiveRow(parent: Node, y: number, title: string): ObjectiveRow {
        const row = createNode('objective', parent);
        setSize(row, PANEL_TEXT_WIDTH, OBJECTIVE_ROW_HEIGHT);
        setPos(row, 0, y);

        const labelNode = createNode('label', row);
        const label = addLabel(labelNode, title, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH / 2,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(labelNode, -PANEL_TEXT_WIDTH / 4, 6);

        const valueNode = createNode('value', row);
        const value = addLabel(valueNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.RIGHT,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH / 2,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(valueNode, PANEL_TEXT_WIDTH / 4, 6);

        const barNode = createNode('bar', row);
        setSize(barNode, PANEL_TEXT_WIDTH, OBJECTIVE_BAR_HEIGHT);
        setPos(barNode, 0, -OBJECTIVE_BAR_INSET);
        const bar = barNode.addComponent(Graphics);

        return { bar, label, value };
    }

    /** 单个编号箱位：编号 + 状态底色 + 三颗小星 */
    private createBox(parent: Node, slot: number, col: number, row: number): LevelNode {
        const node = createNode(`box_${slot}`, parent);
        setSize(node, BOX_HIT, BOX_HIT);
        setPos(
            node,
            (col - (GRID_COLS - 1) / 2) * GRID_COL_STEP,
            GRID_FIRST_ROW_Y - row * GRID_ROW_STEP,
        );

        const boxNode = createNode('box', node);
        setSize(boxNode, BOX_SIZE, BOX_SIZE);
        const box = boxNode.addComponent(Graphics);

        const numberNode = createNode('number', node);
        const number = addLabel(numberNode, String(slot + 1), {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: BOX_SIZE,
            height: THEME.fontSize.body + THEME.spacing.xs,
        });
        setPos(numberNode, 0, BOX_NUMBER_Y);

        const stars: Sprite[] = [];
        for (let i = 0; i < 3; i++) {
            const star = createNode(`star_${i}`, node);
            setSize(star, BOX_STAR_SIZE, BOX_STAR_SIZE);
            setPos(star, (i - 1) * (BOX_STAR_SIZE + BOX_STAR_GAP), BOX_STAR_Y);
            stars.push(addSprite(star, null));
        }

        const lock = createNode('lock', node);
        setSize(lock, 18, 18);
        // 锁盖在编号上：两个节点分开（一个节点只能挂一个渲染组件），锁在后 → 压在上面
        setPos(lock, 0, 0);
        const lockSprite = addSprite(lock, null);
        lock.active = false;

        addButton(node, () => {
            this.enterSlot(slot);
        }, { scaleOnPress: true });

        return { slot, root: node, box, number, stars, lock, lockSprite };
    }

    private openChapter(index: number): void {
        const maxChapter = currentChapterIndex(services().save.get());
        if (index > maxChapter) {
            return;
        }
        this.chapterIndex = index;
        this.chapterLayer.active = true;
        this.chapterTitle.string = CHAPTERS[index].name;
        this.chapterTagline.string = CHAPTERS[index].tagline;
        this.refreshChapter();
    }

    private closeChapter(): void {
        if (this.chapterLayer !== undefined) {
            this.chapterLayer.active = false;
        }
    }

    private enterSlot(slot: number): void {
        const level = LEVELS[this.chapterIndex * LEVELS_PER_CHAPTER + slot];
        if (level === undefined) {
            return;
        }
        const save = services().save.get();
        if (level.index > save.unlockedIndex) {
            return;
        }
        const params: GameParams = { levelId: level.id };
        this.router.show('game', params);
    }

    private refresh(): void {
        this.stopPulses();
        const save = services().save.get();
        const maxChapter = currentChapterIndex(save);

        const overall = overallStats(save);
        const hullRatio = TOTAL_LEVELS === 0 ? 0 : overall.cleared / TOTAL_LEVELS;
        this.overallLabel.string = `${STRINGS.select_overall} ${Math.round(hullRatio * 100)}% · ${STRINGS.level_stars} ${overall.stars}/${TOTAL_LEVELS * 3}`;
        this.drawBar(this.overallBar, OVERALL_BAR_WIDTH, OVERALL_BAR_HEIGHT, hullRatio, THEME.color.primary);

        for (const site of this.sites) {
            const stats = chapterStats(save, site.chapter);
            const unlocked = site.chapter <= maxChapter;
            const active = site.chapter === maxChapter;
            const cleared = stats.cleared >= LEVELS_PER_CHAPTER;

            site.emblem.paint(unlocked);

            // Graphics 的 fill / stroke 是立即绘制的，改颜色后必须重画一遍
            const badge = site.badge;
            const edge = cleared
                ? THEME.color.primary
                : active
                  ? THEME.color.accent
                  : unlocked
                    ? THEME.color.textSecondary
                    : THEME.color.line;
            badge.clear();
            badge.fillColor = withAlpha(THEME.color.panelDeep, 235);
            badge.strokeColor = edge;
            badge.lineWidth = 3;
            badge.circle(0, 0, SITE_RADIUS);
            badge.fill();
            badge.stroke();

            site.lock.active = !unlocked;
            site.lockSprite.spriteFrame = services().assets.getSpriteFrame(UI_ASSET.iconLock);

            // 箱数进度条 + 一行统计
            this.drawBar(
                site.progress,
                SITE_BAR_WIDTH,
                SITE_BAR_HEIGHT,
                stats.cleared / LEVELS_PER_CHAPTER,
                cleared ? THEME.color.primary : THEME.color.accent,
            );
            site.stats.string = unlocked
                ? `${stats.cleared}/${LEVELS_PER_CHAPTER} · ★${stats.stars}`
                : STRINGS.level_locked;
            site.stats.color = unlocked ? THEME.color.textSecondary : THEME.color.textDim;

            if (active) {
                site.pulse.active = true;
                Tween.stopAllByTarget(site.pulse);
                Tween.stopAllByTarget(site.pulseOpacity);
                site.pulse.setScale(1, 1, 1);
                site.pulseOpacity.opacity = 190;
                tween(site.pulse)
                    .to(0.9, { scale: new Vec3(1.14, 1.14, 1) })
                    .to(0.9, { scale: new Vec3(1, 1, 1) })
                    .union()
                    .repeatForever()
                    .start();
            } else {
                site.pulse.active = false;
            }
        }
    }

    private refreshChapter(): void {
        const save = services().save.get();
        const start = this.chapterIndex * LEVELS_PER_CHAPTER;
        const stats = chapterStats(save, this.chapterIndex);

        this.chapterStats.string = `${STRINGS.select_chapter_boxes} ${stats.cleared}/${LEVELS_PER_CHAPTER} · ${STRINGS.level_stars} ${stats.stars}/${LEVELS_PER_CHAPTER * 3}`;

        // 三条本章目标：数值与达成态全部由存档真实数据算（不算奖励，奖励留到阶段 C）
        const values: Array<{ text: string; ratio: number; color: Color; done: boolean }> = [
            {
                text: `${stats.cleared}/${LEVELS_PER_CHAPTER}`,
                ratio: stats.cleared / LEVELS_PER_CHAPTER,
                color: THEME.color.primary,
                done: stats.cleared >= LEVELS_PER_CHAPTER,
            },
            {
                text: `${stats.stars}/${LEVELS_PER_CHAPTER * 3}`,
                ratio: stats.stars / (LEVELS_PER_CHAPTER * 3),
                color: THEME.color.accent,
                done: stats.stars >= LEVELS_PER_CHAPTER * 3,
            },
            {
                text: `${stats.threeStar}/${LEVELS_PER_CHAPTER}`,
                ratio: stats.threeStar / LEVELS_PER_CHAPTER,
                color: THEME.color.correct,
                done: stats.threeStar >= LEVELS_PER_CHAPTER,
            },
        ];
        for (let i = 0; i < this.objectives.length; i++) {
            const row = this.objectives[i];
            const value = values[i];
            row.value.string = value.text;
            row.value.color = value.done ? THEME.color.correct : THEME.color.textPrimary;
            row.label.string = value.done
                ? `${STRINGS.select_obj_done} ${OBJECTIVE_TITLES[i]}`
                : OBJECTIVE_TITLES[i];
            row.label.color = value.done ? THEME.color.correct : THEME.color.textSecondary;
            this.drawBar(row.bar, PANEL_TEXT_WIDTH, OBJECTIVE_BAR_HEIGHT, value.ratio, value.color);
        }

        for (const node of this.levelNodes) {
            const level = LEVELS[start + node.slot];
            if (level === undefined) {
                continue;
            }
            const stars = save.stars[level.id] ?? 0;
            const unlocked = level.index <= save.unlockedIndex;
            const isNext = level.index === save.unlockedIndex && stars === 0;
            const state = nodeState(stars, unlocked, isNext);

            // 箱位底色：已通关青色、下一关橙色、可玩描边、未解锁压暗
            const g = node.box;
            const half = BOX_SIZE / 2;
            g.clear();
            if (state === 'cleared') {
                g.fillColor = THEME.color.primary;
                g.roundRect(-half, -half, BOX_SIZE, BOX_SIZE, BOX_RADIUS);
                g.fill();
            } else if (state === 'next') {
                g.fillColor = THEME.color.accent;
                g.roundRect(-half, -half, BOX_SIZE, BOX_SIZE, BOX_RADIUS);
                g.fill();
            } else {
                g.fillColor = state === 'playable' ? THEME.color.panel : THEME.color.panelDeep;
                g.roundRect(-half, -half, BOX_SIZE, BOX_SIZE, BOX_RADIUS);
                g.fill();
                g.strokeColor = state === 'playable' ? THEME.color.primary : THEME.color.line;
                g.lineWidth = UI_STROKE_WIDTH;
                g.roundRect(-half, -half, BOX_SIZE, BOX_SIZE, BOX_RADIUS);
                g.stroke();
            }

            node.number.node.active = state !== 'locked';
            node.number.color =
                state === 'cleared' || state === 'next'
                    ? THEME.color.panelDeep
                    : THEME.color.textPrimary;

            node.lock.active = state === 'locked';
            node.lockSprite.spriteFrame = services().assets.getSpriteFrame(UI_ASSET.iconLock);

            node.stars.forEach((star, i) => {
                star.node.active = state !== 'locked';
                star.spriteFrame = services().assets.getSpriteFrame(
                    i < stars ? UI_ASSET.iconStarOn : UI_ASSET.iconStarOff,
                );
            });
        }
    }

    /** 细进度条：底槽 + 按比例填充（Graphics 立即绘制，调用方负责先算好比例） */
    private drawBar(
        graphics: Graphics,
        width: number,
        height: number,
        ratio: number,
        color: Color,
    ): void {
        const clamped = Math.min(1, Math.max(0, ratio));
        graphics.clear();
        graphics.fillColor = withAlpha(THEME.color.track, 220);
        graphics.roundRect(-width / 2, -height / 2, width, height, height / 2);
        graphics.fill();
        if (clamped <= 0) {
            return;
        }
        graphics.fillColor = color;
        graphics.roundRect(-width / 2, -height / 2, width * clamped, height, height / 2);
        graphics.fill();
    }

    private stopPulses(): void {
        for (const site of this.sites) {
            Tween.stopAllByTarget(site.pulse);
            Tween.stopAllByTarget(site.pulseOpacity);
            site.pulse.active = false;
            site.pulse.setScale(1, 1, 1);
        }
    }
}
