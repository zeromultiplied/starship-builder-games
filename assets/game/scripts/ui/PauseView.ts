/**
 * 暂停面板（scripts/ui/PauseView.ts）
 *
 * 继续 / 重新开始 / 设置 / 退出。按钮只回调，不自行关闭：
 * 由使用方（GameView）决定 close() 的时机（打开设置时暂停面板要保留）。
 */

import { HorizontalTextAlignment, Node, VerticalTextAlignment } from 'cc';
import { STRINGS } from '../config/strings';
import { THEME } from './theme';
import { addLabel, createNode, setPos } from './UIKit';
import { createPopupFrame, TextButton, VerticalStack } from './ViewRouter';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const PADDING = THEME.spacing.lg;
const BUTTON_WIDTH = PANEL_WIDTH - PADDING * 2;
const BUTTON_HEIGHT = THEME.radius.button * 2;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const GAP = THEME.spacing.md;
const BUTTON_COUNT = 4;
const PANEL_HEIGHT =
    PADDING * 2 + TITLE_HEIGHT + BUTTON_HEIGHT * BUTTON_COUNT + GAP * BUTTON_COUNT;

export interface PauseHandlers {
    onResume: () => void;
    onRestart: () => void;
    onSettings: () => void;
    onQuit: () => void;
}

export class PauseView {
    private readonly root: Node;
    private closed = false;

    constructor(parent: Node, handlers: PauseHandlers) {
        const frame = createPopupFrame('PauseView', parent, PANEL_WIDTH, PANEL_HEIGHT);
        this.root = frame.root;

        const stack = new VerticalStack(PANEL_HEIGHT, PADDING);

        const title = createNode('title', frame.panel);
        addLabel(title, STRINGS.title_pause, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: BUTTON_WIDTH,
            height: TITLE_HEIGHT,
        });
        setPos(title, 0, stack.next(TITLE_HEIGHT, GAP));

        this.addButton(frame.panel, stack, STRINGS.btn_resume, handlers.onResume, true);
        this.addButton(frame.panel, stack, STRINGS.btn_restart, handlers.onRestart, false);
        this.addButton(frame.panel, stack, STRINGS.btn_settings, handlers.onSettings, false);
        this.addButton(frame.panel, stack, STRINGS.btn_quit, handlers.onQuit, false);
    }

    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.root.destroy();
    }

    private addButton(
        parent: Node,
        stack: VerticalStack,
        text: string,
        handler: () => void,
        primary: boolean,
    ): void {
        const button = new TextButton(
            parent,
            text,
            () => {
                handler();
            },
            primary
                ? { width: BUTTON_WIDTH, height: BUTTON_HEIGHT }
                : {
                      width: BUTTON_WIDTH,
                      height: BUTTON_HEIGHT,
                      fill: THEME.color.panel,
                      stroke: THEME.color.primary,
                      textColor: THEME.color.textPrimary,
                  },
        );
        setPos(button.node, 0, stack.next(BUTTON_HEIGHT, GAP));
    }
}
