#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""程序化合成全部音效与 BGM（不读取任何外部音频素材，无版权风险）。

    python tools/synth_audio.py --out assets/game/res/audio

输出 16bit / 22050Hz / 单声道 WAV，文件名遵循 spec 接口契约 §11：
sfx_click / sfx_pick / sfx_drop / sfx_correct / sfx_wrong / sfx_step / sfx_tick /
sfx_threat / sfx_win / sfx_fail / sfx_takeoff / sfx_engine 与 bgm_space。

采样率取 22050：微信小游戏包体积敏感，UI 音效与低频环境音在这个采样率下听感无明显损失，
但体积减半（BGM 从 2.7MB 降到约 1MB）。

所有随机数使用固定种子，重复运行输出逐字节一致。
"""

from __future__ import annotations

import argparse
import sys
import wave
from pathlib import Path

import numpy as np

SR = 22050
CHANNELS = 1
SAMPLE_WIDTH = 2  # 16bit
PEAK_DBFS = -3.0
FADE_SECONDS = 0.005
DEFAULT_SEED = 12345
BGM_SECONDS = 24.0


# --------------------------------------------------------------------------
# 基础工具
# --------------------------------------------------------------------------
def n_samples(seconds: float) -> int:
    return int(round(seconds * SR))


def time_axis(seconds: float) -> np.ndarray:
    return np.arange(n_samples(seconds), dtype=np.float64) / SR


def phase_of(freq: np.ndarray) -> np.ndarray:
    """由逐样本频率积分出相位。"""
    return 2.0 * np.pi * np.cumsum(freq) / SR


def harmonics(phase: np.ndarray, count: int) -> np.ndarray:
    """1/k 加权谐波叠加，带一点锯齿感。"""
    out = np.zeros_like(phase)
    for k in range(1, count + 1):
        out += np.sin(k * phase) / k
    return out


def add(buf: np.ndarray, sig: np.ndarray, start_seconds: float = 0.0) -> None:
    start = n_samples(start_seconds)
    end = min(len(buf), start + len(sig))
    if end > start:
        buf[start:end] += sig[: end - start]


def lowpass(fc: float, order: int = 2):
    return lambda f: 1.0 / np.sqrt(1.0 + (f / fc) ** (2 * order))


def highpass(fc: float, order: int = 2):
    return lambda f: 1.0 / np.sqrt(1.0 + (fc / np.maximum(f, 1e-9)) ** (2 * order))


def bandpass(f_lo: float, f_hi: float, order: int = 2):
    return lambda f: lowpass(f_hi, order)(f) * highpass(f_lo, order)(f)


def shaped_noise(count: int, rng: np.random.Generator, shape) -> np.ndarray:
    """白噪声在频域按 shape(频率) 整形，返回峰值归一到 1 的序列。"""
    spec = np.fft.rfft(rng.standard_normal(count))
    freqs = np.fft.rfftfreq(count, 1.0 / SR)
    spec = spec * shape(freqs)
    spec[0] = 0.0  # 去直流
    out = np.fft.irfft(spec, count)
    peak = float(np.max(np.abs(out)))
    return out / peak if peak > 0 else out


def bell(freq: float, seconds: float, tau: float) -> np.ndarray:
    """钟琴感单音：快起音 + 指数衰减，带两三个泛音。"""
    t = time_axis(seconds)
    env = np.clip(t / 0.004, 0.0, 1.0) * np.exp(-np.maximum(t - 0.004, 0.0) / tau)
    tone = (
        np.sin(2.0 * np.pi * freq * t)
        + 0.40 * np.sin(2.0 * np.pi * 2.0 * freq * t)
        + 0.18 * np.sin(2.0 * np.pi * 3.0 * freq * t)
    )
    return tone * env


def apply_fade(x: np.ndarray) -> np.ndarray:
    k = n_samples(FADE_SECONDS)
    if len(x) < 2 * k:
        return x
    ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    y = x.copy()
    y[:k] *= ramp
    y[-k:] *= ramp[::-1]
    return y


def finalize(x: np.ndarray, fade: bool = True) -> np.ndarray:
    """5ms 淡入淡出（可选）+ 峰值归一化到 -3 dBFS。"""
    y = apply_fade(x) if fade else x
    peak = float(np.max(np.abs(y)))
    if peak > 0:
        y = y * (10.0 ** (PEAK_DBFS / 20.0) / peak)
    return y


# --------------------------------------------------------------------------
# 音效
# --------------------------------------------------------------------------
def sfx_click(rng: np.random.Generator) -> np.ndarray:
    """短促清脆的界面点击，约 60ms。"""
    dur = 0.060
    n = n_samples(dur)
    out = np.zeros(n)
    start = n_samples(FADE_SECONDS)  # 让瞬态落在淡入之后
    t = np.arange(n - start) / SR
    env = np.exp(-t / 0.006)
    tone = (
        np.sin(2.0 * np.pi * 1900.0 * t)
        + 0.45 * np.sin(2.0 * np.pi * 3800.0 * t + 0.6)
        + 0.25 * np.sin(2.0 * np.pi * 5700.0 * t)
    )
    transient = rng.standard_normal(len(t)) * np.exp(-t / 0.0015) * 0.5
    out[start:] = (tone + transient) * env
    return out


def sfx_pick(rng: np.random.Generator) -> np.ndarray:
    """拿起零件的轻上扬音，约 120ms。"""
    dur = 0.120
    t = time_axis(dur)
    u = t / dur
    phase = phase_of(520.0 * (980.0 / 520.0) ** u)
    tone = np.sin(phase) + 0.3 * np.sin(2.0 * phase)
    env = np.clip(t / 0.008, 0.0, 1.0) * (1.0 - 0.55 * u)
    return tone * env


def sfx_drop(rng: np.random.Generator) -> np.ndarray:
    """放下零件的低沉短音，约 120ms。"""
    dur = 0.120
    t = time_axis(dur)
    u = t / dur
    phase = phase_of(210.0 * (95.0 / 210.0) ** u)
    tone = np.sin(phase) + 0.35 * np.sin(2.0 * phase)
    thud = shaped_noise(len(t), rng, lowpass(420.0)) * 0.6
    env = np.clip(t / 0.004, 0.0, 1.0) * np.exp(-t / 0.045)
    return (tone + thud) * env


def sfx_correct(rng: np.random.Generator) -> np.ndarray:
    """放置正确的明亮双音上行，约 250ms。"""
    dur = 0.250
    out = np.zeros(n_samples(dur))
    add(out, bell(659.25, 0.130, 0.050), 0.0)  # E5
    add(out, bell(880.00, 0.145, 0.060), 0.105)  # A5
    return out


def sfx_wrong(rng: np.random.Generator) -> np.ndarray:
    """放置错误的低沉不和谐短音，约 250ms。"""
    dur = 0.250
    t = time_axis(dur)
    bend = 1.0 - 0.06 * (t / dur)
    low = harmonics(phase_of(155.56 * bend), 6)  # Eb3
    high = harmonics(phase_of(164.81 * bend), 6)  # E3，与上面差小二度
    env = np.clip(t / 0.006, 0.0, 1.0) * np.exp(-t / 0.090)
    return (low + 0.8 * high) * env


def sfx_step(rng: np.random.Generator) -> np.ndarray:
    """工序完成的短和弦，约 400ms。"""
    dur = 0.400
    out = np.zeros(n_samples(dur))
    for i, freq in enumerate((523.25, 659.25, 783.99)):  # C5 E5 G5
        add(out, bell(freq, 0.360, 0.110), 0.012 * i)
    return out


def sfx_tick(rng: np.random.Generator) -> np.ndarray:
    """倒计时紧迫时的滴答，约 80ms。"""
    dur = 0.080
    n = n_samples(dur)
    out = np.zeros(n)
    start = n_samples(FADE_SECONDS)
    t = np.arange(n - start) / SR
    env = np.exp(-t / 0.010)
    tone = (
        np.sin(2.0 * np.pi * 1250.0 * t)
        + 0.5 * np.sin(2.0 * np.pi * 2500.0 * t)
        + 0.2 * np.sin(2.0 * np.pi * 3750.0 * t)
    )
    transient = rng.standard_normal(len(t)) * np.exp(-t / 0.001) * 0.35
    out[start:] = (tone + transient) * env
    return out


def sfx_threat(rng: np.random.Generator) -> np.ndarray:
    """暗潮逼近的低频咆哮：两次下沉的呼吸，约 1.6s。"""
    dur = 1.6
    n = n_samples(dur)
    t = np.arange(n) / SR
    u = t / dur
    low = shaped_noise(n, rng, bandpass(42.0, 220.0))
    growl = (
        np.sin(2.0 * np.pi * 54.0 * t + 2.6 * np.sin(2.0 * np.pi * 6.5 * t))
        + 0.45 * np.sin(2.0 * np.pi * 81.0 * t)
        + 0.22 * np.sin(2.0 * np.pi * 108.0 * t)
    )
    pulse_a = np.exp(-((t - 0.42) / 0.22) ** 2)
    pulse_b = np.exp(-((t - 1.05) / 0.30) ** 2)
    env = (pulse_a + 0.85 * pulse_b) * (0.55 + 0.45 * u)
    return (growl * 0.65 + low * 0.55) * env


def sfx_win(rng: np.random.Generator) -> np.ndarray:
    """关卡胜利的上行琶音，约 1.2s。"""
    dur = 1.2
    out = np.zeros(n_samples(dur))
    notes = (523.25, 659.25, 783.99, 1046.50)  # C5 E5 G5 C6
    for i, freq in enumerate(notes):
        start = 0.10 * i
        if i < len(notes) - 1:
            add(out, bell(freq, 0.45, 0.13), start)
        else:
            add(out, bell(freq, dur - start, 0.30), start)  # 末音延续到结尾
    add(out, bell(2093.0, 0.50, 0.20) * 0.35, 0.30)  # 高八度微光
    return out


def sfx_fail(rng: np.random.Generator) -> np.ndarray:
    """失败的下滑音，约 0.9s。"""
    dur = 0.9
    t = time_axis(dur)
    u = t / dur
    freq = 392.0 * (110.0 / 392.0) ** u  # G4 滑到 A2
    vibrato = 1.0 + 0.012 * np.sin(2.0 * np.pi * 6.0 * t)
    tone = harmonics(phase_of(freq * vibrato), 4)
    env = np.clip(t / 0.010, 0.0, 1.0) * (1.0 - 0.75 * u ** 1.5)
    return tone * env


def sfx_takeoff(rng: np.random.Generator) -> np.ndarray:
    """起飞，约 3s：噪声 + 上升扫频 + 渐强。"""
    dur = 3.0
    n = n_samples(dur)
    t = np.arange(n) / SR
    u = t / dur
    crescendo = 0.06 + 0.94 * u ** 2.2

    low = shaped_noise(n, rng, lowpass(260.0))
    mid = shaped_noise(n, rng, bandpass(300.0, 1600.0))
    high = shaped_noise(n, rng, highpass(2200.0))
    noise = (
        low * (1.0 - 0.55 * u)
        + mid * (0.25 + 0.75 * u) * 0.7
        + high * (0.05 + 0.95 * u ** 3) * 0.45
    )

    phase = phase_of(70.0 * (620.0 / 70.0) ** u)
    sweep = (np.sin(phase) + 0.35 * np.sin(2.0 * phase)) * (0.25 + 0.75 * u)

    rumble = np.sin(2.0 * np.pi * 42.0 * t) * (0.6 + 0.4 * np.sin(2.0 * np.pi * 13.0 * t))
    return (noise * 0.8 + sweep * 0.55 + rumble * 0.35) * crescendo


def sfx_engine(rng: np.random.Generator) -> np.ndarray:
    """引擎点火，约 1.5s：低频噪声渐强。"""
    dur = 1.5
    n = n_samples(dur)
    t = np.arange(n) / SR
    u = t / dur
    crescendo = 0.08 + 0.92 * u ** 1.8

    low = shaped_noise(n, rng, lowpass(190.0))
    mid = shaped_noise(n, rng, bandpass(200.0, 900.0))
    noise = low + mid * 0.25 * u

    flutter = 0.75 + 0.25 * np.sin(2.0 * np.pi * 22.0 * t + 0.8 * np.sin(2.0 * np.pi * 3.0 * t))
    rumble = (np.sin(2.0 * np.pi * 55.0 * t) + 0.5 * np.sin(2.0 * np.pi * 82.5 * t)) * flutter
    return (noise * 0.85 + rumble * 0.5) * crescendo


def bgm_space(rng: np.random.Generator) -> np.ndarray:
    """可循环的深空环境音，BGM_SECONDS 秒，首尾无缝。

    所有成分在 BGM_SECONDS 上都严格周期：
    - 铺底正弦的频率与 LFO 频率都量化到 1/BGM_SECONDS Hz 的整数倍；
    - 低频噪声直接在频域构造（rfft 的每个频点本身就是 1/BGM_SECONDS Hz 的整数倍）；
    - 泛音用环形叠加，包络首尾为 0，允许跨越接缝。
    因此不需要交叉淡化，接缝处无爆音。
    """
    n = n_samples(BGM_SECONDS)
    t = np.arange(n) / SR
    loop_freq = 1.0 / BGM_SECONDS

    def quantize(freq: float) -> float:
        return round(freq / loop_freq) * loop_freq

    out = np.zeros(n)

    # 1) 低沉铺底：轻微失谐产生缓慢拍频
    pads = ((55.0, 0.50), (82.5, 0.30), (110.0, 0.28), (164.81, 0.16), (220.0, 0.08))
    for freq, amp in pads:
        base = quantize(freq)
        for k, (detune, weight) in enumerate(((0.0, 1.0), (2 * loop_freq, 0.7), (-3 * loop_freq, 0.5))):
            lfo = 0.72 + 0.28 * np.sin(2.0 * np.pi * (1 + k) * loop_freq * t + rng.uniform(0.0, 2.0 * np.pi))
            out += amp * weight * lfo * np.sin(2.0 * np.pi * (base + detune) * t + rng.uniform(0.0, 2.0 * np.pi))

    # 2) 周期性低频噪声
    spec = np.fft.rfft(rng.standard_normal(n))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    spec = spec / np.sqrt(1.0 + (freqs / 180.0) ** 4)
    spec[0] = 0.0
    rumble = np.fft.irfft(spec, n)
    rumble /= float(np.max(np.abs(rumble)))
    out += 0.35 * rumble

    # 3) 稀疏的缓慢正弦泛音（环形叠加）
    note_freqs = (220.0, 277.18, 329.63, 440.0, 554.37, 659.25)
    note_count = 6
    note_len = 10.0
    length = n_samples(note_len)
    tt = np.arange(length) / SR
    attack, tau, tail = 2.5, 2.5, 2.5
    env = (
        np.clip(tt / attack, 0.0, 1.0) ** 2
        * np.exp(-np.maximum(tt - attack, 0.0) / tau)
        * np.clip((note_len - tt) / tail, 0.0, 1.0)
    )
    for i in range(note_count):
        freq = float(note_freqs[int(rng.integers(len(note_freqs)))])
        amp = 0.28 + 0.12 * float(rng.random())
        tone = (
            np.sin(2.0 * np.pi * freq * tt)
            + 0.25 * np.sin(2.0 * np.pi * 2.0 * freq * tt)
            + 0.10 * np.sin(2.0 * np.pi * 3.0 * freq * tt)
        )
        start = int((i + float(rng.uniform(0.0, 0.6))) * n / note_count) % n
        out[(start + np.arange(length)) % n] += amp * env * tone

    return out


SOUNDS = (
    ("sfx_click.wav", sfx_click, 0.060, True),
    ("sfx_pick.wav", sfx_pick, 0.120, True),
    ("sfx_drop.wav", sfx_drop, 0.120, True),
    ("sfx_correct.wav", sfx_correct, 0.250, True),
    ("sfx_wrong.wav", sfx_wrong, 0.250, True),
    ("sfx_step.wav", sfx_step, 0.400, True),
    ("sfx_tick.wav", sfx_tick, 0.080, True),
    ("sfx_win.wav", sfx_win, 1.200, True),
    ("sfx_fail.wav", sfx_fail, 0.900, True),
    ("sfx_takeoff.wav", sfx_takeoff, 3.000, True),
    ("sfx_engine.wav", sfx_engine, 1.500, True),
    ("bgm_space.wav", bgm_space, BGM_SECONDS, False),  # 循环音频不加淡入淡出
    ("sfx_threat.wav", sfx_threat, 1.600, True),  # 放在末尾，避免改变既有音效的随机种子
)


# --------------------------------------------------------------------------
# 输出
# --------------------------------------------------------------------------
def write_wav(path: Path, samples: np.ndarray) -> None:
    pcm = np.clip(np.round(samples * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(CHANNELS)
        handle.setsampwidth(SAMPLE_WIDTH)
        handle.setframerate(SR)
        handle.writeframes(pcm.tobytes())


def inspect(path: Path):
    """读回文件，返回 (时长秒, 峰值 dBFS, 采样率, 位深, 声道数)。"""
    with wave.open(str(path), "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.getnframes()
        raw = handle.readframes(frames)
    pcm = np.frombuffer(raw, dtype="<i2")
    peak = int(np.max(np.abs(pcm))) if pcm.size else 0
    peak_dbfs = 20.0 * np.log10(peak / 32768.0) if peak > 0 else float("-inf")
    return frames / float(rate), peak_dbfs, rate, width * 8, channels


def parse_args(argv=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="程序化合成全部音效与 BGM（16bit/44.1kHz/单声道 WAV）。")
    parser.add_argument("--out", dest="dst", required=True, help="输出目录，例如 assets/game/res/audio")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help=f"随机种子，默认 {DEFAULT_SEED}")
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    dst = Path(args.dst)
    dst.mkdir(parents=True, exist_ok=True)

    for index, (name, builder, seconds, fade) in enumerate(SOUNDS):
        rng = np.random.default_rng([args.seed, index])
        samples = builder(rng)
        expected = n_samples(seconds)
        if len(samples) != expected:
            print(f"错误：{name} 采样数 {len(samples)} 与预期 {expected} 不符", file=sys.stderr)
            return 1
        write_wav(dst / name, finalize(samples, fade=fade))

    print(f"已生成 {len(SOUNDS)} 个文件到 {dst}")
    print(f"{'文件':<18}{'时长(s)':>9}{'峰值(dBFS)':>12}{'采样率':>9}{'位深':>6}{'声道':>6}")
    for name, _, _, _ in SOUNDS:
        duration, peak_dbfs, rate, bits, channels = inspect(dst / name)
        print(f"{name:<18}{duration:>9.3f}{peak_dbfs:>12.2f}{rate:>9}{bits:>6}{channels:>6}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
