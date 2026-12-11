/**
 * 营地主页（scripts/ui/HomeView.ts）
 *
 * 剧情化主页：背景是阿岚在棘原星的营地（圆窗外的异星夜空 + 工作台），
 * 上层放三块信息：顶部状态条（氧气 / 零件 / 信号）、当前章节卡、下一目标；
 * 主按钮「继续修船」直接进入下一关，底部是关卡 / 图鉴 / 设置三个入口。
 *
 * 背景图按需加载、离开即释放：640×960 解码后约 2.4MB，不放进启动预加载。
 */

import {
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Sprite,
    VerticalTextAlignment,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, LEVELS_PER_CHAPTER } from '../config/levels';
import { LEVELS } from '../core/levelgen';
import { PARTS } from '../config/parts';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
import {
    addLabel,
    addNineSliceSprite,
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
    place,
    TextButton,
    UI_ASSET,
    UI_PANEL_INSET,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const CHIP_WIDTH = 186;
const CHIP_HEIGHT = 56;
const CHIP_Y = 884;
const CHIP_ICON = 30;
const CHAPTER_CARD_Y = 736;
const CHAPTER_CARD_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const CHAPTER_CARD_HEIGHT = 188;
const CARD_PADDING = THEME.spacing.md;
const CARD_TEXT_WIDTH = CHAPTER_CARD_WIDTH - CARD_PADDING * 2;
const OBJECTIVE_Y = 588;
const CONTINUE_Y = 452;
const CONTINUE_WIDTH = 380;
const CONTINUE_HEIGHT = 96;
const NAV_Y = 96;
const NAV_WIDTH = 170;
const NAV_HEIGHT = 70;
const NAV_STEP = NAV_WIDTH + THEME.spacing.md;

interface StatusChip {
    readonly label: Label;
}

export class HomeView implements View {
    readonly id: ViewId = 'home';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly bgSprite: Sprite;
    private readonly chips: StatusChip[] = [];
    private readonly chapterName: Label;
    private readonly chapterTagline: Label;
    private readonly chapterProgress: Label;
    private readonly objective: Label;
    private readonly continueButton: TextButton;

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

        // 顶部三块状态：氧气 / 零件 / 信号
        this.chips.push(this.createChip(root, CENTER_X - CHIP_WIDTH - THEME.spacing.sm, UI_ASSET.iconO2));
        this.chips.push(this.createChip(root, CENTER_X, UI_ASSET.iconAssist));
        this.chips.push(this.createChip(root, CENTER_X + CHIP_WIDTH + THEME.spacing.sm, UI_ASSET.iconSignal));

        // 章节卡
        const card = createNode('chapterCard', root);
        setSize(card, CHAPTER_CARD_WIDTH, CHAPTER_CARD_HEIGHT);
        place(card, CENTER_X, CHAPTER_CARD_Y);
        addNineSliceSprite(card, services().assets.getSpriteFrame(UI_ASSET.panel), UI_PANEL_INSET, {
            opacity: 214,
        });

        const cardTitle = createNode('chapterTitle', card);
        this.chapterName = addLabel(cardTitle, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });
        setPos(cardTitle, 0, CHAPTER_CARD_HEIGHT / 2 - CARD_PADDING - THEME.fontSize.heading / 2);

        const tagline = createNode('chapterTagline', card);
        this.chapterTagline = addLabel(tagline, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.TOP,
            overflow: Overflow.CLAMP,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.caption * 2 + THEME.spacing.xs,
        });
        setPos(tagline, 0, CHAPTER_CARD_HEIGHT / 2 - CARD_PADDING - THEME.fontSize.heading - THEME.spacing.md);

        const progress = createNode('chapterProgress', card);
        this.chapterProgress = addLabel(progress, '', {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_TEXT_WIDTH,
            height: THEME.fontSize.body,
        });
        setPos(progress, 0, -CHAPTER_CARD_HEIGHT / 2 + CARD_PADDING);

        // 下一目标
        const objectiveNode = createNode('objective', root);
        this.objective = addLabel(objectiveNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(objectiveNode, CENTER_X, OBJECTIVE_Y);

        this.continueButton = new TextButton(
            root,
            STRINGS.home_continue,
            () => {
                this.enterNextLevel();
            },
            { width: CONTINUE_WIDTH, height: CONTINUE_HEIGHT, fontSize: THEME.fontSize.heading, variant: 'primary' },
        );
        this.continueButton.place(CENTER_X, CONTINUE_Y);

        // 底部导航
        const navs: Array<{ text: string; handler: () => void }> = [
            { text: STRINGS.home_nav_levels, handler: () => this.router.show('levelSelect') },
            { text: STRINGS.home_nav_codex, handler: () => this.openCodex() },
            { text: STRINGS.home_nav_settings, handler: () => this.openSettings() },
        ];
        for (let i = 0; i < navs.length; i++) {
            const item = navs[i];
            const button = new TextButton(
                root,
                item.text,
                () => {
                    item.handler();
                },
                {
                    width: NAV_WIDTH,
                    height: NAV_HEIGHT,
                    variant: 'secondary',
                    textColor: THEME.color.textPrimary,
                    fontSize: THEME.fontSize.body,
                },
            );
            button.place(CENTER_X + (i - 1) * NAV_STEP, NAV_Y);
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

    /** 刷新状态条、章节卡与下一目标 */
    private refresh(): void {
        const save = services().save.get();
        const total = LEVELS.length;
        const nextIndex = Math.min(Math.max(0, save.unlockedIndex), total - 1);
        const next = LEVELS[nextIndex];
        const chapter = CHAPTERS[next.chapterIndex];
        const starsInChapter = countChapterStars(chapter.index, save.stars);
        const clearedInChapter = countChapterCleared(chapter.index, save.stars);
        const levelInChapter = next.index - chapter.index * LEVELS_PER_CHAPTER + 1;

        this.chips[0].label.string = `${STRINGS.home_o2} 63%`;
        this.chips[1].label.string = `${STRINGS.home_parts} ${save.codex.length}/${Object.keys(PARTS).length}`;
        this.chips[2].label.string = `${STRINGS.home_signal} ${chapter.index + 1}/${CHAPTERS.length}`;

        this.chapterName.string = `第 ${chapter.index + 1} 章 · ${chapter.name}`;
        this.chapterTagline.string = chapter.tagline;
        this.chapterProgress.string =
            `${clearedInChapter}/${LEVELS_PER_CHAPTER} 已完成 · 星章 ${starsInChapter}/${LEVELS_PER_CHAPTER * 3}`;

        this.objective.string =
            `${STRINGS.home_objective}：第 ${next.index + 1} 关（本章第 ${levelInChapter} 关）· ${next.title}`;
    }

    private enterNextLevel(): void {
        const save = services().save.get();
        const index = Math.min(Math.max(0, save.unlockedIndex), LEVELS.length - 1);
        const params: GameParams = { levelId: LEVELS[index].id };
        this.router.show('game', params);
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

    private createChip(root: Node, x: number, iconPath: string): StatusChip {
        const chip = createNode('chip', root);
        setSize(chip, CHIP_WIDTH, CHIP_HEIGHT);
        place(chip, x, CHIP_Y);
        addNineSliceSprite(chip, services().assets.getSpriteFrame(UI_ASSET.panel), UI_PANEL_INSET, {
            opacity: 200,
        });

        const iconNode = createNode('icon', chip);
        setSize(iconNode, CHIP_ICON, CHIP_ICON);
        setPos(iconNode, -CHIP_WIDTH / 2 + THEME.spacing.sm + CHIP_ICON / 2, 0);
        addSprite(iconNode, services().assets.getSpriteFrame(iconPath));

        const labelNode = createNode('label', chip);
        const label = addLabel(labelNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHIP_WIDTH - CHIP_ICON - THEME.spacing.sm * 2,
            height: CHIP_HEIGHT,
        });
        setPos(labelNode, CHIP_ICON / 2 + THEME.spacing.xs, 0);
        return { label };
    }
}

function countChapterStars(chapterIndex: number, stars: Record<string, number>): number {
    let total = 0;
    const start = chapterIndex * LEVELS_PER_CHAPTER;
    for (let i = start; i < start + LEVELS_PER_CHAPTER; i++) {
        const level = LEVELS[i];
        if (level === undefined) {
            continue;
        }
        total += stars[level.id] ?? 0;
    }
    return total;
}

function countChapterCleared(chapterIndex: number, stars: Record<string, number>): number {
    let total = 0;
    const start = chapterIndex * LEVELS_PER_CHAPTER;
    for (let i = start; i < start + LEVELS_PER_CHAPTER; i++) {
        const level = LEVELS[i];
        if (level === undefined) {
            continue;
        }
        if ((stars[level.id] ?? 0) > 0) {
            total += 1;
        }
    }
    return total;
}
