import { EventTarget } from 'cc';

export interface GameEvents {
    'app:view': { view: ViewId };
    'app:settings': { bgm: boolean; sfx: boolean; vibrate: boolean; volume: number };
    'app:save': {};
    'app:progress': {};
    'assets:progress': { progress: number };
    'assets:ready': {};
    'assets:error': { message: string };
    'codex:unlocked': { partId: string };
}

export type ViewId = 'loading' | 'home' | 'levelSelect' | 'game' | 'codex';

const emitter = new EventTarget();

export const bus: {
    on<K extends keyof GameEvents>(type: K, cb: (p: GameEvents[K]) => void, target?: unknown): void;
    off<K extends keyof GameEvents>(type: K, cb: (p: GameEvents[K]) => void, target?: unknown): void;
    emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
} = {
    // off 必须与 on 传同一事件名、同一回调引用与同一 target，否则解绑不掉
    on(type, cb, target) {
        emitter.on(type, cb, target);
    },
    off(type, cb, target) {
        emitter.off(type, cb, target);
    },
    emit(type, payload) {
        emitter.emit(type, payload);
    },
};
