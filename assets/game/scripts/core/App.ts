/**
 * 应用入口（scripts/core/App.ts）
 *
 * startApp(uiRoot, bgLayer, dragLayer)：
 *   1. 在 bgLayer 铺背景（底色 + bg_space 贴图）
 *   2. 建 ViewRouter 并注册 loading / home / levelSelect / game / codex 五个 View
 *   3. 先显示 loading，再加载 Bundle 与启动资源（进度走 assets:progress）
 *   4. 成功后发 assets:ready，按存档设置应用音频并播放 BGM，切到 home
 *   5. 失败发 assets:error，由 LoadingView 提供重试；重试成功才进入 home
 */

import { Node, Sprite, warn } from 'cc';
import { bus } from './EventBus';
import { services } from './Services';
import type { SfxId } from './AudioService';
import { SYSTEM_ORDER } from '../config/ship';
import { FX } from '../config/fx';
import { warmUpFx } from '../fx/Flipbook';
import { THEME } from '../ui/theme';
import { addSprite } from '../ui/UIKit';
import { CodexView } from '../ui/CodexView';
import { GameView } from '../ui/GameView';
import { HomeView } from '../ui/HomeView';
import { LevelSelectView } from '../ui/LevelSelectView';
import { LoadingView } from '../ui/LoadingView';
import { createFullScreen, createScreenFill, systemEmblem, UI_ASSET, ViewRouter } from '../ui/ViewRouter';

/** 启动预加载的全部音效；用 Record 是为了让 SfxId 新增成员时这里同步报错 */
const SFX_IDS: Record<SfxId, 1> = {
    click: 1,
    pick: 1,
    drop: 1,
    correct: 1,
    wrong: 1,
    step: 1,
    tick: 1,
    win: 1,
    fail: 1,
    takeoff: 1,
    engine: 1,
    threat: 1,
};

const AUDIO_PATHS: string[] = [
    ...Object.keys(SFX_IDS).map((id) => `audio/sfx_${id}`),
    'audio/bgm_space',
];

const SPRITE_PATHS: string[] = [
    UI_ASSET.bgSpace,
    UI_ASSET.bgPlanetMap,
    UI_ASSET.bgCodex,
    UI_ASSET.shipWreck,
    UI_ASSET.shipGlow,
    UI_ASSET.panel,
    UI_ASSET.panelWarm,
    UI_ASSET.panelDanger,
    UI_ASSET.btnPrimary,
    UI_ASSET.btnSecondary,
    UI_ASSET.btnDanger,
    UI_ASSET.btnSquare,
    UI_ASSET.hudBar,
    UI_ASSET.logoEmblem,
    UI_ASSET.iconHint,
    UI_ASSET.iconAddTime,
    UI_ASSET.iconAssist,
    UI_ASSET.iconO2,
    UI_ASSET.iconSignal,
    UI_ASSET.iconPause,
    UI_ASSET.iconStarOn,
    UI_ASSET.iconStarOff,
    UI_ASSET.iconLock,
    UI_ASSET.iconClock,
    UI_ASSET.iconPrev,
    UI_ASSET.iconNext,
    UI_ASSET.iconClose,
    UI_ASSET.storyOpen,
    UI_ASSET.storyEnd,
    UI_ASSET.threatAlien,
    UI_ASSET.threatVignette,
    ...SYSTEM_ORDER.map((id) => systemEmblem(id)),
    FX.place.path,
    FX.wrong.path,
    FX.win.path,
];

const STARTUP_PATHS: string[] = [...AUDIO_PATHS, ...SPRITE_PATHS];

export function startApp(uiRoot: Node, bgLayer: Node, dragLayer: Node): void {
    // 背景贴图要等 Bundle 加载完才有：先铺一层底色，避免加载期间闪白
    createScreenFill('bgBase', bgLayer, THEME.color.bg);
    const bgSpriteNode = createFullScreen('bgSpace', bgLayer);
    const bgSprite = addSprite(bgSpriteNode, null);

    // BGM 的前后台只在这里订阅一次（全局生效）：所有页面切后台都停 BGM，回前台恢复。
    // 关卡页只负责「暂停计时 + 弹暂停面板」，不再各自管音频（S-2）。
    // App 生命周期与游戏进程相同，不需要取消订阅。
    services().platform.onHide(() => {
        services().audio.stopBgm();
    });
    services().platform.onShow(() => {
        services().audio.playBgm();
    });

    const router = new ViewRouter(uiRoot);
    let viewsReady = false;
    // 除 Loading 外的界面等资源就绪后再建：构造函数里可以直接取到贴图，不必到处补图
    const prepareViews = (): void => {
        if (viewsReady) {
            return;
        }
        viewsReady = true;
        router.register(new HomeView(uiRoot, router));
        router.register(new LevelSelectView(uiRoot, router));
        router.register(new GameView(uiRoot, dragLayer, router));
        router.register(new CodexView(uiRoot, router));
    };
    router.register(
        new LoadingView(uiRoot, () => {
            void loadAssets(router, bgSprite, prepareViews);
        }),
    );

    router.show('loading');
    void loadAssets(router, bgSprite, prepareViews);
}

async function loadAssets(
    router: ViewRouter,
    bgSprite: Sprite,
    prepareViews: () => void,
): Promise<void> {
    try {
        const assets = services().assets;

        await assets.loadBundle((progress) => {
            bus.emit('assets:progress', { progress });
        });
        await assets.preload(STARTUP_PATHS);
        warmUpFx(['place', 'wrong', 'win']);

        bgSprite.spriteFrame = assets.getSpriteFrame(UI_ASSET.bgSpace);
        prepareViews();

        bus.emit('assets:progress', { progress: 1 });
        bus.emit('assets:ready', {});

        const settings = services().save.get().settings;
        services().audio.applySettings(settings);
        services().audio.init();
        services().audio.playBgm();

        router.show('home');
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        warn('[App] 启动资源加载失败', err);
        bus.emit('assets:error', { message });
    }
}
