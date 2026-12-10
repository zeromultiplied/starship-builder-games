/**
 * 主界面（scripts/ui/HomeView.ts）
 *
 * 徽记 + 标题 + 开始游戏（→ levelSelect）+ 图鉴（→ codex）+ 设置（弹出 SettingsView）。
 * 背景沿用 App 铺的 bg_space，主界面不再叠第二张全屏图。
 */

import { Graphics, HorizontalTextAlignment, Node, Vec3, VerticalTextAlignment, tween } from 'cc';
import { ViewId } from '../core/EventBus';
import { STRINGS } from '../config/strings';
import { THEME } from './theme';
import { addLabel, addSprite, createNode, setSize } from './UIKit';
import type { CodexParams } from './CodexView';
import { SettingsView } from './SettingsView';
import { createFullScreen, place, TextButton, UI_ASSET, View, ViewRouter } from './ViewRouter';
import { services } from '../core/Services';

const CENTER_X = THEME.design.width / 2;
const CENTER_Y = THEME.design.height / 2;

const EMBLEM_SIZE = 196;
const EMBLEM_Y = CENTER_Y + 258;
const TITLE_Y = CENTER_Y + 128;
const SUBTITLE_Y = CENTER_Y + 46;
const RULE_Y = CENTER_Y + 84;
const START_Y = CENTER_Y - 52;
const SMALL_Y = CENTER_Y - 158;
const SMALL_WIDTH = 174;
const SMALL_HEIGHT = 68;
const FOOTER_Y = 92;

export class HomeView implements View {
    readonly id: ViewId = 'home';
    readonly node: Node;

    private settings: SettingsView | null = null;

    constructor(parent: Node, router: ViewRouter) {
        const root = createFullScreen('HomeView', parent);
        this.node = root;

        const emblemNode = createNode('emblem', root);
        setSize(emblemNode, EMBLEM_SIZE, EMBLEM_SIZE);
        addSprite(emblemNode, services().assets.getSpriteFrame(UI_ASSET.logoEmblem));
        place(emblemNode, CENTER_X, EMBLEM_Y);
        // 极慢的上下浮动，让静态主页有一点呼吸感
        tween(emblemNode)
            .to(2.6, { position: new Vec3(emblemNode.position.x, emblemNode.position.y + 7, 0) }, { easing: 'sineInOut' })
            .to(2.6, { position: new Vec3(emblemNode.position.x, emblemNode.position.y - 7, 0) }, { easing: 'sineInOut' })
            .union()
            .repeatForever()
            .start();

        // 标题压在星球上时靠一层硬阴影保证可读性（Label 没有描边）
        const titleShadow = createNode('titleShadow', root);
        addLabel(titleShadow, STRINGS.title_home, {
            fontSize: THEME.fontSize.hero,
            color: THEME.color.shadow,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.hero + THEME.spacing.md,
        });
        place(titleShadow, CENTER_X + 3, TITLE_Y - 4);

        const title = createNode('title', root);
        addLabel(title, STRINGS.title_home, {
            fontSize: THEME.fontSize.hero,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.hero + THEME.spacing.md,
        });
        place(title, CENTER_X, TITLE_Y);

        const rule = createNode('titleRule', root);
        setSize(rule, 132, 2);
        const ruleGraphics = rule.addComponent(Graphics);
        ruleGraphics.fillColor = THEME.color.accent;
        ruleGraphics.rect(-66, -1, 132, 2);
        ruleGraphics.fill();
        place(rule, CENTER_X, RULE_Y);

        const subtitle = createNode('subtitle', root);
        addLabel(subtitle, STRINGS.home_subtitle, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(subtitle, CENTER_X, SUBTITLE_Y);

        const startButton = new TextButton(
            root,
            STRINGS.btn_start,
            () => {
                router.show('levelSelect');
            },
            { width: 360, height: 86, fontSize: THEME.fontSize.heading, variant: 'primary' },
        );
        startButton.place(CENTER_X, START_Y);

        const codexParams: CodexParams = { back: 'home' };
        const codexButton = new TextButton(
            root,
            STRINGS.btn_codex,
            () => {
                router.show('codex', codexParams);
            },
            {
                width: SMALL_WIDTH,
                height: SMALL_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.body,
            },
        );
        codexButton.place(CENTER_X - SMALL_WIDTH / 2 - THEME.spacing.xs, SMALL_Y);

        const settingsButton = new TextButton(
            root,
            STRINGS.btn_settings,
            () => {
                this.openSettings();
            },
            {
                width: SMALL_WIDTH,
                height: SMALL_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.body,
            },
        );
        settingsButton.place(CENTER_X + SMALL_WIDTH / 2 + THEME.spacing.xs, SMALL_Y);

        const footer = createNode('footer', root);
        addLabel(footer, STRINGS.home_footer, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(footer, CENTER_X, FOOTER_Y);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
    }

    hide(): void {
        this.closeSettings();
        this.node.active = false;
    }

    dispose(): void {
        this.closeSettings();
        this.node.destroy();
    }

    private openSettings(): void {
        if (this.settings !== null) {
            return;
        }
        this.settings = new SettingsView(this.node);
    }

    private closeSettings(): void {
        if (this.settings === null) {
            return;
        }
        this.settings.close();
        this.settings = null;
    }
}
