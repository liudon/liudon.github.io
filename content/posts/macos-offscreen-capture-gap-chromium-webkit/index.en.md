---
title: "From \"Can't Reproduce\" to Official Follow-Up: Finding a macOS Off-Space Screen Recording Bug"
date: 2026-12-23T12:42:00+08:00
draft: false
slug: "macos-offscreen-capture-gap-chromium-webkit"
images:
  - "signal-gap-en.png"
description: "Off-Space black video in ScreenCaptureKit: from Chromium's \"Can't Reproduce\" and 17-step bisect to r1582742 to WebKit engineers investigating a fix."
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Chrome"
  - "Chromium"
  - "Safari"
  - "WebKit"
keywords:
  - "macOS screen recording black video"
  - "ScreenCaptureKit offscreen video"
  - "macOS Spaces window capture"
  - "hasActiveWindowSharingSession"
  - "disable-backgrounding-occluded-windows"
  - "Chromium 584503585"
  - "WebKit 331092"
  - "r1582742"
  - "rdar://193106428"
---

In the second half of 2026, I built [Gecko]({{< relref path="/posts/gecko-macos-app-recorder" lang="en" >}}), a macOS screen recorder. To set it apart from existing recorders, I focused on background recording as its core capability: leave the target window on another Space so it keeps recording while you work on your current desktop without getting in the way.

That turned out to be far harder than it sounded. Whenever ScreenCaptureKit captured a browser window playing ordinary, non-DRM HTML5 video and I switched to another macOS Space, the video area in the recording turned black—while the rest of the window kept recording, and switching back restored the video immediately.

