/**
 * Shared client-side image validator & smart compressor.
 *
 * Policy:
 * - Hard limit: 30MB (files > 30MB are rejected immediately).
 * - Passthrough: files <= 9MB are returned completely untouched (zero quality loss).
 * - Non-canvas formats (SVG, GIF): never re-encoded; rejected with a clear message if > 9MB.
 * - Gentle compression (> 9MB up to 30MB): encodes to WebP first (preserving transparency and
 *   crisp poster/pubmat typography), falling back to JPEG if WebP is unsupported or still > 9MB,
 *   stepping quality down gently before capping the longest edge (2560 -> 2048 -> 1600) until <= 9MB.
 */

export const MAX_IMAGE_UPLOAD_MB = 30;
export const MAX_IMAGE_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_MB * 1024 * 1024;
export const CLOUDINARY_SAFE_MB = 9;
export const CLOUDINARY_SAFE_BYTES = CLOUDINARY_SAFE_MB * 1024 * 1024;
export const DEFAULT_ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const NON_CANVAS_IMAGE_TYPES = new Set(['image/svg+xml', 'image/gif']);
const QUALITY_STEPS_FULL_RES = [0.90, 0.85, 0.80, 0.74, 0.68];
const QUALITY_STEPS_SCALED = [0.88, 0.80, 0.72];
const DIMENSION_STEPS = [2560, 2048, 1600];
let webpSupportCache = null;

function replaceExtension(filename, newExt) {
    const clean = String(filename || 'image').trim() || 'image';
    const base = clean.replace(/\.[^.\/\\]+$/, '');
    return `${base}.${newExt}`;
}

const MIME_TO_EXT = {
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
};

/**
 * Build a safe upload filename combining a user-chosen base name with the File's actual
 * MIME-derived extension (preventing e.g. a compressed .webp blob from being named .png).
 * If no custom base name is provided, returns the File's existing name untouched.
 */
export function buildUploadFilename(file, customBaseName = '') {
    if (!file) return '';
    const trimmedCustom = String(customBaseName || '').trim();
    if (!trimmedCustom) {
        return file.name;
    }

    const sanitizedBase = trimmedCustom
        .replace(/\.[^.\/\\]+$/, '')
        .replace(/[\/\\:*?"<>|]+/g, '-')
        .trim();

    if (!sanitizedBase) {
        return file.name;
    }

    const mimeExt = MIME_TO_EXT[String(file.type || '').toLowerCase()];
    const existingExtMatch = String(file.name || '').match(/\.([^.\/\\]+)$/);
    const ext = mimeExt || (existingExtMatch ? existingExtMatch[1].toLowerCase() : 'jpg');

    return `${sanitizedBase}.${ext}`;
}

async function decodeImageSource(file) {
    if (typeof createImageBitmap === 'function') {
        try {
            const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
            return {
                source: bitmap,
                width: bitmap.width,
                height: bitmap.height,
                cleanup: () => {
                    try {
                        bitmap.close();
                    } catch {
                        // ignore
                    }
                },
            };
        } catch {
            // Fall through to HTMLImageElement fallback
        }
    }

    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            resolve({
                source: img,
                width: img.naturalWidth || img.width,
                height: img.naturalHeight || img.height,
                cleanup: () => URL.revokeObjectURL(objectUrl),
            });
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Unable to read the selected image file.'));
        };
        img.src = objectUrl;
    });
}

function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob || null), mimeType, quality);
    });
}

function drawToCanvas(source, width, height, targetMime) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('Browser canvas context is unavailable.');
    }

    // Fill white background before JPEG encoding so transparent PNGs don't turn black
    if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
}

function computeScaledDimensions(origWidth, origHeight, maxEdge) {
    const longest = Math.max(origWidth, origHeight);
    if (!maxEdge || longest <= maxEdge) {
        return { width: origWidth, height: origHeight };
    }
    const scale = maxEdge / longest;
    return {
        width: Math.max(1, Math.round(origWidth * scale)),
        height: Math.max(1, Math.round(origHeight * scale)),
    };
}

async function compressWithMime(decoded, targetMime, targetBytes, maxDimension) {
    if (targetMime === 'image/webp' && webpSupportCache === false) {
        return null;
    }

    const { source, width: origWidth, height: origHeight } = decoded;
    const origLongest = Math.max(origWidth, origHeight);

    const passDimensions = [];
    if (maxDimension && origLongest > maxDimension) {
        passDimensions.push(maxDimension);
    } else {
        passDimensions.push(null); // Always try original dimensions first
    }

    for (const dim of DIMENSION_STEPS) {
        if (dim < origLongest && (!maxDimension || dim < maxDimension)) {
            passDimensions.push(dim);
        }
    }

    let bestBlob = null;

    for (let i = 0; i < passDimensions.length; i++) {
        const cap = passDimensions[i];
        const { width, height } = computeScaledDimensions(origWidth, origHeight, cap);
        const canvas = drawToCanvas(source, width, height, targetMime);
        const qualities = i === 0 ? QUALITY_STEPS_FULL_RES : QUALITY_STEPS_SCALED;

        for (let qIdx = 0; qIdx < qualities.length; qIdx++) {
            const q = qualities[qIdx];
            const blob = await canvasToBlob(canvas, targetMime, q);
            if (!blob) continue;

            // If browser silently fell back from webp to png, cache and abort webp strategy immediately
            if (targetMime === 'image/webp' && blob.type !== 'image/webp') {
                webpSupportCache = false;
                return null;
            }
            if (targetMime === 'image/webp') {
                webpSupportCache = true;
            }

            if (!bestBlob || blob.size < bestBlob.size) {
                bestBlob = blob;
            }

            if (blob.size <= targetBytes) {
                return blob;
            }

            // Fast-path: if the very first 0.90 full-res encode is still > 1.35x the target cap
            // and a smaller dimension step exists, skip redundant full-res quality passes and
            // move straight to the gentler 2560px resize pass to keep compression fast on 20-30MB images.
            if (i === 0 && qIdx === 0 && blob.size > targetBytes * 1.35 && passDimensions.length > 1) {
                break;
            }
        }
    }

    return bestBlob;
}

