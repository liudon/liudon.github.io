---
title: "How to Use Google Indexing API to Speed Up Blog Indexing with GitHub Actions"
date: 2023-10-27T19:32:24+08:00
lastmod: 2026-12-22T00:00:00+08:00
draft: false
description: "Step-by-step guide to setting up the Google Web Search Indexing API with a service account, Google Search Console, and GitHub Actions to notify Google automatically on every blog deploy."
tags:
  - "google"
  - "github"
  - "Hugo"
keywords:
  - "Google Indexing API"
  - "Google Indexing API for blog"
  - "speed up blog indexing"
  - "GitHub Actions"
  - "Google Search Console"
  - "Hugo SEO"
---

For a new site, getting search engines to index your content as quickly as possible is always a top priority.

In this guide, we'll walk through using the `Google Indexing API` with `GitHub Actions` to automatically notify Google to crawl your pages whenever your blog is deployed.

Steps:

1. Request `Google API` credentials

   Open the [Google Cloud Console](https://console.cloud.google.com/). If you don't have a project yet, click the project selector and create a new one.

   ![Create a new Google Cloud project](20231027193906.png)

   Select your project, go to `IAM & Admin` -> `Service Accounts`, and click to create a new service account.

   ![Create a new service account](20231027194257.png)

   ```text
   Service account name: Choose any name you like
   Service account ID: Auto-generated, no need to change
   Role: Owner
   ```

   Fill in the details and finish creating the service account.

   ![Service account created](20231027194753.png)

   No key is created by default. Copy the service account's email address — you'll need it in the next step.

   Click the three-dots menu next to the service account and select `Manage keys`.

   Click `Add Key` -> `Create new key`, choose `JSON`, and click `Create` to download the credentials file. You'll use its contents later.

   Go back to the home page, open `APIs & Services` -> `Enable APIs & Services`, search for `Indexing`, select `Web Search Indexing API`, and enable it.

2. Link the service account to `Google Search Console`

   Open [Google Search Console](https://search.google.com/) and select your site.

   Go to `Settings` -> `Users and permissions`, then click `Add user`.

   ![Add the service account as an owner in Google Search Console](202310280923031.png)

   ```text
   Email address: Paste the service account email from step 1
   Permission: Owner
   ```

3. Configure `GitHub Actions`

   - Add a repository secret named `GOOGLE_INDEXING_API_TOKEN` and paste the contents of the JSON key file downloaded in step 1.

   - Edit your workflow file and add the following step:

   ```yaml
   - name: easyindex
     run: |
       echo '${{ secrets.GOOGLE_INDEXING_API_TOKEN }}' > ./credentials.json

       touch ./url.csv
       echo "\"notification_type\",\"url\"" >> ./url.csv # Headers line
       echo "\"URL_UPDATED\",\"https://liudon.com/\"" >> ./url.csv # Replace with your blog homepage URL
       echo "\"URL_UPDATED\",\"https://liudon.com/sitemap.xml\"" >> ./url.csv # Replace with your sitemap URL

       curl -s -L https://github.com/usk81/easyindex-cli/releases/download/v1.0.6/easyindex-cli_1.0.6_linux_amd64.tar.gz | tar xz
       chmod +x ./easyindex-cli
       ./easyindex-cli google -d -c ./url.csv
   ```

   ![GitHub Actions easyindex execution result](20231027200238.png)
