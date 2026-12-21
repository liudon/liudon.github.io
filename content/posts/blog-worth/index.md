---
title: "你的博客值多少钱？Blog Worth"
date: 2026-12-19T08:30:00+08:00
draft: false
slug: "blog-worth"
description: "借助 AI 做了个开源的博客估价工具 Blog Worth：输入博客网址，基于公开写作数据估算身价，支持双人对战与排行榜。"
tags:
  - "Cloudflare"
  - "AI"
keywords:
  - "Blog Worth"
  - "博客估价"
  - "博客价值"
  - "博客对战"
  - "独立博客"
---

前几天做完 [Blog Wrapped](https://liudon.com/posts/blog-wrapped-2026/) ，上线后收到很多好评，看到还有人自发分享了出去。昨晚又刷到一个挺有意思的小项目 [GitWorth](https://my.gitworth.workers.dev)，可以给 GitHub 账号算个身价。

想着给博客也算算身价，于是用 AI 连夜做了这个姐妹项目 **Blog Worth**。目前已经上线并完整开源，欢迎在写博客的朋友去测一测：

- 在线体验：**[https://blog-worth.liudon.xyz](https://blog-worth.liudon.xyz)**
- 我的博客估价：**[流动 · 博客估价](https://blog-worth.liudon.xyz/?blog=liudon.com)**
- GitHub 开源仓库：**[https://github.com/liudon/blog-worth](https://github.com/liudon/blog-worth)**

---

## 测一测你的博客值多少钱

打开页面，直接输入博客网址。

{{< figure src="worth-home.png" caption="Blog Worth 首页，输入博客网址就能开始估价或发起对战" align="center" >}}

程序会自动解析博客的公开文章数据，结合写作跨度、文章数量、字数规模和更新频率等维度给出一份透明的身价估算，并生成可分享的结果页。

{{< figure src="worth-result.png" caption="流动（liudon.com）的博客估价结果页" align="center" >}}

除了单人估价，还支持把两个博客拉到一起发起**双人 PK 对战**，也可以选择加入**实时排行榜**看看自己在独立博客圈里的位置。更多彩蛋和细节，等你自己去点开试试。

---

## 项目介绍

项目代码已按 MIT 协议开源在 [github.com/liudon/blog-worth](https://github.com/liudon/blog-worth)，整体延续了 Blog Wrapped 的轻量架构：

- **纯基于公开信息解析**：自动探测博客公开的 RSS / Atom / JSON Feed、Sitemap、搜索索引和归档页，不要求登录或站长接入；
- **零依赖、无独立数据库**：前端纯原生 HTML / CSS / ES Modules 实现，后端跑在 Cloudflare Workers + KV 上；
- **分批回源与实时榜单**：在 Workers 子请求配额内优先并发采集，超出配额的近一年文章通过签名接口分批补全；分享链接与榜单默认走 24 小时缓存，通过输入框重新提交估价在 1 分钟后即可刷新；加入排行榜后会实时更新并计算全站真实排名。

想自己搭一份的话，Fork 仓库后在 Cloudflare Workers 部署即可：

1. 创建一个 KV Namespace，记录 `Namespace ID`；
2. 构建配置中部署命令设为 `node scripts/cf-deploy.mjs`；
3. 在环境变量里填入必填的 `WORTH_CACHE_KV_ID` 与 `SIGNING_SECRET`（至少 16 位随机字符串），以及可选的 `SITE_DOMAIN`、`WRAPPED_URL`、`RANKING_LIMIT`、`EXAMPLE_BLOGS`、`SPONSORS`、`SPONSOR_CONTACT` 等配置。

本地装有 Node.js 的话，克隆下来直接 `npm run dev` 就能启动预览。

---

各位博主，快来 [blog-worth.liudon.xyz](https://blog-worth.liudon.xyz) 测测自己的博客值多少钱吧。

如果有抓取不准或打不开的站点，欢迎在评论区反馈。
