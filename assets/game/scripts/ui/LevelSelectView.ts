/**
 * 关卡选择（scripts/ui/LevelSelectView.ts）
 *
 * 飞船修复进度图：画面中央是一艘竖向飞船轮廓，由 8 个系统分区自上而下拼成，
 * 分区几何取 THEME.shipMap.sections（船首尖顶 → 逐段加宽 → 侧翼 → 收窄的尾部）。
 *
 * 视觉分层：星图底图 → 甲板阴影 → 分区金属板（高光 / 内嵌线 / 铆钉）→ 系统徽章 + 名称 + 星级。
 * 可玩分区额外叠一圈呼吸描边，未解锁分区压暗并加锁。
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
    tween,
    warn,
} from 'cc';
import { ViewId } from '../core/EventBus';
import { LEVELS, LevelDef } from '../config/levels';
import { SYSTEMS, SystemDef } from '../config/ship';
import { STRINGS } from '../config/strings';
import { services } from '../core/Services';
import { THEME } from './theme';
import { addButton, addLabel, addSprite, createNode, setPos, setSize } from './UIKit';
import type { CodexParams } from './CodexView';
import type { GameParams } from './GameView';
import {
    createFullScreen,
    place,
    systemEmblem,
    TextButton,
    UI_ASSET,
    UI_STROKE_WIDTH,
    View,
    ViewRouter,
} from './ViewRouter';

const CENTER_X = THEME.design.width / 2;
const TITLE_Y = THEME.design.height - THEME.spacing.xl;
const TITLE_HEIGHT = THEME.fontSize.title + THEME.spacing.sm;
const SUMMARY_Y = TITLE_Y - 34;
const BOTTOM_Y = 62;
const BOTTOM_WIDTH = 186;
const BOTTOM_HEIGHT = 60;

/** 进度图可用的纵向范围：概览行下沿 → 底部按钮上沿 */
const MAP_TOP = SUMMARY_Y - 24;
const MAP_BOTTOM = BOTTOM_Y + BOTTOM_HEIGHT / 2 + 10;
const MAP_HEIGHT = MAP_TOP - MAP_BOTTOM;

const SECTION_GAP = 10;
const STAR_COUNT = 3;
const STAR_SIZE = 20;
const STAR_STEP = 23;
const LOCK_SIZE = 26;
const NAME_HEIGHT = THEME.fontSize.caption + THEME.spacing.xs;
/** 徽章、名称、星级的纵向位置（相对分区主体中心） */
const NAME_OFFSET_Y = THEME.spacing.md / 2;
const BADGE_OFFSET_Y = -THEME.spacing.md;
/** 侧翼根部落在分区右边缘上的位置（0 = 上沿，1 = 下沿） */
const FIN_ROOT_RATIO = 0.35;
/** 分区名称区左侧留给徽章的空间 */
const EMBLEM_SIZE = 30;
const EMBLEM_LEFT_PAD = 24;

type SectionState = 'cleared' | 'playable' | 'locked';

interface SectionShape {
    readonly systemId: string;
    readonly height: number;
    readonly topHalf: number;
    readonly bottomHalf: number;
    readonly tip: number;
    readonly fin: number;
}

interface ShipSection {
    readonly shape: SectionShape;
    readonly level: LevelDef;
    readonly node: Node;
    readonly graphics: Graphics;
    readonly pulse: Node;
    readonly pulseGraphics: Graphics;
    readonly emblem: Sprite;
    readonly name: Label;
    readonly indexLabel: Label;
    readonly starsGroup: Node;
    readonly stars: Sprite[];
    readonly lock: Node;
    readonly lockSprite: Sprite;
    readonly button: Button;
}

const SECTION_SHAPES: readonly SectionShape[] = THEME.shipMap.sections;

function systemName(systemId: string): string {
    const system: SystemDef | undefined = SYSTEMS[systemId];
    return system === undefined ? systemId : system.name;
}

function levelOf(systemId: string): LevelDef | undefined {
    return LEVELS.find((item) => item.systemId === systemId);
}

/** 分区节点高度 = 主体高度 + 船首尖顶高度 */
function sectionHeight(shape: SectionShape): number {
    return shape.height + shape.tip;
}

/** 分区节点宽度 = 主体最大宽度 + 两侧侧翼 */
function sectionWidth(shape: SectionShape): number {
    return Math.max(shape.topHalf, shape.bottomHalf) * 2 + shape.fin * 2;
}

