<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import FavoriteButton from '../../components/FavoriteButton.vue';
import { getPublicSearch, shareArticle } from '../../services/api.js';
import { optimizeCloudinaryUrl, hasArticleImage } from '../../utils/image.js';

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const error = ref(null);
const articles = ref([]);
const categories = ref([]);
const pagination = ref([]);
const total = ref(0);

const copyNotice = ref('');
let copyTimeout = null;

function showCopyNotice(msg) {
    copyNotice.value = msg;
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
        copyNotice.value = '';
    }, 2500);
}

const activeSummaryParts = computed(() => {
    const parts = [];
    if (route.query.q) parts.push(`“${route.query.q}”`);
    if (route.query.category && route.query.category !== 'All') parts.push(`Category: ${route.query.category}`);
    if (route.query.dateType && route.query.dateType !== 'any') {
        if (route.query.dateType === 'today') parts.push('Today');
        else if (route.query.dateType === 'this_week') parts.push('This week');
        else if (route.query.dateType === 'choose' && route.query.dateValue) parts.push(`Date: ${route.query.dateValue}`);
    }
    if (route.query.sort && route.query.sort !== 'newest') {
        const sortNames = { oldest: 'Oldest first', popular: 'Most Viewed', az: 'Title A-Z' };
        parts.push(sortNames[route.query.sort] || route.query.sort);
    }
    return parts;
});

async function fetchResults(page = 1) {
    loading.value = true;
    error.value = null;
    try {
        const params = {
            page,
            q: route.query.q || '',
            category: route.query.category || 'All',
            sort: route.query.sort || 'newest',
            dateType: route.query.dateType || 'any',
            dateValue: route.query.dateValue || '',
        };
        const res = await getPublicSearch(params);
        const data = res?.props || res || {};
        articles.value = data.articles || [];
        categories.value = data.categories || [];
        pagination.value = data.pagination || [];
        total.value = data.total || 0;
    } catch (err) {
        console.error('Failed to load search results:', err);
        error.value = 'Failed to search articles. Please try again.';
    } finally {
        loading.value = false;
    }
}

async function handleShare(article, e) {
    if (e) e.preventDefault();
    const url = `${window.location.origin}/article/${article.slug || article.id}`;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
            showCopyNotice('Article link copied to clipboard!');
        }
        const res = await shareArticle(article.id);
        if (res && res.shares !== undefined) {
            article.shares = res.shares;
        } else {
            article.shares = (article.shares || 0) + 1;
        }
    } catch {
        showCopyNotice('Article link copied!');
    }
}

function clearSearch() {
    router.push({ path: '/search' });
}

