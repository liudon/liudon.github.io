---
title: "Designing Automated Audio-Video Sync Tests for Gecko"
date: 2026-11-20T14:50:08+08:00
draft: false
slug: "gecko-recording-av-sync"
images:
  - "av-sync-architecture.png"
description: "Adding automated audio-video sync measurement to Gecko's test suite: paired 1760 Hz / 80-bit markers, offset & drift baselines, and frozen gates."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Test Automation"
  - "Screen Recording"
keywords:
  - "audio video sync testing"
  - "automated AV sync test"
  - "screen recording AV offset"
  - "AV drift detection"
  - "AVAssetReader"
  - "video framecode detection"
---

In [The Recording Stopped, but Three Seconds of Audio Were Missing]({{< relref path="/posts/gecko-stop-audio-tail" lang="en" >}}), Gecko hit an audio-video mismatch where the audio track ended earlier than the video track—proving that verifying recording success requires inspecting audio alongside video.

Even when track durations match, audio and video can still drift or start out of sync. Catching that requires more than container metadata; you have to measure when the *exact same event* lands on the recorded audio track versus the recorded video track.

Building on the automation framework from [Designing Automated Screen-Recording Tests for Gecko]({{< relref path="/posts/gecko-recording-test-automation" lang="en" >}}), this article adds **paired audio-visual markers** and **offset measurement** across the asset-generation and post-recording analysis stages, calibrates quantization error and long-run drift baselines, and freezes pass/fail gates in the automated evaluator.

