/**
 * 零件蓝图图鉴（scripts/ui/CodexView.ts）
 *
 * 按系统分页：8 页，每页 10 个零件（4 列 × 3 行）。
 * 页头是系统徽章 + 系统名 + 一句话说明，右侧是页码与本页解锁进度。
 *
 * 已解锁：彩色贴图 + 名称 + desc；未解锁：剪影贴图 +「???」。
 * 只加载当前页的零件贴图与剪影（一页 20 张），切页先摘 spriteFrame 再 release，
 * 不把 80 件 × 2 张贴图一次性拉进显存。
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
import { levelArt } from '../config/art';
import { PARTS, PART_IDS, PartDef, partMaskPath, partSpritePath } from '../config/parts';
import { SYSTEMS, SYSTEM_ORDER, SystemDef } from '../config/ship';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { colorFromHex, THEME, withAlpha } from './theme';
import {
    addLabel,
    addRoundedRect,
    addSprite,
    createNode,
    setAnchor,
    setPos,
    setSize,
} from './UIKit';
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

/** show() 参数：关闭图鉴后回到哪个 View */
export interface CodexParams {
    back: ViewId;
}

const COLUMNS = 4;
const CENTER_X = THEME.design.width / 2;
const TITLE_Y = THEME.design.height - THEME.spacing.xl;
const HEADER_Y = TITLE_Y - 66;
const HEADER_EMBLEM = 54;
const GRID_WIDTH = THEME.design.width - THEME.spacing.md * 2;
const CELL_GAP = THEME.spacing.md;
const CELL_WIDTH = (GRID_WIDTH - CELL_GAP * (COLUMNS - 1)) / COLUMNS;
const CAPTION_LINE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const PART_BOX = 80;
const CELL_HEIGHT = 210;
const CELL_PAD_TOP = 36;
const COLUMN_STEP = CELL_WIDTH + CELL_GAP;
const ROW_STEP = CELL_HEIGHT + THEME.spacing.sm;
const GRID_TOP = HEADER_Y - 48;
const SPRITE_Y = CELL_HEIGHT / 2 - CELL_PAD_TOP - PART_BOX / 2;
const NAME_Y = SPRITE_Y - PART_BOX / 2 - THEME.spacing.sm - THEME.fontSize.body / 2;
const DESC_TOP = NAME_Y - THEME.fontSize.body / 2 - THEME.spacing.xs;
const CELL_TEXT_WIDTH = CELL_WIDTH - THEME.spacing.xs * 2;
const BUTTON_WIDTH = CELL_WIDTH + CELL_GAP - THEME.spacing.xs;
/** 翻页 / 返回按钮统一 72 的最小触控高度（60 在真机上偏小） */
const BUTTON_HEIGHT = THEME.touch.min;
/** 按钮底边距 */
const BUTTON_Y = 84;
const PREV_GLYPH = STRINGS.codex_prev_page;
const NEXT_GLYPH = STRINGS.codex_next_page;

interface CodexCell {
    readonly id: string;
    readonly part: PartDef;
    readonly sprite: Sprite;
    readonly glow: Node;
    readonly placeholder: Node;
    readonly name: Label;
    readonly desc: Label;
}

interface CodexPage {
    readonly systemId: string;
    readonly node: Node;
    readonly cells: CodexCell[];
    readonly paths: string[];
}

function systemName(systemId: string): string {
    const system: SystemDef | undefined = SYSTEMS[systemId];
    return system === undefined ? systemId : system.name;
}

function systemDesc(systemId: string): string {
    const system: SystemDef | undefined = SYSTEMS[systemId];
    return system === undefined ? '' : system.desc;
}

function readBack(params: unknown): ViewId {
    if (typeof params === 'object' && params !== null) {
        const value = (params as Partial<CodexParams>).back;
        if (value !== undefined && value !== 'codex') {
            return value;
        }
    }
    return 'home';
}

/** 每个系统的主题色来自 config/art.ts，图鉴标题跟着关卡走 */
function accentColor(systemId: string): Color {
    return colorFromHex(levelArt(systemId).accent);
}

export class CodexView implements View {
    readonly id: ViewId = 'codex';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly pages: CodexPage[] = [];
    private readonly emblem: Sprite;
    private readonly systemLabel: Label;
    private readonly descLabel: Label;
    private readonly pageLabel: Label;
    private readonly unlockedLabel: Label;
    private readonly prevButton: TextButton;
    private readonly nextButton: TextButton;

    private back: ViewId = 'home';
    private pageIndex = 0;
    private tokenSeq = 0;
    /** 当前页已加载（持有引用）的路径 */
    private loadedPaths: string[] = [];
    private loadedPage = -1;
    private readonly unlockedCounts = new Map<string, number>();

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;

        const root = createFullScreen('CodexView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgCodex', root);
        addSprite(bgNode, services().assets.getSpriteFrame(UI_ASSET.bgCodex));

