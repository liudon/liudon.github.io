---
title: "Designing Automated Screen-Recording Tests for Gecko"
date: 2026-11-11T11:48:56+08:00
draft: false
slug: "gecko-recording-test-automation"
images:
  - "gecko-test-architecture.png"
description: "End-to-end automated verification for macOS ScreenCaptureKit recording: 80-bit framecode reference video, Space-switching runner, and MP4 probing."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Test Automation"
  - "Screen Recording"
keywords:
  - "ScreenCaptureKit automated testing"
  - "macOS screen recording automation"
  - "cross-Space recording test"
  - "ScreenCaptureKit freeze detection"
  - "video framecode detection"
  - "video stall detection"
---

In [Screen Recording Nearly Freezes After Switching Desktops]({{< relref path="/posts/screencapturekit-cross-space-freeze" lang="en" >}}), testing OBS revealed a subtle trap: a 20-second recording produced 1,200 video samples, yet contained only 39 distinct source images. Nominal container frame rate was 60 FPS, while actual picture update rate was **1.95 FPS**.

That meant **judging whether a screen recorder actually captured fresh frames requires inspecting the recorded video content itself—never just callback counts or MP4 container frame rate.**

Manual testing is equally unreliable: slight timing shifts when switching macOS Spaces, lingering animations, or window states easily skew results.

To solve both problems, I built an automated end-to-end pipeline spanning controlled input, automated execution, and automated verification:

