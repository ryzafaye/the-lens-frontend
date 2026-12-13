import { nextTick, onBeforeUnmount } from 'vue';
import { getOrCreateDeviceId, recordArticleView } from '../services/api.js';

const VIEWED_ARTICLES_KEY = 'lens_viewed_articles';
const VIEW_COOLDOWN_MS = 60 * 60 * 1000; // 60 minutes per article per device
const NON_SCROLLABLE_DELAY_MS = 2000; // 2-second delay for short/non-scrollable articles
const SCROLL_THRESHOLD_RATIO = 0.12; // 12% scroll depth (within 10%–15% target)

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
 * Tracks a public article view with conditional scroll detection:
 * - If the page/reader container is scrollable: waits until scrolled >= 12% (10%-15%).
 * - If not scrollable (short posts, photojournalism, editorial cartoons): fires after 2 seconds.
 * Enforces a 60-minute per-article per-device cooldown using the persistent `lens_device_id` UUID.
 */
export function useArticleView() {
    let dwellTimer = null;
    let frameId = null;
    let activeScrollTarget = null;
    let activeScrollHandler = null;
    let hasTriggered = false;

    function detachScrollListener() {
        if (activeScrollTarget && activeScrollHandler) {
            activeScrollTarget.removeEventListener('scroll', activeScrollHandler);
        }
        activeScrollTarget = null;
        activeScrollHandler = null;
    }

    function cancelPendingView() {
        if (frameId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(frameId);
            frameId = null;
        }
        if (dwellTimer !== null) {
            clearTimeout(dwellTimer);
            dwellTimer = null;
        }
        detachScrollListener();
        hasTriggered = false;
    }

    function scheduleArticleView(article, onViewUpdated, scrollContainerId = 'article-reader-container') {
        cancelPendingView();

        if (!article) return;
        const slug = article.slug || (article.id ? String(article.id) : '');
        if (!slug) return;

        const articleKey = String(article.slug || article.id);
        if (isWithinCooldown(articleKey)) {
            return;
        }

        const deviceId = getOrCreateDeviceId();

        const triggerView = async () => {
            if (hasTriggered) return;
            hasTriggered = true;
            detachScrollListener();
            if (dwellTimer !== null) {
                clearTimeout(dwellTimer);
                dwellTimer = null;
            }
            try {
                const res = await recordArticleView(slug, deviceId);
                markArticleViewed(articleKey);
                if (typeof onViewUpdated === 'function' && res && typeof res.views === 'number') {
                    onViewUpdated(res.views, Boolean(res.counted));
                }
            } catch {
                // Non-critical telemetry failure should never disrupt reading
            }
        };

        const evaluateScrollability = () => {
            if (hasTriggered || typeof window === 'undefined' || typeof document === 'undefined') return;

            const container = scrollContainerId ? document.getElementById(scrollContainerId) : null;
            const containerScrollable = Boolean(container && container.scrollHeight > container.clientHeight + 2);
            const documentScrollable = document.documentElement.scrollHeight > window.innerHeight + 2;

            if (containerScrollable || documentScrollable) {
                const target = containerScrollable ? container : window;

                const checkScrollDepth = () => {
                    if (hasTriggered) return;
                    const maxScroll = containerScrollable
                        ? container.scrollHeight - container.clientHeight
                        : document.documentElement.scrollHeight - window.innerHeight;
                    if (maxScroll <= 0) {
                        triggerView();
                        return;
                    }
                    const currentScroll = containerScrollable
                        ? container.scrollTop
                        : (window.scrollY || document.documentElement.scrollTop || 0);
                    if (currentScroll / maxScroll >= SCROLL_THRESHOLD_RATIO) {
                        triggerView();
                    }
                };

                activeScrollTarget = target;
                activeScrollHandler = checkScrollDepth;
                target.addEventListener('scroll', checkScrollDepth, { passive: true });
                checkScrollDepth();
            } else {
                // Non-scrollable content (short post, photojournalism, editorial cartoon): 2s delay
                dwellTimer = setTimeout(() => {
                    dwellTimer = null;
                    triggerView();
                }, NON_SCROLLABLE_DELAY_MS);
            }
        };

        // Measure after Vue flushes the rendered article DOM
        nextTick(() => {
            if (typeof requestAnimationFrame === 'function') {
                frameId = requestAnimationFrame(() => {
                    frameId = null;
                    evaluateScrollability();
                });
            } else {
                evaluateScrollability();
            }
        });
    }

    onBeforeUnmount(() => {
        cancelPendingView();
    });

    return {
        scheduleArticleView,
        cancelPendingView,
    };
}
