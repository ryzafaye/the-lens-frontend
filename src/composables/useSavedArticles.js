import { ref, computed } from 'vue';
import { getPublicFavorites, likeArticle, favoriteArticle } from '../services/api.js';
import { hasArticleImage } from '../utils/image.js';

const SAVED_STORAGE_KEY = 'the_lens_reader_saved_v2';
const LEGACY_FAVORITES_KEY = 'the_lens_reader_favorites_v1';

function normalizeArticleSnapshot(article) {
    if (!article || (!article.id && !article.slug)) return null;
    const id = article.id ? Number(article.id) : null;
    const slug = article.slug || (id ? String(id) : '');
    return {
        id,
        slug,
        title: article.title || 'Untitled Article',
        category: article.category?.name || article.category || 'The Lens',
        excerpt: article.excerpt || '',
        imageUrl: hasArticleImage(article.imageUrl || article.coverUrl) ? (article.imageUrl || article.coverUrl) : '',
        publishedAt: article.publishedAt || '',
        author: article.author?.name || article.author || 'The Lens Staff',
        authorId: article.author?.id ?? article.authorId ?? null,
        authors: Array.isArray(article.authors) ? article.authors : [],
        likes: Number(article.likes || 0),
        views: Number(article.views || 0),
        shares: Number(article.shares || 0),
        favorites: Number(article.favorites || 0),
        isArchived: Boolean(article.isArchived),
        savedAt: article.savedAt || Date.now(),
    };
}

function loadSavedState() {
    if (typeof window === 'undefined' || !window.localStorage) {
        return { likes: [], favorites: [] };
    }
    try {
        const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            return {
                likes: Array.isArray(parsed?.likes) ? parsed.likes.map(normalizeArticleSnapshot).filter(Boolean) : [],
                favorites: Array.isArray(parsed?.favorites) ? parsed.favorites.map(normalizeArticleSnapshot).filter(Boolean) : [],
            };
        }

        // Seamless migration from previous single-list favorites storage
        const legacyRaw = window.localStorage.getItem(LEGACY_FAVORITES_KEY);
        if (legacyRaw) {
            const legacyParsed = JSON.parse(legacyRaw);
            const favorites = Array.isArray(legacyParsed)
                ? legacyParsed.map(normalizeArticleSnapshot).filter(Boolean)
                : [];
            return { likes: [], favorites };
        }
    } catch {
        // Fallback cleanly to empty state
    }
    return { likes: [], favorites: [] };
}

const initial = loadSavedState();
const likedItems = ref(initial.likes);
const favoriteItems = ref(initial.favorites);
let syncListenerAttached = false;

function persistSavedState() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(
            SAVED_STORAGE_KEY,
            JSON.stringify({
                likes: likedItems.value,
                favorites: favoriteItems.value,
            })
        );
    } catch {
        // Ignore storage quota errors gracefully
    }
}

function ensureCrossTabSync() {
    if (syncListenerAttached || typeof window === 'undefined') return;
    window.addEventListener('storage', (event) => {
        if (event.key === SAVED_STORAGE_KEY) {
            const next = loadSavedState();
            likedItems.value = next.likes;
            favoriteItems.value = next.favorites;
        }
    });
    syncListenerAttached = true;
}

function matchesArticle(entry, articleOrId) {
    if (!entry || !articleOrId) return false;
    const targetId = typeof articleOrId === 'object' ? Number(articleOrId.id || 0) : Number(articleOrId || 0);
    const targetSlug = typeof articleOrId === 'object' ? String(articleOrId.slug || '') : String(articleOrId || '');
    if (targetId && entry.id && Number(entry.id) === targetId) return true;
    if (targetSlug && entry.slug && entry.slug === targetSlug) return true;
    return false;
}

