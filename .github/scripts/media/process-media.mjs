import sharp from "sharp";

import {
    access,
    copyFile,
    mkdir,
    readdir,
    rm,
    stat,
} from "node:fs/promises";

import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import path from "node:path";


// ============================================================
// Paths
// ============================================================

const ROOT = process.cwd();

const CONTENT_DIR =
    path.join(ROOT, "content/posts");

const CACHE_DIR =
    path.join(ROOT, ".cache/media");

const IMAGE_CACHE_DIR =
    path.join(CACHE_DIR, "images");

const VIDEO_CACHE_DIR =
    path.join(CACHE_DIR, "videos");

const FONT =
    path.join(
        ROOT,
        ".github/scripts/media/ArchitectsDaughter-Regular.ttf"
    );

const SCRIPT_FILE =
    fileURLToPath(import.meta.url);


// ============================================================
// Image configuration
// ============================================================

const IMAGE_MAX_WIDTH = 1080;

const RESPONSIVE_WIDTHS = [
    320,
    480,
    720,
    1080,
];


// fallback JPG

const JPEG_QUALITY = 82;


// WebP

const WEBP_PHOTO_QUALITY = 75;
const WEBP_PICTURE_QUALITY = 80;


// AVIF

const AVIF_PHOTO_QUALITY = 50;
const AVIF_PICTURE_QUALITY = 55;


// ============================================================
// Watermark
// ============================================================

const WATERMARK_TEXT =
    "@liudon\nhttps://liudon.com";

const WATERMARK_TEXT_SINGLELINE =
    "@liudon · https://liudon.com";

const WATERMARK_POINTSIZE = 48;

const WATERMARK_FLAT_HEIGHT = 200;

const WATERMARK_FLAT_POINTSIZE = 18;

const WATERMARK_MIN_POINTSIZE = 8;

const WATERMARK_LIGHT_LUMINANCE = 150;

const WATERMARK_HIGH_CONTRAST_STDEV = 45;

const WATERMARK_VERSION = 2;


// ============================================================
// Video configuration
// ============================================================

// 最大边 1280
//
// 横屏：
// 3840x2160 -> 1280x720
//
// 竖屏：
// 2160x3840 -> 720x1280

const VIDEO_MAX_EDGE = 1280;


// 平均码率高于 3500kbps 时压缩

const VIDEO_MAX_BITRATE_KBPS = 3500;


// H.264 CRF
//
// 23：质量和体积比较均衡

const VIDEO_CRF = 23;

const VIDEO_PRESET = "medium";


// 非 AAC 音频转换参数

const VIDEO_AUDIO_BITRATE = "128k";


// Poster

const POSTER_MAX_WIDTH = 1080;

const POSTER_QUALITY = 82;


// ============================================================
// Statistics
// ============================================================

let imageProcessed = 0;
let imageCached = 0;

let videoProcessed = 0;
let videoCached = 0;


// ============================================================
// Cache tracking
// ============================================================

const usedImageCaches = new Set();
const usedVideoCaches = new Set();


// ============================================================
// Basic utilities
// ============================================================

async function exists(file) {

    try {

        await access(file);

        return true;

    } catch {

        return false;
    }
}


async function sha256File(file) {

    return new Promise(
        (resolve, reject) => {

            const hash =
                createHash("sha256");

            const stream =
                createReadStream(file);

            stream.on(
                "data",
                chunk => hash.update(chunk)
            );

            stream.on(
                "error",
                reject
            );

            stream.on(
                "end",
                () => resolve(
                    hash.digest("hex")
                )
            );
        }
    );
}


function sha256String(value) {

    return createHash("sha256")
        .update(value)
        .digest("hex");
}


async function walk(dir) {

    const output = [];

    const entries =
        await readdir(
            dir,
            {
                withFileTypes: true,
            }
        );

    for (const entry of entries) {

        const full =
            path.join(
                dir,
                entry.name
            );

        if (entry.isDirectory()) {

            output.push(
                ...(await walk(full))
            );

        } else {

            output.push(full);
        }
    }

    return output;
}


// ============================================================
// Execute external command
// ============================================================

function run(
    command,
    args,
    {
        quiet = false,
    } = {}
) {

    return new Promise(
        (resolve, reject) => {

            const child =
                spawn(
                    command,
                    args,
                    {
                        stdio: [
                            "ignore",
                            "pipe",
                            "pipe",
                        ],
                    }
                );

            let stdout = "";
            let stderr = "";

            child.stdout.on(
                "data",
                data => {

                    stdout +=
                        data.toString();
                }
            );

            child.stderr.on(
                "data",
                data => {

                    stderr +=
                        data.toString();

                    if (!quiet) {

                        process.stderr.write(
                            data
                        );
                    }
                }
            );

            child.on(
                "error",
                reject
            );

            child.on(
                "close",
                code => {

                    if (code === 0) {

                        resolve({
                            stdout,
                            stderr,
                        });

                        return;
                    }

                    reject(
                        new Error(
                            `${command} failed with code ${code}\n${stderr}`
                        )
                    );
                }
            );
        }
    );
}


