---
title: "Screen Recording Nearly Freezes After Switching Desktops"
date: 2026-11-09T16:11:41+08:00
draft: false
slug: "screencapturekit-cross-space-freeze"
images:
  - "gecko-cross-space-countdown.png"
description: "Debugging severe ScreenCaptureKit frame drops across macOS Spaces: isolating capture vs. AVAssetWriter, testing OBS, and finding the Pulse clue."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Screen Recording"
keywords:
  - "ScreenCaptureKit cross-Space recording"
  - "ScreenCaptureKit window freeze"
  - "ScreenCaptureKit frame rate drop"
  - "macOS offscreen recording"
  - "ScreenCaptureKit Pulse"
  - "Gecko"
---

In the previous article, I introduced [Gecko, a Mac recording tool I built]({{< relref path="/posts/gecko-macos-app-recorder" lang="en" >}}). My goal was not just to record a window, but to keep recording it smoothly even after switching to another macOS Space to get other work done.

It sounded straightforward. In practice, that single requirement turned out to be the hardest part of the project.

## Frame Delivery Stalls After Switching Spaces

Gecko uses ScreenCaptureKit to capture a chosen window. Early tests looked normal while the target window stayed on the active Space—yet the moment I switched to another Space, picture updates slowed to a crawl, recovering only when I switched back.

Here is one of those early recordings:

{{< video src="cross-space-countdown-video.mp4" >}}

Between `00:08` and `00:32`, while on another Space, the picture visibly stutters and freezes before recovering upon return.

Measuring with Chrome playing a 30 FPS reference video with consecutive machine frame IDs produced:

| Phase | MP4 video samples | Mean sample rate | Max adjacent PTS gap |
| --- | ---: | ---: | ---: |
| Chrome on active Space (3–18 s) | 438 | 29.20 fps | 73 ms |
| Chrome on another Space (25–88 s) | 106 | **1.68 fps** | **610 ms** |
| Returned to Chrome (91–105 s) | 409 | 29.21 fps | 70 ms |

Inspecting the decoded frame numbers confirmed that adjacent captured samples skipped up to **18 source frames** offscreen while the source video kept advancing at 30 FPS. Chrome hadn't paused playback; capture was simply missing most frames in between. Meanwhile, the recording session remained active with no stream error reported.

## Where in the Pipeline Did Frames Disappear?

My first suspect was disk writing: could `AVAssetWriter` be falling behind on encoding, or could concurrent audio/video writing be blocking?

To isolate file writing, I built a minimal standalone capture harness using ScreenCaptureKit for video callbacks only—no audio stream and no MP4 writer.

Pointing that minimal harness at Chrome and switching Spaces still produced only **~3.47 `complete` callbacks per second**.

**The frame-rate drop was already happening inside capture itself**, before `AVAssetWriter` ever touched a buffer. Tweaking ScreenCaptureKit configuration flags, callback queues, and different video sources yielded no reliable improvement.

## Why Did OBS Look Normal at First?

When I initially recorded the same Chrome window using OBS 32.2.2's window capture, the output looked noticeably smoother than Gecko.

Over a ~110-second OBS recording of an ordinary video, frame-to-frame pixel diffs across the player region showed **29–31 visual changes per second** throughout most of the `20–100 s` interval, whereas Gecko's minimal harness got just `3.47` complete callbacks/s offscreen. I briefly assumed OBS had solved cross-Space capture and tried to figure out how.

However, human eyes judging an ordinary video cannot tell true frame cadence from interpolated or repeated outputs. Rerunning OBS against our 30 FPS framecoded reference video told a very different story:

| OBS window capture scenario | Nominal container FPS | Distinct source frames/s |
| --- | ---: | ---: |
| Chrome stays on original Space; switch to another app's native fullscreen | 60 FPS | **~1.95 fps** |
| Chrome assigned to All Desktops (still visible); OBS hidden | 60 FPS | **~29.9 fps** |

In the true cross-Space test, OBS emitted 1,200 video samples over 20 seconds, yet contained only **39 distinct source frames**—an actual picture update rate of **1.95 FPS**. **OBS was outputting a 60 FPS container made almost entirely of duplicate frames.**

So OBS hit the exact same cross-Space frame-delivery drop, ruling it out as a reference solution.

## A Countdown Overlay Built Strictly for Testing

Manually keeping phases aligned across repeated experiments—stay visible, switch away for 60 seconds, return—was tedious and error-prone.

So I added a small floating countdown overlay visible across all Spaces (`15 s` visible, `5 s` switch buffer, `60 s` offscreen, `5 s` return buffer, `15 s` recovery). **It existed purely as a test timer and had nothing to do with fixing the freeze.**

![Countdown overlay used for Gecko cross-Space testing](gecko-cross-space-countdown.png)

*Countdown test guide overlay displayed across Spaces (UI labels in Chinese).*

While reviewing earlier test logs together, Claude pointed out an unexpected correlation: **during certain phases when the cross-Space countdown overlay kept updating, capture frame rate appeared to jump.**

I had been staring exclusively at ScreenCaptureKit parameters and missed it completely. **Could a tiny window visible across Spaces and continuously redrawing restore Chrome's frame delivery from another Space?**

I put ScreenCaptureKit flags aside and set out to test that hypothesis.

## From Countdown Overlay to Pulse

Instead of text, I built a standalone **64×64 Pulse window** configured with `.canJoinAllSpaces` and `.stationary` so it appeared on every Space:

- On Space A, Chrome played a non-looping 30 FPS framecoded reference video.
- I switched to Space B while Pulse alternated black and white pixels (without displaying Chrome).
- Gecko's minimal capture harness captured Chrome directly—no audio, no MP4 writing, no OBS.
- Within each continuous capture run, Pulse toggled **`OFF → 30 Hz → OFF`**, judged by decoded source frame IDs.

Three consecutive A-B-A runs yielded:

| Run | Pulse OFF | Pulse 30 Hz | Pulse OFF again |
| --- | ---: | ---: | ---: |
| Run 1 | 1.756 fps | **30.001 fps** | 0.038 fps |
| Run 2 | 0.040 fps | **29.995 fps** | 0.038 fps |
| Run 3 | 0.040 fps | **29.976 fps** | 0.040 fps |

Every run showed the exact same pattern: sparse updates with Pulse off, recovering to **~30 distinct source frames/s** at 30 Hz, and dropping immediately back down once turned off.

## Closing

What started as a debug detour through `AVAssetWriter`, capture options, and OBS checks eventually cracked open because of a countdown timer built solely to keep manual tests consistent.

In these tests, Pulse reliably restored cross-Space frame cadence—even though it was still unclear *why* a tiny redrawing window changed capture behavior. Turning that raw 64×64 flashing square into an invisible, power-friendly feature is covered next in [From Experiment to Recording: Designing Gecko's Adaptive Pulse]({{< relref path="/posts/gecko-adaptive-pulse-design" lang="en" >}}).