Apple explicitly noted when introducing ScreenCaptureKit at [WWDC22](https://developer.apple.com/videos/play/wwdc2022/10155/) that single-window capture is independent of displays and Spaces, so for a long time I suspected I was misusing the API. After nearly two months of digging, I realized the problem was not in my recorder: browser backgrounding policies caused the black video, exposing an underlying signal gap across Chrome, Safari, and macOS itself. Pushing the evidence upstream eventually brought formal responses from both the Chromium and Apple WebKit teams.

## The Cause Was Inside the Browsers

To rule out Gecko dropping frames on the capture side, I ran controlled experiments, runtime logging, and source analysis against both Safari and Chrome. Those two technical deep dives are already published separately; here is the short version:

In [the Safari investigation]({{< relref path="/posts/safari-offscreen-video-black" lang="en" >}}), once switching Spaces triggered window occlusion, `setPageIsVisible(false)` propagated to the AVFoundation backend, which hid the video layer directly (`[m_videoLayer setHidden:!isVisible]`). Disabling occlusion detection on a custom `WKWebView` (`_setWindowOcclusionDetectionEnabled:false`)—or drawing a single `drawImage(video, ...)` frame onto a hidden `<canvas>`—kept the native video updating.

In [the Chrome investigation]({{< relref path="/posts/chrome-offscreen-video-black" lang="en" >}}), whenever a window enters `OCCLUDED`, Chromium triggers `WebMediaPlayerImpl::OnPageHidden`, `VideoFrameSubmitter::ShouldSubmit()` flips to `false`, and roughly 500 ms later `SubmitEmptyFrame()` clears the old video content—even while `MojoVideoDecoder` continues decoding in the background (launching Chrome with `--disable-backgrounding-occluded-windows` bypasses this occlusion handling).

The two browsers handle video differently, yet share the exact same trigger: **once you switch to another Space, the browser treats the window as non-visible and stops presenting video normally, even though external recording is still running.**

With those mechanisms pinned down, I packaged the test page, recordings, logs, and traces and filed upstream tickets: [WebKit #331092](https://bugs.webkit.org/show_bug.cgi?id=331092) (later synced into Apple's internal `rdar://193106428`) and [Chromium #584503585](https://issues.chromium.org/issues/584503585).

## Chromium Responded: "Can't Reproduce"

At that point, I was fairly sure the black video stemmed from how browsers handle window visibility. With source pointers and runtime evidence attached, I expected quick confirmation—and maybe even a fix. Instead, both tracks stalled almost immediately: WebKit Bugzilla saw no engineer reply, and Chromium came back with a surprise.

In [`#3`](https://issues.chromium.org/issues/584503585#comment3), the triage team (TE) reported that they **could not reproduce** the bug. Their written steps explicitly stated that they switched to another macOS Space and observed the video updating normally. They asked me to confirm whether it happened only on my device or hardware, attach `chrome://version` and `chrome://gpu`, and inspect their attached screencast.

Reading those detailed written steps, I took them at face value—**I didn't even open their attached video**. My focus went straight to ruling out my own setup: I uploaded the requested `version` and `gpu` details, then set up the test on a second M1 Mac, confirmed the exact same black video off-Space, and posted that back to the ticket.

Days passed with no reply. Going back through the ticket's earlier attachments, I finally opened `584503585.mov` from [`#3`](https://issues.chromium.org/issues/584503585#comment3).

At the 26-second mark, I froze.

The tester switched to Chrome's `About Version` tab, stayed there, and switched back to the test page at 52 seconds.

**What I needed reproduced was switching macOS Spaces; what the screencast actually showed was switching Chrome tabs.**

On December 1 (`#8`), I commented on the ticket pointing out the mismatch. Even then, the issue stayed silent for days, and without a direct way to ping the relevant engineers on the tracker, the issue thread had hit a dead end.

## Moving to the `media-dev` Mailing List

Since the ticket wasn't moving, I trimmed the reproduction steps and source analysis down to the essentials and posted directly to Chromium's public [`media-dev` mailing list](https://groups.google.com/a/chromium.org/g/media-dev/c/T--901TiwKs).

Less than **9 minutes** after the message went out, **Dale Curtis** from Chromium's Media team replied, suggesting a `bisect-builds.py` run to catch recent visibility changes.

Running the bisect with Chrome for Testing (`-cft`) surfaced a small quirk: whereas regular Google Chrome clears the video to solid black after ~500 ms off-Space, CfT builds **freeze on the last frame**. Following Dale Curtis's guidance to treat both freezing and black frames as "video stops updating off-Space" and mark both as `bad`, a 17-step bisect converged on a single commit (see [the Chrome article]({{< relref path="/posts/chrome-offscreen-video-black" lang="en" >}}#update-2026-12-11-bisected-to-a-single-commit) for the full command and bisect log):

- **Last known good**: `1582741` (`147.0.7681.0`)
- **First known bad**: `1582742` (`147.0.7681.0`)
- **Culprit commit**: [`604b4bc199ccc6e167785effb3988f77fab9fcdf`](https://chromium.googlesource.com/chromium/src/+/604b4bc199ccc6e167785effb3988f77fab9fcdf) (`Always initialize occlusion detection`, `Bug: 466796617`, [Changelog](https://chromium.googlesource.com/chromium/src/+log/87ea06c6c3ec320e78fb79ef06f8855bf95bb7bf..604b4bc199ccc6e167785effb3988f77fab9fcdf))

Before `r1582742`, disabling manual occlusion detection in Chromium also skipped initializing macOS's native occlusion detection. That CL fixed that behavior—and exposed the off-Space video black screen in external recordings.

**In other words, the commit that introduced our recording regression was itself a bug fix.**

## We Found the Commit—So Why Couldn't Chrome Fix It

After I posted the bisect result back to the ticket and `media-dev`, `r1582742`'s author **Bryan Oltman** gave a sobering assessment:

In [`#11`](https://issues.chromium.org/issues/584503585#comment11), he confirmed my bisect was accurate and explained the context: **the change restored occlusion detection on macOS 26+, and turning occlusion detection off globally carries unacceptable performance and resource costs for Chromium.** Internal browser capture (such as `tabCapture`) stays exempted via `WebContents::IsBeingCaptured()` (internal window capture is tracked separately under `crbug.com/560122536`), whereas external ScreenCaptureKit sessions do not increment that internal counter.

More importantly, per Bryan's investigation, **macOS currently lacks a public API that lets an app reliably detect external off-Space window capture**. AppKit introduced a promising-looking property in macOS 13.3, `-[NSWindow hasActiveWindowSharingSession]`. Even though the [NSWindow.hasActiveWindowSharingSession documentation](https://developer.apple.com/documentation/appkit/nswindow/hasactivewindowsharingsession) scopes it to SharePlay (*"Indicates whether the receiver is the subject of an active SharePlay sharing session"*), Bryan tested it directly anyway—and found that **as soon as you switch to another Space, macOS flips the property back to `NO`, even while external capture is still active.**

Ironically, I had come across that exact property locally a month earlier; seeing SharePlay in the documentation, I never ran a runtime test against it.

Without a reliable OS signal across Spaces, Chromium has no safe way to tell an unwatched background window apart from one being recorded externally. Dale Curtis noted in [`#13`](https://issues.chromium.org/issues/584503585#comment13) that `--disable-backgrounding-occluded-windows` is probably still necessary for external recorders, and `Chromium #584503585` was closed as `Won't Fix (Infeasible)`.

## Turning the Corner with WebKit

Chromium's path had effectively closed, yet Bryan's experiment pointed straight back to the macOS platform boundary—and the only team responsible for both the OS and the browser (`Safari` / `WebKit`) is Apple itself.

I updated [WebKit #331092](https://bugs.webkit.org/show_bug.cgi?id=331092) with the latest Chromium `#584503585` findings, `r1582742`, and the `hasActiveWindowSharingSession` test results. Having learned from waiting on comments in Chromium, I also posted a concise summary directly in WebKit's public Slack `#dev` channel ([thread](https://webkit.slack.com/archives/CU64U6FDW/p1797407993621239)) tying the two tickets and platform behavior together.

WebKit contributor **Ahmad Saleem** quickly pinged Apple's WebKit Media engineers—**Eric Carlson**, **Andy Estes**, and **Jer Noble**—in the replies.

**Jer Noble** weighed in, noting it seemed likely that **when moving to another macOS Space, `WKWebView` is no longer considered visible and tears down its video decoder** to save power and memory given the limited number of simultaneous hardware decoder instances—while explicitly acknowledging the use case:

> *"But I can see a use case for when capturing a window and moving it to a non-visible space to have that WKWebView remain 'visible'. The Chromium macOS team may well be right."*

**Eric Carlson** followed up as well:

> *"While we investigate an official fix for this use case, a potential workaround for now is to draw a frame of video to a canvas with drawImage(video, ...), even into a display:none canvas, which reportedly causes the video to reappear in the screen recording"*

The hidden `<canvas>` workaround he cited was the exact trick I had uncovered earlier in `WebKit #331092`. It worked reliably on my own test page, though as an external recorder Gecko obviously cannot inject Canvas draws into arbitrary third-party websites.

The real win was the opening line: **WebKit engineers recognized the practical need for off-Space window capture and are investigating an official fix for it.**

![Screenshot of replies from Jer Noble and Eric Carlson in the WebKit Slack #dev channel](webkit-slack-thread.jpg)

*Replies in the public WebKit Slack `#dev` channel ([original thread](https://webkit.slack.com/archives/CU64U6FDW/p1797407993621239)).*

## Closing Thoughts

As things stand today, in the setups I tested, capturing Chrome externally still requires `--disable-backgrounding-occluded-windows` alongside [Pulse]({{< relref path="/posts/gecko-adaptive-pulse-design" lang="en" >}}) to keep frames flowing, while Safari waits on an official fix via `WebKit #331092` (`rdar://193106428`).

![Diagram of the cross-Space signal gap in macOS window capture](signal-gap-en.png)

*How external ScreenCaptureKit capture, macOS AppKit window signals, and Chromium/WebKit visibility throttling interact across Spaces.*

Looking back over the entire process—from root-cause analysis to pushing the tickets upstream—I hit plenty of dead ends and thought about giving up more than once. A few lessons stuck with me:

- Stick with a hard bug until you reach the real boundary. If you hit a wall, step away and rest.

- Preserve your artifacts. When progress stalls, check your logs, shell history, and raw recordings—clues are often sitting right there.

- Issue trackers are still the right starting point, but when a ticket goes silent, switch channels and reach the engineers directly.

- Expect timezone pain—be ready for late nights.

Because of this limitation, Gecko never grew into the shippable product I had originally hoped to launch, though I learned a tremendous amount along the way. If Apple ships a fix on the WebKit or macOS side in the future, I will update this post.
