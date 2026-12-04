import { onBeforeUnmount } from 'vue';
import { recordArticleView } from '../services/api.js';

const VISITOR_ID_KEY = 'lens_visitor_id';
const VIEWED_ARTICLES_KEY = 'lens_viewed_articles';
const VIEW_COOLDOWN_MS = 30 * 60 * 1000;
const DWELL_DELAY_MS = 4000;

function generateUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function getOrCreateVisitorId() {
    try {
        let visitorId = localStorage.getItem(VISITOR_ID_KEY);
        if (!visitorId) {
            visitorId = generateUuid();
            localStorage.setItem(VISITOR_ID_KEY, visitorId);
        }
        return visitorId;
    } catch {
        return generateUuid();
    }
}

function readViewedMap() {
    try {
        const raw = localStorage.getItem(VIEWED_ARTICLES_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeViewedMap(map) {
    try {
        localStorage.setItem(VIEWED_ARTICLES_KEY, JSON.stringify(map));
    } catch {
        // Ignore storage quota or private browsing errors
    }
}

function isWithinCooldown(articleKey, now = Date.now()) {
    const viewedMap = readViewedMap();
    const lastViewedAt = Number(viewedMap[articleKey] || 0);
    return lastViewedAt > 0 && now - lastViewedAt < VIEW_COOLDOWN_MS;
}

function markArticleViewed(articleKey, now = Date.now()) {
    const viewedMap = readViewedMap();
    const pruned = {};
    for (const [key, ts] of Object.entries(viewedMap)) {
        if (now - Number(ts) < VIEW_COOLDOWN_MS) {
            pruned[key] = Number(ts);
        }
    }
    pruned[articleKey] = now;
    writeViewedMap(pruned);
}

/**
 * Tracks a public article view after a 4-second dwell time with a 30-minute local cooldown.
 */
export function useArticleView() {
    let dwellTimer = null;

    function cancelPendingView() {
        if (dwellTimer !== null) {
            clearTimeout(dwellTimer);
            dwellTimer = null;
        }
    }

    function scheduleArticleView(article, onViewUpdated) {
        cancelPendingView();

        if (!article) return;
        const slug = article.slug || (article.id ? String(article.id) : '');
        if (!slug) return;

        const articleKey = String(article.slug || article.id);
        if (isWithinCooldown(articleKey)) {
            return;
        }

        const visitorId = getOrCreateVisitorId();

        dwellTimer = setTimeout(async () => {
            dwellTimer = null;
            try {
                const res = await recordArticleView(slug, visitorId);
                markArticleViewed(articleKey);
                if (typeof onViewUpdated === 'function' && res && typeof res.views === 'number') {
                    onViewUpdated(res.views, Boolean(res.counted));
                }
            } catch {
                // Non-critical telemetry failure should never disrupt reading
            }
        }, DWELL_DELAY_MS);
    }

    onBeforeUnmount(() => {
        cancelPendingView();
    });

    return {
        scheduleArticleView,
        cancelPendingView,
    };
}