![Extending Gecko's three-stage automation pipeline with audio markers, marker manifests, and AV sync probing](av-sync-architecture.png)

*Extended three-stage pipeline (diagram labels in Chinese): the asset embeds paired A/V events, the Runner executes the same recording flow, and the finished MP4 passes through both video and A/V sync checks.*

## Reference Asset Generation: Pairing Audio Events with Frames

### Overlaying markers onto specific video frames

In everyday video, clapping hands give a viewer an instant visual-and-audio anchor. Programmatically, we already have 80-bit frame IDs baked into every video frame—so we can schedule crisp audio bursts on exact frame boundaries.

The reference asset runs at **30 FPS** video and **48 kHz** audio. A continuous, low-level **440 Hz** base tone runs throughout the track; starting at 5 seconds, a louder **1760 Hz, 80 ms** beep is layered on top every 5 seconds.

![Continuous 440 Hz base tone layered with periodic 1760 Hz beeps paired with frame IDs](reference-markers.png)

*Audio marker structure (labels in Chinese): the 440 Hz tone lets us verify audio continuity between markers, while the 80 ms 1760 Hz bursts create sharp energy jumps for onset detection.*

### Generating the video and marker manifest together

Alongside `reference.mp4`, the generator writes a paired manifest (`reference.markers.json`) listing each beep's asset timestamp and the exact source `frameID` that begins displaying at that moment:

```json
{
  "fps": 30,
  "markerIntervalSeconds": 5,
  "markerDurationSeconds": 0.08,
  "events": [
    {"seconds": 5, "frameID": 150},
    {"seconds": 10, "frameID": 300}
  ]
}
```

*At 30 FPS, `5.0` seconds corresponds to `frameID=150`.* Even if Gecko starts recording mid-playback, the frame IDs decoded from video still tell the analyzer exactly where inside the reference asset each moment originated.

## Post-Recording Analysis: How `GeckoAVSyncProbe` Measures Offset

Once recording finishes, the Runner hands the output MP4 and `reference.markers.json` to a companion Swift CLI, **`GeckoAVSyncProbe`**, saving its JSON output as `av-report.json`:

```bash
swift run GeckoAVSyncProbe \
  /path/to/recording.mp4 \
  /path/to/reference.markers.json \
  > av-report.json
```

The final evaluator then merges Gecko's JSONL log, `protocol.json`, `movie.json`, and `av-report.json` into `assessment.json`.

![Extended analysis sequence adding GeckoAVSyncProbe alongside GeckoMovieProbe](av-analysis-sequence.png)

*Post-recording analysis sequence (labels in Chinese): `GeckoMovieProbe` outputs `movie.json` and `GeckoAVSyncProbe` outputs `av-report.json`, which the evaluator combines into `assessment.json`.*

### 1. Keep video and audio on the same media timeline

`GeckoAVSyncProbe` reads the delivered MP4 via `AVAssetReader`:

- **Video track:** Decodes BGRA frames, extracts each frame's `frameID`, and records `CMSampleBufferGetPresentationTimeStamp`.
- **Audio track:** Decodes 48 kHz mono 32-bit float PCM and preserves each audio buffer's `pts`.

![Video frames and audio waveform aligned on the MP4's shared presentation timeline](media-time-recovery.png)

*Shared MP4 presentation timeline (diagram labels in Chinese; sample timing taken from a recorded run with synthetic waveform illustration).*

Both tracks stay on the MP4's own presentation timeline—**never zero-basing each track's first sample independently**, which would erase any initial A/V offset. For the `start`-th sample inside an audio buffer:

```swift
let sampleTime = pts + Double(start) / 48_000.0
```

This yields two aligned lookup structures: a `frameID → recorded presentation time` table, and a continuous timestamped PCM sample stream.

### 2. Detecting beep onsets from audio energy

To locate every 1760 Hz burst onset without hardcoding playback volume, the detector runs three steps: **windowed RMS → adaptive clustering → duration filtering**.

![Windowed RMS energy calculation, adaptive thresholding, and beep onset detection](audio-marker-detection.png)

*Audio onset detection along the recorded timeline (diagram labels in Chinese; synthetic waveform shown with detected marker onsets).*

1. **Windowed RMS:** At 48 kHz (48 samples/ms), the probe computes RMS energy in **256-sample (~5.33 ms)** buckets. An 80 ms beep spans roughly 15 consecutive buckets.
2. **Adaptive thresholding & merging:** Because capture volume varies across setups, the detector estimates base-tone level from the **50th percentile (P50)** and beep energy from the **99th percentile (P99)**:

```swift
let baseline = percentile(rmsValues, fraction: 0.50)
let high = percentile(rmsValues, fraction: 0.99)
let threshold = baseline + max((high - baseline) * 0.35, baseline * 2.0)
```

On genuine marker assets (`high / baseline` typically `> 7×`), `(high - baseline) * 0.35` adapts cleanly to volume. If a test accidentally plays a marker-free pure 440 Hz tone (`high / baseline ≈ 1.03`), the `baseline * 2.0` floor forces `0` detected markers rather than falsely triggering on background jitter. Merging tolerates dips of at most **2.5 windows (~13.3 ms)**.

3. **Duration gate:** Candidate clusters must fall within **28–200 ms** (for an 80 ms target), rejecting short clicks and sustained noise. The left edge of the first above-threshold bucket is recorded as the audio onset—for instance, **3.941333 s** in the sample run.

### 3. Identify the event first, then compare recorded timestamps

Because every beep sounds identical and recordings can start mid-asset, sequential 1-to-1 index matching fails the moment one beep is missed. Instead, matching runs in two explicit steps: **identify which manifest event occurred using nearby video frames, then look up that event's target frame time in the MP4.** (You cannot subtract the nearest frame's timestamp directly—if audio lags significantly, video may already have moved to a later frame, underestimating the real offset.)

![Two-step marker pairing: identify the manifest event via nearby frames, then read target frame PTS](marker-pairing.png)

*Two-step pairing workflow (labels in Chinese):*

1. **Read a nearby decoded frame:** Near audio onset `3.941333 s`, find `frameID=151` (recorded at `3.948333 s`).
2. **Map to source timeline:** At 30 FPS, frame 151 sits at `151 / 30 ≈ 5.033 s` in the source asset.
3. **Match manifest event:** The nearest manifest entry is Event 1 at **5.000 s** (`frameID=150`). Matches further than **0.45× the marker interval** (±2.25 s for 5 s spacing) are rejected.
4. **Look up target frame time:** Read recorded presentation time of `frameID=150` (`3.915000 s`). If screen capture happened to drop frame 150 itself, the probe searches within **±3 frames** for the nearest decoded frame, extrapolates at source FPS, and requires the estimate to fall within ±1.0 s of the audio onset.

Subtracting target video time from audio onset gives `+26.333 ms` (`3.941333 - 3.915000`). **Positive means audio lags behind video; negative means audio leads video.** Each matched event is written to `av-report.json` along with `nearestDecodedFrameID` and `frameDelta` so extrapolated entries remain auditable:

```json
{
  "referenceSeconds": 5.0,
  "frameID": 150,
  "nearestDecodedFrameID": 150,
  "frameDelta": 0,
  "videoMarkerSeconds": 3.915000,
  "audioMarkerSeconds": 3.941333,
  "offsetMilliseconds": 26.333333
}
```

## Calibrating Baselines Before Freezing Thresholds

Before picking arbitrary pass/fail cutoffs, I quantified both the probe's own measurement noise and real foreground recording baselines.

### 1. Self-checking the probe on the raw reference asset

Running `GeckoAVSyncProbe` directly on the generated 420-second `reference.mp4`—where true offset is zero—isolated the measurement system's error floor:

| Check | Result |
|---|---:|
| Decoded video frames | 12,600 / 12,600 |
| Matched audio markers | 83 / 83 |
| Measured offsets | Alternating `0` and `-2.667 ms` |
| Max absolute offset | **2.667 ms** |

![Window-boundary quantization causing alternating 0 and -2.667 ms offsets](reference-window-offset.png)

*Because 256 samples at 48 kHz span 5.333 ms, beeps starting mid-window snap to the left boundary ~2.667 ms early while window-aligned beeps measure 0 ms (labels in Chinese).*

All 83 markers matched with a maximum quantization error of **2.667 ms**.

### 2. Long baselines: Separating local jitter from true drift

Mean offset hides opposing signs, so `av-report.json` tracks four distribution metrics:

| Metric | Question answered |
|---|---|
| `medianOffsetMilliseconds` | Signed overall lead/lag tendency |
| `p95AbsoluteOffsetMilliseconds` | 95th-percentile absolute sync bound |
| `maximumAbsoluteOffsetMilliseconds` | Worst-case single-event offset |
| `markers` sequence | Whether offset fluctuates locally or accumulates over time |

Two foreground recordings under identical conditions gave:

| Duration | Detected / matched markers | Median offset | P95 abs offset | Max abs offset |
|---|---:|---:|---:|---:|
| 148.64 s | 29 / 29 | +22.333 ms | 36.067 ms | 39.000 ms |
| 399.54 s | 80 / 80 | +1.333 ms | 25.383 ms | 34.667 ms |

Plotting every event over time explains why short runs can mislead:

![Per-marker A/V offset over time across 148 s and 400 s recordings](offset-over-time.png)

*Per-marker signed offsets across two independent foreground runs (labels in Chinese).*

In the 148-second run, the first 10 markers averaged `+14.5 ms` and the last 10 averaged `+28.5 ms`—looking suspiciously like steady drift. Across the 400-second run, however, 20-marker quarter averages ran **+4.60, +7.25, +6.67, and −0.17 ms** with an overall linear slope of just `-0.0189 ms/s`. **Short-window slopes can just be local jitter; longer runs are essential to verify real drift.**

### 3. Freezing formal acceptance thresholds

Based on the self-check and baseline bounds, I froze the batch-testing thresholds before running suites:

- **P95 absolute offset `<= 50 ms`:** above the worst baseline P95 (`36.067 ms`) with room for capture and windowing jitter.
- **Max absolute offset `<= 75 ms`:** above the worst baseline max (`39.000 ms`) plus roughly one 30 FPS source frame period (`33.3 ms`).
- **Evidence sufficiency gates:** marker **match coverage `>= 80%`**, **matched markers `>= 8`**, and **`writerDroppedFrames = 0`** per steady-state analysis interval.

## Integrating into the Automated Verdict

The evaluator feeds runtime logs, `protocol.json`, `movie.json`, and `av-report.json` through three sequential gates to output `assessment.json`:

![Three-layer AV sync evaluation gates for assessment.json](av-decision-gates.png)

*Three decision gates (labels in Chinese): validate inputs and scenario, validate marker sufficiency and audio continuity, then check frozen offset bounds.*

1. **Valid input & scenario:** Completed recording, valid protocol, complete interval bounds.
2. **Sufficient measurement evidence:** Enough detected and matched markers plus continuous audio (catching silent gaps that would otherwise pass simply by producing zero markers).
3. **Offsets within frozen gates:** P95 `<= 50 ms`, max `<= 75 ms`, and zero writer drops.

Excerpt from an automated multi-phase run during a steady recovery window (`23.002–88.323 s`):

```json
{
  "assessment": "PASS",
  "recoveryAssessment": "PASS",
  "stableStartSeconds": 23.002111959,
  "stableEndSeconds": 88.323087375,
  "detectedMarkers": 13,
  "matchedMarkers": 13,
  "markerCoverage": 1.0,
  "medianOffsetMilliseconds": 0.3333333333337407,
  "p95AbsoluteOffsetMilliseconds": 2.999999999988745,
  "maximumAbsoluteOffsetMilliseconds": 2.9999999999930083,
  "failures": []
}
```

All **13 markers matched**, with P95 and max absolute offset around **3 ms**, cleanly passing the `50 ms` and `75 ms` gates. Any `FAIL` points directly to the failing gate in `failures`, with exact `frameID` and `audioMarkerSeconds` in `av-report.json` for frame-level inspection.

## Closing

Adding automated A/V sync checks boiled down to breaking subjective "looks/sounds right" inspection into three repeatable steps:

1. **Make events unmistakable:** Pair 80-bit visual framecodes with periodic 1760 Hz bursts so mid-stream offset stays measurable independently of track-tail duration.
2. **Make detection resilient:** Use adaptive percentile RMS thresholds and manifest-period/frame-neighborhood bounds on the finished MP4 without relying on live capture state.
3. **Calibrate before gating:** Measure tool quantization error on zero-offset media, separate jitter from drift over longer baselines, and freeze thresholds ahead of batch runs so every `PASS`/`FAIL` has auditable numbers behind it.

With both picture updates and A/V sync verified automatically, I can finally stop staring at progress bars and listening for beeps by hand. 😂