function goToPage(page) {
    if (!page) return;
    const query = { ...route.query, page };
    router.push({ path: '/search', query });
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

watch(() => route.query, () => {
    fetchResults(route.query.page || 1);
});

onMounted(() => {
    fetchResults(route.query.page || 1);
});
</script>

<template>
    <PublicLayout>
        <PublicGoBackBar to="/" :prefer-history="true" />

        <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-10">
            <transition name="fade">
                <div v-if="copyNotice" class="fixed bottom-6 right-6 z-50 bg-[#5c0a18] text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 text-xs font-semibold">
                    <i class="fa-solid fa-check text-rose-300"></i>
                    <span>{{ copyNotice }}</span>
                </div>
            </transition>

            <!-- Search Results Heading -->
            <section class="mb-6 pb-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <h1 class="font-display text-2xl sm:text-3xl font-extrabold text-wine">
                    Search Results
                </h1>

                <div class="flex items-center gap-3 shrink-0">
                    <span class="text-xs font-bold text-stone-500">
                        {{ total }} {{ total === 1 ? 'article' : 'articles' }} found
                    </span>
                    <button
                        v-if="activeSummaryParts.length"
                        type="button"
                        class="search-results-clear"
                        @click="clearSearch"
                    >
                        <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
                        <span>Reset</span>
                    </button>
                </div>
            </section>

            <!-- Loading State -->
            <div v-if="loading" class="py-16 text-center text-stone-400">
                <div class="inline-block animate-spin rounded-full h-8 w-8 border-4 border-stone-200 border-t-[#5c0a18] mb-4"></div>
                <p class="text-xs uppercase tracking-widest text-stone-500 font-bold">Searching active articles…</p>
            </div>

            <!-- Error State -->
            <div v-else-if="error" class="p-8 text-center text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl my-8">
                <i class="fa-solid fa-circle-exclamation text-3xl mb-3 block"></i>
                <p class="text-sm font-bold">{{ error }}</p>
                <button type="button" @click="fetchResults(1)" class="mt-4 px-4 py-2 bg-[#5c0a18] text-white text-xs font-bold rounded-lg hover:bg-[#400817] transition-colors">
                    Try Again
                </button>
            </div>

            <!-- 2-Column Results Grid -->
            <template v-else>
                <section v-if="articles.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <article
                        v-for="article in articles"
                        :key="article.id"
                        class="category-list-card"
                        :class="{ 'no-image': !hasArticleImage(article.imageUrl) }"
                        :data-article-id="article.id"
                    >
                        <router-link v-if="hasArticleImage(article.imageUrl)" :to="'/article/' + (article.slug || article.id)" class="category-list-image article-clickable" :aria-label="'Read article: ' + article.title">
                            <div class="article-image category-list-thumb">
                                <img :src="optimizeCloudinaryUrl(article.imageUrl, { width: 800 })" :alt="article.title" loading="lazy" decoding="async">
                            </div>
                        </router-link>
                        <div class="category-list-copy">
                            <div class="flex items-start justify-between gap-2">
                                <div class="article-meta">
                                    <span class="article-category-label">{{ article.category || 'The Lens' }}</span>
                                    <span
                                        v-if="article.isArchived"
                                        class="ml-1.5 px-2 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200 text-[10px] font-bold uppercase tracking-wide"
                                    >
                                        Archived
                                    </span>
                                    <span class="article-meta-separator" aria-hidden="true">·</span>
                                    <time>{{ article.publishedAt }}</time>
                                </div>
                                <FavoriteButton :article="article" compact />
                            </div>
                            <h3 class="category-list-title">
                                <router-link :to="'/article/' + (article.slug || article.id)" class="article-title-button">
                                    {{ article.title }}
                                </router-link>
                            </h3>
                            <p class="article-byline">
                                <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                <span>By 
                                    <template v-if="article.author">
                                        <router-link v-if="article.authorId" class="author-profile-link" :to="'/author/' + article.authorId">
                                            {{ article.author }}
                                        </router-link>
                                        <span v-else class="author-name-label">{{ article.author }}</span>
                                    </template>
                                    <strong v-else class="author-name-label">The Lens Staff</strong>
                                </span>
                            </p>
                            <div class="article-stats" aria-label="Article engagement">
                                <span class="article-like-count" :title="Number(article.likes || 0) === 1 ? '1 like' : `${Number(article.likes || 0).toLocaleString()} likes`">
                                    <i class="fa-regular fa-heart" aria-hidden="true"></i>
                                    <span>{{ Number(article.likes || 0).toLocaleString() }}</span>
                                </span>
                                <span class="article-view-count" :title="Number(article.views || 0) === 1 ? '1 view' : `${Number(article.views || 0).toLocaleString()} views`">
                                    <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                    <span>{{ Number(article.views || 0).toLocaleString() }}</span>
                                </span>
                                <button type="button" class="article-share-button" :title="Number(article.shares || 0) === 1 ? '1 share — Copy article link' : `${Number(article.shares || 0).toLocaleString()} shares — Copy article link`" @click="handleShare(article, $event)">
                                    <i class="fa-solid fa-share-nodes" aria-hidden="true"></i>
                                    <span>{{ Number(article.shares || 0).toLocaleString() }}</span>
                                </button>
                                <span class="article-favorite-count" :title="Number(article.favorites || 0) === 1 ? '1 favorite' : `${Number(article.favorites || 0).toLocaleString()} favorites`">
                                    <i class="fa-regular fa-bookmark" aria-hidden="true"></i>
                                    <span>{{ Number(article.favorites || 0).toLocaleString() }}</span>
                                </span>
                            </div>
                        </div>
                    </article>
                </section>

                <!-- Empty State -->
                <div v-else class="search-empty-state my-6">
                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                    <h2>No matching active articles</h2>
                    <p>Try a different keyword, clear some filters, or check the <router-link to="/archives" class="text-wine font-bold underline">Archives</router-link> for older or archived dispatches.</p>
                </div>

                <!-- Pagination -->
                <div v-if="pagination && pagination.length > 3" class="mt-10 flex flex-wrap justify-center items-center gap-1.5">
                    <template v-for="(link, idx) in pagination" :key="idx">
                        <button
                            v-if="link.url"
                            type="button"
                            class="min-w-[40px] min-h-[40px] px-3 py-2 text-xs font-semibold rounded border transition-colors"
                            :class="link.active ? 'bg-wine text-white border-wine' : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'"
                            @click="goToPage(parseInt(link.label) || (link.label.includes('Previous') ? Number(route.query.page || 1) - 1 : Number(route.query.page || 1) + 1))"
                            v-html="link.label"
                        ></button>
                        <span
                            v-else
                            class="px-2.5 py-2 text-xs text-stone-400 border border-transparent select-none"
                            v-html="link.label"
                        ></span>
                    </template>
                </div>
            </template>
        </main>
    </PublicLayout>
</template>
