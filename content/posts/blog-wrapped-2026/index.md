---
title: "给博客做一份年度报告：Blog Wrapped 2026"
date: 2026-12-15T22:30:00+08:00
draft: false
slug: "blog-wrapped-2026"
description: "借助 AI 做了个开源的博客年度报告工具 Blog Wrapped：输入博客网址，一分钟回顾这一年的写作记录。"
tags:
  - "Cloudflare"
  - "AI"
keywords:
  - "Blog Wrapped"
  - "博客年度报告"
  - "年度博客报告"
  - "博客年终总结"
  - "独立博客"
---

每到年底，就会有各种各样的年度报告总结。前几天刚好刷到一个 [GitHub 年报](https://git-wrapped.com)，效果挺好。

于是用 AI 做了个 **Blog Wrapped**，可以快速生成一份属于自己的年度博客报告。目前已经上线并完整开源，欢迎在写博客的朋友去试试看：

- 在线体验：**[https://blog-wrapped.liudon.xyz](https://blog-wrapped.liudon.xyz)**
- 我的 2026 年报：**[流动 · 2026 年度报告](https://blog-wrapped.liudon.xyz/?blog=liudon.com&year=2026)**
- GitHub 开源仓库：**[https://github.com/liudon/blog-wrapped](https://github.com/liudon/blog-wrapped)**

---

## 用一分钟翻开你的 2026

打开页面直接填博客网址。

{{< figure src="wrapped-home.png" caption="Blog Wrapped 2026 首页，输入博客网址就能直接开始" align="center" >}}

点下「翻开 2026」后，程序会读取博客这一年的公开文章，用大约一分钟的动态故事把今年的写作切片串起来。

故事最后一页会生成年度分享海报，提供竖版、横版多种版式和五套配色，支持全屏预览、保存高清图片，也可以复制专属链接发给朋友或放进年终总结。

{{< figure src="wrapped-poster-wide.png" caption="终页海报区：支持竖版/横版切换、多套配色预览与链接分享" align="center" >}}

{{< figure src="wrapped-poster-export.png" caption="导出的竖版海报成品（流动 · 2026）" align="center" class="portrait" >}}

---

## 项目介绍

项目代码已按 MIT 协议开源在 [github.com/liudon/blog-wrapped](https://github.com/liudon/blog-wrapped)，原生兼容 Cloudflare Workers 和 Cloudflare Pages，整体设计非常轻：

- **纯基于公开信息解析**：所有统计都来自博客本身公开的 RSS / Atom / JSON Feed、Sitemap 和文章页面；
- **零依赖、无数据库**：前端纯原生实现，后端仅两个接口，分析结果只写入 Cloudflare 24 小时边缘缓存，不落库也不留存个人数据；
- **分批回源补全**：如果 RSS 只输出了最近几篇或摘要，会自动结合 Sitemap 等公开入口分批抓取正文。

想自己搭一份的话，Fork 仓库后在 Cloudflare 关联 Git 即可，不需要改动任何源码：

1. 构建命令留空，部署命令保持默认 `npx wrangler deploy`（如果用 Pages，输出目录填 `public`）；
2. 在环境变量里填入必填的 `BATCH_SIGNING_SECRET`（任意 ≥ 16 位随机字符串），以及可选的 `SITE_DOMAIN`（默认展示域名，不填也会在线上自动读取当前访问域名）；
3. 绑定自定义域名就能使用。

本地装有 Node.js `>= 22` 的话，克隆下来直接 `npm run dev` 就能跑起来预览。

---

准备写博客年度总结的各位，欢迎到 [blog-wrapped.liudon.xyz](https://blog-wrapped.liudon.xyz) 看看自己的 2026 年度报告；如果想顺手测测自己的博客值多少钱，还可以试试姐妹项目 **[Blog Worth](https://liudon.com/posts/blog-worth/)**。

如果碰到抓不到订阅源或者统计有偏差的博客，欢迎在评论区反馈。

另外首页我打算放几个博客报告示例，有意向的朋友留言哈～
