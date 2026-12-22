---
title: "How to Scrape Weibo on a Schedule Using GitHub Actions"
date: 2023-10-07T13:17:57+08:00
lastmod: 2026-12-22T00:00:00+08:00
draft: false
description: "Build a serverless Weibo scraper with GitHub Actions cron workflows and shell scripts to automatically archive Weibo posts into a Git repository."
tags:
  - "github"
  - "weibo"
keywords:
  - "weibo scraper"
  - "scrape weibo"
  - "GitHub Actions"
  - "Weibo archive"
  - "scheduled scraping"
---

#### Background

I follow several users on Weibo, such as [tk教主](https://weibo.com/u/1401527553) and [月风](https://weibo.com/u/1670659923).

Since some posts become unavailable after a while, I wanted a way to scrape Weibo posts on a schedule and archive them for backup.

#### Solution

**Overall approach: Use a `Scheduled` workflow in `GitHub Actions` to run a scraping shell script periodically, save the fetched content to files, and commit them back to the GitHub repository.**

1. Create a new repository, for example `weibo_archive`.

2. Add the scraping script — see the [full code on GitHub](https://github.com/Liudon/weibo_archive/blob/main/weibo_archive.sh).

   It uses two Weibo endpoints:

   ```text
   // Fetch the latest 10 posts for a user, returning each post ID (long posts may be truncated here)
   https://m.weibo.cn/api/container/getIndex?jumpfrom=weibocom&type=uid&value=$uid&containerid=107603$uid

   // Fetch the full text of a post by its ID
   https://m.weibo.cn/statuses/extend?id=$id
   ```

3. Configure environment variables.

   - Go to `Settings` -> `Developer Settings` -> `Personal access tokens` -> `Tokens (classic)`, create a new token, and copy its value.

   - Open the repository settings page from step 1, then click `Actions` under `Secrets and variables`:

     In the `Secrets` tab, create a new secret named `TOKEN` with the value copied above. In the `Variables` tab, create a new variable named `WEIBO_UIDS` containing the Weibo user IDs you want to scrape, separated by `|` for multiple users.

4. Add the scheduled workflow. Here is the complete YAML file:

   ```yaml
   # This is a basic workflow to help you get started with Actions

   name: CI

   # Controls when the workflow will run
   on:
     # Triggers the workflow on push or pull request events but only for the "main" branch
     push:
       branches: [ "main" ]
     pull_request:
       branches: [ "main" ]

     # Allows you to run this workflow manually from the Actions tab
     workflow_dispatch:
     schedule:
       - cron: '*/5 * * * *'

   # A workflow run is made up of one or more jobs that can run sequentially or in parallel
   jobs:
     # This workflow contains a single job called "build"
     build:
       # The type of runner that the job will run on
       runs-on: ubuntu-latest

       permissions:
         contents: write

       # Steps represent a sequence of tasks that will be executed as part of the job
       steps:
         # Checks-out your repository under $GITHUB_WORKSPACE, so your job can access it
         - uses: actions/checkout@v3

         # Runs a single command using the runners shell
         - name: archive weibo
           run: |
             chmod +x ./weibo_archive.sh
             ./weibo_archive.sh
           shell: bash
           env:
             weibo_uids: ${{ vars.weibo_uids }}

         # Runs a set of commands using the runners shell
         - name: Commit changes
           uses: EndBug/add-and-commit@v9
           env:
             github_token: ${{ secrets.TOKEN }}
             add: .
   ```

#### Result

After scraping, the archived posts are saved into separate files grouped by user ID.

![Result](20231007132025.png)

The only drawback of this approach is that `GitHub Actions` scheduled workflows have a minimum interval of 5 minutes and do not guarantee exact execution timing, so some posts may still be missed:

> Note: The schedule event can be delayed during periods of high loads of GitHub Actions workflow runs. High load times include the start of every hour. If the load is sufficiently high enough, some queued jobs may be dropped. To decrease the chance of delay, schedule your workflow to run at a different time of the hour.
