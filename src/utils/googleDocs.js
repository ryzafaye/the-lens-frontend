/**
 * Client-side helpers for normalizing School Year values and parsing Google Docs URLs
 * used by the Financial Transparency workflow (1 Google Doc per School Year).
 */

export function normalizeSchoolYear(input) {
    if (typeof input !== 'string') return null;
    const cleaned = input
        .trim()
        .replace(/^(?:s\.?y\.?|a\.?y\.?)\s*/i, '')
        .replace(/[\u2013\u2014\u2212]/g, '-')
        .trim();

    const match = cleaned.match(/^(\d{4})\s*-\s*(\d{4})$/);
    if (!match) return null;

    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start < 2024 || start > 2100 || end !== start + 1) {
        return null;
    }

    return `${start}-${end}`;
}

export function suggestDefaultSchoolYear() {
    const now = new Date();
    const year = now.getFullYear();
    const start = now.getMonth() >= 5 ? year : year - 1;
    return `${start}-${start + 1}`;
}

export function buildSchoolYearOptions(existingRecords = [], includeYear = null) {
    const currentStart = Number(suggestDefaultSchoolYear().split('-')[0]);
    const years = new Set();

    for (let y = currentStart + 1; y >= currentStart - 4; y -= 1) {
        years.add(`${y}-${y + 1}`);
    }

    for (const rec of existingRecords || []) {
        const sy = normalizeSchoolYear(rec?.school_year);
        if (sy) years.add(sy);
    }

    if (includeYear) {
        const norm = normalizeSchoolYear(includeYear);
        if (norm) years.add(norm);
    }

    return Array.from(years).sort((a, b) => b.localeCompare(a));
}

export function parseGoogleDocUrl(url) {
    if (typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (!trimmed) return null;

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.hostname.toLowerCase() !== 'docs.google.com') {
        return null;
    }

    const pubMatch = parsed.pathname.match(/^\/document\/d\/e\/([A-Za-z0-9_-]{12,})(?:\/(.*))?$/);
    if (pubMatch) {
        const pubId = pubMatch[1];
        const base = `https://docs.google.com/document/d/e/${pubId}/pub`;
        return {
            doc_id: `e/${pubId}`,
            is_published: true,
            canonical_url: base,
            preview_url: `${base}?embedded=true`,
            open_url: base,
            download_url: null,
        };
    }

    const stdMatch = parsed.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})(?:\/(.*))?$/);
    if (stdMatch && stdMatch[1] !== 'e') {
        const docId = stdMatch[1];
        const base = `https://docs.google.com/document/d/${docId}`;
        return {
            doc_id: docId,
            is_published: false,
            canonical_url: `${base}/view`,
            preview_url: `${base}/preview`,
            open_url: `${base}/view`,
            download_url: `${base}/export?format=pdf`,
        };
    }

    return null;
}

export function resolveGoogleDocLinks(record) {
    if (!record) {
        return {
            previewUrl: '',
            openUrl: '',
            downloadUrl: '',
            isGoogleDoc: false,
        };
    }

    const parsed = parseGoogleDocUrl(record.open_url || record.file_url || '');
    return {
        previewUrl: record.preview_url || parsed?.preview_url || record.file_url || '',
        openUrl: record.open_url || parsed?.open_url || record.file_url || '',
        downloadUrl: record.download_url !== undefined ? record.download_url : (parsed ? parsed.download_url : (record.file_url || '')),
        isGoogleDoc: Boolean(record.is_google_doc ?? parsed),
    };
}