// ============================================================
// Image validation
// ============================================================

async function validateImage(
    file,
    expectedMediaType = null
) {

    if (!(await exists(file))) {

        return false;
    }

    try {

        const metadata =
            await sharp(file).metadata();

        if (
            !metadata.width ||
            !metadata.height
        ) {

            return false;
        }

        if (
            expectedMediaType &&
            metadata.mediaType !==
                expectedMediaType
        ) {

            return false;
        }

        return true;

    } catch {

        return false;
    }
}


// ============================================================
// Image orientation
// ============================================================

function getOrientedDimensions(metadata) {

    let width =
        metadata.width;

    let height =
        metadata.height;

    if (
        [
            5,
            6,
            7,
            8,
        ].includes(metadata.orientation)
    ) {

        [
            width,
            height,
        ] = [
            height,
            width,
        ];
    }

    return {
        width,
        height,
    };
}


// ============================================================
// Watermark
// ============================================================

function escapePangoMarkup(text) {

    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}


async function renderWatermarkText(
    text,
    color,
    alpha,
    pointSize,
    maxWidth
) {

    const markup =
        `<span foreground="${color}" alpha="${alpha}">` +
        escapePangoMarkup(text) +
        "</span>";

    return await sharp({
        text: {
            text:
                markup,

            font:
                `Architects Daughter ${pointSize}`,

            fontfile:
                FONT,

            width:
                maxWidth,

            align:
                "center",

            rgba:
                true,

            dpi:
                72,
        },
    })
        .png()
        .toBuffer({
            resolveWithObject: true,
        });
}


function measureRegionLuminance(
    data,
    imgW,
    imgH,
    channels,
    left,
    top,
    w,
    h
) {

    const x0 = Math.max(0, Math.min(imgW - 1, Math.round(left)));
    const y0 = Math.max(0, Math.min(imgH - 1, Math.round(top)));
    const x1 = Math.max(x0 + 1, Math.min(imgW, x0 + Math.round(w)));
    const y1 = Math.max(y0 + 1, Math.min(imgH, y0 + Math.round(h)));

    let sum = 0;
    let sumSq = 0;
    let count = 0;

    for (let y = y0; y < y1; y += 1) {

        const rowOff = y * imgW;

        for (let x = x0; x < x1; x += 1) {

            const idx = (rowOff + x) * channels;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            sum += lum;
            sumSq += lum * lum;
            count += 1;
        }
    }

    if (count === 0) {

        return {
            meanLum: 128,
            stdevLum: 0,
        };
    }

    const meanLum = sum / count;
    const variance = Math.max(0, sumSq / count - meanLum * meanLum);

    return {
        meanLum,
        stdevLum: Math.sqrt(variance),
    };
}


