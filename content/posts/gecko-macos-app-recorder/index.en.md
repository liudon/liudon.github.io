---
title: "Gecko: Building a Mac Screen & App Audio Recorder"
date: 2026-11-09T11:42:14+08:00
lastmod: 2026-12-23T12:15:00+08:00
draft: false
slug: "gecko-macos-app-recorder"
images:
  - "gecko-app-display.png"
description: "From capturing an app's audio and video to building Gecko, a macOS menu-bar recorder powered by ScreenCaptureKit and AVFoundation."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Indie Dev"
keywords:
  - "Gecko macOS recorder"
  - "Mac app screen recording"
  - "macOS window capture"
  - "ScreenCaptureKit"
  - "macOS per-app audio recording"
---

## How It Started

Back in late September, my wife wanted to set a WeChat video ringtone as her phone's ringtone.

That ringtone came from a WeChat Channels video with noticeably better audio quality, so I tried to extract the audio directly. What looked like a five-minute chore turned into enough friction that I ended up having AI put together a small local audio-capture script to pull the sound out cleanly.

Then over the National Day holiday, we recorded a short video together and wanted a crisp news-intro clip at the beginning. Streaming platforms encrypted the stream so `yt-dlp` and third-party downloaders topped out at 420p. After wrestling with it from 10 p.m. to midnight with no luck, we settled for the 420p clip.

After both of those detours, I realized that instead of fighting downloads and DRM wrappers, it was often simpler to record whatever an application was already playing.

So I decided to build a lightweight local recording tool.

## A Simple Menu-Bar Utility

Gecko is a native macOS menu-bar app—no bloated main window, built around quiet background capture that stays out of the way while recording.

Its goal is straightforward: **save whatever a chosen application is playing directly to disk**.

Under the hood, it uses Swift, AppKit/SwiftUI, ScreenCaptureKit, and AVFoundation—ScreenCaptureKit captures video and per-app audio, and AVFoundation handles media writing.

Using it stays just as simple:

1. Click the Gecko icon in the menu bar and pick the target window.
2. Choose video + audio or audio-only.
3. Start recording.

![Gecko menu-bar popover interface](gecko-app-display.png)

*Gecko's menu-bar popover (original Chinese UI): window selector at the top, video+audio vs audio-only toggle in the middle, and current background-recording limitations noted above the start button.*

You don't need to keep Gecko's UI open during a session; clicking the menu-bar icon at any time lets you check status or stop recording, and the finished file lands directly on disk.

Currently implemented features include:

- **Per-app audio capture:** Record audio-only directly to M4A or WAV.
- **Single-window A/V recording:** Locks video onto the explicitly selected window and audio onto its owning app, without jumping windows when mouse focus changes.
- **Local saving:** Finalizes media files on stop with an option to reveal in Finder.
- **Session states & error handling:** Surfaces recording, saving, success, and failure states, and handles target window close or app termination gracefully.

## The Hardest Part: Recording Across macOS Spaces

Before writing much code, I looked at existing tools. Plenty of Mac apps already handle basic screen recording—building another generic one would just be reinventing the wheel.

To differentiate Gecko, I focused on background recording: keeping the target window recording smoothly while switching to another Space to do other work.

**Cross-Space capture quickly became the defining feature I wanted Gecko to nail.**

In practice, it turned out to be the hardest part by far. Applications behave very differently once moved off the active Space—some keep rendering fine, while others stall on frame delivery or go black inside video regions.

After rounds of controlled experiments, the offscreen frame-freeze issue improved dramatically, though black video in Chrome and Safari across Spaces remained unresolved. I filed Feedback with Apple and kept digging into the root causes.

## Current Status

After more than a month of development and countless POC runs—including several points where I came close to shelving the project—Gecko's core recording pipeline works reliably for single-app audio, single-window A/V capture, file finalization, and edge-case cleanup.

Unfortunately, cross-Space recording still hits browser black-video behavior, so Gecko is not ready to ship as a polished everyday recorder yet.

## Development Notes

Even though the app didn't reach launch as hoped, building it surfaced a series of interesting macOS media and capture problems documented in this series:

- [Screen Recording Nearly Freezes After Switching Desktops]({{< relref path="/posts/screencapturekit-cross-space-freeze" lang="en" >}})
- [From Experiment to Recording: Designing Gecko's Adaptive Pulse]({{< relref path="/posts/gecko-adaptive-pulse-design" lang="en" >}})
- [Designing Automated Screen-Recording Tests for Gecko]({{< relref path="/posts/gecko-recording-test-automation" lang="en" >}})
- [Why Safari Videos Go Black in ScreenCaptureKit Recordings When Switching macOS Spaces]({{< relref path="/posts/safari-offscreen-video-black" lang="en" >}})
- [Why Chrome Videos Go Black in ScreenCaptureKit Recordings When Switching macOS Spaces]({{< relref path="/posts/chrome-offscreen-video-black" lang="en" >}})
- [Why One Diagnostic Log Stalled Recording for Fifteen Seconds]({{< relref path="/posts/gecko-logging-performance-investigation" lang="en" >}})
- [The Recording Stopped, but Three Seconds of Audio Were Missing]({{< relref path="/posts/gecko-stop-audio-tail" lang="en" >}})
- [Designing Automated Audio-Video Sync Tests for Gecko]({{< relref path="/posts/gecko-recording-av-sync" lang="en" >}})
- [When Start, Cancel, and Stop Collide: Managing Gecko's Recording Sessions]({{< relref path="/posts/gecko-recording-session-management" lang="en" >}})
- [From "Can't Reproduce" to Official Follow-Up: Finding a macOS Off-Space Screen Recording Bug]({{< relref path="/posts/macos-offscreen-capture-gap-chromium-webkit" lang="en" >}})
