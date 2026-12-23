---
title: "从“无法复现”到官方跟进：我发现了一个 macOS 跨桌面录屏 Bug"
date: 2026-12-23T12:42:00+08:00
draft: false
slug: "macos-offscreen-capture-gap-chromium-webkit"
images:
  - "signal-gap.png"
description: "开发 ScreenCaptureKit 跨桌面录屏工具时遇到 Chrome 与 Safari 黑屏。从 Chromium“无法复现”、17 步二分定位 r1582742 与 hasActiveWindowSharingSession 限制，到推动 WebKit 官方跟进修复。"
tags:
  - "Gecko"
  - "macOS"
  - "ScreenCaptureKit"
  - "Chrome"
  - "Chromium"
  - "Safari"
  - "WebKit"
keywords:
  - "macOS 录屏黑屏"
  - "Mac 切换桌面录屏黑屏"
  - "ScreenCaptureKit 跨 Space"
  - "hasActiveWindowSharingSession"
  - "disable-backgrounding-occluded-windows"
  - "Chromium 584503585"
  - "WebKit 331092"
  - "r1582742"
  - "rdar://193106428"
---

2026 年下半年，我开发了一款 macOS 录屏工具 [Gecko](/posts/gecko-macos-app-recorder/)。为了跟市面上已有的录屏工具区分开，我决定把后台录制作为核心能力：把需要录制的窗口放到另一个桌面，让它继续录着，自己回到当前桌面做其他事情，互不干扰。

但在实际开发中，却遇到了一个跨桌面录制浏览器的黑屏问题：用 ScreenCaptureKit 录制正在播放普通非 DRM HTML5 视频的浏览器窗口，只要切到另一个 macOS Space，录像里的视频区域就会变黑，切回原桌面画面又立刻恢复。