export function useSavedArticles() {
    ensureCrossTabSync();

    const likedCount = computed(() => likedItems.value.length);
    const favoriteCount = computed(() => favoriteItems.value.length);
    const totalSavedCount = computed(() => likedItems.value.length + favoriteItems.value.length);

    function isFavorite(articleOrId) {
        return favoriteItems.value.some((item) => matchesArticle(item, articleOrId));
    }

    function isLiked(articleOrId) {
        return likedItems.value.some((item) => matchesArticle(item, articleOrId));
    }

    function toggleFavorite(article) {
        const entry = normalizeArticleSnapshot(article);
        if (!entry) return false;

        const idx = favoriteItems.value.findIndex((item) => matchesArticle(item, entry));
        const nextFavorited = idx === -1;

        if (!nextFavorited) {
            const next = [...favoriteItems.value];
            next.splice(idx, 1);
            favoriteItems.value = next;
            if (article && typeof article === 'object') {
                article.favorites = Math.max(0, Number(article.favorites || 0) - 1);
            }
            persistSavedState();
        } else {
            const nextCount = Number(entry.favorites || 0) + 1;
            entry.favorites = nextCount;
            if (article && typeof article === 'object') {
                article.favorites = nextCount;
            }
            favoriteItems.value = [{ ...entry, savedAt: Date.now() }, ...favoriteItems.value];
            persistSavedState();
        }

        const slugOrId = entry.slug || (entry.id ? String(entry.id) : '');
        if (slugOrId) {
            favoriteArticle(slugOrId, nextFavorited ? 'add' : 'remove')
                .then((res) => {
                    if (res && res.favorites !== undefined) {
                        const updatedFavorites = Number(res.favorites);
                        if (article && typeof article === 'object') {
                            article.favorites = updatedFavorites;
                        }
                        favoriteItems.value = favoriteItems.value.map((item) =>
                            matchesArticle(item, entry) ? { ...item, favorites: updatedFavorites } : item
                        );
                        persistSavedState();
                    }
                })
                .catch(() => {
                    // Preserve optimistic local favorite toggle cleanly
                });
        }

        return nextFavorited;
    }

    function toggleLike(article) {
        const entry = normalizeArticleSnapshot(article);
        if (!entry) return { liked: false, likes: Number(article?.likes || 0) };

        const alreadyLiked = isLiked(entry);
        const nextLiked = !alreadyLiked;
        const prevLikes = Number(article?.likes ?? entry.likes ?? 0);
        const optimisticLikes = alreadyLiked ? Math.max(0, prevLikes - 1) : prevLikes + 1;

        entry.likes = optimisticLikes;
        if (article && typeof article === 'object') {
            article.likes = optimisticLikes;
        }

        if (alreadyLiked) {
            likedItems.value = likedItems.value.filter((item) => !matchesArticle(item, entry));
        } else {
            likedItems.value = [{ ...entry, savedAt: Date.now() }, ...likedItems.value];
        }
        favoriteItems.value = favoriteItems.value.map((item) =>
            matchesArticle(item, entry) ? { ...item, likes: optimisticLikes } : item
        );
        persistSavedState();

        if (entry.id) {
            likeArticle(entry.id, nextLiked)
                .then((res) => {
                    if (res && res.likes !== undefined) {
                        const updatedLikes = Number(res.likes);
                        if (article && typeof article === 'object') {
                            article.likes = updatedLikes;
                        }
                        likedItems.value = likedItems.value.map((item) =>
                            matchesArticle(item, entry) ? { ...item, likes: updatedLikes } : item
                        );
                        favoriteItems.value = favoriteItems.value.map((item) =>
                            matchesArticle(item, entry) ? { ...item, likes: updatedLikes } : item
                        );
                        persistSavedState();
                    }
                })
                .catch((err) => {
                    if (err?.response?.status === 429) {
                        if (article && typeof article === 'object') {
                            article.likes = prevLikes;
                        }
                        if (alreadyLiked) {
                            likedItems.value = [{ ...entry, likes: prevLikes, savedAt: Date.now() }, ...likedItems.value];
                        } else {
                            likedItems.value = likedItems.value.filter((item) => !matchesArticle(item, entry));
                        }
                        favoriteItems.value = favoriteItems.value.map((item) =>
                            matchesArticle(item, entry) ? { ...item, likes: prevLikes } : item
                        );
                        persistSavedState();
                    }
                });
        }

        return { liked: nextLiked, likes: optimisticLikes };
    }

    function clearTab(tab) {
        if (tab === 'likes') {
            likedItems.value = [];
        } else {
            favoriteItems.value = [];
        }
        persistSavedState();
    }

    async function syncSavedWithServer() {
        const allIds = Array.from(
            new Set(
                [...likedItems.value, ...favoriteItems.value]
                    .map((item) => Number(item.id || 0))
                    .filter((id) => id > 0)
            )
        );

        if (allIds.length === 0) return;

        try {
            const res = await getPublicFavorites(allIds);
            const liveArticles = res?.props?.articles || [];
            const liveById = new Map(liveArticles.map((a) => [Number(a.id), a]));

            const hydrateList = (list) =>
                list
                    .filter((item) => !item.id || liveById.has(Number(item.id)))
                    .map((item) => {
                        const live = liveById.get(Number(item.id));
                        if (!live) return item;
                        return {
                            ...normalizeArticleSnapshot(live),
                            savedAt: item.savedAt,
                        };
                    });

            likedItems.value = hydrateList(likedItems.value);
            favoriteItems.value = hydrateList(favoriteItems.value);
            persistSavedState();
        } catch {
            // Preserve local snapshots gracefully
        }
    }

    return {
        likes: likedItems,
        favorites: favoriteItems,
        likedCount,
        favoriteCount,
        totalSavedCount,
        isLiked,
        isFavorite,
        toggleLike,
        toggleFavorite,
        clearTab,
        syncSavedWithServer,
    };
}
