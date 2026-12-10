/**
 * 关卡开场故事（scripts/ui/StoryView.ts）
 *
 * 半透明遮罩 + 开场插画（story/story_open，已加载时显示在系统名与故事文本上方，
 * 宽度不超过 560 且保持原图比例；资源缺失时只显示文字，不报错）+ 系统名 + 故事文本 + 继续提示。
 * 点击任意位置关闭并回调。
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
import { createPopupFrame, systemEmblem, UI_ASSET, VerticalStack } from './ViewRouter';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.md * 2;
const PADDING = THEME.spacing.md;
/** 插画与文本的最大宽度：560 */
const TEXT_WIDTH = PANEL_WIDTH - PADDING * 2;
const ILLUSTRATION_MAX_WIDTH = TEXT_WIDTH;
const ILLUSTRATION_MAX_HEIGHT = THEME.design.height / 2;
const NAME_HEIGHT = THEME.fontSize.heading + THEME.spacing.xs;
const EMBLEM_SIZE = 34;
const STORY_LINE_HEIGHT = THEME.fontSize.body + THEME.spacing.xs;
const STORY_HEIGHT = STORY_LINE_HEIGHT * 3;
const HINT_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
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

export class StoryView {
    private readonly root: Node;
    private readonly onClose: () => void;
    private closed = false;

    constructor(
        parent: Node,
        systemId: string,
        systemName: string,
        story: string,
        onClose: () => void,
        cropped: SpriteFrame | null = null,
    ) {
        this.onClose = onClose;

        // 插画优先用关卡背景裁出来的宽幅；没有就退回 story_open
        const fallback = services().assets.getSpriteFrame(UI_ASSET.storyOpen);
        const frame = cropped ?? fallback;
        const illustration = frame === null ? null : illustrationSize(frame);
        const illustrationHeight = illustration === null ? 0 : illustration.height;
        const illustrationGap = illustration === null ? 0 : GAP;

        const panelHeight =
            PADDING * 2 +
            illustrationHeight +
            illustrationGap +
            NAME_HEIGHT +
            STORY_HEIGHT +
            HINT_HEIGHT +
            GAP * 2;

        const popup = createPopupFrame('StoryView', parent, PANEL_WIDTH, panelHeight);
        this.root = popup.root;

        const stack = new VerticalStack(panelHeight, PADDING);

        if (illustration !== null && frame !== null) {
            const node = createNode('illustration', popup.panel);
            setSize(node, illustration.width, illustration.height);
            addSprite(node, frame);
            setPos(node, 0, stack.next(illustration.height, GAP));
        }

        const nameRow = createNode('nameRow', popup.panel);
        setSize(nameRow, TEXT_WIDTH, NAME_HEIGHT);
        const emblemNode = createNode('emblem', nameRow);
        setSize(emblemNode, EMBLEM_SIZE, EMBLEM_SIZE);
        addSprite(emblemNode, services().assets.getSpriteFrame(systemEmblem(systemId)));
        setPos(emblemNode, -TEXT_WIDTH / 2 + EMBLEM_SIZE / 2, 0);
        const name = createNode('systemName', nameRow);
        addLabel(name, systemName, {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.primary,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH - EMBLEM_SIZE - THEME.spacing.lg,
            height: NAME_HEIGHT,
        });
        setPos(name, 0, 0);
        setPos(nameRow, 0, stack.next(NAME_HEIGHT, GAP));

        // 故事文本：锚点放在顶边，行数变化时向下生长，不会挤动下面的提示
        const text = createNode('story', popup.panel);
        setAnchor(text, 0.5, 1);
        setPos(text, 0, stack.next(STORY_HEIGHT, GAP) + STORY_HEIGHT / 2);
        addLabel(text, story, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.TOP,
            overflow: Overflow.RESIZE_HEIGHT,
            width: TEXT_WIDTH,
            lineHeight: STORY_LINE_HEIGHT,
        });

        const hint = createNode('hint', popup.panel);
        addLabel(hint, STRINGS.story_tap_continue, {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: HINT_HEIGHT,
        });
        setPos(hint, 0, stack.next(HINT_HEIGHT, 0));

        // 遮罩已吞掉 TOUCH_START，再监听 TOUCH_END 即「点击任意位置继续」
        popup.mask.on(Node.EventType.TOUCH_END, () => {
            services().audio.playSfx('click');
            this.close();
        });
    }

    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.root.destroy();
        this.onClose();
    }
}
