<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import FavoriteButton from '../../components/FavoriteButton.vue';
import { getPublicArchives, shareArticle } from '../../services/api.js';
import { optimizeCloudinaryUrl, hasArticleImage } from '../../utils/image.js';

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const error = ref(null);
const articles = ref([]);
const categories = ref([]);
const years = ref([]);
const pagination = ref([]);
const total = ref(0);

const searchQuery = ref(route.query.q || '');
const selectedCategory = ref(route.query.category || 'All');
const selectedYear = ref(route.query.year || 'all');
const sortBy = ref(route.query.sort || 'newest');
const dateType = ref(route.query.dateType || 'any');
const dateValue = ref(route.query.dateValue || '');
const isFilterOpen = ref(false);

const copyNotice = ref('');
let copyTimeout = null;

const hasActiveFilters = computed(() => {
    return Boolean(
        (route.query.q && String(route.query.q).trim()) ||
        (selectedCategory.value && selectedCategory.value !== 'All') ||
        (selectedYear.value && selectedYear.value !== 'all') ||
        (sortBy.value && sortBy.value !== 'newest') ||
        (dateType.value && dateType.value !== 'any')
    );
});

function showCopyNotice(msg) {
    copyNotice.value = msg;
    if (copyTimeout) clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => {
        copyNotice.value = '';
    }, 2500);
}

function toggleFilterDropdown() {
    isFilterOpen.value = !isFilterOpen.value;
}

function closeFilterDropdown() {
    isFilterOpen.value = false;
}

function handleDocumentClick(e) {
    const shell = document.getElementById('archive-search-shell');
    if (shell && !shell.contains(e.target)) {
        isFilterOpen.value = false;
    }
}

