---
title: "The Recording Stopped, but Three Seconds of Audio Were Missing"
date: 2026-11-16T14:25:00+08:00
draft: false
slug: "gecko-stop-audio-tail"
images:
  - "dual-stream-architecture.png"
description: "Fixing a 2.94-second audio tail gap after stopping dual ScreenCaptureKit streams by cutting off sample admission on a shared serial queue."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "AVFoundation"
keywords:
  - "recording missing audio tail"
  - "audio video sync"
  - "AV tail mismatch"
  - "ScreenCaptureKit dual stream"
  - "SCStream stopCapture"
  - "AVAssetWriter finalization"
---

During regression testing for [Gecko]({{< relref path="/posts/gecko-macos-app-recorder" lang="en" >}}), an audio bug surfaced: clicking Stop saved a valid, playable MP4 with zero writer errors in the logs, yet the sound cut off nearly three seconds before the video ended.

## Measuring the Gap

Inspecting both tracks with `ffprobe` showed the exact offset:

| Metric | End timestamp |
|---|---:|
| Video track end | 41.658333 s |
| Audio track end | 38.718583 s |
| Track tail difference | **2.939750 s** |

Audio stopped while video kept recording for another **~2.94 seconds**.

## One MP4, Two Independent Capture Streams

To understand why, look at how Gecko captured video and audio at the time. It ran two separate `SCStream` instances:

- **Video stream:** filtered to the selected window, receiving `.screen` buffers.
- **Audio stream:** filtered to the owning application, receiving `.audio` buffers.

Both streams pushed samples through a shared serial `handlerQueue` into a single `AVAssetWriter` containing one video input and one audio input.

![Dual SCStream video and audio pipelines feeding one AVAssetWriter via a shared serial queue](dual-stream-architecture.png)

*Dual capture streams sharing one serial `handlerQueue` and `AVAssetWriter` (diagram labels in Chinese).*

One Stop button in the UI therefore had to shut down two independent streams. **Did they actually stop together?**

## How the Two Streams Used to Stop

The original teardown sequence looked roughly like this:

```swift
// Simplified order of operations; optional handling and error checks omitted.
try await attachment.stop()          // Adaptive / Pulse
try await audioStream.stopCapture()  // App audio stream
try await stream.stopCapture()       // Window video stream
try await writer.finish(stopCause: .user)
```

It awaited `audioStream.stopCapture()` first, and only afterward called `stream.stopCapture()`. While waiting for audio to stop—and while video itself took time to unwind—**the writer stayed open and kept accepting incoming video samples**, extending the video track past where audio ended.

![Timeline showing video samples still accepted by AVAssetWriter while stopping streams sequentially](dual-stream-stop.png)

*Sequential stream shutdown left `AVAssetWriter` admitting video samples after audio capture had already stopped (labels in Chinese).*

## Close Sample Admission First, Then Tear Down Streams

Because both audio and video callbacks already serialized through `handlerQueue`, the cleanest fix was placing a shared admission gate right inside that queue—cutting off both tracks at the exact same point before stopping the streams:

```swift
// Admission cutoff inside GeckoDiagnosticVideoWriter.
// Called from outside handlerQueue.
public func registerStopRequest(cause: GeckoStopCause) {
    handlerQueue.sync {
        stopAdmission.registerStop(cause: cause)
    }
}

public func stream(
    _ stream: SCStream,
    didOutputSampleBuffer sample: CMSampleBuffer,
    of type: SCStreamOutputType
) {
    guard stopAdmission.acceptsSamples else { return }

    // Continue normal audio or video sample handling.
}
```

On stop, the caller runs `registerStopRequest` synchronously against `handlerQueue`. Any audio or video buffers already queued ahead of it finish normally; once `acceptsSamples` flips to `false`, every subsequent callback from either stream returns immediately—*before* Gecko tears down Pulse, stops `audioStream` and `stream`, marks inputs finished, and awaits `finishWriting`.

![Shared serial queue drains queued callbacks, flips admission off, and ignores subsequent samples](shared-queue-cutoff.png)

*Closing admission on the shared serial queue freezes accepted data independently of how long each `SCStream` takes to stop (labels in Chinese).*

**When the writer stops accepting new samples no longer depends on how fast underlying capture streams shut down.**

## Result After the Fix

Re-running the same Chrome recording test and checking the output MP4 gave:

| Metric | Before fix | After fix |
|---|---:|---:|
| Video track end | 41.658333 s | 41.171667 s |
| Audio track end | 38.718583 s | 41.169979 s |
| Tail difference | **2.939750 s** | **0.001688 s** |

The three-second gap dropped to **1.688 milliseconds**, and playback ended cleanly in sync.

## Summary

Behind a single Stop button sit separate audio, video, and writer teardowns. Separating **when sample admission closes** from **when underlying streams finish shutting down** keeps multi-stream recordings cleanly aligned at the tail.
