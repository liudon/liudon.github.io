---
title: "From Experiment to Recording: Designing Gecko's Adaptive Pulse"
date: 2026-11-10T10:00:00+08:00
draft: false
slug: "gecko-adaptive-pulse-design"
images:
  - "gecko-pulse-architecture.png"
description: "Evolving a 64×64 test window into a 1×1 transparent Adaptive Pulse in Metal to keep ScreenCaptureKit frames flowing across macOS Spaces."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Metal"
  - "Screen Recording"
keywords:
  - "Gecko Pulse"
  - "ScreenCaptureKit cross Space"
  - "macOS offscreen recording"
  - "Adaptive Pulse"
  - "ScreenCaptureKit frame rate"
  - "transparent Metal window"
---

In the previous article, [Screen Recording Nearly Freezes After Switching Desktops]({{< relref path="/posts/screencapturekit-cross-space-freeze" lang="en" >}}), I documented Gecko's off-Space frame-delivery drop. A countdown overlay built purely for test timing revealed an unexpected clue, and toggle experiments soon confirmed that a small continuously redrawing window could restore capture cadence across Spaces in that scenario.

Those early experiments used a 64×64 window alternating between black and white at 30 Hz. It restored smooth capture of a 30 FPS reference video, yet leaving a flashing square on screen was obviously unshippable.

The next challenge was turning that experiment into something invisible, lightweight, and safe inside a real recorder.

## Shrinking a Flashing Square into a 1×1 Transparent Window

### Can the window be shrunk?

I progressively shrank the window from 64×64 down to 1×1 while Chrome played a 30 FPS video with encoded per-frame IDs, measuring how many **distinct source frames per second** arrived while offscreen:

| Pulse window size | Offscreen distinct source FPS |
| --- | ---: |
| 64×64 | ~30.0 fps |
| 16×16 | 29.998 fps |
| 8×8 | 29.876 fps |
| 4×4 | 29.770 fps |
| 1×1 | **29.895 fps** |

Even at 1×1, captured output stayed right near 30 FPS. **Window area was not what maintained the recovery effect.**

### Does the color have to change?

Even at 1×1, alternating between black and white flickers. Next, I kept the pixel color solid black while still submitting and presenting new Metal drawables at 30 Hz. Two independent runs measured **29.957 and 29.988 distinct source fps**.

Pulse cadence held steady at ~30 Hz and frame numbers advanced continuously. **Color changes were unnecessary; continuous draw submissions alone kept capture flowing.**

### Can it be fully transparent?

A constant black pixel eliminates flicker but still leaves a tiny dot. Setting the Metal layer's alpha to `0` keeps the window and drawable submissions active without drawing any visible pixels on screen.

Two 30 Hz runs yielded **29.682 and 29.755 distinct source fps**, compared with **~0.04 distinct source fps** in matching off-Pulse intervals. The difference remained stark even at zero alpha.

With three steps, the flashing 64×64 square became a **1×1, constant-color, completely transparent** Metal panel—proving that restoring off-Space frame cadence requires neither screen area nor visible pixel changes.

### Does it need a separate process?

In the early POCs, Pulse ran in its own helper process. Managing an external helper in production would add unnecessary complexity, so I moved the 1×1 transparent Pulse **into the same process** as the ScreenCaptureKit recorder under identical cross-Space test conditions. Two runs measured **29.996 and 29.993 distinct source fps**.

I then verified the same-process implementation inside the full A/V recording pipeline (writing MP4s) across two regular-desktop runs and two native-fullscreen runs. **All 4 runs passed**, delivering **27.396–29.116 distinct source fps** while Pulse was active, with `0` writer-dropped frames and passing A/V sync.

That established the POC mechanism, but a real recorder still needs Pulse wired cleanly into recording start, stop, failure cleanup, and GPU power budgets.

## Pulse Drawing Lifecycle

### V1: Continuous Drawing During Recording

To integrate cleanly into Gecko, I introduced `PulseManager`—a lifecycle controller solely responsible for **creating the transparent window, starting or stopping redraws, and releasing resources on completion**. V1 took the simplest rule: start 30 Hz Pulse when recording starts, stop when it ends.

Twenty start/stop cycles passed with zero leaked instances, along with failure-path checks (start failure, quitting mid-recording, stream errors). A formal 3,600-second recording measured an actual Pulse cadence of **30.00015 Hz**, decoded cleanly end-to-end, and recorded `0` writer drops.

However, even when completely transparent, submitting Metal frames at 30 Hz continuously wakes the GPU. Running a power comparison using `powermetrics` at the same `1/60` ScreenCaptureKit capture interval showed the cost clearly:

| State | Combined CPU/GPU power metric |
| --- | ---: |
| Pulse off | 738.352 mW |
| Continuous 30 Hz Pulse | 1069.321 mW |

That was a **~44.8%** jump in combined CPU/GPU power while on the active Space—clearly wasteful when the target window is visible anyway.

### Adaptive Pulse: Draw Only When Needed

If Pulse only exists to keep frames arriving off-Space, it should stay idle while the target window is visible and activate only when the window moves offscreen. That led to **Adaptive Pulse**.

`PulseManager` still owns the transparent panel and resources; Adaptive only governs *when* it draws, leaving Gecko's `SCStream` and `AVAssetWriter` pipeline untouched:

