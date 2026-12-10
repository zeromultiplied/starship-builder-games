import { _decorator, Canvas, Component, Node, ResolutionPolicy, SafeArea, view, Widget } from 'cc';
import { startApp } from './App';
import { initServices } from './Services';
import { THEME } from '../ui/theme';
import { createNode } from '../ui/UIKit';

const { ccclass } = _decorator;

function createFullScreenLayer(name: string, canvas: Node): Node {
    const node = createNode(name, canvas);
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

@ccclass('GameRoot')
export class GameRoot extends Component {
    onLoad(): void {
        view.setDesignResolutionSize(
            THEME.design.width,
            THEME.design.height,
            ResolutionPolicy.FIXED_WIDTH,
        );
    }

    start(): void {
        const canvas = this.resolveCanvas();

        const bgLayer = createFullScreenLayer('bgLayer', canvas);
        const uiRoot = createFullScreenLayer('uiRoot', canvas);
        // SafeArea 依赖同节点已有 Widget
        uiRoot.addComponent(SafeArea);
        const dragLayer = createFullScreenLayer('dragLayer', canvas);

        initServices();
        startApp(uiRoot, bgLayer, dragLayer);
    }

    private resolveCanvas(): Node {
        if (this.node.getComponent(Canvas)) {
            return this.node;
        }
        const parent = this.node.parent;
        if (parent && parent.getComponent(Canvas)) {
            return parent;
        }
        throw new Error('GameRoot: 找不到 Canvas 节点（this.node 与 this.node.parent 均无 Canvas 组件）');
    }
}