        const title = createNode('title', root);
        addLabel(title, STRINGS.title_codex, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.title + THEME.spacing.sm,
        });
        place(title, CENTER_X, TITLE_Y);

        const emblemNode = createNode('emblem', root);
        setSize(emblemNode, HEADER_EMBLEM, HEADER_EMBLEM);
        this.emblem = addSprite(emblemNode, null);
        place(emblemNode, THEME.spacing.md + HEADER_EMBLEM / 2, HEADER_Y);

        const systemNode = createNode('systemName', root);
        setAnchor(systemNode, 0, 0.5);
        place(systemNode, THEME.spacing.md + HEADER_EMBLEM + THEME.spacing.sm, HEADER_Y + 10);
        this.systemLabel = addLabel(systemNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: GRID_WIDTH / 2,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });

        const descNode = createNode('systemDesc', root);
        setAnchor(descNode, 0, 0.5);
        place(descNode, THEME.spacing.md + HEADER_EMBLEM + THEME.spacing.sm, HEADER_Y - 22);
        this.descLabel = addLabel(descNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: 320,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });

        const pageNode = createNode('pageNumber', root);
        setAnchor(pageNode, 1, 0.5);
        place(pageNode, THEME.design.width - THEME.spacing.md, HEADER_Y + 10);
        this.pageLabel = addLabel(pageNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.primary,
            bold: true,
            hAlign: HorizontalTextAlignment.RIGHT,
            vAlign: VerticalTextAlignment.CENTER,
            width: GRID_WIDTH / 2,
            height: THEME.fontSize.caption + THEME.spacing.xs,
        });

        const unlockedNode = createNode('unlockedCount', root);
        setAnchor(unlockedNode, 1, 0.5);
        place(unlockedNode, THEME.design.width - THEME.spacing.md, HEADER_Y - 20);
        this.unlockedLabel = addLabel(unlockedNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.RIGHT,
            vAlign: VerticalTextAlignment.CENTER,
            width: GRID_WIDTH / 2,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });

        this.buildPages(root);

        this.prevButton = new TextButton(
            root,
            PREV_GLYPH,
            () => {
                this.setPage(this.pageIndex - 1);
            },
            {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.heading,
            },
        );
        this.prevButton.place(CENTER_X - COLUMN_STEP, BUTTON_Y);

        const closeButton = new TextButton(
            root,
            STRINGS.btn_back,
            () => {
                this.router.show(this.back);
            },
            { width: BUTTON_WIDTH, height: BUTTON_HEIGHT, variant: 'primary' },
        );
        closeButton.place(CENTER_X, BUTTON_Y);

        this.nextButton = new TextButton(
            root,
            NEXT_GLYPH,
            () => {
                this.setPage(this.pageIndex + 1);
            },
            {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.heading,
            },
        );
        this.nextButton.place(CENTER_X + COLUMN_STEP, BUTTON_Y);

        this.node.active = false;
    }

    show(params?: unknown): void {
        this.back = readBack(params);
        this.node.active = true;
        this.setPage(0);
        this.refresh();
    }

    hide(): void {
        this.tokenSeq += 1;
        this.releasePage();
        this.node.active = false;
    }

    dispose(): void {
        this.tokenSeq += 1;
        this.releasePage();
        this.node.destroy();
    }

    private buildPages(root: Node): void {
        for (const systemId of SYSTEM_ORDER) {
            const pageNode = createFullScreen(`page_${systemId}`, root);
            const cells: CodexCell[] = [];
            const paths: string[] = [];

            let slot = 0;
            for (const id of PART_IDS) {
                const part: PartDef | undefined = PARTS[id];
                if (part === undefined) {
                    warn(`[CodexView] parts.ts 缺少零件记录：${id}`);
                    continue;
                }
                if (part.systemId !== systemId) {
                    continue;
                }
                paths.push(partSpritePath(id), partMaskPath(id));
                cells.push(
                    this.createCell(
                        pageNode,
                        id,
                        part,
                        slot % COLUMNS,
                        Math.floor(slot / COLUMNS),
                    ),
                );
                slot += 1;
            }

            pageNode.active = false;
            this.pages.push({ systemId, node: pageNode, cells, paths });
        }
    }

    private createCell(
        parent: Node,
        id: string,
        part: PartDef,
        column: number,
        row: number,
    ): CodexCell {
        const cell = createArtPanel(`cell_${id}`, parent, CELL_WIDTH, CELL_HEIGHT);
        place(
            cell,
            CENTER_X + (column - (COLUMNS - 1) / 2) * COLUMN_STEP,
            GRID_TOP - CELL_HEIGHT / 2 - row * ROW_STEP,
        );

        // 解锁后零件背后的一圈弱光，让彩色零件从深色卡片里浮起来
        const glow = createNode('glow', cell);
        setSize(glow, PART_BOX, PART_BOX);
        setPos(glow, 0, SPRITE_Y);
        const glowGraphics = glow.addComponent(Graphics);
        glowGraphics.fillColor = withAlpha(THEME.color.primary, 26);
        glowGraphics.circle(0, 0, PART_BOX * 0.46);
        glowGraphics.fill();
        glow.active = false;

        const placeholder = createNode('placeholder', cell);
        setSize(placeholder, PART_BOX, PART_BOX);
        setPos(placeholder, 0, SPRITE_Y);
        addRoundedRect(placeholder, PART_BOX, PART_BOX, THEME.radius.chip, THEME.color.panelDeep, {
            strokeColor: THEME.color.line,
            strokeWidth: UI_STROKE_WIDTH,
        });

        const spriteNode = createNode('sprite', cell);
        const drawSize = Math.min(part.size, PART_BOX);
        setSize(spriteNode, drawSize, drawSize);
        setPos(spriteNode, 0, SPRITE_Y);
        const sprite = addSprite(spriteNode, null);

        const nameNode = createNode('name', cell);
        const name = addLabel(nameNode, '', {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CELL_TEXT_WIDTH,
            height: THEME.fontSize.body,
        });
        setPos(nameNode, 0, NAME_Y);

        const descNode = createNode('desc', cell);
        setAnchor(descNode, 0.5, 1);
        setPos(descNode, 0, DESC_TOP);
        const desc = addLabel(descNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.TOP,
            overflow: Overflow.RESIZE_HEIGHT,
            width: CELL_TEXT_WIDTH,
            lineHeight: CAPTION_LINE_HEIGHT,
        });

        return { id, part, sprite, glow, placeholder, name, desc };
    }

    private setPage(index: number): void {
        const count = this.pages.length;
        if (count === 0) {
            return;
        }
        const next = Math.min(count - 1, Math.max(0, index));
        if (next === this.pageIndex && this.loadedPage === next) {
            return;
        }
        this.pageIndex = next;
        for (let i = 0; i < count; i++) {
            this.pages[i].node.active = i === this.pageIndex;
        }
        const page = this.pages[this.pageIndex];
        this.systemLabel.string = systemName(page.systemId);
        this.systemLabel.color = accentColor(page.systemId);
        this.descLabel.string = systemDesc(page.systemId);
        this.emblem.spriteFrame = services().assets.getSpriteFrame(systemEmblem(page.systemId));
        this.pageLabel.string = `${this.pageIndex + 1} / ${count}`;
        this.unlockedLabel.string = `${STRINGS.codex_unlocked} ${this.unlockedCounts.get(page.systemId) ?? 0} / ${page.cells.length}`;
        this.prevButton.setEnabled(this.pageIndex > 0);
        this.nextButton.setEnabled(this.pageIndex < count - 1);

        this.loadPage(page);
    }

    /** 只加载当前页：先归还上一页引用，再预加载本页 */
    private loadPage(page: CodexPage): void {
        this.tokenSeq += 1;
        const token = this.tokenSeq;
        this.releasePage();
        this.loadedPage = this.pageIndex;
        const paths = page.paths.slice();
        this.loadedPaths = paths;
        services().assets.preload(paths).then(
            () => {
                if (token === this.tokenSeq) {
                    this.refresh();
                } else {
                    // 加载期间切页 / 关闭：归还本次引用（已被 releasePage 释放过则自动跳过）
                    services().assets.release(paths);
                }
            },
            (err: unknown) => {
                warn('[CodexView] 本页零件贴图未全部加载成功，改用已缓存资源渲染', err);
                if (token === this.tokenSeq) {
                    this.refresh();
                }
            },
        );
    }

    private releasePage(): void {
        if (this.loadedPaths.length === 0) {
            this.loadedPage = -1;
            return;
        }
        // 先摘 spriteFrame 再 release，避免贴图销毁后 Sprite 还指过去
        for (const page of this.pages) {
            for (const cell of page.cells) {
                cell.sprite.spriteFrame = null;
            }
        }
        services().assets.release(this.loadedPaths);
        this.loadedPaths = [];
        this.loadedPage = -1;
    }

    /** 按存档与资源缓存刷新全部格子的贴图与文案 */
    private refresh(): void {
        const assets = services().assets;
        const unlockedIds = services().save.get().codex;

        for (const page of this.pages) {
            let unlockedOnPage = 0;
            for (const cell of page.cells) {
                const unlocked = unlockedIds.indexOf(cell.id) !== -1;
                if (unlocked) {
                    unlockedOnPage += 1;
                }
                const path = unlocked ? partSpritePath(cell.id) : partMaskPath(cell.id);
                const frame = assets.getSpriteFrame(path);

                cell.sprite.spriteFrame = frame;
                cell.sprite.color = unlocked
                    ? Color.WHITE
                    : withAlpha(THEME.color.textSecondary, 120);
                cell.glow.active = unlocked && frame !== null;
                cell.placeholder.active = frame === null;
                cell.name.string = unlocked ? cell.part.name : STRINGS.codex_locked;
                cell.name.color = unlocked ? THEME.color.textPrimary : THEME.color.textDim;
                cell.desc.string = unlocked ? cell.part.desc : STRINGS.codex_locked_desc;
            }
            if (page.systemId === this.pages[this.pageIndex].systemId) {
                this.unlockedLabel.string = `${STRINGS.codex_unlocked} ${unlockedOnPage} / ${page.cells.length}`;
            }
            this.unlockedCounts.set(page.systemId, unlockedOnPage);
        }
    }
}
