---
title: "关于"
description: "关于本站的一切。"
date: 2019-01-10T14:11:09+08:00
lastmod: 2026-12-17T15:44:47+08:00
show_meta: false
show_pagination: false
---

## 关于作者

八零后，中年码农一枚。

自 2010 年来京，北漂至今，无所大成。

自幼学习尚可，父母对我期望颇高，小学三年级送入私立学校开始住宿生活，初中回到老家学校走读。

高中又开始恢复住宿生活，直至大学毕业工作，常年漂泊在外。

不断地从一个地方到另一个地方，愈发有了一种感觉：

> 生活就是一个流动的过程。

而我的名字又和流动发音一样，于是在 2011 年注册了 `liudon.org` 域名，正式开启了我的博客生涯。

后来经历过一次 [`liudon.org` 域名被盗找回](https://www.liudon.org/1255.html)的波折，又陆续添了 `liudon.xyz`，直到 2022 年才终于如愿[拿下心心念念的 `liudon.com`](/posts/%E5%8D%81%E4%B8%80%E5%B9%B4%E7%9A%84%E7%AD%89%E5%BE%85%E7%BB%88%E4%BA%8E%E6%8B%BF%E5%88%B0%E4%BA%86liudon.com%E5%9F%9F%E5%90%8D/)。原来的 `liudon.org` 老博客目前已归档，不再更新。

博客主要用于分享开发实践、记录个人生活，欢迎通过 RSS 订阅：`https://liudon.com/index.xml`

你也可以通过以下方式联系或找到我：

- Email：[i@liudon.org](mailto:i@liudon.org)
- X：[@_liudon](https://x.com/_liudon)

## 博客架构

本站使用 Hugo 生成静态页面，源码托管在 GitHub，通过 GitHub Actions 自动构建并同步分发至海外 Cloudflare Pages、国内 VPS 静态源站与 IPFS。

主站 `liudon.com` 访问通过 DNSPod 做国内/海外双线路解析，国内走腾讯云 CDN 就近加速并回源国内 VPS，海外直连 Cloudflare Pages；`liudon.xyz` 则指向 IPFS 节点，作为去中心化持久访问入口。

![博客整体架构图](blog-architecture.png)

经过一系列的优化折腾，博客当前已经可以做到秒开，完整的加速方案整理在[《静态博客全链路加速实战》](/guides/blog-acceleration/)，建站与部署维护记录见[《Hugo 博客搭建、部署与维护》](/guides/hugo-blog/)。

## 版权声明

- **原创归属**：本博客的所有内容（包括但不限于文字、图片、音频、视频等），除特别注明出处外，均为本人原创，版权归本人所有。
- **转载限制**：**本人保留所有权利，禁止任何形式的未授权转载、洗稿、摘编、采集或用于商业用途。** 如需转载或合作，请先通过邮件联系获取授权。

## 支持作者

如果我的文章帮到了你，不妨请我喝杯咖啡。

创作不易，感谢支持！

{{< cards >}}
{{< figure src="wechat-qr.png" alt="微信赞赏码" caption="微信" align="center" >}}
{{< figure src="alipay-qr.png" alt="支付宝赞赏码" caption="支付宝" align="center" >}}
{{< /cards >}}
