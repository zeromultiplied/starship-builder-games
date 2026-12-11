/**
 * 设置面板（scripts/ui/SettingsView.ts）
 *
 * BGM / SFX / 振动三个开关 + 三档音量（不用 Slider 组件）。
 * 每次改动立即：services().save.update() 落盘 → audio.applySettings() 生效 → bus.emit('app:settings')。
 * 三档音量按钮文案取 STRINGS 的低 / 中 / 高。
 */

import { HorizontalTextAlignment, Node, Overflow, VerticalTextAlignment } from 'cc';
import { bus } from '../core/EventBus';
import { SettingsData } from '../core/SaveService';
import { services } from '../core/Services';
import { STRINGS } from '../config/strings';
import { THEME } from './theme';
import { addLabel, createNode, setAnchor, setPos, setSize } from './UIKit';
import { createPopupFrame, TextButton, VerticalStack } from './ViewRouter';

type ToggleKey = 'bgm' | 'sfx' | 'vibrate';

const PANEL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const PADDING = THEME.spacing.lg;
const TEXT_WIDTH = PANEL_WIDTH - PADDING * 2;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const ROW_HEIGHT = THEME.radius.button * 2;
const LINE_HEIGHT = THEME.fontSize.body + THEME.spacing.xs;
const LABEL_WIDTH = TEXT_WIDTH / 2;
const TOGGLE_WIDTH = TEXT_WIDTH - LABEL_WIDTH - THEME.spacing.md;
const GAP = THEME.spacing.sm;
/** 三档音量：THEME / TUNING 都没有音量档位常量，界面层自己定这一组 */
const VOLUME_STEPS: readonly number[] = [0.3, 0.6, 1];
/** 与 VOLUME_STEPS 一一对应的按钮文案 */
const VOLUME_LABELS: readonly string[] = [
    STRINGS.settings_volume_low,
    STRINGS.settings_volume_mid,
    STRINGS.settings_volume_high,
];
const VOLUME_BUTTON_WIDTH = (TEXT_WIDTH - GAP * (VOLUME_STEPS.length - 1)) / VOLUME_STEPS.length;
/** 健康游戏忠告：提审硬性要求，固定在面板底部展示 */
const HEALTH_TITLE_HEIGHT = THEME.fontSize.caption;
const HEALTH_BODY_LINE = THEME.fontSize.tiny + 2;
const HEALTH_BODY_HEIGHT = HEALTH_BODY_LINE * 4;
const HEALTH_TIP_HEIGHT = HEALTH_TITLE_HEIGHT + THEME.spacing.xs + HEALTH_BODY_HEIGHT;
const PANEL_HEIGHT =
    PADDING * 2 +
    TITLE_HEIGHT +
    ROW_HEIGHT * 3 +
    LINE_HEIGHT +
    ROW_HEIGHT * 2 +
    GAP * 6 +
    THEME.spacing.md +
    HEALTH_TIP_HEIGHT;

interface ToggleRow {
    readonly key: ToggleKey;
    readonly button: TextButton;
}

export class SettingsView {
    private readonly root: Node;
    private readonly toggles: ToggleRow[] = [];
    private readonly volumeButtons: TextButton[] = [];
    private closed = false;

    constructor(parent: Node) {
        const frame = createPopupFrame('SettingsView', parent, PANEL_WIDTH, PANEL_HEIGHT);
        this.root = frame.root;

        const stack = new VerticalStack(PANEL_HEIGHT, PADDING);

        const title = createNode('title', frame.panel);
        addLabel(title, STRINGS.title_settings, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: TITLE_HEIGHT,
        });
        setPos(title, 0, stack.next(TITLE_HEIGHT, GAP));

        this.addToggleRow(frame.panel, stack, 'bgm', STRINGS.settings_bgm);
        this.addToggleRow(frame.panel, stack, 'sfx', STRINGS.settings_sfx);
        this.addToggleRow(frame.panel, stack, 'vibrate', STRINGS.settings_vibrate);

