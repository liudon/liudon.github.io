import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

const SITE_HOST = "liudon.com";
const SITE_ORIGIN = `https://${SITE_HOST}`;
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const MAX_BATCH_SIZE = 10_000;
const KEY_RE = /^[a-zA-Z0-9-]{8,128}$/;

function writeSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, lines.join("\n") + "\n", "utf8");
}

function loadAndValidateKey(keyFile) {
  if (!existsSync(keyFile)) {
    throw new Error(`IndexNow key file not found: ${keyFile}`);
  }
  const key = path.basename(keyFile, ".txt");
  if (!KEY_RE.test(key)) {
    throw new Error(`Invalid IndexNow key filename: ${path.basename(keyFile)}`);
  }
  const content = readFileSync(keyFile, "utf8").trim();
  if (content !== key) {
    throw new Error(`IndexNow key file content does not match filename key (${key})`);
  }
  return key;
}

function loadUrls(planFile) {
  if (!existsSync(planFile)) {
    return { missing: true, urls: [] };
  }
  const plan = JSON.parse(readFileSync(planFile, "utf8"));
  const raw = Array.isArray(plan?.indexNowUrls) ? plan.indexNowUrls : [];
  const seen = new Set();
  const urls = [];
  for (const item of raw) {
    if (typeof item !== "string" || !item.startsWith(`${SITE_ORIGIN}/`)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    urls.push(item);
  }
  return { missing: false, urls };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const positional = args.filter((arg) => arg !== "--dry-run");
  const [planFile, keyFile] = positional;

  if (!planFile || !keyFile) {
    console.error("Usage: node indexnow-submit.mjs <planFile> <keyFile> [--dry-run]");
    process.exit(1);
  }

  const key = loadAndValidateKey(keyFile);
  const { missing, urls } = loadUrls(planFile);

  if (missing) {
    console.log(`Plan file not found (${planFile}); skipping IndexNow submission.`);
    writeSummary(["## IndexNow", "", `- Status: skipped (plan file missing: \`${planFile}\`)`, ""]);
    return;
  }

  if (urls.length === 0) {
    console.log("No indexable HTML URL changes detected; skipping IndexNow submission.");
    writeSummary(["## IndexNow", "", "- Status: skipped (no changed indexable HTML URLs)", ""]);
    return;
  }

  const keyLocation = `${SITE_ORIGIN}/${key}.txt`;
  const batches = [];
  for (let i = 0; i < urls.length; i += MAX_BATCH_SIZE) {
    batches.push(urls.slice(i, i + MAX_BATCH_SIZE));
  }

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          endpoint: INDEXNOW_ENDPOINT,
          host: SITE_HOST,
          keyLocation,
          totalUrls: urls.length,
          batchCount: batches.length,
          urlList: urls,
        },
        null,
        2,
      ),
    );
    return;
  }

  const statuses = [];
  for (let i = 0; i < batches.length; i += 1) {
    const urlList = batches[i];
    const payload = {
      host: SITE_HOST,
      key,
      keyLocation,
      urlList,
    };

    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });

    const bodyText = await res.text();
    statuses.push(res.status);
    console.log(`IndexNow batch ${i + 1}/${batches.length}: HTTP ${res.status} (${urlList.length} URL(s))`);

    if (res.status !== 200 && res.status !== 202) {
      console.error(`IndexNow submission failed: HTTP ${res.status}${bodyText ? ` - ${bodyText}` : ""}`);
      writeSummary([
        "## IndexNow",
        "",
        `- Status: failed (HTTP ${res.status})`,
        `- URLs attempted: ${urls.length}`,
        "",
      ]);
      process.exit(1);
    }
  }

  const sample = urls.slice(0, 10);
  const summaryLines = [
    "## IndexNow",
    "",
    `- Status: submitted (HTTP ${statuses.join(", ")})`,
    `- URLs: ${urls.length}`,
    ...sample.map((u) => `  - \`${u}\``),
  ];
  if (urls.length > sample.length) {
    summaryLines.push(`  - ... and ${urls.length - sample.length} more`);
  }
  summaryLines.push("");
  writeSummary(summaryLines);
}

main().catch((err) => {
  console.error("IndexNow submission error:", err?.message || err);
  process.exit(1);
});