async function buildWatermarkOverlay(baseRaw) {

    const {
        width,
        height,
        channels,
    } = baseRaw.info;

    const isFlat =
        height < WATERMARK_FLAT_HEIGHT;

    const text =
        isFlat
            ? WATERMARK_TEXT_SINGLELINE
            : WATERMARK_TEXT;

    const margin =
        isFlat
            ? 2
            : Math.max(
                8,
                Math.min(
                    20,
                    Math.round(height * 0.025)
                )
            );

    const maxTextWidth =
        Math.max(
            1,
            width - 2 * margin
        );

    const availableH =
        Math.max(
            1,
            height - 2 * margin
        );

    const maxH =
        isFlat
            ? Math.max(
                1,
                Math.min(
                    availableH,
                    Math.max(
                        25,
                        Math.min(
                            28,
                            Math.round(height * 0.27)
                        )
                    )
                )
            )
            : Math.max(
                1,
                Math.min(
                    availableH,
                    Math.round(height * 0.22)
                )
            );

    let pointSize =
        isFlat
            ? WATERMARK_FLAT_POINTSIZE
            : WATERMARK_POINTSIZE;

    let probe =
        await renderWatermarkText(
            text,
            "#ffffff",
            "100%",
            pointSize,
            maxTextWidth
        );

    if (
        probe.info.height > maxH ||
        probe.info.width > maxTextWidth
    ) {

        const ratio = Math.min(
            maxH / probe.info.height,
            maxTextWidth / probe.info.width
        );

        const scaledPt = Math.max(
            WATERMARK_MIN_POINTSIZE,
            Math.floor(pointSize * ratio)
        );

        if (scaledPt < pointSize) {

            pointSize = scaledPt;

            probe =
                await renderWatermarkText(
                    text,
                    "#ffffff",
                    "100%",
                    pointSize,
                    maxTextWidth
                );
        }
    }

    while (
        pointSize > WATERMARK_MIN_POINTSIZE &&
        (
            probe.info.height > maxH ||
            probe.info.width > maxTextWidth
        )
    ) {

        pointSize -= 1;

        probe =
            await renderWatermarkText(
                text,
                "#ffffff",
                "100%",
                pointSize,
                maxTextWidth
            );
    }

    // Last-resort raster fallback only for extreme mini images that still
    // exceed bounds at WATERMARK_MIN_POINTSIZE.
    const needsFallbackResize =
        probe.info.height > maxH ||
        probe.info.width > maxTextWidth;

    const fitLayer = async (layer) => {

        if (!needsFallbackResize) {

            return layer;
        }

        return await sharp(layer.data)
            .resize({
                width: maxTextWidth,
                height: maxH,
                fit: "inside",
                withoutEnlargement: true,
            })
            .png()
            .toBuffer({
                resolveWithObject: true,
            });
    };

    const fittedProbe = await fitLayer(probe);
    const wmW = fittedProbe.info.width;
    const wmH = fittedProbe.info.height;

    const left = Math.max(
        0,
        Math.round((width - wmW) / 2)
    );

    const top = Math.max(
        0,
        height - wmH - margin
    );

    const {
        meanLum,
        stdevLum,
    } = measureRegionLuminance(
        baseRaw.data,
        width,
        height,
        channels,
        left,
        top,
        wmW,
        wmH
    );

    const isLight =
        meanLum >= WATERMARK_LIGHT_LUMINANCE;

    if (isLight) {

        const fgAlpha =
            pointSize < 20
                ? "70%"
                : "40%";

        const fgLayer = await fitLayer(
            await renderWatermarkText(
                text,
                "#000000",
                fgAlpha,
                pointSize,
                maxTextWidth
            )
        );

        if (stdevLum < WATERMARK_HIGH_CONTRAST_STDEV) {

            return {
                input: fgLayer.data,
                left,
                top,
            };
        }

        const haloLayer = await fitLayer(
            await renderWatermarkText(
                text,
                "#ffffff",
                "50%",
                pointSize,
                maxTextWidth
            )
        );

        const pad = Math.max(
            0,
            Math.min(
                4,
                Math.floor((width - fgLayer.info.width) / 2),
                Math.floor((height - fgLayer.info.height) / 2)
            )
        );

        const canvasW = fgLayer.info.width + pad * 2;
        const canvasH = fgLayer.info.height + pad * 2;
        const offset = pad >= 1 ? 1 : 0;

        const blurredHalo = await sharp({
            create: {
                width: canvasW,
                height: canvasH,
                channels: 4,
                background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
        })
            .composite([
                {
                    input: haloLayer.data,
                    left: pad + offset,
                    top: pad + offset,
                },
            ])
            .blur(0.8)
            .png()
            .toBuffer();

        const overlay = await sharp({
            create: {
                width: canvasW,
                height: canvasH,
                channels: 4,
                background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
        })
            .composite([
                {
                    input: blurredHalo,
                    left: 0,
                    top: 0,
                },
                {
                    input: fgLayer.data,
                    left: pad,
                    top: pad,
                },
            ])
            .png()
            .toBuffer();

        return {
            input: overlay,
            left: Math.max(0, Math.min(width - canvasW, left - pad)),
            top: Math.max(0, Math.min(height - canvasH, top - pad)),
        };
    }

    const fgAlpha =
        pointSize < 20
            ? "70%"
            : "50%";

    const fgLayer = await fitLayer(
        await renderWatermarkText(
            text,
            "#ffffff",
            fgAlpha,
            pointSize,
            maxTextWidth
        )
    );

    const shadowLayer = await fitLayer(
        await renderWatermarkText(
            text,
            "#000000",
            "28%",
            pointSize,
            maxTextWidth
        )
    );

    const pad = Math.max(
        0,
        Math.min(
            4,
            Math.floor((width - fgLayer.info.width) / 2),
            Math.floor((height - fgLayer.info.height) / 2)
        )
    );

    const canvasW = fgLayer.info.width + pad * 2;
    const canvasH = fgLayer.info.height + pad * 2;
    const offset = Math.min(pad, pointSize >= 36 ? 2 : 1);
    const blur = pointSize >= 36 ? 1.5 : 1.0;

    const blurredShadow = await sharp({
        create: {
            width: canvasW,
            height: canvasH,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
    })
        .composite([
            {
                input: shadowLayer.data,
                left: pad + offset,
                top: pad + offset,
            },
        ])
        .blur(blur)
        .png()
        .toBuffer();

    const overlay = await sharp({
        create: {
            width: canvasW,
            height: canvasH,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
    })
        .composite([
            {
                input: blurredShadow,
                left: 0,
                top: 0,
            },
            {
                input: fgLayer.data,
                left: pad,
                top: pad,
            },
        ])
        .png()
        .toBuffer();

    return {
        input: overlay,
        left: Math.max(0, Math.min(width - canvasW, left - pad)),
        top: Math.max(0, Math.min(height - canvasH, top - pad)),
    };
}


// ============================================================
// Restore image outputs
// ============================================================

async function copyHashedVariant(
    cachedFile,
    destPrefix,
    ext
) {

    const shortHash =
        (await sha256File(cachedFile))
            .slice(0, 8);

    await copyFile(
        cachedFile,
        `${destPrefix}.${shortHash}.${ext}`
    );
}


async function restoreImageOutputs(
    src,
    base,
    cacheDir,
    widths
) {

    // fallback 原图

    await copyFile(
        base,
        src
    );


    // responsive variants (fingerprinted filenames for immutable caching)

    for (const width of widths) {

        await copyHashedVariant(
            path.join(
                cacheDir,
                `${width}.webp`
            ),
            `${src}_${width}x`,
            "webp"
        );

        await copyHashedVariant(
            path.join(
                cacheDir,
                `${width}.avif`
            ),
            `${src}_${width}x`,
            "avif"
        );
    }
}


// ============================================================
// Process image
// ============================================================

async function processImage(
    src,
    scriptHash,
    fontHash
) {

    const ext =
        path.extname(src)
            .toLowerCase();

    const imageType =
        ext === ".png"
            ? "picture"
            : "photo";

    const webpQuality =
        imageType === "photo"
            ? WEBP_PHOTO_QUALITY
            : WEBP_PICTURE_QUALITY;

    const avifQuality =
        imageType === "photo"
            ? AVIF_PHOTO_QUALITY
            : AVIF_PICTURE_QUALITY;


    // --------------------------------------------------------
    // Source metadata
    // --------------------------------------------------------

    const metadata =
        await sharp(src).metadata();

    const oriented =
        getOrientedDimensions(
            metadata
        );

    const targetWidth =
        Math.min(
            IMAGE_MAX_WIDTH,
            oriented.width
        );


    // --------------------------------------------------------
    // Cache hash
    // --------------------------------------------------------

    const sourceHash =
        await sha256File(src);

    const config =
        JSON.stringify({
            type:
                "image",

            sourceHash,

            scriptHash,

            fontHash,

            IMAGE_MAX_WIDTH,

            RESPONSIVE_WIDTHS,

            JPEG_QUALITY,

            webpQuality,

            avifQuality,

            WATERMARK_TEXT,

            WATERMARK_TEXT_SINGLELINE,

            WATERMARK_POINTSIZE,

            WATERMARK_FLAT_HEIGHT,

            WATERMARK_FLAT_POINTSIZE,

            WATERMARK_LIGHT_LUMINANCE,

            WATERMARK_HIGH_CONTRAST_STDEV,

            WATERMARK_VERSION,
        });

    const hash =
        sha256String(config);

    usedImageCaches.add(hash);

    const cacheDir =
        path.join(
            IMAGE_CACHE_DIR,
            hash
        );

    await mkdir(
        cacheDir,
        {
            recursive: true,
        }
    );


    // --------------------------------------------------------
    // Widths
    //
    // 1080 -> 320 / 480 / 720 / 1080
    // 900  -> 320 / 480 / 720 / 900
    // 600  -> 320 / 480 / 600
    // --------------------------------------------------------

    const widths = [
        ...RESPONSIVE_WIDTHS.filter(
            width =>
                width <= targetWidth
        ),
        targetWidth,
    ];

    const finalWidths =
        [...new Set(widths)]
            .sort(
                (a, b) =>
                    a - b
            );


    const base =
        path.join(
            cacheDir,
            `source${ext}`
        );


    // --------------------------------------------------------
    // Cache validation
    // --------------------------------------------------------

    let cacheOK =
        await validateImage(base);

    if (cacheOK) {

        for (const width of finalWidths) {

            const webp =
                path.join(
                    cacheDir,
                    `${width}.webp`
                );

            const avif =
                path.join(
                    cacheDir,
                    `${width}.avif`
                );

            if (
                !(await validateImage(
                    webp,
                    "image/webp"
                )) ||
                !(await validateImage(
                    avif,
                    "image/avif"
                ))
            ) {

                cacheOK = false;

                break;
            }
        }
    }


    // --------------------------------------------------------
    // Cache hit
    // --------------------------------------------------------

    if (cacheOK) {

        console.log(
            `CACHE IMAGE   ${path.relative(ROOT, src)}`
        );

        await restoreImageOutputs(
            src,
            base,
            cacheDir,
            finalWidths
        );

        imageCached++;

        return;
    }


    // --------------------------------------------------------
    // Cache miss
    // --------------------------------------------------------

    console.log();
    console.log(
        `PROCESS IMAGE ${path.relative(ROOT, src)}`
    );

    await rm(
        cacheDir,
        {
            recursive: true,
            force: true,
        }
    );

    await mkdir(
        cacheDir,
        {
            recursive: true,
        }
    );


    // --------------------------------------------------------
    // Calculate final base dimensions
    // --------------------------------------------------------

    const scale =
        targetWidth /
        oriented.width;

    const targetHeight =
        Math.max(
            1,
            Math.round(
                oriented.height * scale
            )
        );


    // --------------------------------------------------------
    // Generate fallback/base
    // --------------------------------------------------------

    // Keep a lossless, watermarked pixel buffer. Each output format is
    // encoded independently, without inheriting JPEG fallback artifacts.
    const baseRaw = await
        sharp(src)
            .rotate()
            .resize({
                width:
                    IMAGE_MAX_WIDTH,

                withoutEnlargement:
                    true,

                fit:
                    "inside",
            })
            .toColourspace(
                "srgb"
            )
            .raw()
            .toBuffer({ resolveWithObject: true });

    const watermarkOverlay =
        await buildWatermarkOverlay(
            baseRaw
        );

    const prepared = await
        sharp(baseRaw.data, {
            raw: {
                width: baseRaw.info.width,
                height: baseRaw.info.height,
                channels: baseRaw.info.channels,
            },
        })
            .composite([
                watermarkOverlay,
            ])
            .raw()
            .toBuffer({ resolveWithObject: true });

    const fromPrepared = () => sharp(prepared.data, {
        raw: {
            width: prepared.info.width,
            height: prepared.info.height,
            channels: prepared.info.channels,
        },
    });

    let pipeline = fromPrepared();


    if (ext === ".png") {

        pipeline =
            pipeline.png({
                compressionLevel:
                    9,

                adaptiveFiltering:
                    true,
            });

    } else {

        pipeline =
            pipeline.jpeg({
                quality:
                    JPEG_QUALITY,

                progressive:
                    true,

                optimiseCoding:
                    true,
            });
    }


    await pipeline.toFile(base);


    if (!(await validateImage(base))) {

        throw new Error(
            `Invalid processed image: ${src}`
        );
    }


    // --------------------------------------------------------
    // Get actual width
    // --------------------------------------------------------

    const baseMetadata =
        await sharp(base).metadata();

    const actualWidth =
        baseMetadata.width;


    const actualWidths = [
        ...RESPONSIVE_WIDTHS.filter(
            width =>
                width <= actualWidth
        ),
        actualWidth,
    ];

    const outputWidths =
        [...new Set(actualWidths)]
            .sort(
                (a, b) =>
                    a - b
            );


    // --------------------------------------------------------
    // WebP + AVIF
    // --------------------------------------------------------

    for (const width of outputWidths) {

        console.log(
            `        generate ${width}w`
        );

        const webp =
            path.join(
                cacheDir,
                `${width}.webp`
            );

        const avif =
            path.join(
                cacheDir,
                `${width}.avif`
            );


        await fromPrepared()
            .resize({
                width,

                withoutEnlargement:
                    true,
            })
            .webp({
                quality:
                    webpQuality,

                effort:
                    6,

                preset:
                    imageType,
            })
            .toFile(webp);


        await fromPrepared()
            .resize({
                width,

                withoutEnlargement:
                    true,
            })
            .avif({
                quality:
                    avifQuality,

                effort:
                    5,

                chromaSubsampling:
                    imageType === "photo"
                        ? "4:2:0"
                        : "4:4:4",
            })
            .toFile(avif);


        if (
            !(await validateImage(
                webp,
                "image/webp"
            ))
        ) {

            throw new Error(
                `Invalid WebP: ${webp}`
            );
        }


        if (
            !(await validateImage(
                avif,
                "image/avif"
            ))
        ) {

            throw new Error(
                `Invalid AVIF: ${avif}`
            );
        }
    }


    await restoreImageOutputs(
        src,
        base,
        cacheDir,
        outputWidths
    );


    // --------------------------------------------------------
    // Stats
    // --------------------------------------------------------

    const largestWidth =
        outputWidths.at(-1);

    const baseStat =
        await stat(base);

    const webpStat =
        await stat(
            path.join(
                cacheDir,
                `${largestWidth}.webp`
            )
        );

    const avifStat =
        await stat(
            path.join(
                cacheDir,
                `${largestWidth}.avif`
            )
        );


    console.log(
        `        size     : ${baseMetadata.width}x${baseMetadata.height}`
    );

    console.log(
        `        variants : ${outputWidths.join(",")}`
    );

    console.log(
        `        base     : ${(baseStat.size / 1024).toFixed(1)} KB`
    );

    console.log(
        `        webp max : ${(webpStat.size / 1024).toFixed(1)} KB`
    );

    console.log(
        `        avif max : ${(avifStat.size / 1024).toFixed(1)} KB`
    );


    imageProcessed++;
}


// ============================================================
// FFprobe
// ============================================================

async function probeVideo(file) {

    const result =
        await run(
            "ffprobe",
            [
                "-v",
                "error",

                "-show_entries",
                "format=duration,bit_rate:stream=codec_type,codec_name,width,height,pix_fmt",

                "-of",
                "json",

                file,
            ],
            {
                quiet: true,
            }
        );

    return JSON.parse(
        result.stdout
    );
}


// ============================================================
// Validate processed video
// ============================================================

async function validateVideo(file) {

    if (!(await exists(file))) {

        return false;
    }

    try {

        const probe =
            await probeVideo(file);

        const video =
            probe.streams.find(
                stream =>
                    stream.codec_type ===
                    "video"
            );

        if (!video) {

            return false;
        }

        if (
            video.codec_name !== "h264"
        ) {

            return false;
        }

        if (
            video.pix_fmt !== "yuv420p"
        ) {

            return false;
        }

        if (
            Math.max(
                Number(video.width || 0),
                Number(video.height || 0)
            ) >
            VIDEO_MAX_EDGE
        ) {

            return false;
        }

        return true;

    } catch {

        return false;
    }
}


// ============================================================
// Process MP4
// ============================================================

async function processVideo(
    src,
    scriptHash
) {

    const sourceStat =
        await stat(src);

    const sourceHash =
        await sha256File(src);

    const probe =
        await probeVideo(src);


    const video =
        probe.streams.find(
            stream =>
                stream.codec_type ===
                "video"
        );

    const audio =
        probe.streams.find(
            stream =>
                stream.codec_type ===
                "audio"
        );


    if (!video) {

        throw new Error(
            `Video stream not found: ${src}`
        );
    }


    const width =
        Number(video.width || 0);

    const height =
        Number(video.height || 0);

    const duration =
        Number(
            probe.format.duration || 0
        );


    // --------------------------------------------------------
    // Calculate bitrate
    // --------------------------------------------------------

    let bitrateKbps =
        Number(
            probe.format.bit_rate || 0
        ) / 1000;


    // 某些 MP4 没有 bit_rate，
    // 用文件大小 / 时长估算。

    if (
        bitrateKbps <= 0 &&
        duration > 0
    ) {

        bitrateKbps =
            (
                sourceStat.size *
                8 /
                duration /
                1000
            );
    }


    // --------------------------------------------------------
    // Decide transcode
    // --------------------------------------------------------

    const transcodeVideo =
        video.codec_name !== "h264" ||

        video.pix_fmt !== "yuv420p" ||

        Math.max(
            width,
            height
        ) > VIDEO_MAX_EDGE ||

        (
            bitrateKbps > 0 &&
            bitrateKbps >
                VIDEO_MAX_BITRATE_KBPS
        );


    const transcodeAudio =
        Boolean(
            audio &&
            audio.codec_name !== "aac"
        );


    // --------------------------------------------------------
    // Cache hash
    // --------------------------------------------------------

    const config =
        JSON.stringify({
            type:
                "video",

            sourceHash,

            scriptHash,

            VIDEO_MAX_EDGE,

            VIDEO_MAX_BITRATE_KBPS,

            VIDEO_CRF,

            VIDEO_PRESET,

            VIDEO_AUDIO_BITRATE,

            POSTER_MAX_WIDTH,

            POSTER_QUALITY,

            RESPONSIVE_WIDTHS,

            AVIF_PHOTO_QUALITY,

            transcodeVideo,

            transcodeAudio,
        });


    const hash =
        sha256String(config);

    usedVideoCaches.add(hash);

    const cacheDir =
        path.join(
            VIDEO_CACHE_DIR,
            hash
        );

    const outputVideo =
        path.join(
            cacheDir,
            "video.mp4"
        );

    const poster =
        path.join(
            cacheDir,
            "poster.webp"
        );


    await mkdir(
        cacheDir,
        {
            recursive: true,
        }
    );


    // --------------------------------------------------------
    // Cache hit
    // --------------------------------------------------------

    let videoCacheOK =
        await validateVideo(outputVideo) &&
        await validateImage(
            poster,
            "image/webp"
        );

    let cachedPosterWidths = [];

    if (videoCacheOK) {

        const posterMeta =
            await sharp(poster).metadata();

        const posterWidth =
            posterMeta.width;

        cachedPosterWidths =
            [
                ...new Set([
                    ...RESPONSIVE_WIDTHS.filter(
                        w => w <= posterWidth
                    ),
                    posterWidth,
                ]),
            ].sort((a, b) => a - b);

        for (const w of cachedPosterWidths) {

            const wWebp =
                path.join(
                    cacheDir,
                    `poster-${w}.webp`
                );

            const wAvif =
                path.join(
                    cacheDir,
                    `poster-${w}.avif`
                );

            if (
                !(await validateImage(
                    wWebp,
                    "image/webp"
                )) ||
                !(await validateImage(
                    wAvif,
                    "image/avif"
                ))
            ) {

                videoCacheOK = false;

                break;
            }
        }
    }

    if (videoCacheOK) {

        console.log(
            `CACHE VIDEO   ${path.relative(ROOT, src)}`
        );

        await copyFile(
            outputVideo,
            src
        );

        await copyFile(
            poster,
            `${src}.poster.webp`
        );

        for (const w of cachedPosterWidths) {

            await copyHashedVariant(
                path.join(
                    cacheDir,
                    `poster-${w}.webp`
                ),
                `${src}.poster.webp_${w}x`,
                "webp"
            );

            await copyHashedVariant(
                path.join(
                    cacheDir,
                    `poster-${w}.avif`
                ),
                `${src}.poster.webp_${w}x`,
                "avif"
            );
        }

        videoCached++;

        return;
    }


    // --------------------------------------------------------
    // Cache miss
    // --------------------------------------------------------

    console.log();
    console.log(
        `PROCESS VIDEO ${path.relative(ROOT, src)}`
    );

    console.log(
        `        video    : ${video.codec_name}`
    );

    console.log(
        `        pix_fmt  : ${video.pix_fmt}`
    );

    console.log(
        `        audio    : ${audio?.codec_name || "none"}`
    );

    console.log(
        `        size     : ${width}x${height}`
    );

    console.log(
        `        bitrate  : ${bitrateKbps.toFixed(0)} kbps`
    );

    console.log(
        `        duration : ${duration.toFixed(1)} sec`
    );


    await rm(
        cacheDir,
        {
            recursive: true,
            force: true,
        }
    );

    await mkdir(
        cacheDir,
        {
            recursive: true,
        }
    );


    // --------------------------------------------------------
    // FFmpeg
    // --------------------------------------------------------

    const args = [
        "-hide_banner",
        "-loglevel",
        "warning",

        "-y",

        "-i",
        src,

        "-map",
        "0:v:0",

        "-map",
        "0:a?",

        "-map_metadata",
        "0",
    ];


    // --------------------------------------------------------
    // Video codec
    // --------------------------------------------------------

    if (transcodeVideo) {

        args.push(
            "-vf",
            `scale=w='min(iw,${VIDEO_MAX_EDGE})':h='min(ih,${VIDEO_MAX_EDGE})':force_original_aspect_ratio=decrease:force_divisible_by=2`,

            "-c:v",
            "libx264",

            "-preset",
            VIDEO_PRESET,

            "-crf",
            String(VIDEO_CRF),

            "-pix_fmt",
            "yuv420p"
        );

    } else {

        args.push(
            "-c:v",
            "copy"
        );
    }


    // --------------------------------------------------------
    // Audio codec
    // --------------------------------------------------------

    if (audio) {

        if (transcodeAudio) {

            args.push(
                "-c:a",
                "aac",

                "-b:a",
                VIDEO_AUDIO_BITRATE
            );

        } else {

            args.push(
                "-c:a",
                "copy"
            );
        }
    }


    // --------------------------------------------------------
    // MP4 fast start
    //
    // 把 moov atom 放文件前部，
    // 浏览器不用等下载完整视频才能开始播放。
    // --------------------------------------------------------

    args.push(
        "-movflags",
        "+faststart",

        outputVideo
    );


    if (transcodeVideo) {

        console.log(
            "        mode     : transcode"
        );

    } else if (transcodeAudio) {

        console.log(
            "        mode     : audio transcode"
        );

    } else {

        console.log(
            "        mode     : remux"
        );
    }


    await run(
        "ffmpeg",
        args
    );


    // --------------------------------------------------------
    // Validate video
    // --------------------------------------------------------

    if (!(await validateVideo(outputVideo))) {

        throw new Error(
            `Invalid generated video: ${src}`
        );
    }


    // --------------------------------------------------------
    // Poster frame
    //
    // 取视频 10% 位置，
    // 最大不超过第 3 秒。
    // --------------------------------------------------------

    const posterTime =
        duration > 0
            ? Math.min(
                3,
                duration * 0.1
            )
            : 0;


    const frame =
        path.join(
            cacheDir,
            "poster-frame.png"
        );


    await run(
        "ffmpeg",
        [
            "-hide_banner",
            "-loglevel",
            "error",

            "-y",

            "-i",
            outputVideo,

            "-ss",
            posterTime.toFixed(3),

            "-frames:v",
            "1",

            "-an",

            frame,
        ]
    );


    if (!(await validateImage(frame))) {

        throw new Error(
            `Failed to generate video poster: ${src}`
        );
    }


    // --------------------------------------------------------
    // Poster -> WebP
    // --------------------------------------------------------

    await sharp(frame)
        .resize({
            width:
                POSTER_MAX_WIDTH,

            withoutEnlargement:
                true,
        })
        .webp({
            quality:
                POSTER_QUALITY,

            effort:
                6,
        })
        .toFile(poster);


    if (
        !(await validateImage(
            poster,
            "image/webp"
        ))
    ) {

        throw new Error(
            `Invalid poster: ${poster}`
        );
    }


    // --------------------------------------------------------
    // Responsive poster variants (WebP + AVIF)
    // --------------------------------------------------------

    const posterMeta =
        await sharp(poster).metadata();

    const posterWidth =
        posterMeta.width;

    const posterWidths =
        [
            ...new Set([
                ...RESPONSIVE_WIDTHS.filter(
                    w => w <= posterWidth
                ),
                posterWidth,
            ]),
        ].sort((a, b) => a - b);

    for (const w of posterWidths) {

        const wWebp =
            path.join(
                cacheDir,
                `poster-${w}.webp`
            );

        const wAvif =
            path.join(
                cacheDir,
                `poster-${w}.avif`
            );

        await sharp(frame)
            .resize({
                width: w,
                withoutEnlargement: true,
            })
            .webp({
                quality: POSTER_QUALITY,
                effort: 6,
            })
            .toFile(wWebp);

        await sharp(frame)
            .resize({
                width: w,
                withoutEnlargement: true,
            })
            .avif({
                quality: AVIF_PHOTO_QUALITY,
                effort: 4,
            })
            .toFile(wAvif);

        if (
            !(await validateImage(
                wWebp,
                "image/webp"
            )) ||
            !(await validateImage(
                wAvif,
                "image/avif"
            ))
        ) {

            throw new Error(
                `Invalid responsive poster (${w}px): ${src}`
            );
        }
    }


    await rm(
        frame,
        {
            force: true,
        }
    );


    // --------------------------------------------------------
    // Copy back into Hugo page bundle
    // --------------------------------------------------------

    await copyFile(
        outputVideo,
        src
    );

    await copyFile(
        poster,
        `${src}.poster.webp`
    );

    for (const w of posterWidths) {

        await copyHashedVariant(
            path.join(
                cacheDir,
                `poster-${w}.webp`
            ),
            `${src}.poster.webp_${w}x`,
            "webp"
        );

        await copyHashedVariant(
            path.join(
                cacheDir,
                `poster-${w}.avif`
            ),
            `${src}.poster.webp_${w}x`,
            "avif"
        );
    }


    // --------------------------------------------------------
    // Stats
    // --------------------------------------------------------

    const outputStat =
        await stat(outputVideo);

    const posterStat =
        await stat(poster);


    console.log(
        `        input    : ${(sourceStat.size / 1024 / 1024).toFixed(2)} MB`
    );

    console.log(
        `        output   : ${(outputStat.size / 1024 / 1024).toFixed(2)} MB`
    );

    console.log(
        `        poster   : ${(posterStat.size / 1024).toFixed(1)} KB`
    );


    videoProcessed++;
}


// ============================================================
// Prune obsolete per-file cache
// ============================================================

async function pruneCache(
    dir,
    used
) {

    if (!(await exists(dir))) {

        return;
    }

    const entries =
        await readdir(
            dir,
            {
                withFileTypes: true,
            }
        );


    for (const entry of entries) {

        if (!entry.isDirectory()) {

            continue;
        }


        if (!used.has(entry.name)) {

            console.log(
                `PRUNE CACHE   ${path.relative(ROOT, path.join(dir, entry.name))}`
            );

            await rm(
                path.join(
                    dir,
                    entry.name
                ),
                {
                    recursive: true,
                    force: true,
                }
            );
        }
    }
}


// ============================================================
// Main
// ============================================================

async function main() {

    await mkdir(
        IMAGE_CACHE_DIR,
        {
            recursive: true,
        }
    );

    await mkdir(
        VIDEO_CACHE_DIR,
        {
            recursive: true,
        }
    );


    if (!(await exists(FONT))) {

        throw new Error(
            `Watermark font not found: ${FONT}`
        );
    }


    const scriptHash =
        await sha256File(
            SCRIPT_FILE
        );

    const fontHash =
        await sha256File(
            FONT
        );


    // --------------------------------------------------------
    // Runtime info
    // --------------------------------------------------------

    const ffmpegVersion =
        await run(
            "ffmpeg",
            [
                "-version",
            ],
            {
                quiet: true,
            }
        );


    console.log(
        "========================================"
    );

    console.log(
        "Media environment"
    );

    console.log(
        "========================================"
    );

    console.log(
        `Sharp   : ${sharp.versions.sharp}`
    );

    console.log(
        `libvips : ${sharp.versions.vips}`
    );

    console.log(
        `FFmpeg  : ${ffmpegVersion.stdout.split("\n")[0]}`
    );

    console.log();


    // --------------------------------------------------------
    // Find sources
    // --------------------------------------------------------

    const files =
        await walk(
            CONTENT_DIR
        );


    const images =
        files.filter(file => {

            const ext =
                path.extname(file)
                    .toLowerCase();

            return [
                ".jpg",
                ".jpeg",
                ".png",
            ].includes(ext);
        });


    const videos =
        files.filter(file => {

            return (
                path.extname(file)
                    .toLowerCase() ===
                ".mp4"
            );
        });


    console.log(
        `Images : ${images.length}`
    );

    console.log(
        `Videos : ${videos.length}`
    );

    console.log();


    // --------------------------------------------------------
    // Images
    // --------------------------------------------------------

    for (const image of images) {

        await processImage(
            image,
            scriptHash,
            fontHash
        );
    }


    // --------------------------------------------------------
    // Videos
    // --------------------------------------------------------

    for (const video of videos) {

        await processVideo(
            video,
            scriptHash
        );
    }


    // --------------------------------------------------------
    // Prune
    // --------------------------------------------------------

    await pruneCache(
        IMAGE_CACHE_DIR,
        usedImageCaches
    );

    await pruneCache(
        VIDEO_CACHE_DIR,
        usedVideoCaches
    );


    // --------------------------------------------------------
    // Result
    // --------------------------------------------------------

    console.log();

    console.log(
        "========================================"
    );

    console.log(
        "Media processing finished"
    );

    console.log(
        "========================================"
    );

    console.log(
        `Images processed : ${imageProcessed}`
    );

    console.log(
        `Images cached    : ${imageCached}`
    );

    console.log(
        `Videos processed : ${videoProcessed}`
    );

    console.log(
        `Videos cached    : ${videoCached}`
    );

    console.log(
        "========================================"
    );
}


main().catch(error => {

    console.error();

    console.error(
        "MEDIA PIPELINE FAILED"
    );

    console.error(
        error
    );

    process.exit(1);
});
