<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getPublicArticle, shareArticle } from '../../services/api.js';
import { optimizeCloudinaryUrl, hasArticleImage } from '../../utils/image.js';
import { formatPublicCategory } from '../../utils/categoryFormat.js';
import { formatCleanArticleContent } from '../../utils/articleContent.js';
import { useSavedArticles } from '../../composables/useSavedArticles.js';
import { useArticleView } from '../../composables/useArticleView.js';
import FavoriteButton from '../../components/FavoriteButton.vue';
import ArticleByline from '../../components/ArticleByline.vue';

const route = useRoute();
const router = useRouter();
const { isLiked, isFavorite, toggleLike, toggleFavorite } = useSavedArticles();
const { scheduleArticleView, cancelPendingView } = useArticleView();

const loading = ref(true);
const error = ref(null);
const article = ref(null);
const relatedArticles = ref([]);

const isArticleLiked = computed(() => (article.value ? isLiked(article.value) : false));
const isArticleFavorited = computed(() => (article.value ? isFavorite(article.value) : false));

const copyNotice = ref('');
let copyTimeout = null;

const isShareModalOpen = ref(false);
const isLinkCopied = ref(false);
let linkCopiedTimer = null;

const articleShareUrl = computed(() => {
    if (typeof window === 'undefined') return '';
    return window.location.href;
});

function showCopyNotice(msg) {
    copyNotice.value = msg;
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
        copyNotice.value = '';
    }, 2500);
}

function openShareModal() {
    if (!article.value) return;
    isLinkCopied.value = false;
    isShareModalOpen.value = true;
}

function closeShareModal() {
    isShareModalOpen.value = false;
    if (linkCopiedTimer) {
        clearTimeout(linkCopiedTimer);
        linkCopiedTimer = null;
    }
    isLinkCopied.value = false;
}

function trackShareSilently() {
    const targetArticle = article.value;
    if (!targetArticle?.id) return;
    shareArticle(targetArticle.id)
        .then((res) => {
            if (res && res.shares !== undefined && article.value && article.value.id === targetArticle.id) {
                article.value.shares = Number(res.shares);
            }
        })
        .catch(() => {
            // Silently ignore tracking failures so sharing always feels seamless
        });
}

function handleShareToFacebook() {
    if (!article.value) return;
    const shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(articleShareUrl.value)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer,width=640,height=520');
    trackShareSilently();
}

function handleCopyShareLink() {
    const url = articleShareUrl.value;
    if (!url) return;

    const markCopied = () => {
        isLinkCopied.value = true;
        if (linkCopiedTimer) clearTimeout(linkCopiedTimer);
        linkCopiedTimer = setTimeout(() => {
            isLinkCopied.value = false;
        }, 2200);
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(url).then(markCopied).catch(() => {
            fallbackCopyText(url);
            markCopied();
        });
    } else {
        fallbackCopyText(url);
        markCopied();
    }

    trackShareSilently();
}

function fallbackCopyText(text) {
    try {
        const input = document.createElement('textarea');
        input.value = text;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
    } catch {
        // Ignore clipboard fallback errors
    }
}

const RETURN_PATH_KEY = 'lens_article_return_path';

function rememberNonArticleReturnPath() {
    try {
        const backPath = window.history.state?.back;
        if (typeof backPath === 'string' && backPath.startsWith('/') && !backPath.startsWith('/article/')) {
            sessionStorage.setItem(RETURN_PATH_KEY, backPath);
        }
    } catch {
        // Ignore storage errors in private browsing
    }
}

function closeArticleReader() {
    const backPath = window.history.state?.back;
    if (typeof backPath === 'string' && backPath.startsWith('/') && !backPath.startsWith('/article/')) {
        router.back();
        return;
    }

    let fallbackPath = '/';
    try {
        const savedPath = sessionStorage.getItem(RETURN_PATH_KEY);
        if (savedPath && savedPath.startsWith('/') && !savedPath.startsWith('/article/')) {
            fallbackPath = savedPath;
        }
    } catch {
        // Fallback to home
    }
    router.push(fallbackPath);
}

function handleKeydown(e) {
    if (e.key === 'Escape') {
        if (isShareModalOpen.value) {
            closeShareModal();
            return;
        }
        closeArticleReader();
    }
}

function handleLike() {
    if (!article.value) return;
    toggleLike(article.value);
}

function handleToggleFavoriteBottom() {
    if (!article.value) return;
    const saved = toggleFavorite(article.value);
    showCopyNotice(saved ? 'Added to Favorites!' : 'Removed from Favorites.');
}

