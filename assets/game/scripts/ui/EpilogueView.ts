/**
 * 结语界面（scripts/ui/EpilogueView.ts）
 *
 * 最后一关的起飞演出结束后显示：结语插画（story/story_end）+ 结语文本 + 「继续」按钮。
 * 点击按钮后关闭并回调；插画资源缺失时只显示文字，不报错。
 * 弹窗类不注册进 ViewRouter，由使用方创建并负责 close()。
 */

import {
    HorizontalTextAlignment,
    Node,
    Overflow,
    SpriteFrame,
    VerticalTextAlignment,
} from 'cc';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
import { addLabel, addSprite, createNode, setAnchor, setPos, setSize } from './UIKit';
import { createPopupFrame, TextButton, UI_ASSET, VerticalStack } from './ViewRouter';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.md * 2;
const PADDING = THEME.spacing.md;
/** 插画与文本的最大宽度：560 */
const TEXT_WIDTH = PANEL_WIDTH - PADDING * 2;
const ILLUSTRATION_MAX_WIDTH = TEXT_WIDTH;
const ILLUSTRATION_MAX_HEIGHT = THEME.design.height / 2;
const TEXT_LINE_HEIGHT = THEME.fontSize.body + THEME.spacing.xs;
const TEXT_HEIGHT = TEXT_LINE_HEIGHT * 3;
const BUTTON_WIDTH = TEXT_WIDTH;
const BUTTON_HEIGHT = THEME.radius.button * 2;
const GAP = THEME.spacing.md;

interface IllustrationSize {
    readonly width: number;
    readonly height: number;
}

/** 按原图比例把插画缩进最大尺寸；原图尺寸无效时返回 null（不显示插画） */
function illustrationSize(frame: SpriteFrame): IllustrationSize | null {
    const source = frame.originalSize;
    if (source.width <= 0 || source.height <= 0) {
        return null;
    }
    const scale = Math.min(
        ILLUSTRATION_MAX_WIDTH / source.width,
        ILLUSTRATION_MAX_HEIGHT / source.height,
    );
    return { width: source.width * scale, height: source.height * scale };
}

export class EpilogueView {
    private readonly root: Node;
    private closed = false;

    constructor(parent: Node, onContinue: () => void) {
        const frame = services().assets.getSpriteFrame(UI_ASSET.storyEnd);
        const illustration = frame === null ? null : illustrationSize(frame);
        const illustrationHeight = illustration === null ? 0 : illustration.height;
        const illustrationGap = illustration === null ? 0 : GAP;

        const panelHeight =
            PADDING * 2 +
            illustrationHeight +
            illustrationGap +
            TEXT_HEIGHT +
            GAP +
            BUTTON_HEIGHT;

        const popup = createPopupFrame('EpilogueView', parent, PANEL_WIDTH, panelHeight);
        this.root = popup.root;
        const stack = new VerticalStack(panelHeight, PADDING);

        if (illustration !== null && frame !== null) {
            const node = createNode('illustration', popup.panel);
            setSize(node, illustration.width, illustration.height);
            addSprite(node, frame);
            setPos(node, 0, stack.next(illustration.height, GAP));
        }

        // 结语文本：锚点放在顶边，行数变化时向下生长，不会挤动下面的按钮
        const text = createNode('epilogue', popup.panel);
        setAnchor(text, 0.5, 1);
        setPos(text, 0, stack.next(TEXT_HEIGHT, GAP) + TEXT_HEIGHT / 2);
        addLabel(text, STRINGS.story_epilogue, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.TOP,
            overflow: Overflow.RESIZE_HEIGHT,
            width: TEXT_WIDTH,
            lineHeight: TEXT_LINE_HEIGHT,
        });

        const button = new TextButton(popup.panel, STRINGS.btn_resume, onContinue, {
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
        });
        setPos(button.node, 0, stack.next(BUTTON_HEIGHT, 0));
    }

    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.root.destroy();
    }
}
