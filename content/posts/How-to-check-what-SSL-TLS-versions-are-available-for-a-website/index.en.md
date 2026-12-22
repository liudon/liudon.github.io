---
title: "How to Check Which SSL/TLS Versions a Website Supports with OpenSSL"
date: 2019-11-14T14:48:08+08:00
lastmod: 2026-12-22T00:00:00+08:00
draft: false
slug: "How-to-check-what-SSL-TLS-versions-are-available-for-a-website"
description: "Use openssl s_client commands to test whether a website or Nginx server supports TLS 1.0, TLS 1.1, TLS 1.2, or TLS 1.3."
tags:
  - "nginx"
  - "ssl"
keywords:
  - "check TLS version of website"
  - "SSL TLS versions"
  - "openssl s_client"
  - "TLS 1.2"
  - "TLS 1.3"
  - "Nginx SSL"
---

> Chrome 72 and newer deprecated TLS 1.0 and TLS 1.1, displaying warnings for sites still using them while not blocking access outright.

To fix this warning in Chrome, I upgraded the TLS versions configured on Nginx. Below is a quick reference for checking which SSL/TLS protocol versions a website supports using OpenSSL.

1. Check if TLSv1 is supported:

   ```sh
   openssl s_client -connect [ip or domain]:443 -tls1
   ```

2. Check if TLSv1.1 is supported:

   ```sh
   openssl s_client -connect [ip or domain]:443 -tls1_1
   ```

3. Check if TLSv1.2 is supported:

   ```sh
   openssl s_client -connect [ip or domain]:443 -tls1_2
   ```

4. Check if TLSv1.3 is supported:

   ```sh
   openssl s_client -connect [ip or domain]:443 -tls1_3
   ```

Reference: [How to check what SSL/TLS versions are available for a website?](https://support.plesk.com/hc/en-us/articles/115004991834-How-to-check-what-SSL-TLS-versions-are-available-for-a-website-)
