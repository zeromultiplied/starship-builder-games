/**
 * 关卡选择（scripts/ui/LevelSelectView.ts）
 *
 * 一张棘原星的星球地图：10 个章节对应 10 个着陆点，沿路线串起来，
 * 点上只显示系统徽章、章节名与一条细进度条，不出现关卡编号。
 * 点击已解锁的着陆点，弹出该章节的 24 个节点（6×4），同样不编号：
 * 已通关亮青色、下一关橙色呼吸、未解锁压暗带锁。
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
import { CHAPTERS, ChapterDef, LEVELS_PER_CHAPTER } from '../config/levels';
import { SYSTEMS, SYSTEM_ORDER } from '../config/ship';
import { LEVELS } from '../core/levelgen';
import { STRINGS } from '../config/strings';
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
const SUBTITLE_Y = 856;
const SITE_RADIUS = 28;
const SITE_EMBLEM = 34;
const SITE_NAME_Y = -46;
const SITE_BAR_Y = -66;
const SITE_BAR_WIDTH = 64;
const SITE_BAR_HEIGHT = 4;
const SITE_BUTTON_SIZE = 72;
const BOTTOM_Y = 76;
const BOTTOM_WIDTH = 186;
const BOTTOM_HEIGHT = 60;

/** 10 个着陆点：蜿蜒的路线，落在地形上 */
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
const PANEL_HEIGHT = 570;
const PANEL_PADDING = THEME.spacing.lg;
const PANEL_TEXT_WIDTH = PANEL_WIDTH - PANEL_PADDING * 2;
const PANEL_TITLE_HEIGHT = THEME.fontSize.heading + THEME.spacing.xs;
const PANEL_TAGLINE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const GRID_COLS = 6;
const GRID_ROWS = 4;
const GRID_COL_STEP = 76;
const GRID_ROW_STEP = 76;
const GRID_CENTER_Y = 8;
const NODE_RADIUS = 19;
const NODE_HIT = 48;
const STAR_SIZE = 8;
const STAR_GAP = 4;
const PANEL_BUTTON_WIDTH = 220;
const PANEL_BUTTON_HEIGHT = 58;

type NodeState = 'cleared' | 'next' | 'playable' | 'locked';

interface SiteView {
    readonly chapter: number;
    readonly root: Node;
    readonly badge: Graphics;
    readonly emblem: Sprite;
    readonly progress: Graphics;
    readonly lock: Node;
    readonly lockSprite: Sprite;
    readonly pulse: Node;
    readonly pulseOpacity: UIOpacity;
}

interface LevelNode {
    readonly slot: number;
    readonly root: Node;
    readonly ring: Graphics;
    readonly core: Node;
    readonly coreSprite: Sprite;
    readonly stars: Sprite[];
    readonly lock: Node;
    readonly lockSprite: Sprite;
}

function currentChapter(): number {
    const save = services().save.get();
    const clamped = Math.min(Math.max(0, save.unlockedIndex), LEVELS.length - 1);
    return LEVELS[clamped].chapterIndex;
}

/** 章节徽章：第 9/10 章的巢穴 / 星门没有独立徽章，轮转回真实系统徽章 */
function chapterEmblem(chapter: ChapterDef): string {
    if (SYSTEMS[chapter.regionSystemId] !== undefined) {
        return systemEmblem(chapter.regionSystemId);
    }
    const fallback = SYSTEM_ORDER[chapter.index % SYSTEM_ORDER.length];
    return systemEmblem(fallback);
}

