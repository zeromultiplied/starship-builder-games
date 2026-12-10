import {
    Button,
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Layers,
    Node,
    Overflow,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    VerticalTextAlignment,
} from 'cc';
import { ButtonScaler } from '../../../scripts/ButtonScaler';
import { services } from '../core/Services';

function ui(node: Node): UITransform {
    return node.getComponent(UITransform) ?? node.addComponent(UITransform);
}

function applyOpacity(node: Node, opacity: number): void {
    const comp = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
    comp.opacity = opacity;
}

export function createNode(name: string, parent?: Node | null): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    node.addComponent(UITransform);
    if (parent) {
        parent.addChild(node);
    }
    return node;
}

export function setSize(node: Node, w: number, h: number): void {
    ui(node).setContentSize(w, h);
}

export function setAnchor(node: Node, ax: number, ay: number): void {
    ui(node).setAnchorPoint(ax, ay);
}

export function setPos(node: Node, x: number, y: number): void {
    node.setPosition(x, y);
}

export function addSprite(
    node: Node,
    frame: SpriteFrame | null,
    opts?: { color?: Color; opacity?: number },
): Sprite {
    const sprite = node.addComponent(Sprite);
    // CUSTOM 让 setSize 保持权威，否则赋值 spriteFrame 会把节点改成贴图尺寸
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
    if (opts?.color) {
        sprite.color = opts.color;
    }
    if (opts?.opacity !== undefined) {
        applyOpacity(node, opts.opacity);
    }
    return sprite;
}

export function addNineSliceSprite(
    node: Node,
    frame: SpriteFrame | null,
    inset: number,
    opts?: { color?: Color; opacity?: number },
): Sprite {
    if (frame !== null) {
        // 运行时切九宫格：四边各留 inset 像素做角，中间拉伸
        frame.insetLeft = inset;
        frame.insetRight = inset;
        frame.insetTop = inset;
        frame.insetBottom = inset;
    }
    const sprite = addSprite(node, frame, opts);
    sprite.type = Sprite.Type.SLICED;
    return sprite;
}

export function setOpacity(node: Node, value: number): void {
    applyOpacity(node, value);
}

export function addLabel(
    node: Node,
    text: string,
    opts?: {
        fontSize?: number;
        color?: Color;
        bold?: boolean;
        hAlign?: number;
        vAlign?: number;
        lineHeight?: number;
        overflow?: number;
        width?: number;
        height?: number;
    },
): Label {
    const label = node.addComponent(Label);
    label.useSystemFont = true;
    label.string = text;
    if (opts?.fontSize !== undefined) {
        label.fontSize = opts.fontSize;
    }
    label.lineHeight = opts?.lineHeight ?? label.fontSize;
    if (opts?.bold !== undefined) {
        label.isBold = opts.bold;
    }
    if (opts?.color) {
        label.color = opts.color;
    }
    if (opts?.hAlign !== undefined) {
        label.horizontalAlign = opts.hAlign as HorizontalTextAlignment;
    }
    if (opts?.vAlign !== undefined) {
        label.verticalAlign = opts.vAlign as VerticalTextAlignment;
    }
    if (opts?.overflow !== undefined) {
        label.overflow = opts.overflow as Overflow;
    }
    if (opts?.width !== undefined || opts?.height !== undefined) {
        const transform = ui(node);
        setSize(node, opts.width ?? transform.width, opts.height ?? transform.height);
    }
    return label;
}

export function addRoundedRect(
    node: Node,
    w: number,
    h: number,
    radius: number,
    color: Color,
    opts?: { opacity?: number; strokeColor?: Color; strokeWidth?: number },
): Graphics {
    setSize(node, w, h);
    const transform = ui(node);
    // Graphics 的路径坐标以节点锚点为原点
    const x = -transform.anchorX * w;
    const y = -transform.anchorY * h;

    const graphics = node.addComponent(Graphics);
    graphics.clear();
    graphics.fillColor = color;
    graphics.roundRect(x, y, w, h, radius);
    graphics.fill();
    if (opts?.strokeColor) {
        graphics.strokeColor = opts.strokeColor;
        graphics.lineWidth = opts.strokeWidth ?? 2;
        graphics.stroke();
    }
    if (opts?.opacity !== undefined) {
        applyOpacity(node, opts.opacity);
    }
    return graphics;
}

export function addButton(
    node: Node,
    onClick: () => void,
    opts?: { scaleOnPress?: boolean },
): Button {
    const button = node.addComponent(Button);
    button.transition = Button.Transition.NONE;
    // 所有按钮统一播一次点击音效；玩法层的拿起 / 放下 / 正确 / 错误音效由玩法层自己负责
    node.on(Button.EventType.CLICK, () => {
        services().audio.playSfx('click');
        onClick();
    });
    if (opts?.scaleOnPress) {
        node.addComponent(ButtonScaler);
    }
    return button;
}

export function bringToFront(node: Node): void {
    const parent = node.parent;
    if (!parent) {
        return;
    }
    node.setSiblingIndex(parent.children.length - 1);
}