Apple 在 [WWDC22](https://developer.apple.com/videos/play/wwdc2022/10155/) 中介绍 ScreenCaptureKit 时就明确提到过，单窗口采集不依赖具体显示器和 Space，所以一开始我一直怀疑是自己的使用问题。但经过近两个月的深入排查，最后发现问题不在我这里：黑屏是浏览器后台机制触发的，背后牵出的则是横跨 Chrome、Safari 与 macOS 系统层的底层信号缺口。一路跟进推动，最终也得到了 Chromium 和 Apple WebKit 团队的回应和确认。

## 黑屏的原因，藏在浏览器里

为了确定不是 Gecko 自己把画面丢了，我先拿 Safari 和 Chrome 分别做了对照实验、运行态日志和源码排查。两篇完整的技术拆解之前已经单独写过，核心结论如下：

在 [Safari 篇](/posts/safari-offscreen-video-black/)里，窗口切离 Space 触发系统遮挡后，`setPageIsVisible(false)` 会一路传到 AVFoundation 后端，直接隐藏视频层（`[m_videoLayer setHidden:!isVisible]`）。如果自己在宿主里关掉 `WKWebView` 的遮挡检测（`_setWindowOcclusionDetectionEnabled:false`），或者在网页里往隐藏 `<canvas>` 执行一次 `drawImage(video, ...)`，原生视频就能保持更新。

在 [Chrome 篇](/posts/chrome-offscreen-video-black/)里，只要窗口进入 `OCCLUDED`，就会触发 `WebMediaPlayerImpl::OnPageHidden`，`VideoFrameSubmitter::ShouldSubmit()` 变成 `false`，大约 500 毫秒后通过 `SubmitEmptyFrame()` 清理旧视频内容，而后台的 `MojoVideoDecoder` 仍在持续解码（启动时加上 `--disable-backgrounding-occluded-windows` 则可绕过这层处理）。

两个浏览器处理视频的机制不同，但有一个共同的触发条件：**切换到其他 Space 后，浏览器将窗口判定为不可见，随之停止了正常的视频呈现，尽管外部录制仍在继续。**

查清之后，我把复现页、录像、日志和 trace 分别提交了官方工单：[WebKit #331092](https://bugs.webkit.org/show_bug.cgi?id=331092)（后来同步进 Apple 内部 `rdar://193106428`）和 [Chromium #584503585](https://issues.chromium.org/issues/584503585)。

## Chromium 反馈“无法复现”

查到这一步，我已经基本确定，黑屏和浏览器对窗口可见性的处理有关。现在连源码和运行时证据都有了，本以为很快就能得到确认和修复。但提交后不久，两条线都陷入了停滞：WebKit Bugzilla 暂时没有收到工程师的技术回复；Chromium 这边有了动静，但结果出乎意料。

测试团队（TE）在 [`#3`](https://issues.chromium.org/issues/584503585#comment3) 评论里反馈**无法复现**——文字步骤明确写了切换 macOS Space 后视频依然正常更新，同时让我确认是否仅限本机或特定硬件、补充 `chrome://version` 与 `chrome://gpu` 信息，并附上了一段复现录屏。

看对方把复现步骤写得这么详细，我当时也没多想，**甚至没去点开那段录屏**，就把注意力全放在了排查自己的设备环境上：先按要求传了 `version` 和 `gpu` 信息，紧接着又拿另一台 M1 Mac 验证，确认切离 Space 一样稳定黑屏后补进了工单。

几天后依然没有进展，我回过头翻出 [`#3`](https://issues.chromium.org/issues/584503585#comment3) 附上的 `584503585.mov`。

视频的第 26 秒，测试人员切换到了 Chrome 的 `About Version` 标签页，直到第 52 秒才切回测试页面。

**我需要复现的是切换 macOS 桌面，而录像里展示的却是切换 Chrome 标签页。**

12 月 1 日我在工单（`#8`）里指出了这个操作偏差。但评论发出去后长时间依然没有回音，当时我也没找到直接提醒相关工程师的入口，工单这条路已经无法继续推动了。

## 转战 `media-dev` 邮件组

既然工单推不动了，我整理好最小复现步骤和源码分析，直接发到了 Chromium 公开的 [media-dev 邮件组](https://groups.google.com/a/chromium.org/g/media-dev/c/T--901TiwKs)。

邮件发出后不到 **9 分钟**，Chromium Media 团队的 **Dale Curtis** 就回复了，建议用 `bisect-builds.py` 定位近期 visibility 改动。

跑 Chrome for Testing（`-cft`）二分时又发现一个细节差异：正式版 Google Chrome 切离 Space 约 500 毫秒后视频清成纯黑，而 CfT 构建则是**冻结在最后一帧**。按照 Dale Curtis 的建议，我把冻结和黑屏统一视为“离屏期间视频不再更新”，都标记为 `bad`。经过 17 步二分，最终精准收敛到了唯一一个引入该行为变化的提交（完整命令与过程见 [Chrome 篇](/posts/chrome-offscreen-video-black/#更新2026-12-11通过-bisect-buildspy-定位到单个引入提交)）：

- **最后一个正常版本（good）**：`1582741`（`147.0.7681.0`）
- **第一个异常版本（bad）**：`1582742`（`147.0.7681.0`）
- **引入提交**：[`604b4bc199ccc6e167785effb3988f77fab9fcdf`](https://chromium.googlesource.com/chromium/src/+/604b4bc199ccc6e167785effb3988f77fab9fcdf)（`Always initialize occlusion detection`，关联 Bug `466796617`，[Changelog](https://chromium.googlesource.com/chromium/src/+log/87ea06c6c3ec320e78fb79ef06f8855bf95bb7bf..604b4bc199ccc6e167785effb3988f77fab9fcdf)）

在 `r1582742` 之前，Chromium 在禁用手动遮挡检测时，也一并跳过了对 macOS 原生遮挡检测的初始化。这个提交修正了这一行为，却也让跨桌面录制视频时的黑屏问题暴露了出来。

**换句话说，引发录屏黑屏问题的提交，本身也是一次 Bug 修复。**

## 找到了引入问题的提交，为什么却不能修

把二分结果同步到工单和 `media-dev` 邮件组，随后 `r1582742` 的原作者 **Bryan Oltman** 给出了一个现实结论：

他在 [`#11`](https://issues.chromium.org/issues/584503585#comment11) 首先确认了我的二分定位正确，随后解释了这个提交的背景：**它恢复了 macOS 26+ 上的遮挡检测，而全局关闭遮挡检测会带来 Chromium 难以接受的性能和资源开销。** 至于浏览器内部捕获（如 `tabCapture`）之所以不受影响，是因为会走 `WebContents::IsBeingCaptured()` 豁免（内部窗口捕获另有 `crbug.com/560122536` 跟进），但外部 ScreenCaptureKit 会话并不会触发这个内部计数。

更关键的是，按照 Bryan 的调查，**macOS 目前缺少一个能让目标应用可靠感知跨 Space 外部窗口采集的公开 API**。AppKit 从 macOS 13.3 起提供了一个看起来很接近的属性 `-[NSWindow hasActiveWindowSharingSession]`——虽然 [NSWindow.hasActiveWindowSharingSession 官方文档](https://developer.apple.com/documentation/appkit/nswindow/hasactivewindowsharingsession) 将它的语义限定在 SharePlay 会话（*Indicates whether the receiver is the subject of an active SharePlay sharing session*），但 Bryan 还是专门做了实验，结果发现**一旦切到其他 Space，这个属性就会变回 `NO`，即使外部录制仍在继续**。

有意思的是，一个月前我在本地排查时也翻到过这个属性；当时因为文档明确写的是 SharePlay，就没有继续做验证。

既然操作系统在跨 Space 后不再给出可用的信号，Chromium 也就没办法在后台准确区分“没人看的窗口”和“正在被外部工具录制的窗口”。Dale Curtis 随后在 [`#13`](https://issues.chromium.org/issues/584503585#comment13) 表示，对于外部录屏工具，目前可能仍需依赖 `--disable-backgrounding-occluded-windows` 启动参数。`Chromium #584503585` 最终也以 `Won't Fix (Infeasible)` 关闭。

## WebKit 的转机

Chromium 这边的路基本堵死了，但 Bryan 的实验正好把线索指回了 macOS 平台层——同时掌握系统与浏览器的，也只有负责 macOS 和 Safari / WebKit 的 Apple 自己。

我把 Chromium `#584503585` 的最新调查结论、`r1582742` 和 `hasActiveWindowSharingSession` 实测行为补充进了 [WebKit #331092](https://bugs.webkit.org/show_bug.cgi?id=331092)。吸取了前面 Chromium 只在评论区干等的教训，这次直接到 WebKit 公开 Slack 的 `#dev` 频道（[讨论串](https://webkit.slack.com/archives/CU64U6FDW/p1797407993621239)），把两个工单号和平台层实测串在一起发了出去。

WebKit 社区的 **Ahmad Saleem** 很快在回复里 `@` 了 Apple WebKit 媒体团队的 **Eric Carlson**、**Andy Estes** 和 **Jer Noble**。

随后 **Jer Noble** 在回复里推测，**切离 Space 后 `WKWebView` 很可能因为不再被视为可见而释放视频解码器**——他解释说，视频解码器会消耗可观的内存和计算资源，同时系统可用的解码器实例数量也有上限；但他紧接着明确表态：

> *"But I can see a use case for when capturing a window and moving it to a non-visible space to have that WKWebView remain 'visible'. The Chromium macOS team may well be right."*

随后 **Eric Carlson** 也加入了回复：

> *"While we investigate an official fix for this use case, a potential workaround for now is to draw a frame of video to a canvas with drawImage(video, ...), even into a display:none canvas, which reportedly causes the video to reappear in the screen recording"*

他提到的隐藏 Canvas 临时绕过办法，正是我此前在 `WebKit #331092` 里测出来的那招——在我可控的测试页上确实有效，但作为外部录屏工具，无法普遍做到往用户正在浏览的任意第三方网站里注入 Canvas 绘制。

不过好消息是：**WebKit 工程师认可了这个跨 Space 窗口捕获场景的实际需求，他们正在研究针对这一场景的正式修复方案。**

![WebKit Slack #dev 频道中 Jer Noble 与 Eric Carlson 的回复截图](webkit-slack-thread.jpg)

*WebKit 公开 Slack `#dev` 频道中的回复截图（[原讨论串](https://webkit.slack.com/archives/CU64U6FDW/p1797407993621239)）。*

## 写在最后

截至目前，在我验证过的配置中，Chrome 侧对外部录制工具仍需配合 `--disable-backgrounding-occluded-windows` 和 [Pulse](/posts/gecko-adaptive-pulse-design/) 保持供帧，Safari 侧则等待 `WebKit #331092`（`rdar://193106428`）的官方修复进展。

![macOS 跨 Space 窗口采集的信号缺口示意图](signal-gap.png)

*外部 ScreenCaptureKit 捕获、macOS AppKit 边界信号与两个浏览器各自处理链路之间的关系。*

回看整个过程，感慨万分，从分析定位到沟通推动，一路遇到各种卡点，好多次都想要放弃了。

- 对于问题，一定要追到底，不要轻易放弃。如果实在没有思路了，那就休息一下。

- 保留好现场。无法推进的时候，翻翻日志、命令历史、产物，没准会有新发现。

- 工单是最好的反馈方式，当工单没有响应时，就换一种方式进行沟通推进。

- 时差问题，做好熬夜的准备。

虽然受限于这个问题，这个 App 没能达到预期并正式推广，但过程中还是学到了很多。后续如果 Apple 侧有新的修复进展，我再继续更新。
