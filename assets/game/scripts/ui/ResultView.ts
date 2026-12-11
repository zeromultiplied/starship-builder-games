/**
 * 结算面板（scripts/ui/ResultView.ts）
 *
 * 胜利态与失败态两种布局，由构造参数（ResultData.mode）决定；按钮回调由 GameView 传入，
 * 面板自身不关闭（由 GameView 负责 close()，以便复活走广告时面板能等到结果）。
 * 失败态只提供复活 / 重试 / 回营地，没有跳关。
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
import { PARTS, PartDef, partSpritePath } from '../config/parts';
import { STRINGS } from '../config/strings';
import { THEME } from './theme';
import {
    addLabel,
    addNineSliceSprite,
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
    UI_SQUARE_INSET,
    VerticalStack,
} from './ViewRouter';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const PADDING = THEME.spacing.lg;
const TEXT_WIDTH = PANEL_WIDTH - PADDING * 2;
const BUTTON_WIDTH = TEXT_WIDTH;
const BUTTON_HEIGHT = THEME.radius.button * 2;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const LINE_HEIGHT = THEME.fontSize.body + THEME.spacing.xs;
const STAR_SIZE = THEME.spacing.xl + THEME.spacing.xs;
const STAR_STEP = STAR_SIZE + THEME.spacing.xs;
const STAR_COUNT = 3;
const PART_ICON_SIZE = THEME.spacing.xl + THEME.spacing.xs;
const PART_ICON_STEP = PART_ICON_SIZE + THEME.spacing.xs;
const CAPTION_LINE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const CAPTION_HEIGHT = CAPTION_LINE_HEIGHT * 2;
const GAP = THEME.spacing.sm;
const SMALL_BUTTON_WIDTH = (BUTTON_WIDTH - GAP * 2) / 3;
/** 结算页的最高连击文案前缀，数字由界面拼接 */
const COMBO_RESULT_PREFIX = '最高连击 ×';

export interface WinResultData {
    mode: 'win';
    stars: number;
    remaining: number;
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

export class ResultView {
    private readonly root: Node;
    private closed = false;

    constructor(parent: Node, data: ResultData) {
        const panelHeight =
            data.mode === 'win' ? winPanelHeight(data) : failPanelHeight();
        const frame = createPopupFrame('ResultView', parent, PANEL_WIDTH, panelHeight);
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

        this.addTitle(
            panel,
            stack,
            STRINGS.result_win_title,
            THEME.color.primary,
        );

        // 星级
        const starsY = stack.next(STAR_SIZE, GAP);
        // 金色爆闪垫在星级后面，庆祝感来自这一层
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

        this.addLine(
            panel,
            stack,
            `${STRINGS.result_remaining_time} ${formatClock(data.remaining)}`,
            THEME.color.textPrimary,
        );

        this.addLine(
            panel,
            stack,
            `${COMBO_RESULT_PREFIX}${data.maxCombo}`,
            THEME.color.accent,
        );

        const hasNewParts = data.newParts.length > 0;
        this.addLine(
            panel,
            stack,
            hasNewParts ? STRINGS.result_new_parts : STRINGS.result_no_new_parts,
            THEME.color.textSecondary,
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
                addNineSliceSprite(
                    icon,
                    assets.getSpriteFrame(UI_ASSET.btnSquare),
                    UI_SQUARE_INSET,
                );
                // 一个节点只能挂一个渲染组件：Sprite 必须放在子节点上，
                // 否则会和上面的 Graphics 冲突而被引擎拒绝添加，导致贴图不显示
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

        const back = new TextButton(
            panel,
            STRINGS.btn_back,
            data.onBack,
            {
                width: BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                fill: THEME.color.panel,
                stroke: THEME.color.primary,
                textColor: THEME.color.textPrimary,
            },
        );
        setPos(back.node, 0, stack.next(BUTTON_HEIGHT, 0));
    }

    private addTitle(
        panel: Node,
        stack: VerticalStack,
        text: string,
        color: Color,
    ): void {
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

    private addLine(
        panel: Node,
        stack: VerticalStack,
        text: string,
        color: Color,
    ): void {
        const node = createNode('line', panel);
        addLabel(node, text, {
            fontSize: THEME.fontSize.body,
            color,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: LINE_HEIGHT,
        });
        setPos(node, 0, stack.next(LINE_HEIGHT, GAP));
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

    private addSmallButton(
        row: Node,
        column: number,
        text: string,
        handler: () => void,
    ): void {
        const button = new TextButton(
            row,
            text,
            () => {
                handler();
            },
            {
                width: SMALL_BUTTON_WIDTH,
                height: BUTTON_HEIGHT,
                fill: THEME.color.panel,
                stroke: THEME.color.primary,
                textColor: THEME.color.textPrimary,
            },
        );
        setPos(button.node, column * (SMALL_BUTTON_WIDTH + GAP), 0);
    }
}

function winPanelHeight(data: WinResultData): number {
    const rows = [TITLE_HEIGHT, STAR_SIZE, LINE_HEIGHT, LINE_HEIGHT, LINE_HEIGHT, BUTTON_HEIGHT];
    if (data.newParts.length > 0) {
        rows.push(PART_ICON_SIZE, CAPTION_HEIGHT);
    }
    if (data.hasNext) {
        rows.push(BUTTON_HEIGHT);
    }
    return stackHeight(rows);
}

function failPanelHeight(): number {
    return stackHeight([
        TITLE_HEIGHT,
        LINE_HEIGHT,
        LINE_HEIGHT,
        BUTTON_HEIGHT,
        BUTTON_HEIGHT,
        BUTTON_HEIGHT,
    ]);
}
