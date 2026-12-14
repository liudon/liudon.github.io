---
title: "Hugo 博客搭建、部署与维护"
description: "基于本站长期维护经验整理的 Hugo 博客基础建设与运维指南。涵盖主题改造、Cloudflare Pages / GitHub Pages / IPFS 部署、评论系统运维、收录变现与早期图片优化演进。"
ascii: "HUGO"
date: 2026-09-27T00:00:00+08:00
lastmod: 2026-12-14T22:55:00+08:00
weight: 2
show_meta: false
disable_comments: true
show_pagination: false
tree:
  - post: /posts/blog-refresh

  - name: "部署与托管"
    posts:
      - /posts/deploy blog to cloudflare pages
      - /posts/github-pages-deployment-tutorial
      - /posts/remove cloudflare's email-decode.min.js

  - name: "IPFS 部署与持久访问"
    posts:
      - /posts/deploy blog to ipfs
      - /posts/Replacing Cloudflare IPFS Gateway with Self-Hosted Gateway
      - /posts/keep-your-ipfs-site-online-with-filebase-ipns
      - /posts/github-actions-ipfs-dist-ipfs-tech

  - name: "评论系统运维"
    posts:
      - /posts/deploy twikoo on netlify
      - /posts/twikoo-2-netlify-cors
      - /posts/twikoo-jev-spam-detection
      - /posts/twikoo-comment-delay-post-submit

  - name: "SEO 与流量"
    posts:
      - /posts/How to use Google Indexing API to speed up blog indexing
      - /posts/my-google-adsense-approval-journey

  - name: "早期图片优化演进"
    posts:
      - /posts/fix blog cls
      - /posts/hugo auto generate image width and height
      - /posts/Responsive and optimized images with Hugo
      - /posts/Use AVIF to Optimize Images on Hugo
---

本博客使用 Hugo 生成静态页面，通过 GitHub Actions 同步分发至 Cloudflare Pages、国内 VPS 静态源站与 IPFS。

这份指南汇集了本站从搭建、主题改造、多平台部署到评论运维与收录变现的长期维护记录。

如果你想直接查看现行的**国内海外双线路加速、分层缓存、GA4 真实性能观测与国内自部署 Twikoo** 完整提速方案，请看独立专题：

→ [静态博客全链路加速实战](/guides/blog-acceleration/)
