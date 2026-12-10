/**
 * 零件蓝图图鉴（scripts/ui/CodexView.ts）
 *
 * 按系统分页：8 页，每页 10 个零件（4 列 × 3 行，最后一行留空位）。
 * 页头是系统徽章 + 系统名 + 一句话说明，右侧是页码与本页解锁进度。
 *
 * 已解锁：彩色贴图 + 名称 + desc；未解锁：剪影贴图 +「???」。
 * 打开时预加载全部零件贴图与剪影：assets.preload 可能因部分资源暂缺而 reject，
 * 捕获后用缓存里已有的资源渲染，缺图的格子显示占位方块，界面不会崩。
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
import { PARTS, PartDef, partMaskPath, partSpritePath } from '../config/parts';
import { SYSTEMS, SYSTEM_ORDER, SystemDef } from '../config/ship';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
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

/** 图鉴每页 4 列 × 3 行：每系统 10 个零件正好一页放下 */
const COLUMNS = 4;
const CENTER_X = THEME.design.width / 2;
const TITLE_Y = THEME.design.height - THEME.spacing.xl;
const HEADER_Y = TITLE_Y - 66;
const HEADER_EMBLEM = 54;
const GRID_WIDTH = THEME.design.width - THEME.spacing.md * 2;
const CELL_GAP = THEME.spacing.md;
const CELL_WIDTH = (GRID_WIDTH - CELL_GAP * (COLUMNS - 1)) / COLUMNS;
const CAPTION_LINE_HEIGHT = THEME.fontSize.caption + 6;
const PART_BOX = 96;
/** 图鉴里的零件按比例缩小，保证四列也能放下最大号零件 */
const PART_RENDER_SCALE = 0.82;
/**
 * 格子高度由纵向可用范围反推（页头下沿 → 底部按钮上沿），
 * 3 行卡片正好铺满。
 */
const CELL_HEIGHT = 210;
const CELL_PAD_TOP = THEME.spacing.sm;
const COLUMN_STEP = CELL_WIDTH + CELL_GAP;
const ROW_STEP = CELL_HEIGHT + CELL_GAP;
const GRID_TOP = HEADER_Y - THEME.spacing.xl;
const SPRITE_Y = CELL_HEIGHT / 2 - CELL_PAD_TOP - PART_BOX / 2;
const NAME_Y = SPRITE_Y - PART_BOX / 2 - 10 - THEME.fontSize.body / 2;
const DESC_TOP = NAME_Y - THEME.fontSize.body / 2 - 6;
const DESC_HEIGHT = CAPTION_LINE_HEIGHT * 2;
const CELL_TEXT_WIDTH = CELL_WIDTH - THEME.spacing.xs * 2;
const BUTTON_WIDTH = CELL_WIDTH;
/** 底部按钮与关卡地图页保持同一基线（BOTTOM_Y = 62、高 60） */
const BUTTON_HEIGHT = 60;
const BUTTON_Y = 62;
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
    const color = new Color();
    color.fromHEX(levelArt(systemId).accent);
    return color;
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
    /** 当前页加载的贴图（切页 / 关闭时成对释放，避免 80 个零件全进显存） */
    private ownedPaths: string[] = [];
    private loadedPage: CodexPage | null = null;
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
            const partIds = SYSTEMS[systemId].parts;
            const total = partIds.length;

            for (let slot = 0; slot < total; slot++) {
                const id = partIds[slot];
                const part: PartDef | undefined = PARTS[id];
                if (part === undefined) {
                    warn(`[CodexView] parts.ts 缺少零件记录：${id}`);
                    continue;
                }
                const row = Math.floor(slot / COLUMNS);
                const rowStart = row * COLUMNS;
                const rowCount = Math.min(COLUMNS, total - rowStart);
                const column = slot - rowStart + (COLUMNS - rowCount) / 2;
                cells.push(this.createCell(pageNode, id, part, column, row));
            }

            pageNode.active = false;
            this.pages.push({ systemId, node: pageNode, cells });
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
        glowGraphics.fillColor = new Color(63, 214, 224, 26);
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
        const spriteSize = Math.round(part.size * PART_RENDER_SCALE);
        setSize(spriteNode, spriteSize, spriteSize);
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
            overflow: Overflow.CLAMP,
            width: CELL_TEXT_WIDTH,
            height: DESC_HEIGHT,
            lineHeight: CAPTION_LINE_HEIGHT,
        });

        return { id, part, sprite, glow, placeholder, name, desc };
    }

    private setPage(index: number): void {
        const count = this.pages.length;
        if (count === 0) {
            return;
        }
        this.pageIndex = Math.min(count - 1, Math.max(0, index));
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

    /** 只加载当前页需要的贴图：已解锁要彩图，未解锁要剪影，10 张封顶 */
    private loadPage(page: CodexPage): void {
        if (this.loadedPage === page) {
            return;
        }
        this.releasePage();
        this.loadedPage = page;

        const unlockedIds = services().save.get().codex;
        const paths: string[] = [];
        for (const cell of page.cells) {
            const path = unlockedIds.indexOf(cell.id) !== -1
                ? partSpritePath(cell.id)
                : partMaskPath(cell.id);
            if (paths.indexOf(path) === -1) {
                paths.push(path);
            }
        }
        this.ownedPaths = paths;

        this.tokenSeq += 1;
        const token = this.tokenSeq;
        services().assets.preload(paths).then(
            () => {
                if (token === this.tokenSeq) {
                    this.refresh();
                } else if (this.loadedPage !== page) {
                    // 已切页 / 关闭：本次加载当场归还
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

    /** 释放当前页：先摘掉 SpriteFrame 引用，再归还资源 */
    private releasePage(): void {
        const page = this.loadedPage;
        this.loadedPage = null;
        if (page !== null) {
            for (const cell of page.cells) {
                cell.sprite.spriteFrame = null;
                cell.glow.active = false;
                cell.placeholder.active = true;
            }
        }
        if (this.ownedPaths.length > 0) {
            services().assets.release(this.ownedPaths);
            this.ownedPaths = [];
        }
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
                    : new Color(143, 163, 200, 120);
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
