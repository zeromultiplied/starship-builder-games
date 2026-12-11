/**
 * 视图路由（scripts/ui/ViewRouter.ts）
 *
 * 契约 §9 的 View / ViewRouter 实现：register / show / current，切换时先 hide 再 show。
 *
 * 受文件白名单限制（ui 目录只允许新增契约列出的文件），各 View 共用的布局与控件辅助
 * 也集中放在本文件，避免在 11 个 View 里重复同一段代码：
 *   - UI_ASSET：界面贴图路径表（App 用它预加载，View 用它取图）
 *   - place：设计稿坐标（左下角原点）→ 父节点局部坐标
 *   - createFullScreen / createScreenFill：铺满层与铺满色块
 *   - createPopupFrame：弹窗外框（吞触摸的遮罩 + 居中面板）
 *   - TextButton：圆角文本按钮
 *   - VerticalStack：自上而下的排版游标
 *
 * 坐标约定：THEME 的坐标以设计稿 640×960 的左下角为原点；而 View 的根节点是铺满屏幕的层，
 * 其局部原点在屏幕中心（FIXED_WIDTH 适配下屏幕中心恒等于设计稿中心 (320, 480)）。
 * 因此直接子节点一律用 place() 换算，面板/行/格子的内部子节点用 UIKit.setPos()。
 */

import {
    Button,
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    UIOpacity,
    VerticalTextAlignment,
    warn,
    Widget,
    view,
} from 'cc';
import { bus, ViewId } from '../core/EventBus';
import { services } from '../core/Services';
import { THEME } from './theme';
import {
    addButton,
    addLabel,
    addNineSliceSprite,
    addRoundedRect,
    createNode,
    setPos,
    setSize,
} from './UIKit';

/** 界面贴图路径（相对 Bundle game-assets 根目录，SpriteFrame 子资源） */
export const UI_ASSET = {
    bgSpace: 'bg/bg_space/spriteFrame',
    bgPlanetMap: 'bg/bg_planet_map/spriteFrame',
    bgCodex: 'bg/bg_codex/spriteFrame',
    panel: 'ui/panel_frame/spriteFrame',
    panelWarm: 'ui/panel_warm/spriteFrame',
    panelDanger: 'ui/panel_danger/spriteFrame',
    btnPrimary: 'ui/btn_primary/spriteFrame',
    btnSecondary: 'ui/btn_secondary/spriteFrame',
    btnDanger: 'ui/btn_danger/spriteFrame',
    btnSquare: 'ui/btn_square/spriteFrame',
    hudBar: 'ui/hud_bar/spriteFrame',
    logoEmblem: 'ui/logo_emblem/spriteFrame',
    iconHint: 'ui/icon_hint/spriteFrame',
    iconAddTime: 'ui/icon_addtime/spriteFrame',
    iconAssist: 'ui/icon_assist/spriteFrame',
    iconO2: 'ui/icon_o2/spriteFrame',
    iconSignal: 'ui/icon_signal/spriteFrame',
    iconPause: 'ui/icon_pause/spriteFrame',
    iconStarOn: 'ui/icon_star_on/spriteFrame',
    iconStarOff: 'ui/icon_star_off/spriteFrame',
    iconLock: 'ui/icon_lock/spriteFrame',
    iconClock: 'ui/icon_clock/spriteFrame',
    iconPrev: 'ui/icon_prev/spriteFrame',
    iconNext: 'ui/icon_next/spriteFrame',
    iconClose: 'ui/icon_close/spriteFrame',
    storyOpen: 'story/story_open/spriteFrame',
    storyEnd: 'story/story_end/spriteFrame',
    storyHome: 'bg/bg_story_home/spriteFrame',
    threatAlien: 'fx/alien_stalker/spriteFrame',
    threatVignette: 'fx/threat_vignette/spriteFrame',
    shipWreck: 'fx/ship_wreck/spriteFrame',
    shipGlow: 'fx/ship_glow/spriteFrame',
} as const;

/** 九宫格面板 / 按钮的角尺寸，和生成脚本里的圆角保持一致 */
export const UI_PANEL_INSET = 26;
const BUTTON_INSET = 24;
/** HUD 上的方形小按钮 */
export const UI_SQUARE_INSET = 20;

export type ButtonVariant = 'primary' | 'secondary' | 'danger';

const BUTTON_PATH: Record<ButtonVariant, string> = {
    primary: UI_ASSET.btnPrimary,
    secondary: UI_ASSET.btnSecondary,
    danger: UI_ASSET.btnDanger,
};

function colorKey(color: Color | undefined): string {
    return color === undefined ? '' : color.toHEX('#rrggbb').toLowerCase();
}