/**
 * Validate and, if > 9MB (up to 30MB), gently compress an image File so it stays safely
 * under Cloudinary Free Plan's 10MB single-asset limit.
 *
 * @param {File} file
 * @param {Object} [options]
 * @param {string[] | null} [options.allowedTypes]
 * @param {string} [options.allowedTypesMessage]
 * @param {number} [options.maxBytes]
 * @param {number} [options.targetBytes]
 * @param {number | null} [options.maxDimension]
 * @returns {Promise<{ ok: boolean, file?: File, compressed?: boolean, originalSize?: number, finalSize?: number, error?: string }>}
 */
export async function prepareImageForUpload(file, options = {}) {
    if (!file) {
        return { ok: false, error: 'Please select an image file.' };
    }

    const {
        allowedTypes = DEFAULT_ALLOWED_IMAGE_TYPES,
        allowedTypesMessage = 'Unsupported format. Please choose a JPG, PNG, or WEBP image.',
        maxBytes = MAX_IMAGE_UPLOAD_BYTES,
        targetBytes = CLOUDINARY_SAFE_BYTES,
        maxDimension = null,
    } = options;

    const mimeType = String(file.type || '').toLowerCase();

    if (Array.isArray(allowedTypes) && allowedTypes.length > 0) {
        if (!allowedTypes.includes(mimeType)) {
            return { ok: false, error: allowedTypesMessage };
        }
    } else if (!mimeType.startsWith('image/')) {
        return { ok: false, error: 'Please select a valid image file.' };
    }

    // Hard 30MB limit
    if (file.size > maxBytes) {
        const limitMb = Math.round(maxBytes / (1024 * 1024));
        return { ok: false, error: `Image size must not exceed ${limitMb}MB.` };
    }

    // Do not re-encode SVGs or animated GIFs
    if (NON_CANVAS_IMAGE_TYPES.has(mimeType)) {
        if (file.size <= targetBytes) {
            return {
                ok: true,
                file,
                compressed: false,
                originalSize: file.size,
                finalSize: file.size,
            };
        }
        return {
            ok: false,
            error: `SVG and animated GIF files over ${CLOUDINARY_SAFE_MB}MB exceed our cloud storage cap. Please resize or convert the image to JPG, PNG, or WEBP.`,
        };
    }

    // Untouched passthrough for <= 9MB images (zero quality loss, zero re-encoding)
    if (file.size <= targetBytes) {
        return {
            ok: true,
            file,
            compressed: false,
            originalSize: file.size,
            finalSize: file.size,
        };
    }

    // Gentle auto-compression for > 9MB up to 30MB
    let decoded;
    try {
        decoded = await decodeImageSource(file);
    } catch (err) {
        return {
            ok: false,
            error: err?.message || 'Unable to process the selected image. Please try another file.',
        };
    }

    try {
        // 1. Try WebP first (preserves alpha transparency + crisp text)
        let candidate = await compressWithMime(decoded, 'image/webp', targetBytes, maxDimension);

        // 2. Fallback to JPEG if WebP is unsupported or still above targetBytes
        if (!candidate || candidate.size > targetBytes) {
            const jpegCandidate = await compressWithMime(decoded, 'image/jpeg', targetBytes, maxDimension);
            if (jpegCandidate && (!candidate || jpegCandidate.size < candidate.size)) {
                candidate = jpegCandidate;
            }
        }

        if (!candidate || candidate.size > targetBytes) {
            return {
                ok: false,
                error: `Unable to optimize this image below ${CLOUDINARY_SAFE_MB}MB without excessive quality loss. Please resize the image and try again.`,
            };
        }

        const outExt = candidate.type === 'image/webp' ? 'webp' : 'jpg';
        const compressedFile = new File([candidate], replaceExtension(file.name, outExt), {
            type: candidate.type,
            lastModified: Date.now(),
        });

        return {
            ok: true,
            file: compressedFile,
            compressed: true,
            originalSize: file.size,
            finalSize: compressedFile.size,
        };
    } catch {
        return {
            ok: false,
            error: 'Could not optimize the selected image. Please try a smaller file.',
        };
    } finally {
        decoded.cleanup();
    }
}