![Three-stage architecture of Gecko's automated screen-recording tests](gecko-test-architecture.png)

*Three-stage pipeline (diagram labels in Chinese). A framecoded reference video provides verifiable input, the Runner drives Gecko and Space switches, and probes combine the final MP4 with runtime logs to output a reproducible pass/fail verdict.*

## Controlled Input: Generating Frame-Identifiable Reference Video

### What the reference video looks like

Suppose a recording contains five consecutive output samples whose underlying frames are:

| Output sample | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Expected source frame ID | 100 | 101 | 102 | 103 | 104 |
| Actual captured source frame ID | 100 | 100 | 103 | 103 | 104 |

Five samples were written, yet only three distinct source frames were captured. Counting MP4 frames misses the stall completely, and naive pixel diffs fail on real footage that naturally contains static shots.

Instead, every frame of the test video encodes its own unique identifier across three visual elements:

![Layout of Gecko's framecoded reference video](gecko-framecode-layout.png)

*Reference video layout (labels in Chinese): an orange progress bar at the top and a green moving block at the bottom for quick visual inspection, plus an 80-cell black-and-white barcode strip across the middle for programmatic decoding.*

| Visual element | Implementation | Purpose |
|---|---|---|
| Top orange progress bar | Width cycles periodically with `frameID` | Quick visual check that playback is advancing |
| Center black-and-white strip | 80 binary cells per frame | Machine-readable source `frameID` recovery |
| Bottom green moving block | Horizontal offset advances with `frameID` | Spot duplicates and frame skips by eye |

The reference video runs at a fixed **30 FPS**: frame 0 encodes `frameID=0`, frame 1 encodes `frameID=1`, and so on monotonically—even after the progress bar or moving block wraps around.

A companion audio track layers a continuous low-level **440 Hz** base tone with **1760 Hz, 80 ms** beeps at fixed intervals to anchor audio-video timing.

### How 80 black-and-white cells encode a frame ID

The 80 cells encode a fixed **10-byte (80-bit)** packet:

| Bytes | Length | Content | Purpose |
|---|---:|---|---|
| 0–1 | 16 bits | Magic: `D3 9A` | Confirms a valid reference barcode |
| 2–3 | 16 bits | Session Tag: `18251` | Distinguishes this test source from other content |
| 4–7 | 32 bits | `frameID` (big-endian) | Unique source frame number |
| 8–9 | 16 bits | CRC-16 | Integrity check over the preceding 8 bytes |

The generator packs Magic, Tag, and `frameID` into 8 bytes, computes CRC-16 (init `0xFFFF`, polynomial `0x1021`), appends the 2-byte checksum, and draws the 80 bits MSB-first (`1` = white, `0` = black).

During analysis, the probe accepts a decoded `frameID` **only if Magic, Tag, and CRC all pass**; any failure is recorded as undecodable rather than interpolated from neighbors. Pure black-and-white binary cells survive browser scaling, ScreenCaptureKit capture, and H.264 re-encoding far more reliably than grayscale digits.

### Generation pipeline: raw frames to MP4

```text
framecode-reference-frames.mjs
   │ Generates 30 frames/s at 320×180 RGB24
   │ Updates frameID, progress bar, moving block, 80-bit strip
   ▼
stdout: rawvideo byte stream
   │
   ▼
FFmpeg
   ├─ Nearest-neighbor scale to 1280×720 (preserves crisp cell edges)
   ├─ Encode H.264 / yuv420p
   ├─ Mux 48 kHz AAC reference audio
   └─ Output MP4
```

**Step 1: Generate unique frames directly to stdout.** A Node.js script allocates a `320×180` RGB24 buffer per frame at 30 FPS (`sessionTag=18251`), recomputes CRC and renders all elements, and pipes raw bytes straight into FFmpeg (waiting on `drain` under backpressure, avoiding thousands of intermediate PNGs):

```js
const width = 320, height = 180, fps = 30;

for (let frame = 0; frame < durationSeconds * fps; frame++) {
  const pixels = Buffer.alloc(width * height * 3, 18);
  const code = bits(frame); // 80-bit: Magic + Tag + frameID + CRC

  for (let i = 0; i < 80; i++) {
    const left = Math.floor(width / 12 + width * 5 / 6 * i / 80);
    const right = Math.ceil(width / 12 + width * 5 / 6 * (i + 1) / 80);
    const value = code[i] ? 255 : 0;
    box(left, 70, right - left, 40, value, value, value);
  }

  box(30 + frame % 220, 125, 24, 24, 30, 230, 170);
  box(0, 0, Math.floor(width * (frame % 300) / 300), 8, 250, 170, 30);
  if (!process.stdout.write(pixels)) await once(process.stdout, 'drain');
}
```

**Step 2: Nearest-neighbor scaling and muxing.** FFmpeg reads `rgb24` from `pipe:0`, scales with `flags=neighbor` to `1280×720` so barcode edges stay razor-sharp, encodes H.264 (`yuv420p`), and muxes the generated **48 kHz AAC** audio track (see [Designing Automated Audio-Video Sync Tests for Gecko]({{< relref path="/posts/gecko-recording-av-sync" lang="en" >}}) for the audio-marker design):

```bash
node Scripts/framecode-reference-frames.mjs 420 | \
ffmpeg -f rawvideo -pixel_format rgb24 \
  -video_size 320x180 -framerate 30 -i pipe:0 \
  -f lavfi -i "aevalsrc=exprs='${audio_expr}':s=48000:d=420" \
  -vf 'scale=1280:720:flags=neighbor' -shortest \
  -c:v libx264 -preset veryfast -crf 16 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart \
  Artifacts/capture-framecode-av-tag18251-420s.mp4
```

**Step 3: Manifest and SHA-256 verification.** Alongside the MP4, the script outputs a marker manifest listing expected audio marker timestamps and frame IDs, plus a SHA-256 digest checked by the Runner before every run.

## Automated Execution: Runner-Driven Capture and Space Switching

Once the asset is ready, the Runner launches Chrome with the test page, starts Gecko, triggers Space switches, returns, and stops—waiting for Gecko's runtime events rather than relying on blind `sleep` timers.

![State and execution flow of Gecko's automated test Runner](gecko-runner-state.png)

*Runner phase progression (labels in Chinese): keyboard shortcuts are treated only as switch requests; the Runner advances state only after observing `active_space_changed` in Gecko's logs.*

### Automated control entry points and runtime logs

To support headless test runs without manual UI clicks, Gecko accepts test-only environment flags that lock onto the Runner's Chrome window and exit cleanly after saving:

```text
Runner launches Chrome window with a unique title
    ↓
Launches Gecko with expected title & test flags
    ↓
Gecko locates and verifies target window
    ├─ Not found / title mismatch → log failure & abort
    └─ Found → start ScreenCaptureKit
                    ↓
               first_video_sample arrives
                    ↓
               emit ready event
                    ↓
         stop condition met → save MP4 & quit
```

| Test control flag | Purpose |
|---|---|
| `GECKO_EXPECTED_WINDOW_TITLE`, `GECKO_TEST_AUTOSTART_WINDOW_TITLE` | Locks exclusively onto the Runner's Chrome window |
| `GECKO_RUNNER_TOKEN` | Identifies this run's `run-*.jsonl` log file |
| `GECKO_TEST_AUTO_STOP_READY_MODE=video` | Starts the auto-stop countdown only after video is ready |
| `GECKO_TEST_AUTO_STOP_SECONDS` | Bounds recording length automatically |
| `GECKO_TEST_AUTO_QUIT_AFTER_STOP=1` | Quits after finalizing the MP4, returning control |

During execution, Gecko streams structured events line-by-line to `run-<runID>.jsonl`:

```jsonl
{"event":"run_started","runID":"RUN-X","timestamp":"2026-11-11T10:00:00Z","monotonicSeconds":0.001,"runnerToken":"TOKEN-X","osBuild":"example"}
{"event":"video_recording_start_requested","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:00:05Z","monotonicSeconds":5.0,"windowTitle":"Gecko Reference","windowID":123}
{"event":"first_video_sample","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:00:12Z","monotonicSeconds":12.4,"ptsSeconds":1052.7}
{"event":"active_space_changed","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:00:24Z","monotonicSeconds":24.6}
{"event":"active_space_changed","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:00:54Z","monotonicSeconds":54.7}
{"event":"video_capture_diagnostics","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:01:06Z","monotonicSeconds":66.9,"screenCallbacks":1600,"completeScreenCallbacks":1500,"writtenFrames":1490,"droppedVideoFrames":0}
{"event":"video_recording_completed","runID":"RUN-X","sessionID":"SESSION-X","timestamp":"2026-11-11T10:01:07Z","monotonicSeconds":67.1,"outputPath":"/path/to/recording.mp4","videoFrames":1490,"droppedVideoFrames":0}
```

| Event / Group | Key fields | Role in test automation |
|---|---|---|
| **Common fields** | `event`, `runID`, `timestamp`, `monotonicSeconds`, `sessionID` (recording-scoped) | Correlates events within the exact run and session along monotonic time |
| `run_started` | `runnerToken`, `osVersion`, `osBuild`, `lowPowerModeEnabled`, `thermalState` | Matches process log and records machine environment |
| `video_recording_start_requested` | `windowTitle`, `windowID`, `processID`, `minimumFrameIntervalSeconds` | Confirms target and cadence (does not mean frames have arrived yet) |
| `video_capture_started` / `first_video_sample` | `ptsSeconds` and `monotonicSeconds` | Distinguishes capture start from first actual frame arrival; anchors phase timers |
| `active_space_changed` | `monotonicSeconds` | Confirms Space transitions and marks exact offscreen/return boundaries |
| `video_capture_diagnostics` | `screenCallbacks`, `completeScreenCallbacks`, `writtenFrames`, `droppedVideoFrames` | Separates callbacks from writable samples and written frames |
| `video_recording_completed` | `outputPath`, `videoFrames`, `droppedVideoFrames`, PTS bounds | Confirms completion and supplies the MP4 path |
| Failure events | `test_autostart_failed.reason`, `video_capture_start_failed.error`, `video_stream_stopped_with_error.error` | Flags aborted runs so they are never misclassified as recording-quality failures |
| Pulse events (optional) | `adaptive_pulse_state_changed`, `pulse_manager_emission_changed`, `pulse_manager_stopped` | Correlated when inspecting Pulse behavior; not required to verify Space changes |

Crucially, rising `screenCallbacks`, `completeScreenCallbacks`, and `writtenFrames` **never prove on their own that new video pictures are updating**—that must be proven by decoding the MP4.

### Confirming Space switches and generating `protocol.json`

Once `first_video_sample` arrives, the Runner starts timing the `front` baseline and uses AppleScript shortcuts to switch Spaces (`key code 124` for `Control + Right`, `123` for `Control + Left`).

**Sending a keystroke is not proof of a switch.** The Runner waits for `active_space_changed` in the JSONL stream; failing to observe it within **45 seconds**, unexpected extra switches during steady phases, or premature exit marks `protocolValid: false`.

Confirmed intervals are saved into `protocol.json`, slicing each `front`, `away_N`, and `return_N` phase into outer bounds (`phaseStart` / `phaseEnd`) and trimmed steady-state windows (`analysisStart` / `analysisEnd`) that exclude transition animations:

```json
{
  "protocolValid": true,
  "sessionID": "SESSION-X",
  "firstVideoMonotonicSeconds": 12.4,
  "cycles": [{
    "cycle": 1,
    "awayStartMonotonicSeconds": 24.6,
    "returnStartMonotonicSeconds": 54.7
  }],
  "ranges": {
    "front": {
      "phaseStart": 0.0, "phaseEnd": 12.2,
      "analysisStart": 3.0, "analysisEnd": 9.2
    },
    "away_1": {
      "phaseStart": 12.2, "phaseEnd": 42.3,
      "analysisStart": 17.2, "analysisEnd": 39.3
    },
    "return_1": {
      "phaseStart": 42.3, "phaseEnd": 54.3,
      "analysisStart": 47.3, "analysisEnd": 52.3
    }
  }
}
```

## Automated Verdict: From Runtime Evidence to `assessment.json`

The same Runner orchestrates post-recording analysis right after Gecko exits:

![Analysis sequence of Gecko's automated recording tests](gecko-analysis-sequence.png)

*Sequence (labels in Chinese): the Runner produces `protocol.json` from live events, invokes `GeckoMovieProbe` on the saved MP4 to produce `movie.json`, and runs the final evaluator to generate `assessment.json`.*

### Aligning log events to MP4 timestamps

The Runner translates log timestamps relative to the first-frame anchor (`24.6 − 12.4 = 12.2` s). Inside `GeckoMovieProbe`, samples are filtered using relative media PTS (`seconds = samplePTS − firstSamplePTS`), providing a stable phase alignment without directly subtracting media PTS from wall/monotonic clocks:

![Aligning runtime events to trimmed MP4 analysis windows](gecko-time-axis.png)

*Full phases (`phaseStart`–`phaseEnd`) vs. trimmed green steady-state windows (`analysisStart`–`analysisEnd`) after removing Space-switch transitions (labels in Chinese).*

### `GeckoMovieProbe`: Decoding source frame IDs from the MP4

`GeckoMovieProbe` is a standalone Swift CLI built on `AVAssetReader` that inspects every BGRA video frame in the delivered MP4:

```text
Finished MP4
   ↓
AVAssetReader decodes BGRA frames + PTS
   ↓
Locate 16:9 reference video rectangle inside browser window
   ↓
Sample 80 barcode positions
   ↓
Verify Magic / Session Tag / CRC-16
   ├─ Pass: record source frameID
   └─ Fail: record null (never guess)
   ↓
Aggregate statistics per protocol.json window → movie.json
```

Because browser chrome shifts where `<video>` sits inside the window, the probe checks the full frame first and otherwise searches candidate 16:9 rectangles, caching the matched rect for subsequent frames. Each cell averages a **3×3 pixel** neighborhood near its center: luma `< 60` decodes as `0`, `> 195` as `1`, and intermediate values fail.

The Runner passes the trimmed `protocol.json` intervals directly on the CLI:

```bash
swift run GeckoMovieProbe \
  /path/to/gecko-recording.mp4 \
  --tag=18251 \
  --bucket-seconds=5 \
  front=3:9 away_1=17:39 return_1=47:52 \
  > movie.json
```

Each window summary reports:

| Metric | Meaning | What it checks |
|---|---|---|
| `samples` | Total video samples in the window | Whether the MP4 kept receiving samples |
| `decoded` / `decodeSuccessRate` | Samples passing Magic/Tag/CRC | Whether pixel data is analyzable |
| `distinctFrameIDs` | Count of unique `frameID` values | How many genuinely different source frames arrived |
| `repeatedAdjacentIDs` | Adjacent samples sharing the same `frameID` | Duplicate frames |
| `regressingIDs` | Out-of-order backward `frameID` jumps | Timeline anomalies |
| `maxSourceFrameJump` | Largest forward skip between decoded frames | Dropped source intervals |
| `maxObservedChangeGapIncludingEdgesSeconds` | Longest interval with no new `frameID` (edges included) | Stalls / freezes |
| `observedSourceFramesPerSecond` | Source `frameID` span / duration | Playback speed of the source, **not** distinct captured FPS |

That exposes the critical gap between container FPS and true picture update rate:

```text
Sample FPS          = samples / window duration
Distinct Source FPS = distinctFrameIDs / window duration
```

If a 10-second interval contains 300 samples yet only 12 distinct `frameID`s, `ffprobe` reports 30 FPS while true distinct-picture update rate is **1.2 FPS**.

### Final gate evaluator: Generating `assessment.json`

Finally, a Python evaluator merges **the raw JSONL log, `protocol.json`, and `movie.json`** across three validation layers:

![Three-layer decision gates in Gecko's automated evaluator](gecko-test-gates.png)

*Three-layer evaluation gates (labels in Chinese): verify protocol validity and visible baseline health first, then inspect MP4 quality and off-Space recovery.*

1. **Evidence validity:** Verifies matching `sessionID`, `first_video_sample`, `video_recording_completed`, intact Space events, expected cadence settings, and healthy frame progression during visible baselines (preventing a paused video player from being misread as a recorder bug).
2. **Recording quality:** Inspects `decoded`, `distinctFrameIDs`, `repeatedAdjacentIDs`, `regressingIDs`, longest stall gap, and `droppedVideoFrames`.
3. **Scenario target:** Compares each offscreen interval's distinct FPS against the average of its adjacent visible baselines:

```text
visibleBeforeFPS = previous visible distinctFrameIDs / duration
awayFPS          = offscreen distinctFrameIDs / duration
visibleAfterFPS  = returned visible distinctFrameIDs / duration

baselineFPS   = (visibleBeforeFPS + visibleAfterFPS) / 2
recoveryRatio = awayFPS / baselineFPS
```

Gecko's cross-Space suite enforces a **`0.98`** recovery-ratio threshold alongside visible baseline health gates. A representative simplified output looks like:

```json
{
  "assessment": "FAIL",
  "frontDistinctFPS": 29.8,
  "minimumRecoveryRatio": 0.805,
  "recoveryRatioThreshold": 0.98,
  "writerDroppedFrames": 0,
  "cycles": [{
    "cycle": 1,
    "previousVisibleDistinctFPS": 29.8,
    "awayDistinctFPS": 24.0,
    "returnedDistinctFPS": 29.8,
    "visibleBaselineDistinctFPS": 29.8,
    "awayRecoveryRatio": 0.805
  }],
  "failures": ["cycle 1 AWAY recovery ratio < 0.98 (0.805)"]
}
```

*(Illustrative example: `PASS`/`FAIL` must always be read alongside `failures`—a protocol error causes `FAIL` even when video quality itself wasn't tested.)*

## Closing

Manual cross-Space testing took so much tedious repetition that I nearly walked away from the project several times. Building this 80-bit barcode + event-driven runner + probe pipeline turned every off-Space regression test into a reproducible, objective JSON verdict—freeing me up to focus on debugging the actual rendering and capture issues instead of babysitting Space switches by hand.
