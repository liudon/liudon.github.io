---
title: "When Start, Cancel, and Stop Collide: Managing Gecko's Recording Sessions"
date: 2026-11-27T08:38:00+08:00
draft: false
slug: "gecko-recording-session-management"
images:
  - "session-states.png"
description: "Managing macOS screen-recording lifecycles across uncancelable async setup, concurrent stop races, and real MP4 checks using Swift actors."
tags:
  - "Gecko"
  - "macOS"
  - "Swift"
  - "ScreenCaptureKit"
  - "Concurrency"
keywords:
  - "recording session management"
  - "state machine"
  - "async race condition"
  - "Swift actor"
  - "screen recording"
---

[Gecko]({{< relref path="/posts/gecko-macos-app-recorder" lang="en" >}}) exposes only a handful of actions in its menu-bar UI: start, cancel, and stop.

Behind those buttons, every session runs two capture streams, an `AVAssetWriter`, on-demand [Pulse]({{< relref path="/posts/gecko-adaptive-pulse-design" lang="en" >}}), and background monitors watching for target app termination, window closure, disk space, and system sleep.

In practice, the hardest engineering problem wasn't capturing pixels—it was lifecycle control across async boundaries: system setup calls cannot be rolled back mid-flight, user clicks collide with app quits or stream errors, and an `AVAssetWriter` finishing without errors doesn't even prove the resulting MP4 is playable.

**How do you keep a recording lifecycle deterministic when setup is uncancelable and stop events arrive concurrently out of order?** Here is how Gecko separates state arbitration, cancellation, concurrency races, and final file verification.

## Separating State Arbitration from Resources

Gecko splits each recording session across two Swift `actor`s: a **session manager** that owns state transitions, and a **resource executor** that owns capture/writer handles.

- **Session manager:** Assigns a unique ID per run, tracks the current phase, and arbitrates start, cancel, stop, and final outcomes—never touching ScreenCaptureKit or AVFoundation directly.
- **Resource executor:** Owns the streams, writer, Pulse, and monitors behind a small lifecycle protocol:

```swift
protocol RecordingResources {
    func begin() async throws
    func finish(cause: StopCause) async throws -> Recording?
    func tearDown() async
}
```

This protocol enforces three strict contracts:
1. `begin()` is called at most once; returning means the pipeline is live.
2. `finish(cause:)` is called at most once; it stops streams, finalizes media, and validates the output file (returning `nil` if unusable).
3. `tearDown()` is called exactly once and must await any in-flight `begin()` before cleaning up.

Decoupling state arbitration from hardware APIs also lets unit tests inject fake resources and deterministically exercise cancel, reentry, and stop-race edge cases without screen permissions.

![State transitions across UI phases and internal session states](session-states.png)

*UI stages on top vs. internal session states below (diagram labels in Chinese).*

From the user's perspective, a session flows through five steps: **Idle** → **Preparing / Cleaning** (if canceled mid-setup) → **Recording** → **Finishing** (disabled UI while finalizing) → one of three terminal states (**Saved**, **Interrupted & Saved Segment**, or **Failed**).

## State Transitions Anchored to Real Frames

### Why API success isn't "recording started"

On macOS, `SCStream.startCapture` can succeed even when the target window is minimized or hidden—returning success immediately while delivering zero frames. Switching the UI timer to "Recording" at that moment creates a silent empty-timer illusion.

Gecko enforces a stricter rule: **recording starts only after the first real video frame is written to disk.** If no first frame arrives within 5 seconds, preparation fails and tears down cleanly.

### Canceling mid-preparation and the "Cleaning" state

Setup spans multiple uncancelable system calls. If the user clicks Cancel while `begin()` is suspended awaiting system permission or the first frame, `begin()` may still finish normally moments later.

![Canceling during setup transitions to Cleaning while tearDown awaits begin](session-cancel.png)

*Setup-phase cancellation (diagram labels in Chinese): the session moves to Cleaning immediately while `tearDown()` waits for in-flight `begin()` to finish.*

Gecko closes this race window with two symmetric guards:

1. **Session layer sets a cancel flag and re-validates after `await`:**

```swift
try await resources.begin()

// The session may have been canceled while suspended; never enter .recording blindly.
guard id == currentID, phase == .preparing, !isCanceled(id) else {
    return await tearDownIfCanceled(id: id)
}
phase = .recording
```

2. **Resource layer holds `begin()` as a task handle:** `tearDown()` awaits any active `begin()` task before stopping newly created streams and cleaning temporary files—preventing leaked background streams after the UI returns to Idle.

