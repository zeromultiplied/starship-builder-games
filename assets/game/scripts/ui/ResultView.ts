/**
 * 结算面板（scripts/ui/ResultView.ts）
 *
 * 胜利态：星级 → 三格成绩（错放 / 最高连击 / 手册进度）→ 新解锁零件 → 整理度与前后对比占位 → 操作按钮。
 * 失败态：时间耗尽说明 + 复活（按 canRevive 灰化）/ 重试 / 回营地。
 * 按钮回调由 GameView 传入，面板自身不关闭（由 GameView 负责 close()，以便复活走广告时面板能等到结果）。
 *
 * 占位说明：「整理度」和「修复前后对比图」依赖整理层（阶段 B），这里只留结构，
 * 不填任何伪造数值——灰框 + 「待整理层接入」文案，等阶段 B 接入真实数据后替换。
 */

import {
    Color,
    HorizontalTextAlignment,
    Node,
    Overflow,
    VerticalTextAlignment,
} from 'cc';
import { services } from '../core/Services';
import { spawnFx } from '../fx/Flipbook';
import { PARTS, PART_IDS, PartDef, partSpritePath } from '../config/parts';
import { STRINGS } from '../config/strings';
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
    createPopupFrame,
    formatClock,
    TextButton,
    UI_ASSET,
    VerticalStack,
} from './ViewRouter';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const PADDING = THEME.spacing.lg;
const TEXT_WIDTH = PANEL_WIDTH - PADDING * 2;
const BUTTON_WIDTH = TEXT_WIDTH;
const BUTTON_HEIGHT = THEME.radius.button * 2;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const GAP = THEME.spacing.sm;
const STAR_SIZE = 60;
const STAR_STEP = STAR_SIZE + THEME.spacing.xs;
const STAR_COUNT = 3;
const PART_ICON_SIZE = 56;
const PART_ICON_STEP = PART_ICON_SIZE + THEME.spacing.xs;
const CAPTION_LINE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const CAPTION_HEIGHT = CAPTION_LINE_HEIGHT * 2;
const SMALL_BUTTON_WIDTH = (BUTTON_WIDTH - GAP * 2) / 3;

/** 三格成绩 */
const STAT_ROW_HEIGHT = 88;
const STAT_GAP = THEME.spacing.sm;
const STAT_WIDTH = (TEXT_WIDTH - STAT_GAP * 2) / 3;
/** 整理度占位（阶段 B） */
const TIDY_HEIGHT = 64;
/** 前后对比图占位（阶段 B） */
const COMPARE_HEIGHT = 92;

/** 结算页的最高连击文案前缀，数字由界面拼接 */
const COMBO_RESULT_PREFIX = '×';
/** 手册进度文案：已解锁 / 总数，数字由界面拼接 */
const MANUAL_PROGRESS_SEPARATOR = '/';

export interface WinResultData {
    mode: 'win';
    stars: number;
    remaining: number;
    /** 本局错放次数 */
    wrongCount: number;
    /** 本局最高连击 */
    maxCombo: number;
    newParts: string[];
    hasNext: boolean;
    onNext: () => void;
    onReplay: () => void;
    onCodex: () => void;
    onBack: () => void;
}

export interface FailResultData {
    mode: 'fail';
    canRevive: boolean;
    onRevive: () => void;
    onRetry: () => void;
    onBack: () => void;
}

export type ResultData = WinResultData | FailResultData;

function stackHeight(rows: number[]): number {
    let total = PADDING * 2;
    for (let i = 0; i < rows.length; i++) {
        total += rows[i];
        if (i > 0) {
            total += GAP;
        }
    }
    return total;
}

function partName(id: string): string {
    const part: PartDef | undefined = PARTS[id];
    return part === undefined ? id : part.name;
}

/** 手册进度：已解锁零件 / 零件总数（存档里已有真实数据） */
function manualProgress(): { unlocked: number; total: number; text: string } {
    const total = PART_IDS.length;
    const unlocked = Math.min(services().save.get().codex.length, total);
    return { unlocked, total, text: `${unlocked}${MANUAL_PROGRESS_SEPARATOR}${total}` };
}

