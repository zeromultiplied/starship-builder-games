/**
 * 关卡选择（scripts/ui/LevelSelectView.ts）
 *
 * 240 关按章节分页：每章 24 关，4 列 × 6 行网格。
 * 章节卡显示当前章节名、副标题与星级；左右箭头翻章，格子直接进关。
 *
 * 网格是动态重建的（每章只建 24 个格子），不会为 240 关常驻 240 个节点。
 * 解锁规则：全局序号 <= save.unlockedIndex 才可点；未通关的格子显示锁。
 */

import {
    Button,
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    VerticalTextAlignment,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, LEVELS_PER_CHAPTER } from '../config/levels';
import { STRINGS } from '../config/strings';
import { chapterForLevel, LEVEL_COUNT, levelAt } from '../core/levelgen';
import { services } from '../core/Services';
import { THEME } from './theme';
import { addButton, addLabel, addSprite, createNode, setPos, setSize } from './UIKit';
import type { CodexParams } from './CodexView';
import type { GameParams } from './GameView';
import {
    createArtPanel,
    createFullScreen,
    place,
    systemEmblem,
    TextButton,
    UI_ASSET,
    UI_STROKE_WIDTH,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const TITLE_Y = 912;
const TITLE_HEIGHT = THEME.fontSize.title + 10;
const SUMMARY_Y = 866;

const CHAPTER_Y = 776;
const CHAPTER_WIDTH = 600;
const CHAPTER_HEIGHT = 96;
const ARROW_SIZE = 56;

const GRID_TOP = 720;
const GRID_SHIFT_Y = 48;
const GRID_COLUMNS = 4;
const GRID_ROWS = 6;
const GRID_GAP = 8;
const GRID_WIDTH = 600;
const CELL_WIDTH = (GRID_WIDTH - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
const CELL_HEIGHT = 86;

const BOTTOM_Y = 64;
const BOTTOM_WIDTH = 186;
const BOTTOM_HEIGHT = 60;

const STAR_SIZE = 16;
const STAR_STEP = 19;
const EMBLEM_SIZE = 24;

type CellState = 'cleared' | 'playable' | 'locked';

interface Cell {
    readonly node: Node;
    readonly graphics: Graphics;
    readonly number: Label;
    readonly globalIndex: Label;
    readonly emblem: Sprite;
    readonly stars: Sprite[];
    readonly button: Button;
}

export class LevelSelectView implements View {
    readonly id: ViewId = 'levelSelect';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly summary: Label;
    private readonly chapterTitle: Label;
    private readonly chapterTagline: Label;
    private readonly chapterStars: Label;
    private readonly grid: Node;
    private readonly cells: Cell[] = [];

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
            height: TITLE_HEIGHT,
        });
        place(title, CENTER_X, TITLE_Y);

        const summary = createNode('summary', root);
        this.summary = addLabel(summary, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + 8,
        });
        place(summary, CENTER_X, SUMMARY_Y);

        // 章节卡
        const chapter = createArtPanel('chapter', root, CHAPTER_WIDTH, CHAPTER_HEIGHT);
        place(chapter, CENTER_X, CHAPTER_Y);

        const prev = this.createArrow(chapter, -1);
        const next = this.createArrow(chapter, 1);
        prev.setPosition(-CHAPTER_WIDTH / 2 + ARROW_SIZE / 2 + 8, 0);
        next.setPosition(CHAPTER_WIDTH / 2 - ARROW_SIZE / 2 - 8, 0);

        const titleNode = createNode('chapterTitle', chapter);
        this.chapterTitle = addLabel(titleNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHAPTER_WIDTH - 150,
            height: THEME.fontSize.heading + 6,
        });
        titleNode.setPosition(0, 24);

        const taglineNode = createNode('chapterTagline', chapter);
        this.chapterTagline = addLabel(taglineNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHAPTER_WIDTH - 150,
            height: THEME.fontSize.tiny + 6,
        });
        taglineNode.setPosition(0, -2);

        const starsNode = createNode('chapterStars', chapter);
        this.chapterStars = addLabel(starsNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHAPTER_WIDTH - 150,
            height: THEME.fontSize.tiny + 6,
        });
        starsNode.setPosition(0, -28);

        // 关卡网格
        const grid = createNode('grid', root);
        setSize(grid, GRID_WIDTH, GRID_TOP - (BOTTOM_Y + BOTTOM_HEIGHT / 2 + 10));
        setPos(grid, 0, -GRID_SHIFT_Y);
        this.grid = grid;

        // 底部
        const backButton = new TextButton(
            root,
            STRINGS.btn_back,
            () => {
                router.show('home');
            },
            { width: BOTTOM_WIDTH, height: BOTTOM_HEIGHT, variant: 'secondary', textColor: THEME.color.textPrimary },
        );
        backButton.place(CENTER_X - BOTTOM_WIDTH / 2 - 8, BOTTOM_Y);

        const codexParams: CodexParams = { back: 'levelSelect' };
        const codexButton = new TextButton(
            root,
            STRINGS.btn_codex,
            () => {
                router.show('codex', codexParams);
            },
            { width: BOTTOM_WIDTH, height: BOTTOM_HEIGHT, variant: 'secondary', textColor: THEME.color.textPrimary },
        );
        codexButton.place(CENTER_X + BOTTOM_WIDTH / 2 + 8, BOTTOM_Y);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        const save = services().save.get();
        const index = Math.min(save.unlockedIndex, LEVEL_COUNT - 1);
        this.chapterIndex = chapterForLevel(index).index;
        this.rebuild();
    }

    hide(): void {
        this.node.active = false;
    }

    dispose(): void {
        this.node.destroy();
    }

    private createArrow(parent: Node, direction: number): Node {
        const node = createNode(direction < 0 ? 'prev' : 'next', parent);
        setSize(node, ARROW_SIZE, ARROW_SIZE);
        addSprite(
            node,
            services().assets.getSpriteFrame(direction < 0 ? UI_ASSET.iconPrev : UI_ASSET.iconNext),
        );
        addButton(node, () => {
            this.changeChapter(direction);
        }, { scaleOnPress: true });
        return node;
    }

    private changeChapter(delta: number): void {
        const next = (this.chapterIndex + delta + CHAPTERS.length) % CHAPTERS.length;
        if (next === this.chapterIndex) {
            return;
        }
        this.chapterIndex = next;
        this.rebuild();
    }

    /** 重建当前章节的 24 个格子 */
    private rebuild(): void {
        for (const child of this.grid.children.slice()) {
            child.destroy();
        }
        this.cells.length = 0;

        const save = services().save.get();
        const chapter = CHAPTERS[this.chapterIndex];
        const start = this.chapterIndex * LEVELS_PER_CHAPTER;
        this.chapterTitle.string = `第 ${chapter.index + 1} 章 · ${chapter.name}`;
        this.chapterTagline.string = chapter.tagline;

        let chapterStars = 0;
        let cleared = 0;
        let totalStars = 0;
        for (let i = 0; i < LEVEL_COUNT; i++) {
            const value = save.stars[levelAt(i).def.id] ?? 0;
            if (value > 0) {
                cleared += 1;
                totalStars += value;
            }
            if (i >= start && i < start + LEVELS_PER_CHAPTER) {
                chapterStars += value;
            }
        }
        this.chapterStars.string = `本章 ${clearedInRange(save.stars, start)}/${LEVELS_PER_CHAPTER}    ★ ${chapterStars}/${LEVELS_PER_CHAPTER * 3}`;
        this.summary.string = `全船 ${cleared}/${LEVEL_COUNT}    ${STRINGS.level_stars} ${totalStars}/${LEVEL_COUNT * 3}`;

        const gridHeight = GRID_TOP - (BOTTOM_Y + BOTTOM_HEIGHT / 2 + 10);
        const totalHeight = GRID_ROWS * CELL_HEIGHT + (GRID_ROWS - 1) * GRID_GAP;
        const top = gridHeight / 2 - (gridHeight - totalHeight) / 2;
        for (let row = 0; row < GRID_ROWS; row++) {
            for (let col = 0; col < GRID_COLUMNS; col++) {
                const local = row * GRID_COLUMNS + col;
                const globalIndex = start + local;
                if (globalIndex >= LEVEL_COUNT) {
                    continue;
                }
                const x = (col - (GRID_COLUMNS - 1) / 2) * (CELL_WIDTH + GRID_GAP);
                const y = top - CELL_HEIGHT / 2 - row * (CELL_HEIGHT + GRID_GAP);
                this.cells.push(this.createCell(globalIndex, local, x, y, save.unlockedIndex));
            }
        }
    }

    private createCell(
        globalIndex: number,
        localIndex: number,
        x: number,
        y: number,
        unlockedIndex: number,
    ): Cell {
        const plan = levelAt(globalIndex);
        const level = plan.def;
        const node = createNode(`cell_${globalIndex}`, this.grid);
        setSize(node, CELL_WIDTH, CELL_HEIGHT);
        setPos(node, x, y);
        const graphics = node.addComponent(Graphics);

        const numberNode = createNode('number', node);
        const number = addLabel(numberNode, `${localIndex + 1 < 10 ? '0' : ''}${localIndex + 1}`, {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: 56,
            height: 34,
        });
        setPos(numberNode, 2, 10);

        const globalNode = createNode('global', node);
        const globalIndexLabel = addLabel(globalNode, `#${globalIndex + 1}`, {
            fontSize: THEME.fontSize.micro,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: 44,
            height: 14,
        });
        setPos(globalNode, CELL_WIDTH / 2 - 26, CELL_HEIGHT / 2 - 13);

        const emblemNode = createNode('emblem', node);
        setSize(emblemNode, EMBLEM_SIZE, EMBLEM_SIZE);
        const emblem = addSprite(emblemNode, services().assets.getSpriteFrame(systemEmblem(level.systemId)));
        setPos(emblemNode, -CELL_WIDTH / 2 + 18, CELL_HEIGHT / 2 - 17);

        const starsGroup = createNode('stars', node);
        const stars: Sprite[] = [];
        for (let i = 0; i < 3; i++) {
            const star = createNode(`star_${i}`, starsGroup);
            setSize(star, STAR_SIZE, STAR_SIZE);
            setPos(star, (i - 1) * STAR_STEP, 0);
            stars.push(addSprite(star, null));
        }
        setPos(starsGroup, 8, -CELL_HEIGHT / 2 + 15);

        const button = addButton(node, () => {
            const params: GameParams = { levelId: level.id };
            this.router.show('game', params);
        });

        const cell: Cell = {
            node,
            graphics,
            number,
            globalIndex: globalIndexLabel,
            emblem,
            stars,
            button,
        };
        this.applyCell(cell, plan.def.id, level.index, unlockedIndex);
        return cell;
    }

    /** 按存档状态刷新单个格子的配色、星级与锁 */
    private applyCell(
        cell: Cell,
        levelId: string,
        index: number,
        unlockedIndex: number,
    ): void {
        const save = services().save.get();
        const stars = save.stars[levelId] ?? 0;
        const unlocked = index <= unlockedIndex;
        const state: CellState = stars > 0 ? 'cleared' : unlocked ? 'playable' : 'locked';
        const isNext =
            stars === 0 && index === Math.min(unlockedIndex, LEVEL_COUNT - 1);

        cell.graphics.clear();
        cell.graphics.fillColor = cellFill(state);
        cell.graphics.strokeColor = isNext ? THEME.color.accent : cellEdge(state);
        cell.graphics.lineWidth = isNext ? UI_STROKE_WIDTH + 1 : UI_STROKE_WIDTH;
        cell.graphics.roundRect(
            -CELL_WIDTH / 2,
            -CELL_HEIGHT / 2,
            CELL_WIDTH,
            CELL_HEIGHT,
            THEME.radius.chip,
        );
        cell.graphics.fill();
        cell.graphics.stroke();

        // 当前可玩的下一关：一条顶部亮线
        if (isNext) {
            cell.graphics.strokeColor = THEME.color.gold;
            cell.graphics.lineWidth = 2;
            cell.graphics.moveTo(-CELL_WIDTH / 2 + 12, CELL_HEIGHT / 2 - 5);
            cell.graphics.lineTo(CELL_WIDTH / 2 - 12, CELL_HEIGHT / 2 - 5);
            cell.graphics.stroke();
        }

        const textColor =
            state === 'locked' ? THEME.color.textDim : THEME.color.panelDeep;
        cell.number.color = textColor;
        cell.globalIndex.color = state === 'locked' ? THEME.color.textDim : THEME.color.textSecondary;
        cell.emblem.color =
            state === 'locked' ? THEME.color.textDim : new Color(255, 255, 255, 235);

        for (let i = 0; i < cell.stars.length; i++) {
            const path = i < stars ? UI_ASSET.iconStarOn : UI_ASSET.iconStarOff;
            cell.stars[i].spriteFrame = services().assets.getSpriteFrame(path);
            cell.stars[i].color = state === 'locked' ? THEME.color.textDim : new Color(255, 255, 255, 255);
        }
        cell.button.interactable = state !== 'locked';
    }
}

function cellFill(state: CellState): Color {
    if (state === 'cleared') {
        return new Color(38, 138, 154, 240);
    }
    if (state === 'playable') {
        return new Color(216, 146, 48, 245);
    }
    return new Color(17, 26, 51, 235);
}

function cellEdge(state: CellState): Color {
    if (state === 'cleared') {
        return new Color(122, 240, 250, 220);
    }
    if (state === 'playable') {
        return new Color(255, 225, 168, 220);
    }
    return new Color(42, 69, 112, 200);
}

function clearedInRange(stars: Record<string, number>, start: number): number {
    let count = 0;
    for (let i = start; i < start + LEVELS_PER_CHAPTER && i < LEVEL_COUNT; i++) {
        if ((stars[levelAt(i).def.id] ?? 0) > 0) {
            count += 1;
        }
    }
    return count;
}