If preparation breaks due to an error, 5-second timeout, or target app exit rather than user cancel, cleanup transitions directly to **Failed**.

## Concurrency Control: Filtering and Idempotent Shutdown

Once recording is live, shutdown triggers can arrive from five sources: user stop, target app termination, target window close, stream/writer runtime errors, and environment events (display sleep, system sleep, low disk space). All converge on a single `stop(id:cause:)` entry point guarded by three pre-filters and a reentry lock.

### Three pre-filters before entering the state machine

| Signal source | False-trigger risk | Rule |
| --- | --- | --- |
| Target app quit | Multiple app instances or helper processes | Require **both PID and Bundle ID** to match |
| Target window closed | Space switch, minimize, or hide removes window from screen list | Require repeated consecutive absences across full window enumeration; **ignore window-close in audio-only mode** |
| Stream source-lost error | `Cmd+Q` often fires stream callbacks ahead of app-termination notifications | Grace-delay source-lost errors briefly so verified app-termination wins |

### Finishing lock: claim the slot before the first `await`

Even inside a Swift `actor`, execution suspends across `await` boundaries—allowing a concurrent app-quit stop call to re-enter while a user stop is mid-teardown.

Gecko locks `.finishing` synchronously *before* the first `await`:

```swift
phase = .finishing               // Claim synchronously before suspending
let artifact = try await resources.finish(cause: cause)
await resources.tearDown()
```

![Stop-race arbitration between concurrent user stop and target app termination](session-stop-race.png)

*Concurrent user stop and app termination (diagram labels in Chinese): only the first arrival claims `.finishing` and drives teardown.*

Any later signal sees `phase == .finishing` and never invokes `finish()` or `tearDown()` twice:

| First claimer | Late arrival | Final recorded cause | Final outcome |
| --- | --- | --- | --- |
| User stop | None | User stop | Completed |
| User stop | Target app quit | User stop (annotated interrupted) | Interrupted, saved |
| Target app quit | User stop | Target app quit | Interrupted, saved |
| User stop | Late stream error from teardown | Stream error ignored | Completed |

### Cross-session isolation

Delayed probes and in-flight callbacks from a finished session can still fire after the user immediately starts a new recording. Every callback captures its originating `sessionID` and validates it at entry (`guard sessionID == currentID else { return snapshot }`), preventing stale teardowns from interfering with a fresh session.

## Finalization & Verdict: The Delivered File Is Truth

### Cause-aware finalization

Different stop causes dictate different finalization rules: user stops align audio/video cutoff cleanly; target app quits tolerate exact stream-stopped error codes to salvage written samples; window-close or display-sleep stops trim total duration to the last video frame. For source-disappeared cases, if total container duration exceeds the last video frame by more than **0.25 seconds**, Gecko rejects the file rather than delivering a frozen video tail with trailing audio.

### `AVAssetWriter` success doesn't guarantee a valid recording

`finishWriting` succeeding without throwing only means container finalization didn't crash—not that the file actually contains playable video and audio tracks.

![Four-cell decision matrix mapping file validation and interruption status to terminal outcomes](session-result.png)

*Four-cell verdict matrix (diagram labels in Chinese): files failing track/duration inspection never land in "Saved".*

Gecko inspects the written file on disk directly (checking positive duration, at least one video track, and valid audio track/samples when audio was enabled). Any file failing inspection is discarded and marked **Failed**, after which the outer layer unregisters monitors, stops disk polling, and releases sleep assertions (deferring app quit until cleanup finishes if the user quits mid-recording).

## Summary

Keeping multi-stream macOS recording reliable across uncancelable async APIs comes down to four rules:

1. **Decouple state from resources:** Isolate pure state arbitration inside a testable `actor` behind a minimal resource protocol.
2. **Make setup cancelable and cleanup await setup:** Re-verify `(id, phase)` across every `await` and let `tearDown()` wait for in-flight `begin()`.
3. **Claim finalization before suspending:** Lock `.finishing` synchronously before the first `await` and isolate late callbacks with `sessionID`.
4. **Trust only verified output files:** Let post-write container and track inspection decide whether a recording succeeded.

## Closing

That wraps up the [Gecko development series](/guides/gecko/) (in Chinese). Over more than a month of building it, I nearly shelved the project multiple times—and saw firsthand both the pitfalls of over-defensive AI suggestions and how sharp debugging prompts can open new directions. Even though browser off-Space black video kept Gecko from shipping publicly, getting to the bottom of every piece along the way made it time well spent. 😃
