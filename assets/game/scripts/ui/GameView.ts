/**
 * 关卡主界面（scripts/ui/GameView.ts）
 *
 * 装配板（THEME.board）+ 托盘（THEME.tray）+ GameHud + LevelController。
 * 进入流程：show(params) → 按剧情节流决定是否弹 StoryView（章首 / 抢修关 / 每 7 箱）→ controller.start(levelId)。
 * 订阅 LevelController 的 snapshot / hint / won / failed / revived / ad-result，
 * 退出与切换关卡时成对解绑并 controller.dispose()。
 *
 * 通关演出（TakeoffSequence）：
 *   非最后一关：简版（内容上移淡出）→ 结算
 *   最后一关：完整版（倒数、点火、升空、震动）→ 结语界面（EpilogueView）→ 结算
 * 演出把装配内容移出 / 淡出，重玩或切关前由 restartLevel() / teardown() 调 takeoff.reset() 复位。
 */

import {
    HorizontalTextAlignment,
    isValid,
    Node,
    Sprite,
    Tween,
    tween,
    UIOpacity,
    VerticalTextAlignment,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import type { Unsubscribe } from '../core/PlatformAdapter';
import { STORY_CROP, levelArt } from '../config/art';
import { LevelDef, CHAPTERS } from '../config/levels';
import { LEVELS } from '../core/levelgen';
import { shouldShowStory } from '../core/rules';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { spawnFx } from '../fx/Flipbook';
import { TakeoffSequence } from '../fx/TakeoffSequence';
import { ThreatLayer } from '../fx/ThreatLayer';
import { LevelController, LevelEvents } from '../game/LevelController';
import { THEME } from './theme';
import {
    addLabel,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import type { CodexParams } from './CodexView';
import { EpilogueView } from './EpilogueView';
import { GameHud } from './GameHud';
import { PauseView } from './PauseView';
import { ResultView } from './ResultView';
import { SettingsView } from './SettingsView';
import { StoryView } from './StoryView';
import {
    createArtPanel,
    createFullScreen,
    createPopupFrame,
    place,
    TextButton,
    UI_ASSET,
    VerticalStack,
    View,
    ViewRouter,
} from './ViewRouter';

/** show() 参数 */
export interface GameParams {
    levelId: string;
}

const NOTICE_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const NOTICE_PADDING = THEME.spacing.lg;
const NOTICE_TEXT_WIDTH = NOTICE_WIDTH - NOTICE_PADDING * 2;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const LINE_HEIGHT = THEME.fontSize.body + THEME.spacing.xs;
const BUTTON_HEIGHT = THEME.touch.min;
const GAP = THEME.spacing.sm;
const NOTICE_HEIGHT =
    NOTICE_PADDING * 2 + TITLE_HEIGHT + LINE_HEIGHT + BUTTON_HEIGHT + GAP * 2;
const TOAST_WIDTH = THEME.design.width - THEME.spacing.lg * 2;
const TOAST_HEIGHT = THEME.fontSize.body + THEME.spacing.md * 2;
const TOAST_Y = THEME.design.height - THEME.hud.height - THEME.spacing.xl;
/** toast 停留时长（秒） */
const TOAST_DURATION = 1.5;

function readLevelId(params: unknown): string {
    if (typeof params === 'object' && params !== null) {
        const value = (params as Partial<GameParams>).levelId;
        if (typeof value === 'string') {
            return value;
        }
    }
    return '';
}

function noop(): void {
    // 取消订阅的空实现：没有订阅时直接调它
}

export class GameView implements View {
    readonly id: ViewId = 'game';
    readonly node: Node;

    private readonly router: ViewRouter;
    private readonly dragLayer: Node;
    private readonly board: Node;
    private readonly tray: Node;
    private readonly boardSprite: Sprite;
    private readonly bgSprite: Sprite;
    private readonly shipGlow: Sprite;
    private readonly hud: GameHud;
    private readonly takeoff: TakeoffSequence;
    private readonly threat: ThreatLayer;

    private controller: LevelController | null = null;
    private level: LevelDef | null = null;
    private story: StoryView | null = null;
    private pause: PauseView | null = null;
    private settings: SettingsView | null = null;
    private result: ResultView | null = null;
    private epilogue: EpilogueView | null = null;
    private notice: Node | null = null;
    private toast: Node | null = null;
    /** 本关自己加载的背景：离开时成对释放，避免 8 张背景一直占显存 */
    private ownedBackground: string | null = null;
    /** 关卡会话号：切换关卡 / 离开时递增，用来丢弃过期的异步结果 */
    private session = 0;
    /** 平台前后台订阅：每次 show() 订阅一次，hide()/dispose() 成对取消 */
    private offHide: Unsubscribe = noop;

    private readonly handleSnapshot = (payload: LevelEvents['snapshot']): void => {
        this.hud.apply(payload);
        const threat = this.level === null ? 0 : this.level.threat;
        this.threat.update(payload, threat);
    };

    private readonly handleHint = (_payload: LevelEvents['hint']): void => {
        this.hud.flashHint();
    };

    /** 零件落位：正确给青色星尘，错误给红色烟团，位置取槽位在装配板上的坐标 */
    private readonly handlePartPlaced = (payload: LevelEvents['part-placed']): void => {
        const level = this.level;
        if (level === null) {
            return;
        }
        const slot = level.slots.find((item) => item.id === payload.slotId);
        if (slot === undefined) {
            return;
        }
        const x = THEME.board.x - THEME.design.width / 2 + slot.x;
        const y = THEME.board.y - THEME.design.height / 2 + slot.y;
        spawnFx(this.node, payload.correct ? 'place' : 'wrong', x, y, {
            scale: payload.correct ? 1.0 : 0.85,
        });
    };

    private readonly handleWon = (payload: LevelEvents['won']): void => {
        // 胜利音效由 LevelController.win() 自己播放，这里不重复播，避免叠音
        const level = this.level;
        if (level === null) {
            return;
        }
        this.closeResult();

        // 演出是异步的：离开或切换关卡后（session 变化）丢弃过期的回调
        const token = this.session;
        const showResult = (): void => {
            if (token === this.session) {
                this.openWinResult(payload);
            }
        };

        // 先把装好的船体点亮，给一次明确的成就反馈，再进入起飞 / 结算
        this.lightShip(() => {
            if (token !== this.session) {
                return;
            }
            if (level.index === LEVELS.length - 1) {
                // 最后一关：完整起飞演出 → 结语界面 → 结算
                this.takeoff.playFull(() => {
                    if (token === this.session) {
                        this.openEpilogue(showResult);
                    }
                });
            } else {
                this.takeoff.playShort(showResult);
            }
        });
    };

    /** 全部零件装好：船体辉光渐入 + 一次金色闪光，然后回调进入演出 */
    private lightShip(onDone: () => void): void {
        const opacity = this.shipGlow.node.getComponent(UIOpacity);
        if (opacity === null) {
            onDone();
            return;
        }
        Tween.stopAllByTarget(opacity);
        opacity.opacity = 0;
        const token = this.session;
        tween(opacity)
            .to(0.35, { opacity: 255 })
            .delay(0.35)
            .call(() => {
                if (token === this.session) {
                    onDone();
                }
            })
            .start();
        spawnFx(
            this.node,
            'win',
            THEME.board.x - THEME.design.width / 2,
            THEME.board.y - THEME.design.height / 2,
            { scale: 1.35 },
        );
    }

    /** 胜利结算面板 */
    private openWinResult(payload: LevelEvents['won']): void {
        const level = this.level;
        if (level === null) {
            return;
        }
        this.closeResult();

        const nextId = level.index + 1 < LEVELS.length ? LEVELS[level.index + 1].id : undefined;
        const codexParams: CodexParams = { back: 'levelSelect' };
        this.result = new ResultView(this.node, {
            mode: 'win',
            stars: payload.stars,
            remaining: payload.remaining,
            wrongCount: payload.wrongCount,
            maxCombo: payload.maxCombo,
            newParts: payload.newParts,
            hasNext: nextId !== undefined,
            onNext: () => {
                this.closeResult();
                if (nextId !== undefined) {
                    this.beginLevel(nextId);
                }
            },
            onReplay: () => {
                this.closeResult();
                this.restartLevel();
            },
            onCodex: () => {
                this.closeResult();
                this.router.show('codex', codexParams);
            },
            onBack: () => {
                this.closeResult();
                this.router.show('levelSelect');
            },
        });
    }

    private readonly handleFailed = (payload: LevelEvents['failed']): void => {
        this.closeResult();
        // 复活是否可点由控制器统一判断（失败态 + 还有次数 + 激励广告可用），
        // 并把不可用的原因一起交给结算页，避免「次数用完」和「广告不可用」共用一句文案（M-3）
        const reason = this.controller === null
            ? payload.canRevive
                ? 'ok'
                : 'ads'
            : this.controller.reviveBlockReason();
        // 复活要等广告结果：面板先留着，等 revived 事件到了再关
        this.result = new ResultView(this.node, {
            mode: 'fail',
            reviveReason: reason,
            onRevive: () => {
                this.controller?.revive();
            },
            onRetry: () => {
                this.closeResult();
                this.restartLevel();
            },
            onBack: () => {
                this.closeResult();
                this.router.show('levelSelect');
            },
        });
    };

    private readonly handleRevived = (_payload: LevelEvents['revived']): void => {
        this.closeResult();
    };

    /**
     * 切到后台：暂停计时并弹暂停面板（pause() 内部会 drag.cancel()）。
     * BGM 的前后台收敛在 core/App（一次订阅、全局生效），这里只管计时（S-2）。
     * 只在「正在计时」时弹面板：故事弹窗、加载中、结算后都不打扰玩家。
     */
    private readonly handlePlatformHide = (): void => {
        const controller = this.controller;
        if (controller === null || !controller.isRunning()) {
            return;
        }
        controller.pause();
        this.openPause();
    };

    /** 广告取消 / 失败：短提示；Completed 不提示 */
    private readonly handleAdResult = (payload: LevelEvents['ad-result']): void => {
        if (payload.result === 'Completed') {
            return;
        }
        this.showToast(
            payload.result === 'Cancelled' ? STRINGS.ad_cancelled : STRINGS.ad_failed,
        );
    };

    constructor(parent: Node, dragLayer: Node, router: ViewRouter) {
        this.router = router;
        this.dragLayer = dragLayer;

        const root = createFullScreen('GameView', parent);
        this.node = root;

        // 关卡背景：进入某关时按需加载，离开时释放
        const bgNode = createFullScreen('bgLevel', root);
        this.bgSprite = addSprite(bgNode, null);

        // 威胁层：压在外星生物与暗角之间，位于背景之后装配板之前
        this.threat = new ThreatLayer(root);

        const board = createNode('board', root);
        setSize(board, THEME.board.width, THEME.board.height);
        place(board, THEME.board.x, THEME.board.y);
        this.board = board;
        // 装配板不再是一块面板，而是飞船的破损段；槽位直接嵌在船体上
        this.boardSprite = addSprite(board, services().assets.getSpriteFrame(UI_ASSET.shipWreck));
        const glowNode = createNode('shipGlow', board);
        setSize(glowNode, THEME.board.width, THEME.board.height);
        this.shipGlow = addSprite(glowNode, services().assets.getSpriteFrame(UI_ASSET.shipGlow), {
            opacity: 0,
        });

        const tray = createNode('tray', root);
        setSize(tray, THEME.tray.width, THEME.tray.height);
        place(tray, THEME.tray.x, THEME.tray.y);
        this.tray = tray;

        this.hud = new GameHud(root, {
            onPause: () => {
                this.openPause();
            },
        });

        // 演出节点（倒数 / 尾焰 / 星点）挂在 GameView 根节点上，拦截层挂在 dragLayer（位于所有 UI 之上）
        this.takeoff = new TakeoffSequence({
            board,
            content: [board, tray],
            stage: root,
            blockerParent: dragLayer,
        });

        this.node.active = false;
    }

    show(params?: unknown): void {
        this.node.active = true;
        this.subscribeLifecycle();
        this.beginLevel(readLevelId(params));
    }

    hide(): void {
        this.unsubscribeLifecycle();
        this.teardown();
        this.node.active = false;
    }

    dispose(): void {
        this.unsubscribeLifecycle();
        this.teardown();
        this.node.destroy();
    }

    /** 订阅平台前后台事件；重复调用会先取消上一次，避免回调叠加 */
    private subscribeLifecycle(): void {
        this.unsubscribeLifecycle();
        this.offHide = services().platform.onHide(this.handlePlatformHide);
    }

    private unsubscribeLifecycle(): void {
        this.offHide();
        this.offHide = noop;
    }

    /** 开始一关：清理上一关 → 加载本关背景 → 建控制器 → 弹故事 → 关闭故事后才 start */
    private beginLevel(levelId: string): void {
        this.teardown();

        const level = LEVELS.find((item) => item.id === levelId);
        if (level === undefined) {
            warn(`[GameView] 未知关卡：${levelId}`);
            this.router.show('levelSelect');
            return;
        }

        this.level = level;
        const token = this.session;
        void this.loadBackground(level).then(() => {
            if (token !== this.session || this.level !== level) {
                return;
            }
            this.openLevel(level);
        });
    }

    /** 背景就绪后再建控制器与剧情，剧情插画可以直接从这张背景上裁 */
    private openLevel(level: LevelDef): void {
        const controller = new LevelController(this.board, this.tray, this.dragLayer);
        this.controller = controller;
        this.subscribe(controller);
        this.hud.bind(controller);

        // 剧情节流：只在章首 / 抢修关（章节末关）/ 每 7 箱弹，且只在该箱首次通关时弹；
        // 重玩、刷星不再被剧情打断
        const save = services().save.get();
        const alreadyCleared = (save.stars[level.id] ?? 0) > 0;
        if (!shouldShowStory(level, alreadyCleared)) {
            this.startLevel();
            return;
        }

        const art = this.chapterArt(level);
        const illustration = services().assets.cropFrame(art.bg, STORY_CROP);
        this.story = new StoryView(
            this.node,
            level.systemId,
            level.title,
            level.story,
            () => {
                this.story = null;
                this.startLevel();
            },
            illustration,
        );
    }

    /** 章节背景：第 9/10 章用巢穴与星门，其余章节用系统背景 */
    private chapterArt(level: LevelDef): ReturnType<typeof levelArt> {
        const chapter = CHAPTERS[level.chapterIndex];
        return levelArt(chapter === undefined ? level.systemId : chapter.regionSystemId);
    }

    /** 加载本关背景：已缓存就直接用，未缓存则加载并记账，离开关卡时释放 */
    private loadBackground(level: LevelDef): Promise<void> {
        const path = this.chapterArt(level).bg;
        const cached = services().assets.getSpriteFrame(path);
        if (cached !== null) {
            this.bgSprite.spriteFrame = cached;
            return Promise.resolve();
        }
        const token = this.session;
        this.ownedBackground = path;
        return services().assets.preload([path]).then(
            () => {
                if (token === this.session) {
                    this.bgSprite.spriteFrame = services().assets.getSpriteFrame(path);
                } else {
                    // 加载期间已切关 / 离开：归还引用
                    services().assets.release([path]);
                }
            },
            (err: unknown) => {
                warn(`[GameView] 关卡背景加载失败：${path}`, err);
            },
        );
    }

    private startLevel(): void {
        const controller = this.controller;
        const level = this.level;
        if (controller === null || level === null) {
            return;
        }
        const token = this.session;
        controller.start(level.id).then(
            () => {
                // 计时与工序推进由玩法层接管
            },
            (err: unknown) => {
                warn(`[GameView] 关卡 ${level.id} 启动失败`, err);
                if (token === this.session) {
                    this.showStartError();
                }
            },
        );
    }

    /** start() 失败：给出提示，确认后退回关卡选择 */
    private showStartError(): void {
        this.closePopups();

        const frame = createPopupFrame('startError', this.node, NOTICE_WIDTH, NOTICE_HEIGHT);
        this.notice = frame.root;
        const stack = new VerticalStack(NOTICE_HEIGHT, NOTICE_PADDING);

        const title = createNode('title', frame.panel);
        addLabel(title, STRINGS.loading_failed_title, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.wrong,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: NOTICE_TEXT_WIDTH,
            height: TITLE_HEIGHT,
        });
        setPos(title, 0, stack.next(TITLE_HEIGHT, GAP));

        const desc = createNode('desc', frame.panel);
        addLabel(desc, STRINGS.loading_failed_desc, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: NOTICE_TEXT_WIDTH,
            height: LINE_HEIGHT,
        });
        setPos(desc, 0, stack.next(LINE_HEIGHT, GAP));

        const confirm = new TextButton(
            frame.panel,
            STRINGS.btn_confirm,
            () => {
                this.closeNotice();
                this.router.show('levelSelect');
            },
            { width: NOTICE_TEXT_WIDTH, height: BUTTON_HEIGHT },
        );
        setPos(confirm.node, 0, stack.next(BUTTON_HEIGHT, 0));
    }

    private openPause(): void {
        const controller = this.controller;
        if (this.pause !== null || controller === null) {
            return;
        }
        controller.pause();
        this.pause = new PauseView(this.node, {
            onResume: () => {
                this.closePause();
                this.controller?.resume();
            },
            onRestart: () => {
                this.closePause();
                this.restartLevel();
            },
            onSettings: () => {
                this.openSettings();
            },
            onQuit: () => {
                this.closePause();
                this.router.show('levelSelect');
            },
        });
    }

    private openSettings(): void {
        if (this.settings !== null) {
            return;
        }
        this.settings = new SettingsView(this.node);
    }

    private subscribe(controller: LevelController): void {
        controller.on('snapshot', this.handleSnapshot, this);
        controller.on('hint', this.handleHint, this);
        controller.on('part-placed', this.handlePartPlaced, this);
        controller.on('won', this.handleWon, this);
        controller.on('failed', this.handleFailed, this);
        controller.on('revived', this.handleRevived, this);
        controller.on('ad-result', this.handleAdResult, this);
    }

    private unsubscribe(controller: LevelController): void {
        controller.off('snapshot', this.handleSnapshot, this);
        controller.off('hint', this.handleHint, this);
        controller.off('part-placed', this.handlePartPlaced, this);
        controller.off('won', this.handleWon, this);
        controller.off('failed', this.handleFailed, this);
        controller.off('revived', this.handleRevived, this);
        controller.off('ad-result', this.handleAdResult, this);
    }

    /** 离开关卡或切换关卡：解绑事件、销毁控制器、关闭弹窗、复位演出 */
    private teardown(): void {
        this.session += 1;
        this.takeoff.reset();
        this.threat.reset();
        this.resetShipGlow();

        const controller = this.controller;
        if (controller !== null) {
            this.unsubscribe(controller);
            controller.dispose();
            this.controller = null;
        }
        this.hud.bind(null);
        this.level = null;

        // 背景归本关所有：先摘掉引用再释放，避免贴图被销毁后 sprite 还指过去
        const ownedBackground = this.ownedBackground;
        if (ownedBackground !== null) {
            this.ownedBackground = null;
            this.bgSprite.spriteFrame = null;
            services().assets.release([ownedBackground]);
        }

        // 控制器先销毁：此时关闭故事弹窗触发的回调不会误启动关卡
        this.closePopups();
    }

    /** 重玩本关：先把演出移走 / 淡出的装配内容复位，再让控制器重建关卡 */
    private restartLevel(): void {
        this.takeoff.reset();
        this.resetShipGlow();
        this.controller?.retry();
    }

    /** 船体点亮状态复位（切关 / 重玩时） */
    private resetShipGlow(): void {
        const opacity = this.shipGlow.node.getComponent(UIOpacity);
        if (opacity === null) {
            return;
        }
        Tween.stopAllByTarget(opacity);
        opacity.opacity = 0;
    }

    /** 结语界面：起飞演出结束后显示，点击「继续」后进入结算 */
    private openEpilogue(onContinue: () => void): void {
        this.closeEpilogue();
        this.epilogue = new EpilogueView(this.node, () => {
            this.closeEpilogue();
            onContinue();
        });
    }

    private closeEpilogue(): void {
        if (this.epilogue === null) {
            return;
        }
        this.epilogue.close();
        this.epilogue = null;
    }

    private closePopups(): void {
        if (this.story !== null) {
            this.story.close();
            this.story = null;
        }
        if (this.pause !== null) {
            this.pause.close();
            this.pause = null;
        }
        if (this.settings !== null) {
            this.settings.close();
            this.settings = null;
        }
        this.closeEpilogue();
        this.closeResult();
        this.closeNotice();
        this.closeToast();
    }

    /** 短提示：挂在 dragLayer（位于整个 uiRoot 之上），因此压在所有弹窗上面；到时自动消失 */
    private showToast(text: string): void {
        this.closeToast();

        const node = createArtPanel(
            'toast',
            this.dragLayer,
            TOAST_WIDTH,
            TOAST_HEIGHT,
            UI_ASSET.panelDanger,
        );
        place(node, THEME.design.width / 2, TOAST_Y);

        const label = createNode('label', node);
        addLabel(label, text, {
            fontSize: THEME.fontSize.body,
            color: THEME.color.textPrimary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TOAST_WIDTH,
            height: TOAST_HEIGHT,
        });

        this.toast = node;
        tween(node)
            .delay(TOAST_DURATION)
            .call(() => {
                this.closeToast();
            })
            .start();
    }

    private closeToast(): void {
        const node = this.toast;
        if (node === null) {
            return;
        }
        this.toast = null;
        if (isValid(node)) {
            Tween.stopAllByTarget(node);
            node.destroy();
        }
    }

    private closeResult(): void {
        if (this.result === null) {
            return;
        }
        this.result.close();
        this.result = null;
    }

    private closePause(): void {
        if (this.pause === null) {
            return;
        }
        this.pause.close();
        this.pause = null;
    }

    private closeNotice(): void {
        if (this.notice === null) {
            return;
        }
        this.notice.destroy();
        this.notice = null;
    }
}
