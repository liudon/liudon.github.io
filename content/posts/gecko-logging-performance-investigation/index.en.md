---
title: "Why One Diagnostic Log Stalled Recording for Fifteen Seconds"
date: 2026-11-16T13:20:00+08:00
draft: false
slug: "gecko-logging-performance-investigation"
images:
  - "thread-wait-chain.png"
description: "A diagnostic log call stalled macOS recording for 15 seconds via sync NotificationCenter delivery and CAMetalLayer.nextDrawable waits on main."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
keywords:
  - "NotificationCenter.post"
  - "CAMetalLayer.nextDrawable"
  - "Swift main thread block"
  - "async logging"
  - "cross-thread wait chain"
  - "ScreenCaptureKit recording stall"
  - "macOS offscreen recording"
---

While investigating [Safari's offscreen black-video issue]({{< relref path="/posts/safari-offscreen-video-black" lang="en" >}}) in Gecko, I added diagnostic logging along the capture pipeline to track what was happening.

During those runs, a new bug surfaced: **returning to the recorded window's Space left the video frozen on the previous frame for a surprisingly long time before recovering.**

{{< video src="recording-return-stall.mp4" >}}

*Returning to Safari's Space around `01:11` leaves the recorded picture stalled until roughly `01:37`.*

Since black-screen debugging had temporarily hit a wall, I shifted focus to tracking down this post-return stall first.

## Where Did Post-Capture Processing Stall?

Logs quickly showed `AVAssetWriter` temporarily refusing new inputs and dropping video frames. To see which stage after frame delivery was blocking, I instrumented each step:

| Operation | Max single-call duration |
|---|---:|
| Append video sample to writer | 3.55 ms |
| Copy pixel buffer | 11.97 ms |
| Log abnormal frame interval | **3,018 ms** |
| Log periodic video summary | **4,977 ms** |
| Log dropped video frame | **2,391 ms** |

Copying pixel buffers and appending samples took only milliseconds, while logging calls stalled for seconds. **Writing logs to disk was already async—so why was `log()` taking seconds?**

## Where Time Went Inside `DiagnosticsLogger.log`

The simplified logging entry point looked like this:

```swift
// DiagnosticsLogger.log: preserving critical execution order.
func log(_ event: Event) {
    let record = makeRecord(event)

    NotificationCenter.default.post(
        name: .captureEvent,
        object: self,
        userInfo: ["event": event]
    )

    logQueue.async {
        writeJSONLine(record)
    }
}
```

Instrumenting 202 log calls across a recording session pinpointed the exact bottleneck:

| Internal logging step | Max single call | Cumulative across 202 calls |
|---|---:|---:|
| Build record & notification payload | 7.485 ms | 0.157239 s |
| **Post diagnostic notification** | **5,338 ms** | **73.913 s** |
| Enqueue background write | 0.422 ms | 0.005128 s |
| Background queue wait | 24.698 ms | 0.091834 s |
| JSON serialization | 24.665 ms | 0.081707 s |
| Disk write & flush | 2.139 ms | 0.126847 s |

Disk writes peaked at `2.139 ms`, while posting the notification spiked to `5.338 s`. That notification fed controller components listening for first-frame arrival, Space changes, and errors. **Disk I/O was asynchronous—but notification delivery ahead of it was synchronous.**

## Why Didn't `NotificationCenter.post` Return?

Look at the observer side:

```swift
NotificationCenter.default.addObserver(
    forName: .captureEvent,
    object: logger,
    queue: .main
) { notification in
    guard let event = eventFrom(notification) else { return }
    switch event {
    case .captureStarted: startController()
    case .spaceChanged: checkVisibility()
    default: break
    }
}
```

Because the observer registered with `queue: .main`, `NotificationCenter.default.post` blocked the media queue until the main queue executed the block (`NSOperation.waitUntilFinished`).

Stack sampling caught the two threads locked in a chain:

```text
Media thread
appendVideo
  → DiagnosticsLogger.log
    → NSNotificationCenter
      → NSOperation.waitUntilFinished

Main thread
CADisplayLink callback
  → displayTick
    → submitTransparentFrame
      → CAMetalLayer.nextDrawable
        → semaphore wait
```

On the main thread, [Pulse]({{< relref path="/posts/gecko-adaptive-pulse-design" lang="en" >}}) was running its `CADisplayLink` loop, calling `CAMetalLayer.nextDrawable` to acquire a drawable before submitting a transparent frame—and waiting on a GPU semaphore.

![Media queue waiting on main-thread notification while main thread waits for Metal drawable](thread-wait-chain.png)

*Cross-thread wait chain (diagram labels in Chinese): the media thread never touched Metal, yet waiting for a main-thread observer tied real-time capture directly to Metal drawable contention.*

## Proving the Chain with Timeline Alignment

Reproducing with thread sampling captured a **~15-second** notification stall. Aligning that exact window against main-thread `nextDrawable` calls confirmed the mechanism:

**Throughout the stall, the main thread spent 96.57% of the time (15.325 s) repeatedly blocking inside `nextDrawable`—952 calls, median `16.114 ms`, max `23.541 ms`.**

![Timeline showing media thread blocked on post while main thread repeatedly runs nextDrawable](notification-wait-timeline.png)

*Timeline illustration (labels in Chinese): yellow bars represent `nextDrawable` calls; the blue block shows the brief observer execution once it finally gets scheduled.*

It wasn't one 15-second `nextDrawable` call—repeated `CADisplayLink` ticks kept starving the queued main-thread observer, and the observer ran fast once scheduled, just way too late.

Switching the notification dispatch to asynchronous while leaving disk logging and observers unchanged produced an immediate A/B contrast:

- **Max media-queue wait** (measured via lightweight probe tasks) dropped from **`15.487 s` to `6.537 ms`**;
- Video input gaps `> 150 ms` dropped from **`14` to `0`**;
- Audio timeline gaps `> 50 ms` dropped from **`6` to `0`**.

## Separating Logging from Control, and Moving Drawing Off Main

To eliminate the wait chain permanently, I restructured both sides:

![Isolated paths: async logging, decoupled control dispatch, and bounded background Metal drawing](isolated-paths.png)

*Refactored paths (diagram labels in Chinese): logging records facts, control events flow through explicit async interfaces, and Metal drawing moves to a bounded background task.*

1. **Decouple logging from control events:** Logging only records facts; first-frame readiness, stop triggers, and errors travel through dedicated control interfaces instead of piggybacking synchronously on `DiagnosticsLogger.log`.
2. **Move potentially blocking drawing off the main thread:** The main thread keeps window management and display scheduling, while `nextDrawable`, submission, and GPU waits run on a background queue.
3. **Prevent backlog and drain cleanly on stop:** Rather than queuing an unbounded pile of draw tasks on every display tick, at most one in-flight draw task is allowed (busy ticks skip cleanly). On stop, new submissions are disabled first, existing GPU work finishes, and resources release cleanly.

## Summary

A diagnostic log added to catch a different bug ended up stalling live capture for 15 seconds. Even when work runs across separate queues, **synchronous handoffs still couple unrelated delays onto critical real-time paths.** Profiling stalls means checking not only how long functions take once started, but *when* they can start and *who* they are waiting on.