        const volumeLabel = createNode('volumeLabel', frame.panel);
        // 左对齐的标签必须用左锚点：Label 会把节点尺寸改成文本尺寸，锚点 0.5 会让文字居中
        setAnchor(volumeLabel, 0, 0.5);
        setPos(volumeLabel, -TEXT_WIDTH / 2, stack.next(LINE_HEIGHT, GAP));
        addLabel(volumeLabel, STRINGS.settings_volume, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
        });

        const volumeRow = createNode('volume', frame.panel);
        setSize(volumeRow, TEXT_WIDTH, ROW_HEIGHT);
        setPos(volumeRow, 0, stack.next(ROW_HEIGHT, GAP));
        for (let i = 0; i < VOLUME_STEPS.length; i++) {
            const step = VOLUME_STEPS[i];
            const button = new TextButton(
                volumeRow,
                VOLUME_LABELS[i],
                () => {
                    this.applyChange((settings) => {
                        settings.volume = step;
                    });
                },
                { width: VOLUME_BUTTON_WIDTH, height: ROW_HEIGHT },
            );
            setPos(button.node, (i - (VOLUME_STEPS.length - 1) / 2) * (VOLUME_BUTTON_WIDTH + GAP), 0);
            this.volumeButtons.push(button);
        }

        const confirm = new TextButton(
            frame.panel,
            STRINGS.btn_confirm,
            () => {
                this.close();
            },
            { width: TEXT_WIDTH, height: ROW_HEIGHT },
        );
        setPos(confirm.node, 0, stack.next(ROW_HEIGHT, 0));

        // 健康游戏忠告（监管要求，游戏内必须可见）
        const healthTitle = createNode('healthTitle', frame.panel);
        addLabel(healthTitle, STRINGS.settings_health_title, {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textSecondary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TEXT_WIDTH,
            height: HEALTH_TITLE_HEIGHT,
        });
        setPos(healthTitle, 0, stack.next(HEALTH_TITLE_HEIGHT, THEME.spacing.xs));

        const healthBody = createNode('healthBody', frame.panel);
        addLabel(healthBody, STRINGS.settings_health_body, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            lineHeight: HEALTH_BODY_LINE,
            overflow: Overflow.CLAMP,
            width: TEXT_WIDTH,
            height: HEALTH_BODY_HEIGHT,
        });
        setPos(healthBody, 0, stack.next(HEALTH_BODY_HEIGHT, 0));

        this.refresh();
    }

    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.root.destroy();
    }

    private addToggleRow(
        panel: Node,
        stack: VerticalStack,
        key: ToggleKey,
        text: string,
    ): void {
        const row = createNode(`row_${key}`, panel);
        setSize(row, TEXT_WIDTH, ROW_HEIGHT);
        setPos(row, 0, stack.next(ROW_HEIGHT, GAP));

        const label = createNode('label', row);
        setAnchor(label, 0, 0.5);
        setPos(label, -TEXT_WIDTH / 2, 0);
        addLabel(label, text, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: LABEL_WIDTH,
            height: ROW_HEIGHT,
        });

        const button = new TextButton(
            row,
            '',
            () => {
                this.applyChange((settings) => {
                    settings[key] = !settings[key];
                });
            },
            { width: TOGGLE_WIDTH, height: ROW_HEIGHT },
        );
        setPos(button.node, TEXT_WIDTH / 2 - TOGGLE_WIDTH / 2, 0);

        this.toggles.push({ key, button });
    }

    private applyChange(mutate: (settings: SettingsData) => void): void {
        services().save.update((data) => {
            mutate(data.settings);
        });
        const settings = services().save.get().settings;
        services().audio.applySettings(settings);
        bus.emit('app:settings', {
            bgm: settings.bgm,
            sfx: settings.sfx,
            vibrate: settings.vibrate,
            volume: settings.volume,
        });
        this.refresh();
    }

    private refresh(): void {
        const settings = services().save.get().settings;

        for (const row of this.toggles) {
            const on = settings[row.key];
            row.button.setText(on ? STRINGS.settings_on : STRINGS.settings_off);
            if (on) {
                row.button.setStyle(THEME.color.primary, THEME.color.bg);
            } else {
                row.button.setStyle(
                    THEME.color.panel,
                    THEME.color.textSecondary,
                    THEME.color.textSecondary,
                );
            }
        }

        const selected = nearestStep(settings.volume);
        for (let i = 0; i < this.volumeButtons.length; i++) {
            if (i === selected) {
                this.volumeButtons[i].setStyle(THEME.color.primary, THEME.color.bg);
            } else {
                this.volumeButtons[i].setStyle(
                    THEME.color.panel,
                    THEME.color.textPrimary,
                    THEME.color.primary,
                );
            }
        }
    }
}

function nearestStep(volume: number): number {
    let best = 0;
    for (let i = 1; i < VOLUME_STEPS.length; i++) {
        if (Math.abs(VOLUME_STEPS[i] - volume) < Math.abs(VOLUME_STEPS[best] - volume)) {
            best = i;
        }
    }
    return best;
}
