<script setup>
import { ref, computed, onMounted } from 'vue';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import FavoriteButton from '../../components/FavoriteButton.vue';
import { useFavorites } from '../../composables/useFavorites.js';
import { shareArticle } from '../../services/api.js';
import { hasArticleImage } from '../../utils/image.js';

const { favorites, favoriteCount, clearFavorites, syncFavoritesWithServer } = useFavorites();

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

const availableCategories = computed(() => {
    const names = new Set();
    favorites.value.forEach((item) => {
        if (item.category) names.add(item.category);
    });
    return ['All', ...Array.from(names)];
});

const filteredFavorites = computed(() => {
    const q = searchTerm.value.trim().toLowerCase();
    return favorites.value.filter((item) => {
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

function confirmClearAll() {
    clearFavorites();
    confirmingClear.value = false;
    filterCategory.value = 'All';
    searchTerm.value = '';
    showCopyNotice('Cleared all saved favorites from this browser.');
}

onMounted(async () => {
    if (favorites.value.length > 0) {
        syncing.value = true;
        try {
            await syncFavoritesWithServer();
        } finally {
            syncing.value = false;
        }
    }
});
</script>

<template>
    <PublicLayout>
        <PublicGoBackBar to="/" :prefer-history="true" />

        <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <transition name="fade">
                <div v-if="copyNotice" class="fixed bottom-6 right-6 z-50 bg-[#5c0a18] text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 text-xs font-semibold">
                    <i class="fa-solid fa-check text-rose-300"></i>
                    <span>{{ copyNotice }}</span>
                </div>
            </transition>

            <!-- Header -->
            <section class="mb-6 pb-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <h1 class="font-display text-2xl sm:text-3xl font-extrabold text-wine flex items-center gap-2.5">
                    <i class="fa-solid fa-heart text-[#700f2b] text-xl sm:text-2xl" aria-hidden="true"></i>
                    <span>Saved Favorites</span>
                </h1>

                <div v-if="favoriteCount > 0" class="flex flex-wrap items-center gap-3 shrink-0">
                    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#fbf3f6] border border-[#e5cfd7] text-xs font-bold text-[#700f2b]">
                        <span>{{ favoriteCount }} {{ favoriteCount === 1 ? 'story' : 'stories' }} saved</span>
                    </span>

                    <div v-if="!confirmingClear">
                        <button
                            type="button"
                            class="px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-stone-600 hover:border-rose-300 hover:text-rose-700 text-xs font-semibold transition-colors"
                            @click="confirmingClear = true"
                        >
                            Clear all
                        </button>
                    </div>
                    <div v-else class="inline-flex items-center gap-2 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
                        <span class="text-[11px] font-bold text-rose-800">Remove all?</span>
                        <button
                            type="button"
                            class="px-2 py-0.5 rounded bg-rose-700 text-white text-[11px] font-bold hover:bg-rose-800"
                            @click="confirmClearAll"
                        >
                            Yes
                        </button>
                        <button
                            type="button"
                            class="px-2 py-0.5 rounded bg-white text-stone-600 text-[11px] font-semibold border border-stone-200 hover:bg-stone-50"
                            @click="confirmingClear = false"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            </section>

            <!-- Empty State when no saved favorites -->
            <div v-if="favoriteCount === 0" class="py-16 px-6 text-center bg-stone-50/70 border border-dashed border-stone-200 rounded-2xl my-4">
                <div class="w-14 h-14 mx-auto mb-4 rounded-full bg-[#fbf0f4] border border-[#e7cdd6] text-[#700f2b] flex items-center justify-center text-xl">
                    <i class="fa-regular fa-heart" aria-hidden="true"></i>
                </div>
                <h2 class="font-display text-xl font-bold text-stone-900">Your reading list is empty</h2>
                <p class="mt-2 text-xs sm:text-sm text-stone-500 max-w-md mx-auto leading-relaxed">
                    Tap the heart button on any article card or story reader to save dispatches you want to revisit later.
                </p>
                <div class="mt-6 flex flex-wrap justify-center gap-3">
                    <router-link
                        to="/category/latest"
                        class="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#5c0a18] text-white text-xs font-bold hover:bg-[#400817] transition-colors shadow-sm"
                    >
                        <span>Explore Latest Stories</span>
                        <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
                    </router-link>
                </div>
            </div>

            <!-- Saved Favorites Toolbar & Grid -->
            <template v-else>
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                    <div class="relative flex-1 max-w-md">
                        <i class="fa-solid fa-magnifying-glass text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 text-xs" aria-hidden="true"></i>
                        <input
                            v-model="searchTerm"
                            type="search"
                            placeholder="Filter saved stories by title or author…"
                            aria-label="Filter saved stories"
                            class="w-full pl-9 pr-3 py-2 text-xs bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#700f2b] focus:ring-2 focus:ring-[#700f2b]/10"
                        >
                    </div>

                    <div class="flex items-center gap-2 flex-wrap">
                        <button
                            v-for="cat in availableCategories"
                            :key="cat"
                            type="button"
                            class="px-3 py-1.5 rounded-full text-xs font-bold border transition-colors"
                            :class="filterCategory === cat ? 'bg-[#5c0a18] text-white border-[#5c0a18]' : 'bg-white text-stone-600 border-stone-200 hover:border-[#700f2b] hover:text-[#700f2b]'"
                            @click="filterCategory = cat"
                        >
                            {{ cat }}
                        </button>
                    </div>
                </div>

                <div v-if="syncing" class="mb-4 text-[11px] text-stone-400 flex items-center gap-2">
                    <i class="fa-solid fa-rotate fa-spin" aria-hidden="true"></i>
                    <span>Refreshing live counts…</span>
                </div>

                <section v-if="filteredFavorites.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <article
                        v-for="article in filteredFavorites"
                        :key="article.slug || article.id"
                        class="category-list-card"
                        :class="{ 'no-image': !hasArticleImage(article.imageUrl) }"
                        :data-article-id="article.id"
                    >
                        <router-link v-if="hasArticleImage(article.imageUrl)" :to="'/article/' + (article.slug || article.id)" class="category-list-image article-clickable" :aria-label="'Read article: ' + article.title">
                            <div class="article-image category-list-thumb">
                                <img :src="article.imageUrl" :alt="article.title" loading="lazy">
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
                    <p class="text-sm font-bold text-stone-600">No saved articles match this filter.</p>
                </div>
            </template>
        </main>
    </PublicLayout>
</template>
