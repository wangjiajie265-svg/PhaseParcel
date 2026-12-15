# PhaseParcel · 单声道补偿台

[下载单文件 HTML](https://github.com/wangjiajie265-svg/PhaseParcel/releases/download/v0.1.0/PhaseParcel.html) · [手机预览](docs/mobile.png)

视频在耳机里正常，播放成单声道却少了旋律？把双声道音频放到这里，定位相互抵消的时频区域，单听被补入的声音，按段决定是否加入单声道版本。每次更改都会重新合成并测量最终波形。

![橙色时频区域与五段合并前后的实测能量](docs/preview.png)

## 使用

1. 打开网页，播放内置的 12 秒小曲。切换「原立体声」「普通单声道」「补偿后」「单听补偿」。点击任一行可定位并循环试听，点击频谱可跳转到该时间。
2. 导入本机浏览器可解码的双声道片段，最长 60 秒，64 MiB 以内。检测阈值越高，只保留损失越明显的区域。底限用来过滤弱信号。更改检测设置会重新选中全部结果。
3. 按耳听保留需要的片段。混响、立体声扩展和有意的相位效果也可能被标记。如果不确定，可先下载补偿轨单独试听。
4. 下载 48 kHz、16 位单声道 WAV 或不含音频的 JSON 测量记录。普通轨与补偿轨从同一个零点叠加就得到补偿后版本，可能相差一个量化单位。三份文件共用导出增益。试听音量单独控制。
5. 音频只在当前浏览器处理。原文件保持原样。结果是一种可试听的混音选择，无法恢复录音工程的独立分轨。

## Signal path

Multiband correlation tools such as [Voxengo Correlometer](https://www.voxengo.com/product/correlometer/) help identify problems that a broadband reading can miss. PhaseParcel groups neighboring loss bins across both time and frequency, then creates an additive mono stem for the regions you choose. The post-render comparison includes changes outside those regions.

- Web Audio decodes at 48 kHz. A worker uses a 2,048-sample sine window, 512-sample hop and 46 frequency bands. A packed complex FFT analyzes M = (L + R) / 2 and S = (L − R) / 2 together. DC is excluded.
- In each band and frame, the comparison is the power of M divided by the sum of M and S powers. That denominator equals the mean channel power. The default threshold is a loss of at least 12 dB and band power of at least −56 dB relative to unit mean square.
- Eight-connected components must span at least five frame positions. Up to 64 components are retained by energy. The time and frequency limits in the table enclose each component. Only the actual component cells receive the correction.
- Within each enabled component, solve for a positive gain g making the summed energy of M + gS equal to half the original stereo mean energy. The positive root keeps a consistent difference-channel polarity. The target is approximately −3.01 dB. The actual value can differ after synthesis.
- Overlap-add the masked S spectrum using the synthesis window and a factor of one half. Analyze the resulting mono waveform and the patch again. The outside percentage is non-DC patch energy outside enabled cells in that second analysis. A common sample peak scale capped at 0.97 applies to the three WAVs. This is a sample peak guard, with no loudness normalization or true-peak measurement.

## Evidence and limitations

The original demo contains five intentionally cancelling notes. All five appeared at default settings. Before correction the detected regions measured −66.5 to −20.5 dB relative to input mean channel power. Reanalysis yielded approximately −3.01 dB per region. About 0.0071% of patch energy was outside the selected cells. Across 576,000 exported samples, summing the two separate tracks differed from the exported mix by at most one 16-bit unit.

A separate local check mixed opposite-polarity synthesized speech with 35% of the stereo demo, repeating the accompaniment as needed. The default loss setting with a −60 dB gate produced a patch-to-speech waveform correlation of 0.926 on that specific input. An early variant choosing the lower absolute gain separately for each region produced 0.273. The reference speech was deliberately present with positive polarity on the left. This is a synthetic diagnostic. It does not establish perceived quality, intelligibility or separation on field recordings. The optional speech fixture input is supplied by the person running the check.

## Build and check

```sh
python build.py
node --test tests/core.test.js
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
# Optional local mono signed 16-bit little-endian PCM input at 48 kHz
node tools/voice.js speech.pcm
```

Tests include FFT round trips, silence, hard pan, opposite polarity, synchronized file reconstruction, waveform reanalysis, browser playback, selection changes and resampling an uploaded 44.1 kHz fixture. Modern Chromium recommended. The app requires Web Audio and blob workers. No CDN or server required.

MIT
