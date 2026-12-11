/**
 * 音频服务（scripts/core/AudioService.ts）
 *
 * BGM 单通道 + 4 路 SFX 轮询池（同一音效连播不会互相打断）。
 * 资源从 AssetService 缓存同步取（启动时已预加载），取不到时静默跳过并只打一次 warn。
 *
 * 用法：init() 创建 AudioRoot 节点；applySettings() 应用开关与音量（BGM 打开即播放）；
 * playBgm() / playSfx() 随时可调，重复调用不会叠加。
 */

import { AudioSource, director, isValid, Node, warn } from 'cc';
import { services } from './Services';
import { SettingsData } from './SaveService';

export type SfxId =
    | 'click'
    | 'pick'
    | 'drop'
    | 'correct'
    | 'wrong'
    | 'step'
    | 'tick'
    | 'win'
    | 'fail'
    | 'takeoff'
    | 'engine'
    | 'threat';

const ROOT_NAME = 'AudioRoot';
const SFX_POOL_SIZE = 4;
const BGM_PATH = 'audio/bgm_space';
const SFX_PATH_PREFIX = 'audio/sfx_';
/** BGM 相对 SFX 的音量系数，避免背景音乐盖过音效 */
const BGM_GAIN = 0.6;

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

export class AudioService {
    private root: Node | null = null;
    private bgm: AudioSource | null = null;
    private readonly sfxPool: AudioSource[] = [];
    private sfxCursor = 0;
    private readonly warnedPaths = new Set<string>();
    private settings: SettingsData = { bgm: true, sfx: true, vibrate: true, volume: 1 };

    init(): void {
        if (this.root !== null && isValid(this.root)) {
            return;
        }

        const scene = director.getScene();
        if (scene === null) {
            warn('[AudioService] 当前没有场景，无法创建 AudioRoot');
            return;
        }

        const root = new Node(ROOT_NAME);
        scene.addChild(root);

        const bgm = root.addComponent(AudioSource);
        // 3.8 的 AudioSource 只有 playOnAwake，没有 playOnLoad
        bgm.playOnAwake = false;
        bgm.loop = true;

        this.sfxPool.length = 0;
        for (let i = 0; i < SFX_POOL_SIZE; i++) {
            const source = root.addComponent(AudioSource);
            source.playOnAwake = false;
            source.loop = false;
            this.sfxPool.push(source);
        }

        this.root = root;
        this.bgm = bgm;
        this.sfxCursor = 0;
        this.applyVolume();
    }

    playSfx(id: SfxId): void {
        if (!this.settings.sfx) {
            return;
        }
        if (!this.hasRoot()) {
            return;
        }

        const path = SFX_PATH_PREFIX + id;
        const clip = services().assets.getAudioClip(path);
        if (clip === null) {
            this.warnMissing(path);
            return;
        }

        const pool = this.sfxPool;
        const source = pool[this.sfxCursor];
        this.sfxCursor = (this.sfxCursor + 1) % pool.length;
        if (!isValid(source)) {
            return;
        }
        source.clip = clip;
        source.volume = this.settings.volume;
        source.play();
    }

    playBgm(): void {
        if (!this.settings.bgm) {
            return;
        }
        const bgm = this.bgm;
        if (bgm === null || !isValid(bgm)) {
            return;
        }

        const clip = services().assets.getAudioClip(BGM_PATH);
        if (clip === null) {
            this.warnMissing(BGM_PATH);
            return;
        }
        // 已在播放同一段 BGM 时直接返回，避免叠加
        if (bgm.playing && bgm.clip === clip) {
            return;
        }

        bgm.clip = clip;
        bgm.loop = true;
        bgm.volume = this.settings.volume * BGM_GAIN;
        bgm.play();
    }

    stopBgm(): void {
        const bgm = this.bgm;
        if (bgm === null || !isValid(bgm) || !bgm.playing) {
            return;
        }
        bgm.stop();
    }

    applySettings(s: SettingsData): void {
        this.settings = {
            bgm: s.bgm,
            sfx: s.sfx,
            vibrate: s.vibrate,
            volume: clamp01(s.volume),
        };
        this.applyVolume();

        if (this.settings.bgm) {
            this.playBgm();
        } else {
            this.stopBgm();
        }
    }

    private hasRoot(): boolean {
        return this.root !== null && isValid(this.root);
    }

    private applyVolume(): void {
        const volume = this.settings.volume;
        const bgm = this.bgm;
        if (bgm !== null && isValid(bgm)) {
            bgm.volume = volume * BGM_GAIN;
        }
        for (const source of this.sfxPool) {
            if (isValid(source)) {
                source.volume = volume;
            }
        }
    }

    private warnMissing(path: string): void {
        if (this.warnedPaths.has(path)) {
            return;
        }
        this.warnedPaths.add(path);
        warn(`[AudioService] 音频资源未缓存，已跳过：${path}`);
    }
}