/** 旧调用点只传了 fill/stroke，这里按颜色反推按钮风格，避免逐个改调用方 */
function variantFromColor(fill?: Color): ButtonVariant {
    const key = colorKey(fill);
    if (key === '') {
        return 'primary';
    }
    if (key === colorKey(THEME.color.wrong)) {
        return 'danger';
    }
    if (key === colorKey(THEME.color.primary) || key === colorKey(THEME.color.accent)) {
        return 'primary';
    }
    return 'secondary';
}

/** 系统徽章贴图路径 */
export function systemEmblem(systemId: string): string {
    return `ui/emblem_${systemId}/spriteFrame`;
}

/** 描边线宽（THEME 未提供线宽常量，界面统一用这一条） */
export const UI_STROKE_WIDTH = 2;
/** UIOpacity 的不透明取值 */
export const UI_FULL_OPACITY = 255;
/** 弹窗遮罩透明度 */
const MASK_OPACITY = 170;
/** 按钮禁用态透明度 */
const DISABLED_OPACITY = 110;

export interface View {
    readonly id: ViewId;
    readonly node: Node;
    show(params?: unknown): void;
    hide(): void;
    dispose(): void;
}

export class ViewRouter {
    private readonly root: Node;
    private readonly views = new Map<ViewId, View>();
    private currentView: View | null = null;

    constructor(root: Node) {
        this.root = root;
    }

    register(view: View): void {
        if (this.views.has(view.id)) {
            warn(`[ViewRouter] View 重复注册：${view.id}`);
            return;
        }
        if (view.node.parent !== this.root) {
            warn(`[ViewRouter] View ${view.id} 的节点没有挂在路由根节点下`);
        }
        this.views.set(view.id, view);
        // 注册时先收起来，保证只有 show() 过的 View 可见
        view.hide();
    }

    show(id: ViewId, params?: unknown): void {
        const next = this.views.get(id);
        if (next === undefined) {
            warn(`[ViewRouter] 未注册的 View：${id}`);
            return;
        }
        const previous = this.currentView;
        if (previous !== null && previous !== next) {
            previous.hide();
        }
        this.currentView = next;
        next.show(params);
        bus.emit('app:view', { view: id });
    }

    current(): View | null {
        return this.currentView;
    }
}

/** 设计稿坐标（左下角原点）→ 父节点局部坐标（父节点须是铺满屏幕的层） */
export function place(node: Node, x: number, y: number): void {
    setPos(node, x - THEME.design.width / 2, y - THEME.design.height / 2);
}

/** 秒数 → m:ss（计时与结算共用） */
export function formatClock(seconds: number): string {
    const total = Math.max(0, Math.ceil(seconds));
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return `${minutes}:${rest < 10 ? '0' : ''}${rest}`;
}

/** 铺满父节点的容器：Widget 四边贴边，尺寸先按设计稿给初值，避免对齐前尺寸为 0 */
export function createFullScreen(name: string, parent: Node): Node {
    const node = createNode(name, parent);
    setSize(node, THEME.design.width, THEME.design.height);
    const widget = node.addComponent(Widget);
    widget.isAlignTop = true;
    widget.isAlignBottom = true;
    widget.isAlignLeft = true;
    widget.isAlignRight = true;
    widget.top = 0;
    widget.bottom = 0;
    widget.left = 0;
    widget.right = 0;
    return node;
}

/**
 * 铺满屏幕的纯色块（背景底色、弹窗遮罩）。
 * 按可见尺寸绘制并四周留出设计稿尺寸的余量：Graphics 不会跟随 Widget 拉伸，
 * 余量保证安全区偏移或超高屏时不会露边。
 */
export function createScreenFill(
    name: string,
    parent: Node,
    color: Color,
    opacity?: number,
): Node {
    const node = createFullScreen(name, parent);
    const visible = view.getVisibleSize();
    const width = visible.width + THEME.design.width;
    const height = visible.height + THEME.design.height;
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = color;
    graphics.rect(-width / 2, -height / 2, width, height);
    graphics.fill();
    if (opacity !== undefined) {
        const comp = node.addComponent(UIOpacity);
        comp.opacity = opacity;
    }
    return node;
}

export interface PopupFrame {
    readonly root: Node;
    readonly mask: Node;
    readonly panel: Node;
}

/** 铺一块九宫格贴图（面板、卡片、按钮底座共用） */
export function createArtPanel(
    name: string,
    parent: Node,
    width: number,
    height: number,
    path: string = UI_ASSET.panel,
    inset: number = UI_PANEL_INSET,
): Node {
    const node = createNode(name, parent);
    setSize(node, width, height);
    addNineSliceSprite(node, services().assets.getSpriteFrame(path), inset);
    return node;
}

