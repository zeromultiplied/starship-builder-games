/**
 * 加载界面（scripts/ui/LoadingView.ts）
 *
 * 订阅 assets:progress / assets:error：进度事件刷新进度条与百分比，
 * 失败事件切到失败提示与「重试」按钮。重试逻辑由 App 传入（构造参数 retry）。
 */

import {
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    VerticalTextAlignment,
    warn,
} from 'cc';
import { bus, ViewId } from '../core/EventBus';
import { services } from '../core/Services';
import { STRINGS } from '../config/strings';
import { THEME } from './theme';
import { addLabel, addRoundedRect, addSprite, createNode, setAnchor, setSize } from './UIKit';
import {
    createFullScreen,
    place,
    TextButton,
    UI_ASSET,
    UI_STROKE_WIDTH,
    View,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const CENTER_Y = THEME.design.height / 2;
const EMBLEM_SIZE = 132;
const EMBLEM_Y = CENTER_Y + 208;
const TITLE_Y = CENTER_Y + 92;
const SUBTITLE_Y = CENTER_Y + 50;
const BAR_Y = CENTER_Y - 6;
const PERCENT_Y = CENTER_Y - 52;
const RETRY_Y = CENTER_Y - 96;
const BAR_WIDTH = THEME.design.width - THEME.spacing.xl * 4;
const BAR_HEIGHT = THEME.spacing.md;
const RETRY_WIDTH = THEME.design.width / 2;
const BUTTON_HEIGHT = THEME.radius.button * 2;

export class LoadingView implements View {
    readonly id: ViewId = 'loading';
    readonly node: Node;

    private readonly retry: () => void;
    private readonly fill: Graphics;
    private readonly percent: Label;
    private readonly emblem: Sprite;
    private readonly titleNode: Node;
    private readonly subtitleNode: Node;
    private readonly progressGroup: Node;
    private readonly errorGroup: Node;

    private readonly handleReady = (): void => {
        this.emblem.spriteFrame = services().assets.getSpriteFrame(UI_ASSET.logoEmblem);
    };

    private readonly handleProgress = (payload: { progress: number }): void => {
        this.titleNode.active = true;
        this.subtitleNode.active = true;
        this.progressGroup.active = true;
        this.errorGroup.active = false;
        this.setProgress(payload.progress);
    };

    private readonly handleError = (payload: { message: string }): void => {
        warn(`[LoadingView] 资源加载失败：${payload.message}`);
        this.titleNode.active = false;
        this.subtitleNode.active = false;
        this.progressGroup.active = false;
        this.errorGroup.active = true;
    };

    constructor(parent: Node, retry: () => void) {
        this.retry = retry;

        const root = createFullScreen('LoadingView', parent);
        this.node = root;

        const emblemNode = createNode('emblem', root);
        setSize(emblemNode, EMBLEM_SIZE, EMBLEM_SIZE);
        this.emblem = addSprite(emblemNode, null);
        place(emblemNode, CENTER_X, EMBLEM_Y);

        const title = createNode('title', root);
        this.titleNode = title;
        addLabel(title, STRINGS.title_loading, {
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
        this.subtitleNode = subtitle;
        addLabel(subtitle, STRINGS.loading_desc, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(subtitle, CENTER_X, SUBTITLE_Y);

        this.progressGroup = createNode('progress', root);

        const track = createNode('track', this.progressGroup);
        setSize(track, BAR_WIDTH, BAR_HEIGHT);
        place(track, CENTER_X, BAR_Y);
        addRoundedRect(track, BAR_WIDTH, BAR_HEIGHT, BAR_HEIGHT / 2, THEME.color.panel, {
            strokeColor: THEME.color.textSecondary,
            strokeWidth: UI_STROKE_WIDTH,
        });

        // 进度填充：锚点放在左边缘，宽度随进度重绘
        const fillNode = createNode('fill', this.progressGroup);
        setSize(fillNode, BAR_WIDTH, BAR_HEIGHT);
        setAnchor(fillNode, 0, 0.5);
        place(fillNode, CENTER_X - BAR_WIDTH / 2, BAR_Y);
        this.fill = fillNode.addComponent(Graphics);

        const percentNode = createNode('percent', this.progressGroup);
        this.percent = addLabel(percentNode, '0%', {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: BAR_WIDTH,
            height: THEME.fontSize.body + THEME.spacing.xs,
        });
        place(percentNode, CENTER_X, PERCENT_Y);

        this.errorGroup = createNode('error', root);

        const errorTitle = createNode('errorTitle', this.errorGroup);
        addLabel(errorTitle, STRINGS.loading_failed_title, {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.wrong,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.heading + THEME.spacing.sm,
        });
        place(errorTitle, CENTER_X, TITLE_Y);

        const errorDesc = createNode('errorDesc', this.errorGroup);
        addLabel(errorDesc, STRINGS.loading_failed_desc, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.body + THEME.spacing.sm,
        });
        place(errorDesc, CENTER_X, BAR_Y);

        const retryButton = new TextButton(
            this.errorGroup,
            STRINGS.btn_retry_loading,
            () => {
                this.retry();
            },
            { width: RETRY_WIDTH, height: BUTTON_HEIGHT },
        );
        retryButton.place(CENTER_X, RETRY_Y);

        this.errorGroup.active = false;
        this.node.active = false;

        bus.on('assets:progress', this.handleProgress, this);
        bus.on('assets:error', this.handleError, this);
        bus.on('assets:ready', this.handleReady, this);
    }

    show(): void {
        this.node.active = true;
        this.titleNode.active = true;
        this.subtitleNode.active = true;
        this.progressGroup.active = true;
        this.errorGroup.active = false;
        this.handleReady();
        this.setProgress(0);
    }

    hide(): void {
        this.node.active = false;
    }

    dispose(): void {
        bus.off('assets:progress', this.handleProgress, this);
        bus.off('assets:error', this.handleError, this);
        bus.off('assets:ready', this.handleReady, this);
        this.node.destroy();
    }

    private setProgress(value: number): void {
        const progress = Math.min(1, Math.max(0, value));
        const width = BAR_WIDTH * progress;
        this.percent.string = `${Math.round(progress * 100)}%`;

        this.fill.clear();
        if (width <= 0) {
            return;
        }
        this.fill.fillColor = THEME.color.primary;
        this.fill.roundRect(
            0,
            -BAR_HEIGHT / 2,
            width,
            BAR_HEIGHT,
            Math.min(BAR_HEIGHT / 2, width / 2),
        );
        this.fill.fill();
        // 顶边高光：进度条不要是一根纯色块
        this.fill.fillColor = THEME.color.gold;
        this.fill.roundRect(2, BAR_HEIGHT / 2 - 3, Math.max(0, width - 4), 1.5, 1);
        this.fill.fill();
    }
}