async function fetchArticle() {
    const slug = route.params.slug;
    if (!slug) return;
    cancelPendingView();
    closeShareModal();
    loading.value = true;
    error.value = null;
    try {
        const res = await getPublicArticle(slug);
        const data = res?.props || res || {};
        article.value = data.article || null;
        relatedArticles.value = data.relatedArticles || [];
        if (!article.value) {
            error.value = 'Article not found.';
        }
    } catch (err) {
        console.error('Failed to load article:', err);
        error.value = 'Article not found or could not be loaded.';
    } finally {
        loading.value = false;
    }

    if (article.value) {
        const loadedSlug = article.value.slug || slug;
        scheduleArticleView(article.value, (views) => {
            if (article.value && (article.value.slug === loadedSlug || String(article.value.id) === String(loadedSlug))) {
                article.value.views = views;
            }
        });
    }
}

watch(() => route.params.slug, () => {
    const container = document.getElementById('article-reader-container');
    if (container) container.scrollTop = 0;
    fetchArticle();
});

onMounted(() => {
    rememberNonArticleReturnPath();
    fetchArticle();
    window.addEventListener('keydown', handleKeydown);
    const container = document.getElementById('article-reader-container');
    if (container) container.focus();
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown);
    if (linkCopiedTimer) clearTimeout(linkCopiedTimer);
    if (copyTimeout) clearTimeout(copyTimeout);
});
</script>

