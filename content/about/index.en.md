---
title: "About"
description: "Everything about this site."
date: 2019-01-10T14:11:09+08:00
lastmod: 2026-12-17T16:34:13+08:00
show_meta: false
show_pagination: false
---

## About the Author

Born in the 1980s, a mid-career software engineer.

I moved to Beijing in 2010 and have been drifting here ever since, still figuring things out.

Growing up, I did reasonably well in school and my parents had high hopes for me. Starting in third grade, I was sent to a private boarding school; in middle school, I went back home as a day student.

In high school, boarding life resumed — and all the way through college and into my career, I've spent most of my years away from home.

Moving constantly from one place to another gradually left me with a feeling:

> Life is a process of flowing.

Because my name sounds just like *liúdòng* ("flowing" in Chinese), I registered `liudon.org` in 2011 and began my blogging journey.

Along the way, I went through [having `liudon.org` stolen and recovering it](https://www.liudon.org/1255.html) (in Chinese), picked up `liudon.xyz`, and in 2022 finally [acquired `liudon.com` after an eleven-year wait](/posts/%E5%8D%81%E4%B8%80%E5%B9%B4%E7%9A%84%E7%AD%89%E5%BE%85%E7%BB%88%E4%BA%8E%E6%8B%BF%E5%88%B0%E4%BA%86liudon.com%E5%9F%9F%E5%90%8D/) (in Chinese). The old blog at `liudon.org` is now archived and no longer updated.

This blog is where I share hands-on engineering notes and slices of personal life. Feel free to subscribe via RSS: `https://liudon.com/en/index.xml`

You can also reach or find me here:

- Email: [i@liudon.org](mailto:i@liudon.org)
- X: [@_liudon](https://x.com/_liudon)

## Blog Architecture

This site is built with Hugo, hosted as source code on GitHub, and automatically built and distributed via GitHub Actions to Cloudflare Pages (overseas), a domestic VPS static origin (mainland China), and IPFS.

For visitor routing, the main domain `liudon.com` uses DNSPod geo-routing: traffic in China goes through Tencent Cloud CDN pulling from the domestic VPS origin, while overseas traffic connects directly to Cloudflare Pages. Meanwhile, `liudon.xyz` points to IPFS as a decentralized permanent access entry.

![Blog overall architecture diagram](blog-architecture.png)

After rounds of performance tuning, pages now load near-instantly. The full acceleration playbook is collected in [Full-Path Static Blog Performance Guide](/guides/blog-acceleration/) (in Chinese), and setup & maintenance notes live in [Hugo Blog Setup, Deployment & Maintenance](/guides/hugo-blog/) (in Chinese).

## Copyright

- **Ownership**: Unless otherwise noted, all content on this blog — including text, images, audio, and video — is original work created and owned by Liudon.
- **Restrictions**: **All rights reserved. Unauthorized reproduction, rewriting, scraping, or commercial use in any form is prohibited.** For republication or collaboration inquiries, please contact me via email in advance for permission.

## Support the Author

If my writing helped you out, feel free to buy me a coffee.

Writing takes time and care. Thank you for the support!

{{< cards >}}
{{< figure src="wechat-qr.png" alt="WeChat Tip QR Code" caption="WeChat" align="center" >}}
{{< figure src="alipay-qr.png" alt="Alipay Tip QR Code" caption="Alipay" align="center" >}}
{{< /cards >}}
