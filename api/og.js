const SITE_NAME = 'The Lens Publication';
const DEFAULT_TITLE = 'The Lens Publication — Official Student Publication of PUP Biñan';
const DEFAULT_DESCRIPTION =
    'Read the latest campus news, features, opinions, science & technology stories, and literary works from The Lens — the official student publication of PUP Biñan Campus.';
const DEFAULT_API_BASE = 'https://the-lens-backend.onrender.com';
const FETCH_TIMEOUT_MS = 4500;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function stripHtmlToPlainText(html) {
    return String(html ?? '')
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
        .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function truncateText(text, maxLength = 180) {
    const clean = String(text ?? '').trim();
    if (clean.length <= maxLength) return clean;
    return clean.slice(0, maxLength - 1).trimEnd() + '…';
}

function resolveSiteOrigin(req) {
    const forwardedProto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const forwardedHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
    if (forwardedHost) {
        const protocol = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : 'https';
        return `${protocol}://${forwardedHost}`;
    }
    return String(process.env.SITE_URL || 'https://the-lens-pub.vercel.app').replace(/\/+$/, '');
}

function resolveApiBaseUrl() {
    const raw = process.env.VITE_API_BASE_URL || process.env.API_BASE_URL || DEFAULT_API_BASE;
    return String(raw).trim().replace(/\/+$/, '');
}

function resolveAbsoluteImageUrl(rawUrl, siteOrigin) {
    const fallback = `${siteOrigin}/images/logo.jpg`;
    const candidate = String(rawUrl || '').trim();
    if (!candidate) return fallback;

    if (/^https:\/\//i.test(candidate)) {
        return candidate;
    }
    if (/^http:\/\//i.test(candidate)) {
        return candidate.replace(/^http:\/\//i, 'https://');
    }
    if (candidate.startsWith('/')) {
        return `${siteOrigin}${candidate}`;
    }
    return fallback;
}

function renderHtml({ pageTitle, ogTitle, description, imageUrl, canonicalUrl, isArticle }) {
    const safePageTitle = escapeHtml(pageTitle);
    const safeOgTitle = escapeHtml(ogTitle);
    const safeDescription = escapeHtml(description);
    const safeImageUrl = escapeHtml(imageUrl);
    const safeCanonicalUrl = escapeHtml(canonicalUrl);
    const safeSiteName = escapeHtml(SITE_NAME);
    const ogType = isArticle ? 'article' : 'website';
    const jsRedirectUrl = JSON.stringify(canonicalUrl).replace(/</g, '\\u003c');

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${safePageTitle}</title>
    <meta name="description" content="${safeDescription}">
    <link rel="canonical" href="${safeCanonicalUrl}">

    <!-- Open Graph -->
    <meta property="og:type" content="${ogType}">
    <meta property="og:site_name" content="${safeSiteName}">
    <meta property="og:url" content="${safeCanonicalUrl}">
    <meta property="og:title" content="${safeOgTitle}">
    <meta property="og:description" content="${safeDescription}">
    <meta property="og:image" content="${safeImageUrl}">
    <meta property="og:image:secure_url" content="${safeImageUrl}">

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${safeOgTitle}">
    <meta name="twitter:description" content="${safeDescription}">
    <meta name="twitter:image" content="${safeImageUrl}">

    <meta http-equiv="refresh" content="0;url=${safeCanonicalUrl}">
</head>
<body>
    <p>Redirecting to <a href="${safeCanonicalUrl}">${safeOgTitle}</a>…</p>
    <script>window.location.replace(${jsRedirectUrl});</script>
</body>
</html>`;
}

export default async function handler(req, res) {
    const siteOrigin = resolveSiteOrigin(req);
    const rawSlug = Array.isArray(req.query?.slug) ? req.query.slug[0] : req.query?.slug;
    const slug = String(rawSlug || '').trim();

    const defaultCanonicalUrl = slug
        ? `${siteOrigin}/article/${encodeURIComponent(slug)}`
        : siteOrigin;

    const fallbackPayload = {
        pageTitle: DEFAULT_TITLE,
        ogTitle: SITE_NAME,
        description: DEFAULT_DESCRIPTION,
        imageUrl: `${siteOrigin}/images/logo.jpg`,
        canonicalUrl: defaultCanonicalUrl,
        isArticle: false,
    };

    if (!slug) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        return res.status(200).send(renderHtml(fallbackPayload));
    }

    const apiBase = resolveApiBaseUrl();
    const endpoint = `${apiBase}/api/public/article/${encodeURIComponent(slug)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const apiRes = await fetch(endpoint, {
            method: 'GET',
            headers: {
                Accept: 'application/json',
                'User-Agent': 'TheLens-OG-Preview/1.0',
            },
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!apiRes.ok) {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
            return res.status(200).send(renderHtml(fallbackPayload));
        }

        const data = await apiRes.json();
        const article = data?.props?.article || data?.article || data;

        if (!article || !article.title) {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
            return res.status(200).send(renderHtml(fallbackPayload));
        }

        const articleSlug = String(article.slug || slug).trim();
        const articleTitle = String(article.title).trim();
        const rawSummary = article.excerpt || stripHtmlToPlainText(article.content) || DEFAULT_DESCRIPTION;
        const description = truncateText(stripHtmlToPlainText(rawSummary) || DEFAULT_DESCRIPTION, 180);
        const imageUrl = resolveAbsoluteImageUrl(
            article.coverUrl || article.imageUrl || article.cover_url || article.image,
            siteOrigin
        );
        const canonicalUrl = `${siteOrigin}/article/${encodeURIComponent(articleSlug)}`;

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        return res.status(200).send(
            renderHtml({
                pageTitle: `${articleTitle} | ${SITE_NAME}`,
                ogTitle: articleTitle,
                description,
                imageUrl,
                canonicalUrl,
                isArticle: true,
            })
        );
    } catch {
        clearTimeout(timeoutId);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
        return res.status(200).send(renderHtml(fallbackPayload));
    }
}