/** 给多边形路径描一遍，供分区主体 / 侧翼复用 */
function traceBody(graphics: Graphics, shape: SectionShape, inset: number): void {
    const { height, topHalf, bottomHalf, tip, fin } = shape;
    const total = height + tip;
    const bottom = -total / 2 + inset;
    const top = bottom + height - inset * 2;
    const halfTop = Math.max(8, topHalf - inset);
    const halfBottom = Math.max(8, bottomHalf - inset);

    graphics.moveTo(-halfTop, top);
    graphics.lineTo(halfTop, top);
    graphics.lineTo(halfBottom, bottom);
    graphics.lineTo(-halfBottom, bottom);
    graphics.close();

    if (tip > 0) {
        graphics.moveTo(-halfTop, top);
        graphics.lineTo(0, total / 2 - inset);
        graphics.lineTo(halfTop, top);
        graphics.close();
    }

    if (fin > 0) {
        const rootX = halfTop + (halfBottom - halfTop) * FIN_ROOT_RATIO;
        const rootY = top + (bottom - top) * FIN_ROOT_RATIO;
        graphics.moveTo(rootX, rootY);
        graphics.lineTo(halfBottom + fin - inset, bottom);
        graphics.lineTo(halfBottom, bottom);
        graphics.close();
        graphics.moveTo(-rootX, rootY);
        graphics.lineTo(-halfBottom - fin + inset, bottom);
        graphics.lineTo(-halfBottom, bottom);
        graphics.close();
    }
}

export class LevelSelectView implements View {
    readonly id: ViewId = 'levelSelect';
    readonly node: Node;

    private readonly sections: ShipSection[] = [];
    private readonly summaryLabel: Label;

    constructor(parent: Node, router: ViewRouter) {
        const root = createFullScreen('LevelSelectView', parent);
        this.node = root;

        const bgNode = createFullScreen('bgMap', root);
        addSprite(bgNode, services().assets.getSpriteFrame(UI_ASSET.bgMap));

        const title = createNode('title', root);
        addLabel(title, STRINGS.title_level_select, {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: TITLE_HEIGHT,
        });
        place(title, CENTER_X, TITLE_Y);

        const summary = createNode('summary', root);
        this.summaryLabel = addLabel(summary, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: THEME.fontSize.tiny + THEME.spacing.sm,
        });
        place(summary, CENTER_X, SUMMARY_Y);

        this.buildShip(root, router);