![Gecko recording pipeline alongside the Adaptive Pulse side-channel](gecko-pulse-architecture.png)

*Main capture/writer pipeline vs. the Adaptive Pulse side-channel (diagram labels in Chinese). Pulse never supplies recorded video frames; it only triggers transparent Metal draws based on window state.*

Under the updated lifecycle, Gecko prepares resources on recording start without drawing. When Space changes occur, it checks `SCWindow.isOnScreen` and enables Pulse once the target window enters a qualifying offscreen state (or enables it right away if recording starts with the window already offscreen). When the target window returns and stays visibly stable (using a ~**1.5-second** settle window), Pulse stops drawing. On stop or error, submissions halt first and resources release after pending GPU work completes.

![Adaptive Pulse state-confirmation and start/stop flow](gecko-pulse-state-flow.png)

*Adaptive Pulse state machine responding to Space-change events with settle windows, cooldowns, and failure backoff (labels in Chinese).*

Testing desktop and native-fullscreen switching with Adaptive 30 Hz confirmed reliable state tracking and recovery:

| Adaptive 30 Hz scenario | Visible baseline | Offscreen distinct source FPS | Recovery ratio |
| --- | ---: | ---: | ---: |
| Regular Spaces switch | 30.044 fps | **30.035 fps** | 99.97% |
| Native fullscreen switch | 30.020 fps | **29.993 fps** | 99.91% |

### From 30 Hz to 60 Hz: Stabilizing Capture Cadence

Further testing revealed occasional small dips in offscreen source frame rate at 30 Hz, so I bumped Pulse from 30 Hz to **60 Hz** to test whether faster draw ticks stabilized capture cadence.

#### Five consecutive switches each

Using automated Space switching, I ran five consecutive cycles at 30 Hz and then repeated the exact run at 60 Hz:

| Cycle | Pulse 30 Hz (fps) | Pulse 60 Hz (fps) |
| --- | ---: | ---: |
| 1 | 29.978 | 30.023 |
| 2 | 29.990 | 30.027 |
| 3 | 28.952 | 30.024 |
| 4 | 28.833 | 29.994 |
| 5 | 30.019 | 30.043 |

30 Hz ranged from **28.833 to 30.019 fps** (two cycles below 29 fps), whereas all five 60 Hz cycles hugged 30 fps. Both had `0` writer drops.

#### Twenty interleaved runs

To rule out ordering bias, I ran an interleaved `30 Hz → 60 Hz → 30 Hz → 60 Hz` sequence across four groups of five runs:

| Run | Group 1 (30 Hz) | Group 2 (60 Hz) | Group 3 (30 Hz) | Group 4 (60 Hz) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 28.331 | 30.018 | 29.982 | 30.048 |
| 2 | 29.990 | 30.040 | 28.186 | 30.004 |
| 3 | 29.990 | 29.969 | 30.037 | 29.999 |
| 4 | 28.521 | 30.013 | 29.977 | 30.016 |
| 5 | 30.038 | 30.043 | 29.996 | 30.000 |

Across all 15 cumulative runs per frequency, five 30 Hz runs dipped below 29 fps (down to `28.186 fps`), while all 15 runs at 60 Hz stayed tightly within **29.969–30.048 fps** with zero writer drops. **60 Hz Pulse locked captured source frame rate steadily around 30 FPS.**

### Power Footprint in Adaptive Mode

Next, I measured 10-minute power baselines at `1/60` capture interval comparing 60 Hz modes:

| Scenario | Mean CPU/GPU power metric |
| --- | ---: |
| Pulse disabled | 891.262 mW |
| Adaptive armed, visible (not drawing) | 880.135 mW |
| Adaptive 60 Hz, repeated Space switching | **945.215 mW** |
| Continuous 60 Hz drawing | **1420.058 mW** |

In the repeated-switching Adaptive run, Pulse was actively drawing **42.9%** of the time, cutting combined CPU/GPU power by **~33.4%** compared to continuous 60 Hz drawing. Crucially, the armed-but-idle Adaptive state showed virtually identical power draw to having Pulse completely off.

## Final Configuration in Gecko

Based on these tests, Gecko's default configuration for manual window A/V recording uses:

- A **1×1 transparent `NSPanel`** configured with `.canJoinAllSpaces`, `.stationary`, and `.fullScreenAuxiliary` (non-activating, ignoring mouse events), backed by a `CAMetalLayer`.
- ScreenCaptureKit `minimumFrameInterval` set to **`1/60`** and Pulse cadence set to **60 Hz** (independent settings; Pulse frequency does not force 60 unique video frames per second).
- **Adaptive on-demand drawing:** activates only when the target window enters a qualifying offscreen state and stops after returning and settling.
- Session-scoped lifecycle with automatic cleanup on stop/error, plus an internal disable switch for compatibility fallback.

## Closing

What began as an accidental clue from a test countdown overlay evolved—after testing size, constant color, zero alpha, single-process hosting, GPU power, and 30 Hz vs. 60 Hz stability—into an invisible, on-demand `1×1` helper that costs virtually zero power while visible.

Adaptive Pulse solved the sparse-frame-delivery stall across Spaces, though as the Safari and Chrome browser investigations soon showed, off-Space browser black screens were only just beginning.