export class ResultView {
    private readonly root: Node;
    private closed = false;

    constructor(parent: Node, data: ResultData) {
        const panelHeight = data.mode === 'win' ? winPanelHeight(data) : failPanelHeight();
        const chrome =
            data.mode === 'win'
                ? {
                      fill: THEME.color.panelWarm,
                      edge: THEME.color.panelWarmEdge,
                      highlight: THEME.color.accent,
                  }
                : { edge: THEME.color.wrong };
        const frame = createPopupFrame('ResultView', parent, PANEL_WIDTH, panelHeight, chrome);
        this.root = frame.root;

        if (data.mode === 'win') {
            this.buildWin(frame.panel, panelHeight, data);
        } else {
            this.buildFail(frame.panel, panelHeight, data);
        }
    }

    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.root.destroy();
    }

    private buildWin(panel: Node, panelHeight: number, data: WinResultData): void {
        const stack = new VerticalStack(panelHeight, PADDING);
        const assets = services().assets;

        this.addTitle(panel, stack, STRINGS.result_win_title, THEME.color.primary);

        // 星级：金色爆闪垫在后面，庆祝感来自这一层
        const starsY = stack.next(STAR_SIZE, GAP);
        spawnFx(panel, 'win', 0, starsY, { scale: 1.2 });
        const starsRow = createNode('stars', panel);
        setSize(starsRow, TEXT_WIDTH, STAR_SIZE);
        setPos(starsRow, 0, starsY);
        for (let i = 0; i < STAR_COUNT; i++) {
            const star = createNode(`star_${i}`, starsRow);
            setSize(star, STAR_SIZE, STAR_SIZE);
            setPos(star, (i - (STAR_COUNT - 1) / 2) * STAR_STEP, 0);
            const path = i < data.stars ? UI_ASSET.iconStarOn : UI_ASSET.iconStarOff;
            addSprite(star, assets.getSpriteFrame(path));
        }

        // 三格成绩：错放 / 最高连击 / 手册进度
        const manual = manualProgress();
        const statsRow = createNode('stats', panel);
        setSize(statsRow, TEXT_WIDTH, STAT_ROW_HEIGHT);
        setPos(statsRow, 0, stack.next(STAT_ROW_HEIGHT, GAP));
        this.addStat(statsRow, -1, String(data.wrongCount), STRINGS.result_wrong_count, THEME.color.wrong);
        this.addStat(
            statsRow,
            0,
            `${COMBO_RESULT_PREFIX}${data.maxCombo}`,
            STRINGS.result_max_combo_label,
            THEME.color.accent,
        );
        this.addStat(statsRow, 1, manual.text, STRINGS.result_manual_label, THEME.color.primary);

        this.addLine(
            panel,
            stack,
            `${STRINGS.result_remaining_time} ${formatClock(data.remaining)}`,
            THEME.color.textSecondary,
        );

        const hasNewParts = data.newParts.length > 0;
        this.addCaptionLine(
            panel,
            stack,
            hasNewParts ? STRINGS.result_new_parts : STRINGS.result_no_new_parts,
        );
        if (hasNewParts) {
            const iconsRow = createNode('newParts', panel);
            setSize(iconsRow, TEXT_WIDTH, PART_ICON_SIZE);
            setPos(iconsRow, 0, stack.next(PART_ICON_SIZE, GAP));
            const count = data.newParts.length;
            // 最多可能一次解锁 10 件：超过 5 件时自动缩小图标间距与尺寸，避免挤出面板
            const step = Math.min(PART_ICON_STEP, TEXT_WIDTH / Math.max(1, count));
            const iconSize = Math.min(PART_ICON_SIZE, step * 0.9);
            for (let i = 0; i < count; i++) {
                const icon = createNode(`part_${i}`, iconsRow);
                setSize(icon, iconSize, iconSize);
                setPos(icon, (i - (count - 1) / 2) * step, 0);
                addRoundedRect(icon, iconSize, iconSize, 10, THEME.color.panelDeep, {
                    strokeColor: THEME.color.line,
                });
                // 一个节点只能挂一个渲染组件：贴图必须放在子节点上
                const iconImage = createNode('image', icon);
                setSize(iconImage, iconSize * 0.82, iconSize * 0.82);
                addSprite(iconImage, assets.getSpriteFrame(partSpritePath(data.newParts[i])));
            }

            this.addCaption(
                panel,
                stack,
                count > 5
                    ? `${partName(data.newParts[0])} 等 ${count} 件`
                    : data.newParts.map(partName).join('、'),
            );
        }

        // 整理度：依赖整理层（阶段 B），先留结构
        this.addPlaceholder(
            panel,
            stack.next(TIDY_HEIGHT, GAP),
            TIDY_HEIGHT,
            STRINGS.result_tidy_title,
            STRINGS.result_tidy_pending,
        );

        // 修复前后对比图：同样依赖整理层，先留结构
        this.addPlaceholder(
            panel,
            stack.next(COMPARE_HEIGHT, GAP),
            COMPARE_HEIGHT,
            STRINGS.result_compare_title,
            STRINGS.result_compare_hint,
        );

        if (data.hasNext) {
            const next = new TextButton(panel, STRINGS.btn_next_level, data.onNext, {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
            });
            setPos(next.node, 0, stack.next(BUTTON_HEIGHT, GAP));
        }

        const row = createNode('actions', panel);
        setSize(row, BUTTON_WIDTH, BUTTON_HEIGHT);
        setPos(row, 0, stack.next(BUTTON_HEIGHT, 0));
        this.addSmallButton(row, -1, STRINGS.btn_replay, data.onReplay);
        this.addSmallButton(row, 0, STRINGS.btn_codex, data.onCodex);
        this.addSmallButton(row, 1, STRINGS.btn_back, data.onBack);
    }

    private buildFail(panel: Node, panelHeight: number, data: FailResultData): void {
        const stack = new VerticalStack(panelHeight, PADDING);

        this.addTitle(panel, stack, STRINGS.fail_title, THEME.color.wrong);
        this.addLine(panel, stack, STRINGS.fail_desc, THEME.color.textPrimary);
        this.addLine(
            panel,
            stack,
            data.canRevive ? STRINGS.fail_revive_desc : STRINGS.fail_revive_used,
            THEME.color.textSecondary,
        );

        // 复活入口：广告不可用 / 次数用完时直接灰掉，不再让玩家点了没反应
        const revive = new TextButton(panel, STRINGS.btn_revive, data.onRevive, {
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
        });
        setPos(revive.node, 0, stack.next(BUTTON_HEIGHT, GAP));
        revive.setEnabled(data.canRevive);

        const retry = new TextButton(panel, STRINGS.btn_retry, data.onRetry, {
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
        });
        setPos(retry.node, 0, stack.next(BUTTON_HEIGHT, GAP));

        const back = new TextButton(panel, STRINGS.btn_back, data.onBack, {
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
            variant: 'secondary',
            textColor: THEME.color.textPrimary,
        });
        setPos(back.node, 0, stack.next(BUTTON_HEIGHT, 0));
    }

    private addTitle(panel: Node, stack: VerticalStack, text: string, color: Color): void {
        const node = createNode('title', panel);
        addLabel(node, text, {
            fontSize: THEME.fontSize.title,
            color,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: TITLE_HEIGHT,
        });
        setPos(node, 0, stack.next(TITLE_HEIGHT, GAP));
    }

    private addLine(panel: Node, stack: VerticalStack, text: string, color: Color): void {
        const node = createNode('line', panel);
        addLabel(node, text, {
            fontSize: THEME.fontSize.body,
            color,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: THEME.fontSize.body + THEME.spacing.xs,
        });
        setPos(node, 0, stack.next(THEME.fontSize.body + THEME.spacing.xs, GAP));
    }

    /** 单行说明（新解锁零件提示） */
    private addCaptionLine(panel: Node, stack: VerticalStack, text: string): void {
        const node = createNode('captionLine', panel);
        addLabel(node, text, {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: CAPTION_LINE_HEIGHT,
        });
        setPos(node, 0, stack.next(CAPTION_LINE_HEIGHT, GAP));
    }

    private addCaption(panel: Node, stack: VerticalStack, text: string): void {
        const node = createNode('caption', panel);
        setAnchor(node, 0.5, 1);
        setPos(node, 0, stack.next(CAPTION_HEIGHT, GAP) + CAPTION_HEIGHT / 2);
        addLabel(node, text, {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.TOP,
            overflow: Overflow.RESIZE_HEIGHT,
            width: TEXT_WIDTH,
            lineHeight: CAPTION_LINE_HEIGHT,
        });
    }

    /** 三格成绩里的单格：凹陷底 + 数值 + 标签 */
    private addStat(row: Node, column: number, value: string, label: string, color: Color): void {
        const cell = createNode('stat', row);
        setSize(cell, STAT_WIDTH, STAT_ROW_HEIGHT - THEME.spacing.xs);
        setPos(cell, column * (STAT_WIDTH + STAT_GAP), 0);

        addRoundedRect(cell, STAT_WIDTH, STAT_ROW_HEIGHT - THEME.spacing.xs, 12, THEME.color.panelDeep, {
            strokeColor: THEME.color.line,
            opacity: 235,
        });

        const valueNode = createNode('value', cell);
        addLabel(valueNode, value, {
            fontSize: THEME.fontSize.heading,
            color,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: STAT_WIDTH,
            height: THEME.fontSize.heading + THEME.spacing.xs,
        });
        setPos(valueNode, 0, 12);

        const labelNode = createNode('label', cell);
        addLabel(labelNode, label, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: STAT_WIDTH,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(labelNode, 0, -22);
    }

    /**
     * 阶段 B 占位块：只有标题与「待接入」说明，不填任何数值。
     * 用一个虚线感的灰框标出位置，接入整理层后换成真实内容。
     */
    private addPlaceholder(
        panel: Node,
        y: number,
        height: number,
        title: string,
        hint: string,
    ): void {
        const block = createNode('placeholder', panel);
        setSize(block, TEXT_WIDTH, height);
        setPos(block, 0, y);
        addRoundedRect(block, TEXT_WIDTH, height, 12, THEME.color.panelDeep, {
            strokeColor: THEME.color.textDim,
            strokeWidth: 1,
            opacity: 150,
        });

        const titleNode = createNode('title', block);
        addLabel(titleNode, title, {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: THEME.fontSize.caption + THEME.spacing.xs,
        });
        setPos(titleNode, 0, height / 2 - THEME.spacing.md - 4);

        const hintNode = createNode('hint', block);
        addLabel(hintNode, hint, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(hintNode, 0, -height / 2 + THEME.spacing.md + 4);
    }

    private addSmallButton(row: Node, column: number, text: string, handler: () => void): void {
        const button = new TextButton(
            row,
            text,
            () => {
                handler();
            },
            {
                width: SMALL_BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        setPos(button.node, column * (SMALL_BUTTON_WIDTH + GAP), 0);
    }
}

function winPanelHeight(data: WinResultData): number {
    // 顺序必须与 buildWin 的 stack.next() 调用顺序一致
    const rows = [
        TITLE_HEIGHT,
        STAR_SIZE,
        STAT_ROW_HEIGHT,
        THEME.fontSize.body + THEME.spacing.xs,
        CAPTION_LINE_HEIGHT,
    ];
    if (data.newParts.length > 0) {
        rows.push(PART_ICON_SIZE, CAPTION_HEIGHT);
    }
    rows.push(TIDY_HEIGHT, COMPARE_HEIGHT);
    if (data.hasNext) {
        rows.push(BUTTON_HEIGHT);
    }
    rows.push(BUTTON_HEIGHT);
    return stackHeight(rows);
}

function failPanelHeight(): number {
    return stackHeight([
        TITLE_HEIGHT,
        THEME.fontSize.body + THEME.spacing.xs,
        THEME.fontSize.body + THEME.spacing.xs,
        BUTTON_HEIGHT,
        BUTTON_HEIGHT,
        BUTTON_HEIGHT,
    ]);
}
