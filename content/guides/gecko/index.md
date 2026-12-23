---
title: "Gecko：macOS 录屏工具开发实践"
description: "Gecko macOS 原生录屏工具开发指南，涵盖 ScreenCaptureKit 跨桌面录制与 Pulse 优化、Safari / Chrome 黑屏排查及 Chromium / WebKit 上游跟进、并发与双流收尾、以及自动化与音画同步测试。"
ascii: "GECKO"
date: 2026-11-11T15:55:00+08:00
lastmod: 2026-12-23T12:15:00+08:00
weight: 5
show_meta: false
disable_comments: true
show_pagination: false
tree:
  - post: /posts/gecko-macos-app-recorder/

  - name: "跨桌面冻结与 Pulse"
    posts:
      - /posts/screencapturekit-cross-space-freeze/
      - /posts/gecko-adaptive-pulse-design/

  - name: "浏览器黑屏与上游推进"
    posts:
      - /posts/safari-offscreen-video-black/
      - /posts/chrome-offscreen-video-black/
      - /posts/macos-offscreen-capture-gap-chromium-webkit/

  - name: "并发与录制管线"
    posts:
      - /posts/gecko-logging-performance-investigation/
      - /posts/gecko-stop-audio-tail/
      - /posts/gecko-recording-session-management/

  - name: "自动化测试与音画同步"
    posts:
      - /posts/gecko-recording-test-automation/
      - /posts/gecko-recording-av-sync/
---

Gecko 是我开发的一款 macOS 原生录屏工具，基于 ScreenCaptureKit 和 AVFoundation，实现指定应用的音视频录制与后台跨桌面捕获。

围绕这个核心场景，整个开发过程先后拆解了跨 Space 冻结与 Pulse 保活、Safari / Chrome 离屏视频黑屏的源码与运行态机制，一路追出 macOS 跨桌面信号缺口并推动 Chromium 与 WebKit 上游跟进；同时还解决了跨线程日志卡顿、双流停止音频尾差、并发会话管理，以及基于 80-bit 帧号和音画标记的自动化验收体系。

这份指南按主题整理了 Gecko 的完整开发实践与排查记录。