/** 弹窗外框：全屏遮罩（吞掉触摸，挡住下面的按钮）+ 居中面板 */
export function createPopupFrame(
    name: string,
    parent: Node,
    panelWidth: number,
    panelHeight: number,
): PopupFrame {
    const root = createFullScreen(name, parent);
    const mask = createScreenFill('mask', root, THEME.color.bg, MASK_OPACITY);
    // 只有挂了触摸监听的节点才参与点击检测：空监听用来吞掉按下事件
    mask.on(Node.EventType.TOUCH_START, () => {
        // 故意留空：遮罩只负责拦截
    });

    const panel = createArtPanel('panel', root, panelWidth, panelHeight);

    // 面板顶部的一道暖色装饰线 + 中央菱形，给弹窗一个明确的视觉起点
    const accent = createNode('accent', panel);
    const accentWidth = Math.min(panelWidth - THEME.spacing.xl * 2, 220);
    setSize(accent, accentWidth, 2);
    addRoundedRect(accent, accentWidth, 2, 1, THEME.color.accent, { opacity: 210 });
    setPos(accent, 0, panelHeight / 2 - 18);

    const diamond = createNode('diamond', panel);
    setSize(diamond, 10, 10);
    const mark = diamond.addComponent(Graphics);
    mark.fillColor = THEME.color.accent;
    mark.moveTo(0, 5);
    mark.lineTo(5, 0);
    mark.lineTo(0, -5);
    mark.lineTo(-5, 0);
    mark.close();
    mark.fill();
    setPos(diamond, 0, panelHeight / 2 - 18);

    return { root, mask, panel };
}

export interface TextButtonOptions {
    width: number;
    height: number;
    fill?: Color;
    stroke?: Color;
    textColor?: Color;
    fontSize?: number;
    variant?: ButtonVariant;
}

/** 贴图按钮：九宫格底座 + 居中文字 + Button（按压缩放） */
export class TextButton {
    readonly node: Node;
    private readonly button: Button;
    private readonly label: Label;
    private readonly sprite: Sprite;
    private variant: ButtonVariant;

    constructor(parent: Node, text: string, onClick: () => void, opts: TextButtonOptions) {
        const node = createNode('TextButton', parent);
        setSize(node, opts.width, opts.height);
        this.node = node;
        this.variant = opts.variant ?? variantFromColor(opts.fill);
        this.sprite = addNineSliceSprite(
            node,
            services().assets.getSpriteFrame(BUTTON_PATH[this.variant]),
            BUTTON_INSET,
        );
        // LoadingView 的按钮在资源就绪前就建好了，等一次 assets:ready 补上贴图
        bus.on('assets:ready', this.handleArtReady, this);
        node.once(Node.EventType.NODE_DESTROYED, () => {
            bus.off('assets:ready', this.handleArtReady, this);
        });
        // 文字必须放在子节点上：Label（overflow=NONE）会把所在节点的尺寸改成文本尺寸，
        // 放在按钮节点上会把 Button 的点击区域缩成一行字
        const labelNode = createNode('label', node);
        this.label = addLabel(labelNode, text, {
            fontSize: opts.fontSize ?? THEME.fontSize.body,
            color: opts.textColor ?? defaultTextColor(this.variant),
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
        });
        this.button = addButton(node, onClick, { scaleOnPress: true });
    }

    place(x: number, y: number): void {
        place(this.node, x, y);
    }

    setText(text: string): void {
        this.label.string = text;
    }

    /** 置灰并禁用点击 */
    setEnabled(enabled: boolean): void {
        this.button.interactable = enabled;
        const opacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        opacity.opacity = enabled ? UI_FULL_OPACITY : DISABLED_OPACITY;
    }

    /** 换风格与文字色（开关态、三档音量选中态用） */
    setStyle(fill: Color, textColor: Color, _stroke?: Color): void {
        this.variant = variantFromColor(fill);
        this.applyArt();
        this.label.color = textColor;
    }

    private readonly handleArtReady = (): void => {
        this.applyArt();
    };

    private applyArt(): void {
        this.sprite.spriteFrame = services().assets.getSpriteFrame(BUTTON_PATH[this.variant]);
    }
}

function defaultTextColor(variant: ButtonVariant): Color {
    return variant === 'primary' ? THEME.color.panelDeep : THEME.color.textPrimary;
}

/** 自上而下排版游标：next() 返回下一行的中心 y（相对面板中心），并把游标下移 */
export class VerticalStack {
    private cursor: number;

    constructor(panelHeight: number, padding: number) {
        this.cursor = panelHeight / 2 - padding;
    }

    next(height: number, gap: number): number {
        const center = this.cursor - height / 2;
        this.cursor -= height + gap;
        return center;
    }
}
