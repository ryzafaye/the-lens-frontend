<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import FavoriteButton from '../../components/FavoriteButton.vue';
import { useSavedArticles } from '../../composables/useSavedArticles.js';
import { shareArticle } from '../../services/api.js';
import { optimizeCloudinaryUrl, hasArticleImage } from '../../utils/image.js';

const route = useRoute();
const router = useRouter();

const {
    likes,
    favorites,
    likedCount,
    favoriteCount,
    clearTab,
    syncSavedWithServer,
} = useSavedArticles();

const activeTab = ref(route.query.tab === 'favorites' ? 'favorites' : 'likes');
const syncing = ref(false);
const filterCategory = ref('All');
const searchTerm = ref('');
const confirmingClear = ref(false);
const copyNotice = ref('');
let copyTimeout = null;

function showCopyNotice(msg) {
    copyNotice.value = msg;
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
        copyNotice.value = '';
    }, 2500);
}

function switchTab(tab) {
    activeTab.value = tab;
    filterCategory.value = 'All';
    confirmingClear.value = false;
    router.replace({ path: '/saved', query: tab === 'favorites' ? { tab: 'favorites' } : {} });
}

const activeList = computed(() => {
    return activeTab.value === 'likes' ? likes.value : favorites.value;
});

const availableCategories = computed(() => {
    const names = new Set();
    activeList.value.forEach((item) => {
        if (item.category) names.add(item.category);
    });
    return ['All', ...Array.from(names)];
});

const filteredArticles = computed(() => {
    const q = searchTerm.value.trim().toLowerCase();
    return activeList.value.filter((item) => {
        const matchCat = filterCategory.value === 'All' || item.category === filterCategory.value;
        if (!matchCat) return false;
        if (!q) return true;
        return (
            String(item.title || '').toLowerCase().includes(q) ||
            String(item.excerpt || '').toLowerCase().includes(q) ||
            String(item.author || '').toLowerCase().includes(q) ||
            String(item.category || '').toLowerCase().includes(q)
        );
    });
});

async function handleShare(article, e) {
    if (e) e.preventDefault();
    const url = `${window.location.origin}/article/${article.slug || article.id}`;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
            showCopyNotice('Article link copied to clipboard!');
        }
        if (article.id) {
            const res = await shareArticle(article.id);
            if (res && res.shares !== undefined) {
                article.shares = res.shares;
            } else {
                article.shares = (article.shares || 0) + 1;
            }
        }
    } catch {
        showCopyNotice('Article link copied!');
    }
}

function confirmClearActiveTab() {
    const label = activeTab.value === 'likes' ? 'liked articles' : 'favorites';
    clearTab(activeTab.value);
    confirmingClear.value = false;
    filterCategory.value = 'All';
    searchTerm.value = '';
    showCopyNotice(`Cleared all ${label} from this browser.`);
}