        const backButton = new TextButton(
            root,
            STRINGS.btn_back,
            () => {
                router.show('home');
            },
            {
                width: BOTTOM_WIDTH,
                height: BOTTOM_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        backButton.place(CENTER_X - BOTTOM_WIDTH / 2 - 8, BOTTOM_Y);

        const codexParams: CodexParams = { back: 'levelSelect' };
        const codexButton = new TextButton(
            root,
            STRINGS.btn_codex,
            () => {
                router.show('codex', codexParams);
            },
            {
                width: BOTTOM_WIDTH,
                height: BOTTOM_HEIGHT,
                variant: 'secondary',
                textColor: THEME.color.textPrimary,
            },
        );
        codexButton.place(CENTER_X + BOTTOM_WIDTH / 2 + 8, BOTTOM_Y);

        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
        this.refresh();
    }

    hide(): void {
        this.node.active = false;
    }

    dispose(): void {
        this.node.destroy();
    }

    /** 自上而下摆放 8 个分区；整艘船在可用纵向范围内垂直居中 */
    private buildShip(root: Node, router: ViewRouter): void {
        const shapes: SectionShape[] = [];
        for (const shape of SECTION_SHAPES) {
            if (levelOf(shape.systemId) === undefined) {
                warn(`[LevelSelectView] levels.ts 里没有系统 ${shape.systemId} 对应的关卡`);
                continue;
            }
            shapes.push(shape);
        }
        if (shapes.length === 0) {
            return;
        }

        let total = SECTION_GAP * (shapes.length - 1);
        for (const shape of shapes) {
            total += sectionHeight(shape);
        }

        let cursor = MAP_TOP - (MAP_HEIGHT - total) / 2;
        for (const shape of shapes) {
            const level = levelOf(shape.systemId);
            if (level === undefined) {
                continue;
            }
            const height = sectionHeight(shape);
            this.sections.push(this.createSection(root, shape, level, router));
            const section = this.sections[this.sections.length - 1];
            place(section.node, CENTER_X, cursor - height / 2);
            cursor -= height + SECTION_GAP;
        }
    }

    private createSection(
        parent: Node,
        shape: SectionShape,
        level: LevelDef,
        router: ViewRouter,
    ): ShipSection {
        const width = sectionWidth(shape);
        const height = sectionHeight(shape);
        const node = createNode(`section_${shape.systemId}`, parent);
        setSize(node, width, height);

        const graphics = node.addComponent(Graphics);

        const bodyCenterY = -height / 2 + shape.height / 2;
        const bodyCenterWidth = shape.topHalf + shape.bottomHalf;

        // 呼吸描边：单独一个节点，改 active 即可开关
        const pulse = createNode('pulse', node);
        setSize(pulse, width, height);
        const pulseGraphics = pulse.addComponent(Graphics);
        const pulseOpacity = pulse.addComponent(UIOpacity);
        tween(pulseOpacity)
            .to(0.9, { opacity: 70 }, { easing: 'sineInOut' })
            .to(0.9, { opacity: 220 }, { easing: 'sineInOut' })
            .union()
            .repeatForever()
            .start();
        pulse.active = false;

        const emblemNode = createNode('emblem', node);
        setSize(emblemNode, EMBLEM_SIZE, EMBLEM_SIZE);
        const emblem = addSprite(emblemNode, services().assets.getSpriteFrame(systemEmblem(shape.systemId)));
        setPos(emblemNode, -bodyCenterWidth / 2 + EMBLEM_LEFT_PAD, bodyCenterY + NAME_OFFSET_Y);

        const nameNode = createNode('name', node);
        const name = addLabel(nameNode, systemName(shape.systemId), {
            fontSize: THEME.fontSize.caption,
            color: THEME.color.panelDeep,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: bodyCenterWidth - EMBLEM_LEFT_PAD * 2 - EMBLEM_SIZE,
            height: NAME_HEIGHT,
        });
        setPos(nameNode, EMBLEM_SIZE / 2 + 6, bodyCenterY + NAME_OFFSET_Y);

        const indexNode = createNode('index', node);
        const sectionIndex = level.index + 1;
        const indexLabel = addLabel(indexNode, `${sectionIndex < 10 ? '0' : ''}${sectionIndex}`, {
            fontSize: THEME.fontSize.micro,
            color: THEME.color.textDim,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: 24,
            height: 16,
        });
        setPos(indexNode, bodyCenterWidth / 2 - 20, bodyCenterY + NAME_OFFSET_Y + 2);

        const starsGroup = createNode('stars', node);
        const stars: Sprite[] = [];
        for (let i = 0; i < STAR_COUNT; i++) {
            const star = createNode(`star_${i}`, starsGroup);
            setSize(star, STAR_SIZE, STAR_SIZE);
            setPos(star, (i - (STAR_COUNT - 1) / 2) * STAR_STEP, 0);
            stars.push(addSprite(star, null));
        }
        setPos(starsGroup, 8, bodyCenterY + BADGE_OFFSET_Y);

        const lock = createNode('lock', node);
        setSize(lock, LOCK_SIZE, LOCK_SIZE);
        setPos(lock, 8, bodyCenterY + BADGE_OFFSET_Y);
        const lockSprite = addSprite(lock, null);

        const params: GameParams = { levelId: level.id };
        const button = addButton(node, () => {
            router.show('game', params);
        });

        return {
            shape,
            level,
            node,
            graphics,
            pulse,
            pulseGraphics,
            emblem,
            name,
            indexLabel,
            starsGroup,
            stars,
            lock,
            lockSprite,
            button,
        };
    }

    /** 按存档刷新解锁态与星级 */
    private refresh(): void {
        const assets = services().assets;
        const save = services().save.get();

        let cleared = 0;
        let starTotal = 0;
        for (const level of LEVELS) {
            const stars = save.stars[level.id] ?? 0;
            if (stars > 0) {
                cleared += 1;
                starTotal += stars;
            }
        }
        this.summaryLabel.string = `${STRINGS.level_progress} ${cleared} / ${LEVELS.length}    ${STRINGS.level_stars} ${starTotal} / ${LEVELS.length * 3}`;

        for (const section of this.sections) {
            const stars = save.stars[section.level.id] ?? 0;
            const unlocked = section.level.index <= save.unlockedIndex;
            const state: SectionState = stars > 0 ? 'cleared' : unlocked ? 'playable' : 'locked';

            this.drawSection(section, state);
            section.button.interactable = state !== 'locked';
            section.name.color = state === 'locked' ? THEME.color.textDim : THEME.color.panelDeep;
            section.indexLabel.color =
                state === 'locked' ? THEME.color.textDim : THEME.color.panelDeep;
            section.emblem.color = state === 'locked' ? THEME.color.textDim : new Color(255, 255, 255, 235);
            section.starsGroup.active = state !== 'locked';
            section.lock.active = state === 'locked';
            section.pulse.active = state === 'playable';

            for (let i = 0; i < section.stars.length; i++) {
                const path = i < stars ? UI_ASSET.iconStarOn : UI_ASSET.iconStarOff;
                section.stars[i].spriteFrame = assets.getSpriteFrame(path);
            }
            section.lockSprite.spriteFrame = assets.getSpriteFrame(UI_ASSET.iconLock);
        }
    }

    /** 分区金属板：阴影 → 主体 → 高光 → 内嵌线 → 铆钉 */
    private drawSection(section: ShipSection, state: SectionState): void {
        const graphics = section.graphics;
        const shape = section.shape;
        const total = shape.height + shape.tip;
        const bodyCenterY = -total / 2 + shape.height / 2;
        const bodyTop = -total / 2 + shape.height;
        const bodyBottom = -total / 2;

        graphics.clear();

        graphics.fillColor = new Color(3, 6, 14, 165);
        graphics.moveTo(-shape.topHalf, bodyTop - 6);
        graphics.lineTo(shape.topHalf, bodyTop - 6);
        graphics.lineTo(shape.bottomHalf, bodyBottom - 5);
        graphics.lineTo(-shape.bottomHalf, bodyBottom - 5);
        graphics.close();
        graphics.fill();

        graphics.fillColor = plateFill(state);
        graphics.strokeColor = plateEdge(state);
        graphics.lineWidth = UI_STROKE_WIDTH;
        traceBody(graphics, shape, 0);
        graphics.fill();
        graphics.stroke();

        // 顶部高光：沿上沿画一条 2px 亮线
        graphics.strokeColor = plateHighlight(state);
        graphics.lineWidth = 2;
        graphics.moveTo(-shape.topHalf + 6, bodyTop - 3);
        graphics.lineTo(shape.topHalf - 6, bodyTop - 3);
        graphics.stroke();

        // 内嵌线
        graphics.strokeColor = plateInner(state);
        graphics.lineWidth = 1;
        traceBody(graphics, shape, 7);
        graphics.stroke();

        // 铆钉
        const rivetY = bodyCenterY + shape.height / 2 - 16;
        const rivetX = Math.min(shape.topHalf * 0.6, 140);
        graphics.fillColor = new Color(4, 8, 16, 120);
        for (const x of [-rivetX, rivetX]) {
            graphics.circle(x, rivetY, 3);
            graphics.fill();
        }
        const bottomRivetY = bodyCenterY - shape.height / 2 + 14;
        const bottomRivetX = Math.min(shape.bottomHalf * 0.55, 150);
        for (const x of [-bottomRivetX, bottomRivetX]) {
            graphics.circle(x, bottomRivetY, 3);
            graphics.fill();
        }

        // 可玩分区的呼吸描边
        section.pulseGraphics.clear();
        if (state === 'playable') {
            section.pulseGraphics.strokeColor = THEME.color.accent;
            section.pulseGraphics.lineWidth = 3;
            traceBody(section.pulseGraphics, shape, -3);
            section.pulseGraphics.stroke();
        }

        section.emblem.spriteFrame = services().assets.getSpriteFrame(systemEmblem(shape.systemId));
    }
}

function plateFill(state: SectionState): Color {
    if (state === 'cleared') {
        return new Color(38, 138, 154, 245);
    }
    if (state === 'playable') {
        return new Color(216, 146, 48, 248);
    }
    return new Color(17, 26, 51, 240);
}

function plateEdge(state: SectionState): Color {
    if (state === 'cleared') {
        return new Color(122, 240, 250, 255);
    }
    if (state === 'playable') {
        return new Color(255, 225, 168, 255);
    }
    return new Color(42, 69, 112, 255);
}

function plateHighlight(state: SectionState): Color {
    if (state === 'cleared') {
        return new Color(175, 251, 255, 220);
    }
    if (state === 'playable') {
        return new Color(255, 246, 214, 230);
    }
    return new Color(58, 94, 140, 160);
}

function plateInner(state: SectionState): Color {
    if (state === 'cleared') {
        return new Color(10, 60, 72, 130);
    }
    if (state === 'playable') {
        return new Color(110, 60, 10, 120);
    }
    return new Color(30, 52, 86, 120);
}
