/**
 * 主界面 / 营地主页（scripts/ui/HomeView.ts）
 *
 * 画面是一张 640×960 的故事场景：失事修船匠阿岚的临时营地。
 * 背景图按需加载（离开主页释放，避免常驻 2.4MB 显存），UI 全部叠在场景上：
 *   - 顶部：氧气 / 零件 / 信号三块状态牌
 *   - 左上：当前章节卡（章节名、副标题、本章与全船进度）
 *   - 中部：下一目标（系统名 + 零件数）
 *   - 底部：继续修船（直达下一关）+ 关卡 / 图鉴 / 设置
 *
 * 主页只负责选择与叙事，不直接改玩法状态；关卡进度全部从 SaveService 推导。
 */

import {
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Sprite,
    UIOpacity,
    Vec3,
    VerticalTextAlignment,
    tween,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { LEVELS_PER_CHAPTER } from '../config/levels';
import { PART_IDS } from '../config/parts';
import { SYSTEMS } from '../config/ship';
import { STRINGS } from '../config/strings';
import { chapterForLevel, LEVEL_COUNT, levelAt } from '../core/levelgen';
import { services } from '../core/Services';
import { THEME } from './theme';
import { addLabel, addSprite, createNode, setAnchor, setSize } from './UIKit';
import type { CodexParams } from './CodexView';
import { SettingsView } from './SettingsView';
import {
    createArtPanel,
    createFullScreen,
    place,
    TextButton,
    UI_ASSET,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const CHIP_Y = 906;
const CHIP_WIDTH = 190;
const CHIP_HEIGHT = 56;
const CHIP_ICON = 30;

const CARD_X = 180;
const CARD_Y = 792;
const CARD_WIDTH = 320;
const CARD_HEIGHT = 150;
const CARD_PADDING = THEME.spacing.md;
const CARD_TEXT_LEFT = CARD_PADDING + 58;

const OBJECTIVE_Y = 662;
const OBJECTIVE_WIDTH = 560;
const OBJECTIVE_HEIGHT = 64;

const START_Y = 238;
const START_WIDTH = 420;
const START_HEIGHT = 88;
const HINT_Y = 168;
const FOOTER_Y = 46;

const NAV_Y = 104;
const NAV_WIDTH = 176;
const NAV_HEIGHT = 62;

interface StatusChip {
    readonly icon: Sprite;
    readonly label: Label;
}

export class HomeView implements View {
    readonly id: ViewId = 'home';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly bgSprite: Sprite;
    private readonly bgNode: Node;

    private readonly oxygen: StatusChip;
    private readonly parts: StatusChip;
    private readonly signal: StatusChip;
    private readonly chapterTitle: Label;
    private readonly chapterTagline: Label;
    private readonly chapterProgress: Label;
    private readonly objectiveLabel: Label;
    private readonly objectiveMeta: Label;
    private readonly startButton: TextButton;
    private readonly footer: Label;
    private readonly objectiveEmblem: Sprite;

    private settings: SettingsView | null = null;
    /** 本次主页会话：异步加载背景回来时用于丢弃过期结果 */
    private session = 0;
    private ownBackground = false;

    constructor(parent: Node, router: ViewRouter) {
        this.router = router;
        const root = createFullScreen('HomeView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgHome', root);
        this.bgNode = bgNode;
        this.bgSprite = addSprite(bgNode, services().assets.getSpriteFrame(UI_ASSET.bgSpace));

        // 顶部状态牌
        this.oxygen = this.createChip('chipOxygen', UI_ASSET.iconO2, 20 + CHIP_WIDTH / 2);
        this.parts = this.createChip('chipParts', UI_ASSET.iconAssist, CENTER_X);
        this.signal = this.createChip('chipSignal', UI_ASSET.iconSignal, THEME.design.width - 20 - CHIP_WIDTH / 2);

        // 章节卡
        const card = createArtPanel('chapterCard', root, CARD_WIDTH, CARD_HEIGHT, UI_ASSET.panelWarm);
        place(card, CARD_X, CARD_Y);
        const emblem = createNode('emblem', card);
        setSize(emblem, 54, 54);
        addSprite(emblem, services().assets.getSpriteFrame(UI_ASSET.logoEmblem));
        const emblemX = -CARD_WIDTH / 2 + CARD_PADDING + 27;
        emblem.setPosition(emblemX, CARD_HEIGHT / 2 - CARD_PADDING - 27);
        tween(emblem)
            .to(2.2, { position: new Vec3(emblem.position.x, emblem.position.y + 3, 0) }, { easing: 'sineInOut' })
            .to(2.2, { position: new Vec3(emblem.position.x, emblem.position.y - 3, 0) }, { easing: 'sineInOut' })
            .union()
            .repeatForever()
            .start();

        const titleNode = createNode('chapterTitle', card);
        setAnchor(titleNode, 0, 0.5);
        this.chapterTitle = addLabel(titleNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_WIDTH - CARD_TEXT_LEFT - CARD_PADDING,
            height: THEME.fontSize.caption + 6,
        });
        titleNode.setPosition(
            -CARD_WIDTH / 2 + CARD_TEXT_LEFT,
            CARD_HEIGHT / 2 - CARD_PADDING - 14,
        );

        const taglineNode = createNode('chapterTagline', card);
        this.chapterTagline = addLabel(taglineNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.TOP,
            width: 220,
            height: THEME.fontSize.tiny * 2 + 8,
            lineHeight: THEME.fontSize.tiny + 4,
            overflow: Overflow.CLAMP,
        });
        taglineNode.setPosition(30, 2);

        const chapterProgressNode = createNode('chapterProgress', card);
        this.chapterProgress = addLabel(chapterProgressNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: CARD_WIDTH - CARD_PADDING * 2,
            height: THEME.fontSize.tiny + 6,
        });
        chapterProgressNode.setPosition(0, -CARD_HEIGHT / 2 + CARD_PADDING + 10);

        // 下一目标
        const objective = createArtPanel('objective', root, OBJECTIVE_WIDTH, OBJECTIVE_HEIGHT, UI_ASSET.panel);
        place(objective, CENTER_X, OBJECTIVE_Y);
        const objectiveEmblemNode = createNode('emblem', objective);
        setSize(objectiveEmblemNode, 40, 40);
        this.objectiveEmblem = addSprite(objectiveEmblemNode, null);
        objectiveEmblemNode.setPosition(-OBJECTIVE_WIDTH / 2 + 34, 0);

        const objectiveLabelNode = createNode('objectiveLabel', objective);
        setAnchor(objectiveLabelNode, 0, 0.5);
        this.objectiveLabel = addLabel(objectiveLabelNode, '', {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: OBJECTIVE_WIDTH - 110,
            height: THEME.fontSize.body + 4,
        });
        objectiveLabelNode.setPosition(-OBJECTIVE_WIDTH / 2 + 62, 9);

        const objectiveMetaNode = createNode('objectiveMeta', objective);
        setAnchor(objectiveMetaNode, 0, 0.5);
        this.objectiveMeta = addLabel(objectiveMetaNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.LEFT,
            vAlign: VerticalTextAlignment.CENTER,
            width: OBJECTIVE_WIDTH - 110,
            height: THEME.fontSize.tiny + 4,
        });
        objectiveMetaNode.setPosition(-OBJECTIVE_WIDTH / 2 + 62, -13);

        // 主按钮
        this.startButton = new TextButton(
            root,
            STRINGS.btn_continue,
            () => {
                const save = services().save.get();
                const index = Math.min(save.unlockedIndex, LEVEL_COUNT - 1);
                this.router.show('game', { levelId: levelAt(index).def.id });
            },
            { width: START_WIDTH, height: START_HEIGHT, fontSize: THEME.fontSize.heading, variant: 'primary' },
        );
        this.startButton.place(CENTER_X, START_Y);

        const hintNode = createNode('startHint', root);
        addLabel(hintNode, '装好本关零件，才能走进下一段航程', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + 4,
        });
        place(hintNode, CENTER_X, HINT_Y);

        // 底部导航
        const navGap = 16;
        const navXs = [
            CENTER_X - (NAV_WIDTH + navGap),
            CENTER_X,
            CENTER_X + (NAV_WIDTH + navGap),
        ];
        const levelsButton = new TextButton(
            root,
            '关卡',
            () => {
                router.show('levelSelect');
            },
            {
                width: NAV_WIDTH,
                height: NAV_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.caption,
            },
        );
        levelsButton.place(navXs[0], NAV_Y);

        const codexParams: CodexParams = { back: 'home' };
        const codexButton = new TextButton(
            root,
            '图鉴',
            () => {
                router.show('codex', codexParams);
            },
            {
                width: NAV_WIDTH,
                height: NAV_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.caption,
            },
        );
        codexButton.place(navXs[1], NAV_Y);

        const settingsButton = new TextButton(
            root,
            '设置',
            () => {
                this.openSettings();
            },
            {
                width: NAV_WIDTH,
                height: NAV_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
                fontSize: THEME.fontSize.caption,
            },
        );
        settingsButton.place(navXs[2], NAV_Y);

        const footerNode = createNode('footer', root);
        this.footer = addLabel(footerNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textDim,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + 4,
        });
        place(footerNode, CENTER_X, FOOTER_Y);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.refresh();
        this.loadBackground();
    }

    hide(): void {
        this.closeSettings();
        this.node.active = false;
        this.releaseBackground();
    }

    dispose(): void {
        this.closeSettings();
        this.releaseBackground();
        this.node.destroy();
    }

    private createChip(name: string, iconPath: string, centerX: number): StatusChip {
        const chip = createArtPanel(name, this.node, CHIP_WIDTH, CHIP_HEIGHT, UI_ASSET.panelWarm);
        place(chip, centerX, CHIP_Y);
        const iconNode = createNode('icon', chip);
        setSize(iconNode, CHIP_ICON, CHIP_ICON);
        const icon = addSprite(iconNode, services().assets.getSpriteFrame(iconPath));
        iconNode.setPosition(-CHIP_WIDTH / 2 + 24, 0);
        const labelNode = createNode('label', chip);
        const label = addLabel(labelNode, '', {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: CHIP_WIDTH - CHIP_ICON - 30,
            height: CHIP_HEIGHT,
        });
        labelNode.setPosition(12, 0);
        return { icon, label };
    }

    /** 按存档刷新章节、目标与资源牌 */
    private refresh(): void {
        const save = services().save.get();
        let cleared = 0;
        let stars = 0;
        for (let i = 0; i < LEVEL_COUNT; i++) {
            const value = save.stars[levelAt(i).def.id] ?? 0;
            if (value > 0) {
                cleared += 1;
                stars += value;
            }
        }

        const index = Math.min(save.unlockedIndex, LEVEL_COUNT - 1);
        const chapter = chapterForLevel(index);
        const next = levelAt(index);
        const chapterCleared = this.countChapterCleared(save.stars, chapter.index);
        const systemName = SYSTEMS[next.def.systemId]?.name ?? next.def.systemId;

        this.chapterTitle.string = `第 ${chapter.index + 1} 章 · ${chapter.name}`;
        this.chapterTagline.string = chapter.tagline;
        this.chapterProgress.string = `本章 ${chapterCleared}/${LEVELS_PER_CHAPTER}    全船 ${cleared}/${LEVEL_COUNT}`;

        this.objectiveEmblem.spriteFrame = services().assets.getSpriteFrame(
            `ui/emblem_${next.def.systemId}/spriteFrame`,
        );
        this.objectiveLabel.string = `下一目标 · ${systemName}`;
        this.objectiveMeta.string = `${next.def.title} · ${next.def.partIds.length} 个零件 · ${chapter.name}`;

        this.oxygen.label.string = `${Math.max(35, 96 - chapter.index * 6)}%`;
        this.parts.label.string = `${save.codex.length}/${PART_IDS.length}`;
        this.signal.label.string = `${Math.min(5, 1 + Math.floor(cleared / 40))} 格`;
        this.footer.string = `棘原星 · 失联第 ${index + 1} 天 · 星章 ${stars}/${LEVEL_COUNT * 3}`;

        if (cleared >= LEVEL_COUNT) {
            this.startButton.setText('重返星门');
        } else if (cleared === 0) {
            this.startButton.setText('开始修复');
        } else {
            this.startButton.setText('继续修船');
        }
    }

    private countChapterCleared(stars: Record<string, number>, chapterIndex: number): number {
        let cleared = 0;
        const start = chapterIndex * LEVELS_PER_CHAPTER;
        for (let i = start; i < start + LEVELS_PER_CHAPTER && i < LEVEL_COUNT; i++) {
            if ((stars[levelAt(i).def.id] ?? 0) > 0) {
                cleared += 1;
            }
        }
        return cleared;
    }

    /** 主页背景按需加载：离开主页时释放，回来再加载 */
    private loadBackground(): void {
        const path = UI_ASSET.bgHome;
        const cached = services().assets.getSpriteFrame(path);
        if (cached !== null) {
            this.bgSprite.spriteFrame = cached;
            return;
        }
        this.session += 1;
        const token = this.session;
        this.ownBackground = true;
        void services().assets.preload([path]).then(
            () => {
                if (token !== this.session || !this.node.active) {
                    // 主页已经隐藏：本次加载要当场归还，避免背景常驻
                    services().assets.release([path]);
                    return;
                }
                this.bgSprite.spriteFrame = services().assets.getSpriteFrame(path);
                const opacity = this.bgNode.getComponent(UIOpacity) ?? this.bgNode.addComponent(UIOpacity);
                opacity.opacity = 0;
                tween(opacity).to(0.45, { opacity: 255 }).start();
            },
            (err: unknown) => {
                warn('[HomeView] 营地背景加载失败', err);
            },
        );
    }

    private releaseBackground(): void {
        this.session += 1;
        if (!this.ownBackground) {
            return;
        }
        this.ownBackground = false;
        this.bgSprite.spriteFrame = null;
        services().assets.release([UI_ASSET.bgHome]);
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