function chapterStats(chapterIndex: number): { cleared: number; stars: number } {
    const save = services().save.get();
    let cleared = 0;
    let stars = 0;
    const start = chapterIndex * LEVELS_PER_CHAPTER;
    for (let i = 0; i < LEVELS_PER_CHAPTER; i++) {
        const level = LEVELS[start + i];
        if (level === undefined) {
            continue;
        }
        const value = save.stars[level.id] ?? 0;
        if (value > 0) {
            cleared += 1;
            stars += value;
        }
    }
    return { cleared, stars };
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
    private chapterLayer!: Node;
    private chapterTitle!: Label;
    private chapterTagline!: Label;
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

        const subtitle = createNode('subtitle', root);
        addLabel(subtitle, '棘原星 · 选择着陆点', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(subtitle, CENTER_X, SUBTITLE_Y);

        this.buildRoute(root);
        this.buildSites(root);
        this.chapterIndex = currentChapter();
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
        this.chapterIndex = currentChapter();
        this.refresh();
    }

    hide(): void {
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
        g.fillColor = new Color(63, 214, 224, 90);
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
            badge.fillColor = new Color(9, 16, 32, 235);
            badge.strokeColor = THEME.color.primary;
            badge.lineWidth = 3;
            badge.circle(0, 0, SITE_RADIUS);
            badge.fill();
            badge.stroke();

            const emblemNode = createNode('emblem', siteNode);
            setSize(emblemNode, SITE_EMBLEM, SITE_EMBLEM);
            const emblem = addSprite(emblemNode, services().assets.getSpriteFrame(chapterEmblem(chapter)));

            const nameNode = createNode('name', siteNode);
            addLabel(nameNode, chapter.name, {
                fontSize: THEME.fontSize.tiny,
                color: THEME.color.textPrimary,
                bold: true,
                hAlign: HorizontalTextAlignment.CENTER,
                vAlign: VerticalTextAlignment.CENTER,
                width: 130,
                height: THEME.fontSize.tiny + THEME.spacing.xs,
            });
            setPos(nameNode, 0, SITE_NAME_Y);

            const progressNode = createNode('progress', siteNode);
            const progress = progressNode.addComponent(Graphics);
            progressNode.setPosition(0, SITE_BAR_Y, 0);

            const lockNode = createNode('lock', siteNode);
            setSize(lockNode, 18, 18);
            setPos(lockNode, SITE_RADIUS - 6, SITE_RADIUS - 6);
            const lockSprite = addSprite(lockNode, null);
            lockNode.active = false;

            addButton(badgeNode, () => {
                this.openChapter(i);
            }, { scaleOnPress: true });

            this.sites.push({ chapter: i, root: siteNode, badge, emblem, progress, lock: lockNode, lockSprite, pulse, pulseOpacity });
        }
    }

    /** 章节面板：24 个无编号节点 */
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
            height: PANEL_TITLE_HEIGHT,
        });
        setPos(titleNode, 0, PANEL_HEIGHT / 2 - PANEL_PADDING - PANEL_TITLE_HEIGHT / 2);

        const taglineNode = createNode('chapterTagline', frame.panel);
        this.chapterTagline = addLabel(taglineNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: PANEL_TEXT_WIDTH,
            height: PANEL_TAGLINE_HEIGHT,
        });
        setPos(taglineNode, 0, PANEL_HEIGHT / 2 - PANEL_PADDING - PANEL_TITLE_HEIGHT - 16);

        for (let row = 0; row < GRID_ROWS; row++) {
            for (let col = 0; col < GRID_COLS; col++) {
                const slot = row * GRID_COLS + col;
                this.levelNodes.push(this.createLevelNode(frame.panel, slot, col, row));
            }
        }

        const back = new TextButton(
            frame.panel,
            '返回星图',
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

    private createLevelNode(parent: Node, slot: number, col: number, row: number): LevelNode {
        const node = createNode(`level_${slot}`, parent);
        setSize(node, NODE_HIT, NODE_HIT);
        setPos(
            node,
            (col - (GRID_COLS - 1) / 2) * GRID_COL_STEP,
            GRID_CENTER_Y + (GRID_ROWS - 1) / 2 * GRID_ROW_STEP - row * GRID_ROW_STEP,
        );

        const ring = node.addComponent(Graphics);

        const core = createNode('core', node);
        setSize(core, NODE_RADIUS * 2, NODE_RADIUS * 2);
        const coreSprite = addSprite(core, null);

        const stars: Sprite[] = [];
        for (let i = 0; i < 3; i++) {
            const star = createNode(`star_${i}`, node);
            setSize(star, STAR_SIZE, STAR_SIZE);
            setPos(star, (i - 1) * (STAR_SIZE + STAR_GAP), -NODE_RADIUS - 12);
            stars.push(addSprite(star, null));
        }

        const lock = createNode('lock', node);
        setSize(lock, 20, 20);
        const lockSprite = addSprite(lock, null);
        lock.active = false;

        addButton(node, () => {
            this.enterSlot(slot);
        }, { scaleOnPress: true });

        return { slot, root: node, ring, core, coreSprite, stars, lock, lockSprite };
    }

    private openChapter(index: number): void {
        const maxChapter = currentChapter();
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
        const maxChapter = currentChapter();
        for (const site of this.sites) {
            const stats = chapterStats(site.chapter);
            const unlocked = site.chapter <= maxChapter;
            const active = site.chapter === maxChapter;
            const cleared = stats.cleared >= LEVELS_PER_CHAPTER;

            site.emblem.color = unlocked
                ? new Color(255, 255, 255, 235)
                : new Color(110, 128, 160, 140);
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
            badge.fillColor = new Color(9, 16, 32, 235);
            badge.strokeColor = edge;
            badge.lineWidth = 3;
            badge.circle(0, 0, SITE_RADIUS);
            badge.fill();
            badge.stroke();
            site.lock.active = !unlocked;
            site.lockSprite.spriteFrame = services().assets.getSpriteFrame(UI_ASSET.iconLock);

            // 细进度条：宽度按本章通关比例
            const g = site.progress;
            g.clear();
            g.fillColor = new Color(8, 14, 28, 220);
            g.rect(-SITE_BAR_WIDTH / 2, -SITE_BAR_HEIGHT / 2, SITE_BAR_WIDTH, SITE_BAR_HEIGHT);
            g.fill();
            if (stats.cleared > 0) {
                g.fillColor = cleared ? THEME.color.primary : THEME.color.accent;
                const w = (SITE_BAR_WIDTH * stats.cleared) / LEVELS_PER_CHAPTER;
                g.rect(-SITE_BAR_WIDTH / 2, -SITE_BAR_HEIGHT / 2, w, SITE_BAR_HEIGHT);
                g.fill();
            }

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
        for (const node of this.levelNodes) {
            const level = LEVELS[start + node.slot];
            if (level === undefined) {
                continue;
            }
            const stars = save.stars[level.id] ?? 0;
            const unlocked = level.index <= save.unlockedIndex;
            const isNext = level.index === save.unlockedIndex && stars === 0;
            const state = nodeState(stars, unlocked, isNext);

            const g = node.ring;
            g.clear();
            if (state === 'cleared') {
                g.fillColor = new Color(63, 214, 224, 235);
                g.circle(0, 0, NODE_RADIUS);
                g.fill();
            } else if (state === 'next') {
                g.fillColor = THEME.color.accent;
                g.circle(0, 0, NODE_RADIUS);
                g.fill();
            } else if (state === 'playable') {
                g.fillColor = new Color(18, 28, 48, 230);
                g.circle(0, 0, NODE_RADIUS);
                g.fill();
                g.strokeColor = THEME.color.primary;
                g.lineWidth = UI_STROKE_WIDTH;
                g.circle(0, 0, NODE_RADIUS);
                g.stroke();
            } else {
                g.fillColor = new Color(12, 18, 32, 210);
                g.circle(0, 0, NODE_RADIUS);
                g.fill();
                g.strokeColor = THEME.color.line;
                g.lineWidth = UI_STROKE_WIDTH;
                g.circle(0, 0, NODE_RADIUS);
                g.stroke();
            }

            node.core.active = state === 'cleared' || state === 'next';
            if (node.core.active) {
                setSize(node.core, 12, 12);
                node.coreSprite.spriteFrame = services().assets.getSpriteFrame(UI_ASSET.iconStarOn);
                node.coreSprite.color = new Color(255, 255, 255, 235);
            }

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

    private stopPulses(): void {
        for (const site of this.sites) {
            Tween.stopAllByTarget(site.pulse);
            Tween.stopAllByTarget(site.pulseOpacity);
            site.pulse.active = false;
            site.pulse.setScale(1, 1, 1);
        }
    }
}
