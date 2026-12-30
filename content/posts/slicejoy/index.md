---
title: "切出惊喜（SliceJoy）：藏在果冻里的惊喜"
date: 2026-12-30T17:45:00+08:00
draft: false
slug: "slicejoy"
description: "做了一个把照片、视频和悄悄话藏进果冻里的轻量互动小工具 SliceJoy：亲手切开揭晓画面，支持本地导出 MP4 与 24 小时好友分享链接。"
tags:
  - "SliceJoy"
  - "切出惊喜"
  - "独立开发"
  - "Cloudflare"
keywords:
  - "切出惊喜"
  - "SliceJoy"
  - "切果冻显照片"
  - "互动贺卡"
  - "短视频惊喜"
  - "Cloudflare Workers"
---

之前在社交平台不时看到有人用 AI 做的切果冻慢慢显示照片的视频，感觉很神奇，当时想着能不能做成一个在线服务。

前几天看到一个日本人做了一个 [Web 服务](https://kiru-mosaic.pages.dev/)，看来这个事情是可以做的。

于是花了 3 天时间，终于折腾出来了 —— **切出惊喜（SliceJoy）**：

> **把一张照片或一段视频藏进一块果冻里，再写一句悄悄话，发给朋友亲手切开。**

同时在原版的基础上，增加了 GIF 动图和视频的支持，还加了社交分享能力。

在线制作：[https://slicejoy.liudon.org/](https://slicejoy.liudon.org/)

内置了四套默认图，可以点击在线预览效果：
  - [新年快乐](https://slicejoy.liudon.org/demo/newyear)
  - [夏日海岸](https://slicejoy.liudon.org/demo/seaside)
  - [猫咪比心](https://slicejoy.liudon.org/demo/cat)
  - [生日快乐](https://slicejoy.liudon.org/demo/birthday)
  - [星空月夜](https://slicejoy.liudon.xyz/demo/starry)

也可以直接看下面的效果视频。

{{< video src="slicejoy.mp4" >}}

打开首页，直接就能用：

![切出惊喜首页](slicejoy.png)

1. **选素材**：支持上传本地照片、GIF，或者视频。
2. **写一句悄悄话**：可以给画面配一段简短的话。
3. **带走作品**：
   - **送给好友**：填一句切开前的小提示，生成一个专属分享链接。对方点开就能直接切开揭晓，链接在 24 小时后自动失效。
   - **导出视频**：如果想发朋友圈或保存留念，可以直接在浏览器本地合成带完整音效和视频原声的 MP4。

这几天花了大量时间在动画和交互细节上，马上要新年了，欢迎到 [切出惊喜](https://slicejoy.liudon.org/) 给亲朋好友送一份特别的新年祝福。

使用过程中遇到任何奇怪的 Bug，或者有什么好玩的想法，欢迎直接在评论区告诉我。