<template>
    <div class="bg-white text-stone-900 font-body antialiased h-screen overflow-hidden m-0 p-0 article-reader-body">
        <!-- Toast notice (above full-screen reader) -->
        <transition name="fade">
            <div
                v-if="copyNotice"
                role="status"
                aria-live="polite"
                class="fixed bottom-6 right-6 z-[10050] bg-[#571525] text-white border border-[#8d1b3d]/60 px-4 py-2.5 rounded-full shadow-[0_12px_28px_rgba(43,10,22,0.28)] flex items-center gap-2.5 text-xs font-semibold tracking-wide"
            >
                <span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-white/15 text-rose-200 shrink-0">
                    <i class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                </span>
                <span>{{ copyNotice }}</span>
            </div>
        </transition>

        <!-- Formal Editorial Share Modal -->
        <transition name="fade">
            <div
                v-if="isShareModalOpen && article"
                class="fixed inset-0 z-[10060] flex items-center justify-center bg-[#1f0a11]/55 backdrop-blur-[2px] p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="share-modal-title"
                @click.self="closeShareModal"
            >
                <div class="w-full max-w-[440px] rounded-2xl bg-white border border-[#eadce1] shadow-[0_24px_60px_rgba(43,10,22,0.24)] overflow-hidden">
                    <div class="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-[#f2e7eb]">
                        <div>
                            <p class="text-[10px] font-bold uppercase tracking-[0.14em] text-[#700f2b] mb-1">
                                Share Dispatch
                            </p>
                            <h2 id="share-modal-title" class="font-display text-lg font-bold text-[#2b1019] leading-snug">
                                Share this article
                            </h2>
                        </div>
                        <button
                            type="button"
                            class="inline-flex items-center justify-center w-8 h-8 rounded-full text-[#7c6d73] hover:text-[#571525] hover:bg-[#fbf2f5] transition-colors cursor-pointer shrink-0"
                            aria-label="Close share modal"
                            @click="closeShareModal"
                        >
                            <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
                        </button>
                    </div>

                    <div class="px-6 py-5 space-y-4">
                        <p class="text-xs text-[#65555b] leading-relaxed line-clamp-2">
                            {{ article.title }}
                        </p>

                        <button
                            type="button"
                            class="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#1465d1] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                            @click="handleShareToFacebook"
                        >
                            <i class="fa-brands fa-facebook-f text-sm" aria-hidden="true"></i>
                            <span>Share to Facebook</span>
                        </button>

                        <div class="pt-1">
                            <label for="share-article-url" class="block text-[11px] font-bold uppercase tracking-wider text-[#7c6d73] mb-1.5">
                                Article Link
                            </label>
                            <div class="flex items-center gap-2">
                                <input
                                    id="share-article-url"
                                    type="text"
                                    readonly
                                    :value="articleShareUrl"
                                    class="flex-1 min-w-0 px-3 py-2 text-xs text-[#3b2c32] bg-[#faf6f7] border border-[#e3d3d9] rounded-xl focus:outline-none focus:border-[#700f2b]"
                                    @focus="$event.target.select()"
                                    @click="$event.target.select()"
                                >
                                <button
                                    type="button"
                                    class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer"
                                    :class="isLinkCopied
                                        ? 'bg-emerald-700 text-white border border-emerald-700'
                                        : 'bg-[#571525] hover:bg-[#700f2b] text-white border border-[#571525]'"
                                    @click="handleCopyShareLink"
                                >
                                    <i :class="isLinkCopied ? 'fa-solid fa-check' : 'fa-regular fa-copy'" aria-hidden="true"></i>
                                    <span>{{ isLinkCopied ? 'Copied!' : 'Copy Link' }}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </transition>

        <!-- Full-Screen Article Reader Shell -->
        <div class="article-reader-fullscreen modal-scroll-container" id="article-reader-container" tabindex="0">
            <!-- Minimalist Top Reader Bar -->
            <header class="modal-topbar">
                <router-link to="/" class="modal-topbar-brand" aria-label="The Lens home">
                    <i class="fa-regular fa-newspaper" aria-hidden="true"></i>
                    <span>THE LENS</span>
                </router-link>
                <div class="flex items-center gap-3">
                    <span v-if="article" class="modal-reading-time">
                        <i class="fa-regular fa-clock" aria-hidden="true"></i>
                        <span>{{ article.readingTime || `${article.readMinutes || 1} min read` }}</span>
                    </span>
                    <button type="button" class="modal-topbar-close" aria-label="Close article reader" title="Close reader (Esc)" @click="closeArticleReader">
                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <!-- Loading State -->
            <div v-if="loading" class="py-24 text-center text-stone-400">
                <div class="inline-block animate-spin rounded-full h-8 w-8 border-4 border-stone-200 border-t-[#5c0a18] mb-4"></div>
                <p class="text-xs uppercase tracking-widest text-stone-500 font-bold">Opening dispatch…</p>
            </div>

            <!-- Error State -->
            <div v-else-if="error" class="max-w-2xl mx-auto my-16 p-8 text-center text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl">
                <i class="fa-solid fa-triangle-exclamation text-3xl mb-3 block"></i>
                <h2 class="font-display font-bold text-lg text-rose-950 mb-2">{{ error }}</h2>
                <p class="text-xs text-rose-700 mb-6">The article you requested might have been moved or unpublished.</p>
                <router-link to="/" class="inline-flex items-center gap-2 border border-[#5c0a18] px-5 py-2.5 text-[#5c0a18] text-xs font-bold rounded-full hover:bg-[#5c0a18] hover:text-white transition-colors">
                    <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
                    <span>Go back</span>
                </router-link>
            </div>

            <!-- Reading Content -->
            <div v-else-if="article" class="modal-reader">
                <article class="modal-reading-content">
                    <!-- Archived Article Notice Banner -->
                    <div
                        v-if="article.isArchived"
                        class="mb-4 flex items-center gap-2.5 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600"
                    >
                        <i class="fa-solid fa-box-archive text-[#5c0a18]" aria-hidden="true"></i>
                        <span><strong>Archived Article:</strong> This published dispatch is preserved in The Lens Archive for historical reference.</span>
                    </div>

                    <!-- Category Row & Top-Right Save Action -->
                    <div class="modal-category-row flex items-center justify-between gap-3">
                        <span class="modal-category">
                            <i class="fa-solid fa-layer-group" aria-hidden="true"></i>
                            <router-link :to="'/category/' + (article.category?.slug || 'news')">
                                {{ formatPublicCategory(article.category?.name, 'The Lens') }}
                            </router-link>
                            <span v-if="article.isArchived" class="ml-2 px-2 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200 text-[10px] font-bold tracking-wide">
                                ARCHIVED
                            </span>
                        </span>
                        <button
                            type="button"
                            class="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold leading-none transition-colors shrink-0 cursor-pointer"
                            :class="isArticleFavorited
                                ? 'bg-[#571525] text-white border-[#571525]'
                                : 'bg-white text-[#571525] border-[#d8c4cc] hover:bg-[#fbf5f7]'"
                            :aria-pressed="isArticleFavorited"
                            :title="isArticleFavorited ? 'Remove from Saved' : 'Save article'"
                            @click="handleToggleFavoriteBottom"
                        >
                            <i :class="isArticleFavorited ? 'fa-solid fa-bookmark text-[10px]' : 'fa-regular fa-bookmark text-[10px]'" aria-hidden="true"></i>
                            <span>{{ isArticleFavorited ? 'Saved' : 'Save' }}</span>
                        </button>
                    </div>

                    <!-- Headline -->
                    <h1 class="modal-title">
                        {{ article.title }}
                    </h1>

                    <!-- Byline, Published Date (below Author) & Views (aligned right with Published Date) -->
                    <div class="modal-byline w-full !flex !flex-col !items-stretch gap-1.5">
                        <div class="inline-flex items-center gap-1.5 flex-wrap">
                            <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                            <span>By
                                <template v-if="article.authors && article.authors.length">
                                    <template v-for="(coAuthor, idx) in article.authors" :key="coAuthor.id || coAuthor.name">
                                        <template v-if="idx > 0">{{ idx === article.authors.length - 1 ? (article.authors.length === 2 ? ' & ' : ', & ') : ', ' }}</template>
                                        <router-link v-if="coAuthor.id" class="author-profile-link font-bold text-wine hover:underline" :to="'/author/' + coAuthor.id">
                                            {{ coAuthor.name }}
                                        </router-link>
                                        <strong v-else>{{ coAuthor.name }}</strong>
                                    </template>
                                </template>
                                <template v-else-if="article.author">
                                    <router-link v-if="article.author.id" class="author-profile-link font-bold text-wine hover:underline" :to="'/author/' + article.author.id">
                                        {{ article.author.name }}
                                    </router-link>
                                    <strong v-else>{{ article.author.name }}</strong>
                                </template>
                                <strong v-else>The Lens Staff</strong>
                            </span>
                        </div>
                        <div class="flex items-center justify-between gap-3 w-full text-xs leading-none">
                            <span class="inline-flex items-center gap-1.5 text-xs leading-none">
                                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                <span>Published {{ article.publishedAt }}</span>
                            </span>
                            <span class="article-view-count inline-flex items-center gap-1.5 text-xs leading-none shrink-0" :title="Number(article.views || 0) === 1 ? '1 view' : `${Number(article.views || 0).toLocaleString()} views`">
                                <i class="fa-regular fa-eye text-[#7c6d73]" aria-hidden="true"></i>
                                <strong class="font-bold text-[#7c6d73]">{{ Number(article.views || 0).toLocaleString() }}</strong>
                                <span class="stat-label text-xs text-[#7c6d73] font-bold">{{ Number(article.views || 0) === 1 ? 'view' : 'views' }}</span>
                            </span>
                        </div>
                    </div>

                    <!-- Lead Excerpt Callout -->
                    <p v-if="article.excerpt" class="modal-lead-excerpt">
                        {{ article.excerpt }}
                    </p>

                    <!-- Cover Image Figure -->
                    <figure v-if="hasArticleImage(article.coverUrl)" class="modal-figure">
                        <div class="modal-image">
                            <img :src="optimizeCloudinaryUrl(article.coverUrl, { width: 1200 })" :alt="article.coverImageTitle || article.title" loading="eager" decoding="async">
                        </div>
                        <figcaption class="modal-caption">
                            <span>
                                <i :class="article.coverImageType === 'cartoon' ? 'fa-solid fa-palette mr-1' : 'fa-solid fa-camera mr-1'" aria-hidden="true"></i>
                                Courtesy: <strong>{{ article.coverUploaderName || 'The Lens Media Team' }}</strong>
                            </span>
                        </figcaption>
                    </figure>

                    <!-- Sanitized Article Body -->
                    <div class="modal-body article-content" v-html="formatCleanArticleContent(article?.content)"></div>

                    <!-- Engagement & Sharing Row: Like + Share + Favorites (same pill design) + More in Category -->
                    <div class="modal-engagement-row flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div class="article-stats !mt-0 flex flex-wrap items-center gap-2.5 sm:gap-3">
                            <button
                                type="button"
                                class="copy-link-btn inline-flex items-center gap-2"
                                :class="{ 'is-liked': isArticleLiked }"
                                :aria-pressed="isArticleLiked"
                                title="Like this article"
                                @click="handleLike"
                            >
                                <i :class="isArticleLiked ? 'fa-solid fa-heart text-[#700f2b]' : 'fa-regular fa-heart'" aria-hidden="true"></i>
                                <span>{{ isArticleLiked ? 'Liked' : 'Like' }}</span>
                                <span class="text-[11px] font-bold tabular-nums">({{ Number(article.likes || 0).toLocaleString() }})</span>
                            </button>
                            <button type="button" class="copy-link-btn inline-flex items-center gap-2" title="Share this article" @click="openShareModal">
                                <i class="fa-solid fa-share-nodes" aria-hidden="true"></i>
                                <span>Share</span>
                                <span class="text-[11px] font-bold tabular-nums">({{ Number(article.shares || 0).toLocaleString() }})</span>
                            </button>
                            <button
                                type="button"
                                class="copy-link-btn inline-flex items-center gap-2"
                                :class="{ 'is-liked': isArticleFavorited }"
                                :aria-pressed="isArticleFavorited"
                                title="Save to favorites"
                                @click="handleToggleFavoriteBottom"
                            >
                                <i :class="isArticleFavorited ? 'fa-solid fa-bookmark text-[#700f2b]' : 'fa-regular fa-bookmark'" aria-hidden="true"></i>
                                <span>Favorites</span>
                                <span class="text-[11px] font-bold tabular-nums">({{ Number(article.favorites || 0).toLocaleString() }})</span>
                            </button>
                        </div>
                        <div class="flex justify-end w-full sm:w-auto">
                            <router-link :to="'/category/' + (article.category?.slug || 'news')" class="more-in-category-link shrink-0">
                                More in {{ formatPublicCategory(article.category?.name, 'Section') }} →
                            </router-link>
                        </div>
                    </div>

                    <!-- Continue Reading Section -->
                    <section v-if="relatedArticles && relatedArticles.length > 0" class="continue-reading" aria-labelledby="continue-reading-title">
                        <div class="continue-reading-heading">
                            <p class="continue-reading-eyebrow">MORE FROM THE LENS</p>
                            <h2 id="continue-reading-title">Continue reading</h2>
                            <p>Explore more campus stories selected for you.</p>
                        </div>
                        <div class="continue-reading-grid">
                            <article v-for="rel in relatedArticles" :key="rel.id" class="continue-story-card" :data-article-id="rel.id">
                                <router-link :to="'/article/' + (rel.slug || rel.id)" replace class="continue-story-image" :aria-label="'Read article: ' + rel.title">
                                    <div v-if="hasArticleImage(rel.imageUrl)" class="continue-story-thumb">
                                        <img :src="optimizeCloudinaryUrl(rel.imageUrl, { width: 600 })" :alt="rel.title" loading="lazy" decoding="async">
                                    </div>
                                    <div v-else class="continue-story-thumb lens-logo-fallback">
                                        <img src="/images/logo.jpg" alt="The Lens Publication" class="lens-logo-fallback-img" loading="lazy">
                                    </div>
                                </router-link>
                                <div class="continue-story-copy">
                                    <div class="flex items-start justify-between gap-2 mb-1.5">
                                        <p class="continue-story-category">
                                            {{ formatPublicCategory(rel.category, 'The Lens') }}
                                            <span class="font-semibold text-[#85757b] normal-case tracking-normal ml-1">· {{ rel.publishedAt }}</span>
                                        </p>
                                        <FavoriteButton :article="rel" compact />
                                    </div>
                                    <h3>
                                        <router-link :to="'/article/' + (rel.slug || rel.id)" replace class="continue-story-title">
                                            {{ rel.title }}
                                        </router-link>
                                    </h3>
                                    <ArticleByline :article="rel" extra-class="continue-story-byline" />
                                    <div class="continue-story-meta font-bold text-[#7c6d73]">
                                        <span :title="Number(rel.likes || 0) === 1 ? '1 like' : `${Number(rel.likes || 0).toLocaleString()} likes`"><i class="fa-regular fa-heart mr-1" aria-hidden="true"></i> {{ Number(rel.likes || 0).toLocaleString() }}</span>
                                        <span :title="Number(rel.views || 0) === 1 ? '1 view' : `${Number(rel.views || 0).toLocaleString()} views`"><i class="fa-regular fa-eye mr-1" aria-hidden="true"></i> {{ Number(rel.views || 0).toLocaleString() }}</span>
                                        <span :title="Number(rel.shares || 0) === 1 ? '1 share' : `${Number(rel.shares || 0).toLocaleString()} shares`"><i class="fa-solid fa-share-nodes mr-1" aria-hidden="true"></i> {{ Number(rel.shares || 0).toLocaleString() }}</span>
                                        <span :title="Number(rel.favorites || 0) === 1 ? '1 favorite' : `${Number(rel.favorites || 0).toLocaleString()} favorites`"><i class="fa-regular fa-bookmark mr-1" aria-hidden="true"></i> {{ Number(rel.favorites || 0).toLocaleString() }}</span>
                                    </div>
                                </div>
                            </article>
                        </div>
                    </section>
                </article>
            </div>
        </div>
    </div>
</template>
