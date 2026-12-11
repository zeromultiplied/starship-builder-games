/**
 * 关卡选择（scripts/ui/LevelSelectView.ts）
 *
 * 按章节分页：每页 4 列 × 6 行 = 24 关，正好是一章。
 * 页头是章节名、副标题与本章进度，左右箭头切章；底部回主页 / 进图鉴。
 * 只创建 24 个格子，切章只刷新格子内容，不重建节点。
 */

import {
    Button,
    Color,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    VerticalTextAlignment,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, LEVELS_PER_CHAPTER } from '../config/levels';
import { LEVELS } from '../core/levelgen';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
import {
    addButton,
    addLabel,
    addNineSliceSprite,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import type { CodexParams } from './CodexView';
import type { GameParams } from './GameView';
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
const TITLE_Y = THEME.design.height - THEME.spacing.xl;
const CHAPTER_Y = 838;
const SUMMARY_Y = 800;
const ARROW_WIDTH = 76;
const ARROW_HEIGHT = 56;
const ARROW_X = THEME.spacing.md + ARROW_WIDTH / 2;
const CHAPTER_TEXT_WIDTH = THEME.design.width - ARROW_X * 2 - THEME.spacing.md;
const COLS = 4;
const ROWS = 6;
const CELL_WIDTH = 136;
const CELL_HEIGHT = 84;
const COL_STEP = 148;
const ROW_STEP = 94;
const GRID_TOP = 748;
const STAR_SIZE = 18;
const STAR_STEP = 21;
const STAR_Y = -CELL_HEIGHT / 2 + 18;
const NUMBER_Y = 10;
const LOCK_SIZE = 30;
const BUTTON_WIDTH = 186;
const BUTTON_HEIGHT = 60;
const BUTTON_Y = 84;

interface LevelCell {
    readonly slot: number;
    readonly root: Node;
    readonly panel: Sprite;
    readonly number: Label;
    readonly starsGroup: Node;
    readonly stars: Sprite[];
    readonly lock: Node;
    readonly lockSprite: Sprite;
    readonly button: Button;
}

type CellState = 'cleared' | 'next' | 'playable' | 'locked';

function cellState(stars: number, unlocked: boolean, isNext: boolean): CellState {
    if (stars > 0) {
        return 'cleared';
    }
    if (isNext) {
        return 'next';
    }
    return unlocked ? 'playable' : 'locked';
}

function panelColor(state: CellState): Color {
    if (state === 'cleared') {
        return new Color(110, 220, 235, 255);
    }
    if (state === 'next') {
        return new Color(255, 196, 96, 255);
    }
    if (state === 'playable') {
        return new Color(230, 240, 255, 255);
    }
    return new Color(92, 108, 140, 255);
}

export class LevelSelectView implements View {
    readonly id: ViewId = 'levelSelect';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly cells: LevelCell[] = [];
    private readonly chapterLabel: Label;
    private readonly summaryLabel: Label;
    private readonly prevButton: TextButton;
    private readonly nextButton: TextButton;
    private chapterIndex = 0;

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;

        const root = createFullScreen('LevelSelectView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgMap', root);
        addSprite(bgNode, services().assets.getSpriteFrame(UI_ASSET.bgMap));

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

        const chapterNode = createNode('chapter', root);
        this.chapterLabel = addLabel(chapterNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHAPTER_TEXT_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });
        place(chapterNode, CENTER_X, CHAPTER_Y);

        const summaryNode = createNode('summary', root);
        this.summaryLabel = addLabel(summaryNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHAPTER_TEXT_WIDTH,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(summaryNode, CENTER_X, SUMMARY_Y);

        this.prevButton = new TextButton(
            root,
            STRINGS.codex_prev_page,
            () => {
                this.setChapter(this.chapterIndex - 1);
            },
            {
                width: ARROW_WIDTH,
                height: ARROW_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.heading,
            },
        );
        this.prevButton.place(ARROW_X, CHAPTER_Y);

        this.nextButton = new TextButton(
            root,
            STRINGS.codex_next_page,
            () => {
                this.setChapter(this.chapterIndex + 1);
            },
            {
                width: ARROW_WIDTH,
                height: ARROW_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.heading,
            },
        );
        this.nextButton.place(THEME.design.width - ARROW_X, CHAPTER_Y);

        this.buildGrid(root);
        this.buildBottom(root);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.setChapter(chapterOfNextLevel());
    }

    hide(): void {
        this.node.active = false;
    }

    dispose(): void {
        this.node.destroy();
    }

    private buildGrid(root: Node): void {
        for (let row = 0; row < ROWS; row++) {
            for (let column = 0; column < COLS; column++) {
                const slot = row * COLS + column;
                this.cells.push(this.createCell(root, slot, column, row));
            }
        }
    }

    private createCell(root: Node, slot: number, column: number, row: number): LevelCell {
        const cell = createNode(`cell_${slot}`, root);
        setSize(cell, CELL_WIDTH, CELL_HEIGHT);
        place(
            cell,
            CENTER_X + (column - (COLS - 1) / 2) * COL_STEP,
            GRID_TOP - row * ROW_STEP,
        );
        const panel = addNineSliceSprite(
            cell,
            services().assets.getSpriteFrame(UI_ASSET.panel),
            UI_PANEL_INSET,
        );

        const numberNode = createNode('number', cell);
        const number = addLabel(numberNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CELL_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });
        setPos(numberNode, 0, NUMBER_Y);

        const starsGroup = createNode('stars', cell);
        const stars: Sprite[] = [];
        for (let i = 0; i < 3; i++) {
            const star = createNode(`star_${i}`, starsGroup);
            setSize(star, STAR_SIZE, STAR_SIZE);
            setPos(star, (i - 1) * STAR_STEP, 0);
            stars.push(addSprite(star, null));
        }
        setPos(starsGroup, 0, STAR_Y);

        const lock = createNode('lock', cell);
        setSize(lock, LOCK_SIZE, LOCK_SIZE);
        setPos(lock, 0, NUMBER_Y);
        const lockSprite = addSprite(lock, null);
        lock.active = false;

        const button = addButton(cell, () => {
            this.enterSlot(slot);
        });

        return { slot, root: cell, panel, number, starsGroup, stars, lock, lockSprite, button };
    }

    private buildBottom(root: Node): void {
        const backButton = new TextButton(
            root,
            STRINGS.btn_back,
            () => {
                this.router.show('home');
            },
            {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        backButton.place(CENTER_X - BUTTON_WIDTH / 2 - THEME.spacing.sm, BUTTON_Y);

        const codexParams: CodexParams = { back: 'levelSelect' };
        const codexButton = new TextButton(
            root,
            STRINGS.btn_codex,
            () => {
                this.router.show('codex', codexParams);
            },
            {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        codexButton.place(CENTER_X + BUTTON_WIDTH / 2 + THEME.spacing.sm, BUTTON_Y);
    }

    private setChapter(index: number): void {
        this.chapterIndex = Math.min(CHAPTERS.length - 1, Math.max(0, index));
        this.prevButton.setEnabled(this.chapterIndex > 0);
        this.nextButton.setEnabled(this.chapterIndex < CHAPTERS.length - 1);
        this.refresh();
    }

    private refresh(): void {
        const assets = services().assets;
        const save = services().save.get();
        const chapter = CHAPTERS[this.chapterIndex];
        const start = chapter.index * LEVELS_PER_CHAPTER;

        let cleared = 0;
        let starsTotal = 0;
        for (let i = 0; i < LEVELS_PER_CHAPTER; i++) {
            const level = LEVELS[start + i];
            if (level === undefined) {
                continue;
            }
            const stars = save.stars[level.id] ?? 0;
            if (stars > 0) {
                cleared += 1;
                starsTotal += stars;
            }
        }

        this.chapterLabel.string = `第 ${chapter.index + 1} 章 · ${chapter.name}`;
        this.summaryLabel.string =
            `${cleared}/${LEVELS_PER_CHAPTER} 已完成 · 星章 ${starsTotal}/${LEVELS_PER_CHAPTER * 3}`;

        for (const cell of this.cells) {
            const level = LEVELS[start + cell.slot];
            if (level === undefined) {
                continue;
            }
            const stars = save.stars[level.id] ?? 0;
            const unlocked = level.index <= save.unlockedIndex;
            const isNext = level.index === save.unlockedIndex && stars === 0;
            const state = cellState(stars, unlocked, isNext);

            cell.panel.color = panelColor(state);
            cell.number.string = String(level.index + 1);
            cell.number.color = state === 'locked' ? THEME.color.textDim : THEME.color.panelDeep;
            cell.button.interactable = state !== 'locked';
            cell.starsGroup.active = state !== 'locked';
            cell.lock.active = state === 'locked';
            cell.lockSprite.spriteFrame = assets.getSpriteFrame(UI_ASSET.iconLock);

            for (let i = 0; i < cell.stars.length; i++) {
                const path = i < stars ? UI_ASSET.iconStarOn : UI_ASSET.iconStarOff;
                cell.stars[i].spriteFrame = assets.getSpriteFrame(path);
            }
        }
    }

    private enterSlot(slot: number): void {
        const level = LEVELS[this.chapterIndex * LEVELS_PER_CHAPTER + slot];
        if (level === undefined) {
            return;
        }
        const params: GameParams = { levelId: level.id };
        this.router.show('game', params);
    }
}

/** 存档进度落在哪一章：关卡选择默认打开这一章 */
function chapterOfNextLevel(): number {
    const save = services().save.get();
    const index = Math.min(Math.max(0, save.unlockedIndex), LEVELS.length - 1);
    return LEVELS[index].chapterIndex;
}
