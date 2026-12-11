/**
 * 营地主页（scripts/ui/HomeView.ts）
 *
 * 顶部状态条吸顶、底部导航吸底，中间只放故事线索（阿岚的日志），
 * 不显示章节进度、关卡编号之类的系统信息——那些留给关卡选择。
 *
 * 背景是阿岚在棘原星的营地（圆窗外的异星夜空 + 工作台），按需加载、离开释放。
 */

import {
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Sprite,
    VerticalTextAlignment,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { CHAPTERS, FIELD_LOGS } from '../config/levels';
import { LEVELS } from '../core/levelgen';
import { PARTS } from '../config/parts';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
import {
    addLabel,
    addNineSliceSprite,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import type { CodexParams } from './CodexView';
import type { GameParams } from './GameView';
import { SettingsView } from './SettingsView';
import {
    createFullScreen,
    place,
    TextButton,
    UI_ASSET,
    UI_PANEL_INSET,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
/** 顶部状态条：贴近屏幕上沿 */
const CHIP_WIDTH = 186;
const CHIP_HEIGHT = 52;
const CHIP_Y = THEME.design.height - CHIP_HEIGHT / 2 - 12;
const CHIP_ICON = 28;
/** 中间故事日志：只放线索，不放关卡信息 */
const JOURNAL_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const JOURNAL_HEIGHT = 210;
const JOURNAL_Y = 400;
const JOURNAL_PADDING = THEME.spacing.md;
const JOURNAL_TEXT_WIDTH = JOURNAL_WIDTH - JOURNAL_PADDING * 2;
const JOURNAL_TITLE_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
const JOURNAL_BODY_LINE = THEME.fontSize.caption + THEME.spacing.xs;
const JOURNAL_LOG_LINE = THEME.fontSize.tiny + THEME.spacing.xs;
/** 主按钮与底部导航 */
const CONTINUE_Y = 214;
const CONTINUE_WIDTH = 360;
const CONTINUE_HEIGHT = 88;
const NAV_Y = 58;
const NAV_WIDTH = 172;
const NAV_HEIGHT = 62;
const NAV_STEP = NAV_WIDTH + THEME.spacing.sm;

interface StatusChip {
    readonly label: Label;
}

export class HomeView implements View {
    readonly id: ViewId = 'home';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly bgSprite: Sprite;
    private readonly chips: StatusChip[] = [];
    private readonly journalTitle: Label;
    private readonly journalTagline: Label;
    private readonly journalLogs: Label;

    private settings: SettingsView | null = null;
    /** 本界面自己加载的主页背景：离开时成对释放 */
    private ownedBackground: string | null = null;
    private loadingToken = 0;

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;

        const root = createFullScreen('HomeView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgStoryHome', root);
        this.bgSprite = addSprite(bgNode, null);

        // 顶部状态条：氧气 / 零件 / 信号，吸顶
        this.chips.push(this.createChip(root, CENTER_X - CHIP_WIDTH - THEME.spacing.sm, UI_ASSET.iconO2));
        this.chips.push(this.createChip(root, CENTER_X, UI_ASSET.iconAssist));
        this.chips.push(this.createChip(root, CENTER_X + CHIP_WIDTH + THEME.spacing.sm, UI_ASSET.iconSignal));

        // 中间：阿岚的日志（故事线索）
        const journal = createNode('journal', root);
        setSize(journal, JOURNAL_WIDTH, JOURNAL_HEIGHT);
        place(journal, CENTER_X, JOURNAL_Y);
        addNineSliceSprite(journal, services().assets.getSpriteFrame(UI_ASSET.panel), UI_PANEL_INSET, {
            opacity: 205,
        });

        const titleNode = createNode('journalTitle', journal);
        this.journalTitle = addLabel(titleNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: JOURNAL_TEXT_WIDTH,
            height: JOURNAL_TITLE_HEIGHT,
        });
        setPos(titleNode, 0, JOURNAL_HEIGHT / 2 - JOURNAL_PADDING - JOURNAL_TITLE_HEIGHT / 2);

        const taglineNode = createNode('journalTagline', journal);
        this.journalTagline = addLabel(taglineNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            lineHeight: JOURNAL_BODY_LINE,
            overflow: Overflow.CLAMP,
            width: JOURNAL_TEXT_WIDTH,
            height: JOURNAL_BODY_LINE * 2,
        });
        setPos(taglineNode, 0, 26);

        const logsNode = createNode('journalLogs', journal);
        this.journalLogs = addLabel(logsNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            lineHeight: JOURNAL_LOG_LINE,
            overflow: Overflow.CLAMP,
            width: JOURNAL_TEXT_WIDTH,
            height: JOURNAL_LOG_LINE * 2,
        });
        setPos(logsNode, 0, -44);

        // 主按钮
        const continueButton = new TextButton(
            root,
            STRINGS.home_continue,
            () => {
                this.enterNextLevel();
            },
            { width: CONTINUE_WIDTH, height: CONTINUE_HEIGHT, fontSize: THEME.fontSize.heading, variant: 'primary' },
        );
        continueButton.place(CENTER_X, CONTINUE_Y);

        // 底部导航：吸底
        const navs: Array<{ text: string; handler: () => void }> = [
            { text: STRINGS.home_nav_levels, handler: () => this.router.show('levelSelect') },
            { text: STRINGS.home_nav_codex, handler: () => this.openCodex() },
            { text: STRINGS.home_nav_settings, handler: () => this.openSettings() },
        ];
        for (let i = 0; i < navs.length; i++) {
            const item = navs[i];
            const button = new TextButton(
                root,
                item.text,
                () => {
                    item.handler();
                },
                {
                    width: NAV_WIDTH,
                    height: NAV_HEIGHT,
                    variant: 'secondary',
                    textColor: THEME.color.textPrimary,
                    fontSize: THEME.fontSize.body,
                },
            );
            button.place(CENTER_X + (i - 1) * NAV_STEP, NAV_Y);
        }

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.refresh();
        this.loadBackground();
    }

    hide(): void {
        this.closeSettings();
        this.loadingToken += 1;
        this.releaseBackground();
        this.node.active = false;
    }

    dispose(): void {
        this.closeSettings();
        this.loadingToken += 1;
        this.releaseBackground();
        this.node.destroy();
    }

    /** 刷新状态条与日志：日志只讲剧情，不透露关卡进度 */
    private refresh(): void {
        const save = services().save.get();
        const index = Math.min(Math.max(0, save.unlockedIndex), LEVELS.length - 1);
        const chapter = CHAPTERS[LEVELS[index].chapterIndex];
        const logStart = (chapter.index * 2) % FIELD_LOGS.length;
        const day = chapter.index * 3 + 4;

        this.chips[0].label.string = `${STRINGS.home_o2} 63%`;
        this.chips[1].label.string = `${STRINGS.home_parts} ${save.codex.length}/${Object.keys(PARTS).length}`;
        this.chips[2].label.string = `${STRINGS.home_signal} ${chapter.index + 1}/${CHAPTERS.length}`;

        this.journalTitle.string = `阿岚的日志 · 第 ${day} 天`;
        this.journalTagline.string = chapter.tagline;
        const first = FIELD_LOGS[logStart];
        const second = FIELD_LOGS[(logStart + 1) % FIELD_LOGS.length];
        this.journalLogs.string = `${first}\n${second}`;
    }

    private enterNextLevel(): void {
        const save = services().save.get();
        const index = Math.min(Math.max(0, save.unlockedIndex), LEVELS.length - 1);
        const params: GameParams = { levelId: LEVELS[index].id };
        this.router.show('game', params);
    }

    private openCodex(): void {
        const params: CodexParams = { back: 'home' };
        this.router.show('codex', params);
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

    /** 背景按需加载：命中缓存直接用，否则加载后赋值；离开时先摘 spriteFrame 再释放 */
    private loadBackground(): void {
        const assets = services().assets;
        const path = UI_ASSET.storyHome;
        const cached = assets.getSpriteFrame(path);
        if (cached !== null) {
            this.bgSprite.spriteFrame = cached;
            return;
        }
        this.loadingToken += 1;
        const token = this.loadingToken;
        this.ownedBackground = path;
        void assets.preload([path]).then(
            () => {
                if (token !== this.loadingToken) {
                    // 加载期间已经离开：把刚拿到的引用还回去，避免泄漏
                    assets.release([path]);
                    return;
                }
                this.bgSprite.spriteFrame = assets.getSpriteFrame(path);
            },
            (err: unknown) => {
                warn('[HomeView] 主页背景加载失败', err);
            },
        );
    }

    private releaseBackground(): void {
        const path = this.ownedBackground;
        if (path === null) {
            return;
        }
        this.ownedBackground = null;
        this.bgSprite.spriteFrame = null;
        services().assets.release([path]);
    }

    private createChip(root: Node, x: number, iconPath: string): StatusChip {
        const chip = createNode('chip', root);
        setSize(chip, CHIP_WIDTH, CHIP_HEIGHT);
        place(chip, x, CHIP_Y);
        addNineSliceSprite(chip, services().assets.getSpriteFrame(UI_ASSET.panel), UI_PANEL_INSET, {
            opacity: 200,
        });

        const iconNode = createNode('icon', chip);
        setSize(iconNode, CHIP_ICON, CHIP_ICON);
        setPos(iconNode, -CHIP_WIDTH / 2 + THEME.spacing.sm + CHIP_ICON / 2, 0);
        addSprite(iconNode, services().assets.getSpriteFrame(iconPath));

        const labelNode = createNode('label', chip);
        const label = addLabel(labelNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHIP_WIDTH - CHIP_ICON - THEME.spacing.sm * 2,
            height: CHIP_HEIGHT,
        });
        setPos(labelNode, CHIP_ICON / 2 + THEME.spacing.xs, 0);
        return { label };
    }
}