onMounted(async () => {
    if (likedCount.value > 0 || favoriteCount.value > 0) {
        syncing.value = true;
        try {
            await syncSavedWithServer();
        } finally {
            syncing.value = false;
        }
    }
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

            <!-- Saved Header -->
            <section class="mb-5 pb-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <h1 class="font-display text-2xl sm:text-3xl font-extrabold text-wine flex items-center gap-2">
                    <i class="fa-solid fa-bookmark text-[#700f2b] text-xl" aria-hidden="true"></i>
                    <span>Saved</span>
                </h1>

                <!-- Clear control with Maroon Remove confirmation -->
                <div v-if="activeList.length > 0" class="flex flex-wrap items-center gap-2 shrink-0">
                    <div v-if="!confirmingClear">
                        <button
                            type="button"
                            class="px-3 py-1.5 rounded-lg border border-[#dfc0cb] bg-white text-[#700f2b] hover:bg-[#fbf0f4] text-xs font-bold transition-colors cursor-pointer"
                            @click="confirmingClear = true"
                        >
                            Clear {{ activeTab === 'likes' ? 'liked' : 'favorites' }}
                        </button>
                    </div>
                    <div v-else class="inline-flex items-center gap-2 bg-[#fbf0f4] border border-[#dfc0cb] rounded-lg px-2.5 py-1">
                        <span class="text-[11px] font-bold text-[#700f2b]">Remove all?</span>
                        <button
                            type="button"
                            class="px-2.5 py-0.5 rounded bg-[#571525] hover:bg-[#400817] text-white text-[11px] font-bold transition-colors cursor-pointer"
                            @click="confirmClearActiveTab"
                        >
                            Yes
                        </button>
                        <button
                            type="button"
                            class="px-2 py-0.5 rounded bg-white text-stone-600 text-[11px] font-semibold border border-stone-200 hover:bg-stone-50 cursor-pointer"
                            @click="confirmingClear = false"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            </section>

            <!-- Inline Bar: Compact Tabs on Left + Search Bar & Category Dropdown on Far Right -->
            <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6 pb-3 border-b border-stone-100">
                <div class="flex items-center gap-2 shrink-0" role="tablist" aria-label="Saved reading lists">
                    <button
                        type="button"
                        role="tab"
                        :aria-selected="activeTab === 'likes'"
                        class="saved-tab-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer"
                        :class="activeTab === 'likes'
                            ? 'is-active bg-[#571525] text-white border-[#571525] shadow-xs'
                            : 'bg-white text-stone-700 border-stone-200 hover:border-[#700f2b]/45 hover:text-[#700f2b]'"
                        @click="switchTab('likes')"
                    >
                        <i class="fa-solid fa-heart text-[11px]" :class="activeTab === 'likes' ? 'text-rose-200' : 'text-[#700f2b]'" aria-hidden="true"></i>
                        <span>Liked Articles</span>
                        <span
                            class="saved-tab-count inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-extrabold tabular-nums"
                            :class="activeTab === 'likes' ? 'bg-white/20 text-white' : 'bg-[#fbf0f4] text-[#700f2b]'"
                        >
                            {{ likedCount }}
                        </span>
                    </button>

                    <button
                        type="button"
                        role="tab"
                        :aria-selected="activeTab === 'favorites'"
                        class="saved-tab-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer"
                        :class="activeTab === 'favorites'
                            ? 'is-active bg-[#571525] text-white border-[#571525] shadow-xs'
                            : 'bg-white text-stone-700 border-stone-200 hover:border-[#700f2b]/45 hover:text-[#700f2b]'"
                        @click="switchTab('favorites')"
                    >
                        <i class="fa-solid fa-bookmark text-[11px]" :class="activeTab === 'favorites' ? 'text-rose-200' : 'text-[#700f2b]'" aria-hidden="true"></i>
                        <span>Favorites</span>
                        <span
                            class="saved-tab-count inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-extrabold tabular-nums"
                            :class="activeTab === 'favorites' ? 'bg-white/20 text-white' : 'bg-[#fbf0f4] text-[#700f2b]'"
                        >
                            {{ favoriteCount }}
                        </span>
                    </button>
                </div>

                <!-- Right-aligned Search Bar then Category Dropdown inline with tabs -->
                <div class="flex flex-col sm:flex-row sm:items-center gap-2 md:ml-auto w-full md:w-auto">
                    <div class="relative w-full sm:w-56 md:w-60">
                        <i class="fa-solid fa-magnifying-glass text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 text-[11px]" aria-hidden="true"></i>
                        <input
                            v-model="searchTerm"
                            type="search"
                            placeholder="Search saved stories…"
                            aria-label="Search saved stories"
                            class="w-full h-8 pl-8 pr-3 text-xs bg-white border border-stone-200 rounded-lg text-stone-800 focus:outline-none focus:border-[#700f2b] focus:ring-2 focus:ring-[#700f2b]/10"
                        >
                    </div>

                    <select
                        v-model="filterCategory"
                        aria-label="Filter saved stories by category"
                        class="h-8 px-2.5 text-xs font-semibold text-stone-700 bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#700f2b] cursor-pointer"
                    >
                        <option v-for="cat in availableCategories" :key="cat" :value="cat">
                            {{ cat === 'All' ? 'All categories' : cat }}
                        </option>
                    </select>
                </div>
            </div>

            <!-- Empty State when current tab has no articles -->
            <div v-if="activeList.length === 0" class="py-12 px-6 text-center bg-stone-50/70 border border-dashed border-stone-200 rounded-2xl my-4">
                <div class="w-12 h-12 mx-auto mb-3 rounded-full bg-[#fbf0f4] border border-[#e7cdd6] text-[#700f2b] flex items-center justify-center text-lg">
                    <i :class="activeTab === 'likes' ? 'fa-regular fa-heart' : 'fa-regular fa-bookmark'" aria-hidden="true"></i>
                </div>
                <h2 class="font-display text-lg font-bold text-stone-900">
                    {{ activeTab === 'likes' ? 'No liked articles yet' : 'No favorite articles yet' }}
                </h2>
                <p class="mt-1.5 text-xs sm:text-sm text-stone-500 max-w-md mx-auto leading-relaxed">
                    <template v-if="activeTab === 'likes'">
                        Tap the heart Like button at the bottom of an article while reading to see it listed here.
                    </template>
                    <template v-else>
                        Tap the bookmark ribbon icon on any article card or story page to bookmark it for later.
                    </template>
                </p>
                <div class="mt-5 flex flex-wrap justify-center gap-3">
                    <router-link
                        to="/category/latest"
                        class="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#5c0a18] text-white text-xs font-bold hover:bg-[#400817] transition-colors shadow-sm"
                    >
                        <span>Explore Latest Stories</span>
                        <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
                    </router-link>
                </div>
            </div>

            <!-- Articles Grid -->
            <template v-else>
                <div v-if="syncing" class="mb-4 text-[11px] text-stone-400 flex items-center gap-2">
                    <i class="fa-solid fa-rotate fa-spin" aria-hidden="true"></i>
                    <span>Refreshing live counts…</span>
                </div>

                <section v-if="filteredArticles.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <article
                        v-for="article in filteredArticles"
                        :key="article.slug || article.id"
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

                <div v-else class="p-10 text-center text-stone-400 border border-dashed border-stone-200 rounded-2xl my-4">
                    <i class="fa-solid fa-filter-circle-xmark text-3xl mb-2 text-stone-300 block" aria-hidden="true"></i>
                    <p class="text-sm font-bold text-stone-600">No stories match this filter.</p>
                </div>
            </template>
        </main>
    </PublicLayout>
</template>

<style scoped>
.saved-tab-btn.is-active {
    background-color: #571525 !important;
    border-color: #571525 !important;
    color: #ffffff !important;
}

.saved-tab-btn.is-active > span:first-of-type {
    color: #ffffff !important;
}

.saved-tab-btn.is-active i {
    color: #fecdd3 !important;
}

.saved-tab-btn.is-active .saved-tab-count {
    background-color: rgba(255, 255, 255, 0.22) !important;
    color: #ffffff !important;
}
</style>