function handleKeydown(e) {
    if (e.key === 'Escape' && isFilterOpen.value) {
        isFilterOpen.value = false;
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

async function fetchArchives(page = 1) {
    loading.value = true;
    error.value = null;
    try {
        const params = {
            page,
            q: route.query.q || '',
            category: selectedCategory.value || 'All',
            year: selectedYear.value || 'all',
            sort: sortBy.value || 'newest',
            dateType: dateType.value || 'any',
            dateValue: dateType.value === 'choose' ? (dateValue.value || '') : '',
        };
        const res = await getPublicArchives(params);
        const data = res?.props || res || {};
        articles.value = data.articles || [];
        categories.value = data.categories || [];
        years.value = data.years || [];
        pagination.value = data.pagination || [];
        total.value = data.total || 0;
    } catch (err) {
        console.error('Failed to load archives:', err);
        error.value = 'Failed to load archived articles.';
    } finally {
        loading.value = false;
    }
}

function applyArchiveFilters() {
    const query = {};
    if (searchQuery.value && searchQuery.value.trim()) query.q = searchQuery.value.trim();
    if (selectedCategory.value && selectedCategory.value !== 'All') query.category = selectedCategory.value;
    if (selectedYear.value && selectedYear.value !== 'all') query.year = selectedYear.value;
    if (sortBy.value && sortBy.value !== 'newest') query.sort = sortBy.value;
    if (dateType.value && dateType.value !== 'any') query.dateType = dateType.value;
    if (dateType.value === 'choose' && dateValue.value) query.dateValue = dateValue.value;
    closeFilterDropdown();
    router.push({ path: '/archive', query });
}

function clearFilterControls() {
    sortBy.value = 'newest';
    selectedCategory.value = 'All';
    selectedYear.value = 'all';
    dateType.value = 'any';
    dateValue.value = '';
}

function goToPage(page) {
    if (!page) return;
    const query = { ...route.query, page };
    router.push({ path: '/archive', query });
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

watch(() => route.query, (q) => {
    searchQuery.value = q.q || '';
    selectedCategory.value = q.category || 'All';
    selectedYear.value = q.year || 'all';
    sortBy.value = q.sort || 'newest';
    dateType.value = q.dateType || 'any';
    dateValue.value = q.dateValue || '';
    fetchArchives(q.page || 1);
});

onMounted(() => {
    fetchArchives(route.query.page || 1);
    if (typeof document !== 'undefined') {
        document.addEventListener('click', handleDocumentClick);
        document.addEventListener('keydown', handleKeydown);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('click', handleDocumentClick);
        document.removeEventListener('keydown', handleKeydown);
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

            <!-- Page Title -->
            <section class="mb-5 pb-3">
                <h1 class="font-display text-2xl sm:text-3xl font-extrabold text-wine">
                    Article Archives
                </h1>
            </section>

            <!-- Results Section Header with Matching Compact Search + Sort & Filter Popover -->
            <section class="border-t-2 border-wine pt-5">
                <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                    <div class="flex items-baseline gap-3">
                        <h2 class="font-display text-lg sm:text-xl font-bold text-stone-900">
                            Browse archived stories
                        </h2>
                        <span id="archive-count" class="text-xs font-bold text-stone-500">
                            ({{ total }} {{ total === 1 ? 'article' : 'articles' }})
                        </span>
                    </div>

                    <!-- Dedicated Archive Search Bar using same Sort & Filter format -->
                    <div class="relative w-full md:w-auto md:min-w-[400px] lg:min-w-[440px]" id="archive-search-shell">
                        <form class="search-form !min-h-[38px] !py-1 !px-3" role="search" @submit.prevent="applyArchiveFilters">
                            <i class="fa-solid fa-magnifying-glass search-leading-icon text-xs" aria-hidden="true"></i>
                            <input
                                v-model="searchQuery"
                                type="search"
                                class="search-input !py-1.5 !text-xs"
                                placeholder="Search archives, authors, or topics…"
                                aria-label="Search archived articles"
                                autocomplete="off"
                            >
                            <button
                                type="button"
                                class="sort-filter-btn !py-1.5 !px-2.5 !text-[11px]"
                                :aria-expanded="isFilterOpen"
                                aria-controls="archive-filter-dropdown"
                                @click.stop="toggleFilterDropdown"
                            >
                                <i class="fa-solid fa-sliders" aria-hidden="true"></i>
                                <span>Sort &amp; Filter</span>
                                <i class="fa-solid fa-chevron-down filter-chevron" aria-hidden="true"></i>
                            </button>

                            <div id="archive-filter-dropdown" class="filter-dropdown" :class="{ hidden: !isFilterOpen }" @click.stop>
                                <div class="filter-panel-heading">
                                    <span>Sort &amp; Filter Archives</span>
                                    <button type="button" class="icon-button" aria-label="Close archive filters" @click="closeFilterDropdown">
                                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                    </button>
                                </div>
                                <div class="filter-grid">
                                    <div class="filter-field">
                                        <label for="archive-sort-select">Sort by</label>
                                        <select id="archive-sort-select" v-model="sortBy" class="archive-select">
                                            <option value="newest">Newest</option>
                                            <option value="oldest">Oldest</option>
                                            <option value="popular">Most Viewed</option>
                                            <option value="az">A-Z</option>
                                        </select>
                                    </div>
                                    <div class="filter-field">
                                        <label for="archive-category-select">Category</label>
                                        <select id="archive-category-select" v-model="selectedCategory" class="archive-select">
                                            <option value="All">All categories</option>
                                            <option v-for="cat in categories" :key="cat.id" :value="cat.name">
                                                {{ cat.name }}
                                            </option>
                                        </select>
                                    </div>
                                    <div class="filter-field">
                                        <label for="archive-year-select">Year</label>
                                        <select id="archive-year-select" v-model="selectedYear" class="archive-select">
                                            <option value="all">All years</option>
                                            <option v-for="yr in years" :key="yr" :value="yr">
                                                {{ yr }}
                                            </option>
                                        </select>
                                    </div>
                                    <div class="filter-field filter-date-field">
                                        <label for="archive-date-filter-type">Published date</label>
                                        <div class="published-date-controls" :class="{ 'is-choose-mode': dateType === 'choose' }">
                                            <select id="archive-date-filter-type" v-model="dateType" class="archive-select">
                                                <option value="any">Any date</option>
                                                <option value="today">Today</option>
                                                <option value="this_week">This week</option>
                                                <option value="choose">Choose date</option>
                                            </select>
                                            <input
                                                v-show="dateType === 'choose'"
                                                type="date"
                                                id="archive-date-filter-value"
                                                v-model="dateValue"
                                                class="archive-select date-picker-input"
                                                aria-label="Choose archived date"
                                            >
                                        </div>
                                    </div>
                                </div>
                                <div class="filter-panel-footer">
                                    <button type="button" class="clear-filters-btn" @click="clearFilterControls">Clear filters</button>
                                    <button type="submit" class="apply-filters-btn">
                                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> Apply
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>

                <!-- Active filter summary -->
                <div v-if="hasActiveFilters" id="search-message" class="mb-5 flex flex-wrap items-center justify-between gap-2 text-xs text-wine font-medium bg-[#fbf6f8] border border-[#ebd8df] rounded-lg px-3.5 py-2">
                    <span>
                        Showing archived results
                        <span v-if="route.query.q"> for “{{ route.query.q }}”</span>
                        <span v-if="selectedCategory !== 'All'"> in {{ selectedCategory }}</span>
                        ({{ total }} {{ total === 1 ? 'article' : 'articles' }})
                    </span>
                    <button type="button" class="text-[11px] font-bold underline cursor-pointer" @click="searchQuery = ''; clearFilterControls(); applyArchiveFilters();">
                        Reset
                    </button>
                </div>

                <!-- Loading State -->
                <div v-if="loading" class="py-16 text-center text-stone-400">
                    <div class="inline-block animate-spin rounded-full h-8 w-8 border-4 border-stone-200 border-t-[#5c0a18] mb-4"></div>
                    <p class="text-xs uppercase tracking-widest text-stone-500 font-bold">Retrieving records…</p>
                </div>

                <!-- Error State -->
                <div v-else-if="error" class="p-8 text-center text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl my-8">
                    <i class="fa-solid fa-circle-exclamation text-3xl mb-3 block"></i>
                    <p class="text-sm font-bold">{{ error }}</p>
                    <button type="button" @click="fetchArchives(1)" class="mt-4 px-4 py-2 bg-[#5c0a18] text-white text-xs font-bold rounded-lg hover:bg-[#400817] transition-colors">
                        Try Again
                    </button>
                </div>

                <!-- Archived Articles Grid -->
                <template v-else>
                    <div id="archive-articles" class="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-8">
                        <article v-for="article in articles" :key="article.id" class="archive-item p-4 rounded-xl border border-stone-100 hover:border-stone-200 hover:shadow-sm transition-all bg-white" :class="{ 'no-image': !hasArticleImage(article.imageUrl) }" :data-article-id="article.id">
                            <router-link v-if="hasArticleImage(article.imageUrl)" :to="'/article/' + (article.slug || article.id)" class="archive-image-trigger rounded-lg overflow-hidden bg-stone-100" :aria-label="'Read article: ' + article.title">
                                <div class="article-image archive-image w-full h-full">
                                    <img :src="optimizeCloudinaryUrl(article.imageUrl, { width: 600 })" :alt="article.title" class="w-full h-full object-cover hover:scale-105 transition-transform duration-300" loading="lazy" decoding="async">
                                </div>
                            </router-link>
                            <div class="archive-item-copy flex flex-col justify-between flex-grow min-w-0">
                                <div>
                                    <div class="flex items-start justify-between gap-2 mb-1">
                                        <div class="article-meta !m-0 text-xs text-stone-500">
                                            <span class="article-category-label font-bold text-wine">{{ article.category || 'The Lens' }}</span>
                                            <span class="article-meta-separator" aria-hidden="true">·</span>
                                            <time>{{ article.publishedAt }}</time>
                                        </div>
                                        <FavoriteButton :article="article" compact />
                                    </div>
                                    <h3 class="font-display font-bold text-stone-900 line-clamp-2 mb-2">
                                        <router-link :to="'/article/' + (article.slug || article.id)" class="article-title-button">
                                            {{ article.title }}
                                        </router-link>
                                    </h3>
                                </div>
                                <div>
                                    <p class="article-byline mb-2">
                                        <i class="fa-solid fa-pen-nib text-stone-400 mr-1" aria-hidden="true"></i>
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
                                    <div class="article-stats flex items-center gap-4 text-[11px] text-[#7c6d73] font-bold">
                                        <span class="article-like-count" :title="Number(article.likes || 0) === 1 ? '1 like' : `${Number(article.likes || 0).toLocaleString()} likes`"><i class="fa-regular fa-heart mr-1"></i> {{ Number(article.likes || 0).toLocaleString() }}</span>
                                        <span class="article-view-count" :title="Number(article.views || 0) === 1 ? '1 view' : `${Number(article.views || 0).toLocaleString()} views`"><i class="fa-regular fa-eye mr-1"></i> {{ Number(article.views || 0).toLocaleString() }}</span>
                                        <button type="button" class="article-share-button" :title="Number(article.shares || 0) === 1 ? '1 share — Copy article link' : `${Number(article.shares || 0).toLocaleString()} shares — Copy article link`" @click="handleShare(article, $event)">
                                            <i class="fa-solid fa-share-nodes mr-1"></i> {{ Number(article.shares || 0).toLocaleString() }}
                                        </button>
                                        <span class="article-favorite-count" :title="Number(article.favorites || 0) === 1 ? '1 favorite' : `${Number(article.favorites || 0).toLocaleString()} favorites`"><i class="fa-regular fa-bookmark mr-1"></i> {{ Number(article.favorites || 0).toLocaleString() }}</span>
                                    </div>
                                </div>
                            </div>
                        </article>

                        <!-- Empty State -->
                        <div v-if="articles.length === 0" class="archive-empty-state col-span-full p-12 text-center text-slate-400 border border-dashed border-slate-200 rounded-2xl my-6">
                            <i class="fa-regular fa-folder-open text-4xl mb-3 text-slate-300 block" aria-hidden="true"></i>
                            <h3 class="font-bold text-lg text-slate-700">No archived stories found</h3>
                            <p class="text-xs text-slate-500 mt-1">Only officer-archived stories or articles published four or more years ago appear here.</p>
                        </div>
                    </div>

                    <!-- Pagination -->
                    <div v-if="pagination && pagination.length > 3" class="mt-8 flex flex-wrap justify-center items-center gap-1.5">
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
            </section>
        </main>
    </PublicLayout>
</template>
