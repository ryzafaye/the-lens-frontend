<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import StafferArticleModals from '../../components/StafferArticleModals.vue';
import { getStafferDashboard } from '../../services/api.js';
import { currentUser, setAuthUser } from '../../stores/auth.js';
import { optimizeCloudinaryUrl } from '../../utils/image.js';
import { formatCategoryDisplay } from '../../utils/categoryFormat.js';

const router = useRouter();

const isLoading = ref(true);
const loadError = ref('');

function extractFirstName(rawName) {
    const trimmed = String(rawName || '').trim();
    if (!trimmed) return 'Staffer';
    return trimmed.split(/\s+/)[0] || 'Staffer';
}

const initialName =
    currentUser?.full_name ||
    currentUser?.name ||
    localStorage.getItem('userName') ||
    'Staffer';
const firstName = ref(extractFirstName(initialName));
const brokenImages = ref({});

function markImageBroken(id) {
    if (!id) return;
    brokenImages.value = { ...brokenImages.value, [id]: true };
}

const metrics = ref({
    totalViews: 0,
    published: 0,
    pendingReview: 0,
    drafts: 0,
    viewsWindowLabel: '',
    currentMonthLabel: '',
});
const recentSubmissions = ref([]);
const mostViewedThisMonth = ref([]);
const categories = ref([]);

const isViewerOpen = ref(false);
const activeArticle = ref(null);
const editingArticle = ref(null);

function getAuthorAvatar(article) {
    const raw =
        article?.author_avatar ||
        article?.authorAvatar ||
        currentUser?.avatar_url ||
        currentUser?.profile_picture_url ||
        currentUser?.avatar ||
        localStorage.getItem('userAvatar');
    if (!raw) return '/images/member-placeholder.svg';
    return optimizeCloudinaryUrl(raw, { width: 100, crop: 'limit' });
}

function formatNumber(num) {
    if (!num) return '0';
    return Number(num).toLocaleString('en-US');
}

function calculateReadingTime(text) {
    if (!text) return '1 min read';
    const plainText = String(text).replace(/<[^>]+>/g, '').trim();
    const words = plainText.split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.ceil(words / 200));
    return `${minutes} min read`;
}

function resolveDisplayStatus(article) {
    const s = String(article?.status || 'Draft').trim().toLowerCase();
    const hasRemarks = Boolean(String(article?.remarks || '').trim());
    if (article?.isForRevision || s.includes('revision') || (s === 'draft' && hasRemarks)) {
        return 'For Revision';
    }
    if (s.includes('publish') || s.includes('approve')) return 'Published';
    if (s.includes('pending')) return 'Pending Review';
    if (s === 'archived') return 'Archived';
    return 'Draft';
}

function getBadgeClass(article) {
    const s = resolveDisplayStatus(article).toLowerCase();
    if (s.includes('publish')) return 'status-published';
    if (s.includes('pending')) return 'status-pending';
    if (s.includes('revision')) return 'status-revision';
    return 'status-draft';
}

function openArticleViewer(article) {
    activeArticle.value = article;
    isViewerOpen.value = true;
}

function closeArticleViewer() {
    isViewerOpen.value = false;
    activeArticle.value = null;
}

function openEditModal(article, event) {
    if (event) event.stopPropagation();
    closeArticleViewer();
    editingArticle.value = article;
}

function closeEditModal() {
    editingArticle.value = null;
}

function navigateToTab(tab, sort = null) {
    const query = { tab };
    if (sort) query.sort = sort;
    router.push({ path: '/staffer/my-submissions', query });
}

async function loadDashboard() {
    isLoading.value = true;
    loadError.value = '';
    try {
        const data = await getStafferDashboard(true);
        if (data?.user) {
            setAuthUser(data.user);
            const rawName = data.user.full_name || data.user.name || '';
            if (String(rawName).trim()) {
                firstName.value = extractFirstName(rawName);
            }
        }
        if (data?.metrics) {
            metrics.value = { ...metrics.value, ...data.metrics };
        }
        recentSubmissions.value = Array.isArray(data?.recentSubmissions) ? data.recentSubmissions : [];
        mostViewedThisMonth.value = Array.isArray(data?.mostViewedThisMonth) ? data.mostViewedThisMonth : [];
        if (Array.isArray(data?.categories)) {
            categories.value = data.categories;
        }
    } catch (err) {
        loadError.value = err?.response?.data?.message || 'Unable to load dashboard data.';
    } finally {
        isLoading.value = false;
    }
}

onMounted(() => {
    loadDashboard();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container staffer-dashboard-container">
            <!-- Greeting & Quick Action Header -->
            <div class="writer-header-row animate-fade-in delay-1">
                <div class="writer-header-left">
                    <h1 class="writer-greeting" id="writer-greeting-heading">
                        Welcome back, <span class="writer-name-highlight">{{ firstName }}!</span>
                    </h1>
                    <p class="writer-greeting-subtitle">Here is your publication overview and manuscript status.</p>
                </div>
                <div class="writer-header-right">
                    <router-link to="/staffer/submit-article" class="btn-primary-action">
                        <i class="fa-solid fa-feather-pointed"></i>
                        <span>New Article</span>
                    </router-link>
                </div>
            </div>

            <!-- Error Banner -->
            <div v-if="loadError" class="dash-error-banner" role="alert">
                <span>{{ loadError }}</span>
                <button type="button" class="btn-retry" @click="loadDashboard">Retry</button>
            </div>

            <!-- 4 Analytics Metric Cards -->
            <section class="writer-analytics-grid animate-fade-in delay-2" aria-label="Staffer statistics">
                <div
                    class="writer-stat-card"
                    role="button"
                    tabindex="0"
                    :title="metrics.viewsWindowLabel ? `Total Views (${metrics.viewsWindowLabel})` : 'Total Views (Last 6 Months)'"
                    @click="navigateToTab('published', 'popular')"
                    @keydown.enter="navigateToTab('published', 'popular')"
                >
                    <div class="stat-number">{{ formatNumber(metrics.totalViews) }}</div>
                    <div class="stat-label">Total Views</div>
                </div>
                <div
                    class="writer-stat-card"
                    role="button"
                    tabindex="0"
                    title="View all published articles"
                    @click="navigateToTab('published')"
                    @keydown.enter="navigateToTab('published')"
                >
                    <div class="stat-number">{{ formatNumber(metrics.published) }}</div>
                    <div class="stat-label">Published Articles</div>
                </div>
                <div
                    class="writer-stat-card"
                    role="button"
                    tabindex="0"
                    title="View articles pending review"
                    @click="navigateToTab('pending')"
                    @keydown.enter="navigateToTab('pending')"
                >
                    <div class="stat-number">{{ formatNumber(metrics.pendingReview) }}</div>
                    <div class="stat-label">Pending Review</div>
                </div>
                <div
                    class="writer-stat-card"
                    role="button"
                    tabindex="0"
                    title="View draft articles"
                    @click="navigateToTab('drafts')"
                    @keydown.enter="navigateToTab('drafts')"
                >
                    <div class="stat-number">{{ formatNumber(metrics.drafts) }}</div>
                    <div class="stat-label">Drafts</div>
                </div>
            </section>

            <!-- Dashboard Content 2-Column Grid -->
            <div class="writer-dashboard-content-grid animate-fade-in delay-3">
                <!-- Left Column: Recent Articles -->
                <div class="writer-recent-column">
                    <div class="writer-section-header">
                        <div class="section-title-wrap">
                            <h2 class="writer-section-title">My Recent Articles</h2>
                        </div>
                        <router-link to="/staffer/my-submissions" class="view-all-link">
                            <span>View all</span>
                            <i class="fa-solid fa-arrow-right"></i>
                        </router-link>
                    </div>

                    <div v-if="isLoading" style="padding: 40px 0; text-align: center;">
                        <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
                    </div>

                    <section v-else class="writer-articles-list">
                        <article
                            v-for="art in recentSubmissions"
                            :key="art.id"
                            class="writer-article-card cursor-pointer"
                            @click="openArticleViewer(art)"
                        >
                            <div class="article-card-header">
                                <div class="article-card-meta">
                                    <span class="article-card-category">{{ formatCategoryDisplay(art.category) }}</span>
                                    <span class="meta-dot">&bull;</span>
                                    <span class="article-card-date">
                                        <i class="fa-regular fa-calendar"></i> {{ art.date }}
                                    </span>
                                </div>
                                <div class="article-card-status-top">
                                    <span class="status-badge" :class="getBadgeClass(art)">{{ resolveDisplayStatus(art) }}</span>
                                </div>
                            </div>

                            <div class="article-card-body">
                                <div
                                    class="article-card-thumb"
                                    :class="{ 'is-blank': !art.image || brokenImages[art.id] }"
                                >
                                    <img
                                        v-if="art.image && !brokenImages[art.id]"
                                        :src="optimizeCloudinaryUrl(art.image, { width: 320 })"
                                        :alt="art.coverTitle || art.title"
                                        loading="lazy"
                                        decoding="async"
                                        @error="markImageBroken(art.id)"
                                    >
                                </div>
                                <div class="article-card-body-content">
                                    <h3 class="article-card-title">{{ art.title }}</h3>
                                    <div
                                        v-if="resolveDisplayStatus(art) === 'Published' || resolveDisplayStatus(art) === 'Archived'"
                                        class="article-card-stats-row"
                                    >
                                        <span class="article-card-date" title="Views">
                                            <i class="fa-regular fa-eye"></i> {{ formatNumber(art.views) }}
                                        </span>
                                        <span class="article-card-date" title="Likes">
                                            <i class="fa-regular fa-heart"></i> {{ formatNumber(art.likes || 0) }}
                                        </span>
                                        <span class="article-card-date" title="Shares">
                                            <i class="fa-solid fa-share-nodes"></i> {{ formatNumber(art.shares || 0) }}
                                        </span>
                                        <span class="article-card-date" title="Favorites">
                                            <i class="fa-regular fa-bookmark"></i> {{ formatNumber(art.favorites || 0) }}
                                        </span>
                                    </div>
                                </div>

                                <div v-if="art.canEdit" class="article-card-actions">
                                    <button
                                        type="button"
                                        class="btn-box-edit"
                                        title="Edit article"
                                        @click.stop="openEditModal(art, $event)"
                                    >
                                        <i class="fa-solid fa-pen-to-square"></i>
                                        <span>Edit</span>
                                    </button>
                                </div>
                            </div>
                        </article>

                        <div v-if="recentSubmissions.length === 0" class="writer-empty-state">
                            <i class="fa-regular fa-folder-open"></i>
                            <p class="empty-title">No Articles Yet</p>
                            <p class="empty-subtitle">You have not submitted or drafted any articles yet. Click "New Article" above to begin.</p>
                        </div>
                    </section>
                </div>

                <!-- Right Column: Top Performing Articles -->
                <aside class="writer-top-performing-column">
                    <section class="card-panel">
                        <div class="panel-header">
                            <h2 class="panel-title">Top Performing Articles</h2>
                            <span class="panel-badge" title="Top 5 most viewed published articles">
                                Most Viewed
                            </span>
                        </div>

                        <div class="ranked-list">
                            <div
                                v-for="(topArt, index) in mostViewedThisMonth.slice(0, 5)"
                                :key="topArt.id"
                                class="ranked-item cursor-pointer"
                                @click="openArticleViewer(topArt)"
                            >
                                <span class="rank-number" :class="{ 'top-rank': index === 0 }">{{ index + 1 }}.</span>
                                <div
                                    class="ranked-thumb"
                                    :class="{ 'is-blank': !topArt.image || brokenImages[topArt.id] }"
                                >
                                    <img
                                        v-if="topArt.image && !brokenImages[topArt.id]"
                                        :src="optimizeCloudinaryUrl(topArt.image, { width: 200 })"
                                        :alt="topArt.coverTitle || topArt.title"
                                        loading="lazy"
                                        decoding="async"
                                        @error="markImageBroken(topArt.id)"
                                    >
                                </div>
                                <div class="ranked-content">
                                    <div class="ranked-category-tag">{{ formatCategoryDisplay(topArt.category) }}</div>
                                    <button
                                        type="button"
                                        class="ranked-title-btn"
                                        :title="topArt.title"
                                    >
                                        {{ topArt.title }}
                                    </button>
                                    <div class="ranked-meta-row">
                                        <span class="ranked-author" :title="topArt.author">
                                            <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                            <span class="ranked-author-name">{{ topArt.author }}</span>
                                        </span>
                                        <span class="ranked-stats">
                                            <span class="stat-metric" title="Views">
                                                <i class="fa-regular fa-eye" aria-hidden="true"></i> {{ formatNumber(topArt.views) }}
                                            </span>
                                            <span class="stat-metric" title="Likes">
                                                <i class="fa-regular fa-heart" aria-hidden="true"></i> {{ formatNumber(topArt.likes || 0) }}
                                            </span>
                                            <span class="stat-metric" title="Shares">
                                                <i class="fa-solid fa-share-nodes" aria-hidden="true"></i> {{ formatNumber(topArt.shares || 0) }}
                                            </span>
                                            <span class="stat-metric" title="Favorites">
                                                <i class="fa-regular fa-bookmark" aria-hidden="true"></i> {{ formatNumber(topArt.favorites || 0) }}
                                            </span>
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div v-if="!isLoading && mostViewedThisMonth.length === 0" style="font-size: 0.85rem; color: #667085; text-align: center; padding: 24px 0;">
                                No published articles yet.
                            </div>
                        </div>
                    </section>
                </aside>
            </div>
        </main>

        <!-- Officer-Matched Article Viewer & Edit Modals -->
        <StafferArticleModals
            :viewer-article="isViewerOpen ? activeArticle : null"
            :edit-article="editingArticle"
            :categories="categories"
            @close-viewer="closeArticleViewer"
            @close-edit="closeEditModal"
            @open-edit="openEditModal"
            @saved="loadDashboard"
        />
    </PortalLayout>
</template>

<style scoped>
.staffer-dashboard-container {
    gap: 24px !important;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
}

.dash-error-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #991b1b;
    border-radius: 10px;
    font-size: 0.84rem;
}

.btn-retry {
    background: #ffffff;
    color: #991b1b;
    border: 1px solid #fca5a5;
    border-radius: 7px;
    padding: 5px 11px;
    font-weight: 700;
    font-size: 0.78rem;
    cursor: pointer;
}

/* 1. DASHBOARD HEADER */
.writer-header-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 2px;
}

.writer-header-left {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1 1 320px;
    min-width: 0;
    max-width: 100%;
}

.writer-greeting {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.85rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    line-height: 1.28;
    margin: 0;
    letter-spacing: -0.01em;
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    overflow: visible;
    overflow-wrap: break-word;
    word-break: normal;
}

.writer-name-highlight {
    color: var(--sidebar-maroon, #5c0a18);
    display: inline;
    overflow-wrap: anywhere;
}

.writer-greeting-subtitle {
    font-size: 0.88rem;
    color: var(--text-muted, #667085);
    margin: 0;
}

.writer-header-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
    align-self: center;
}

.btn-primary-action {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    padding: 0 16px;
    background-color: var(--sidebar-maroon, #5c0a18);
    color: #ffffff;
    border-radius: 8px;
    font-size: 0.82rem;
    font-weight: 600;
    text-decoration: none;
    box-sizing: border-box;
    transition: background-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
    box-shadow: 0 1px 2px rgba(92, 10, 24, 0.12);
}

.btn-primary-action:hover {
    background-color: var(--sidebar-maroon-hover, #480712);
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(92, 10, 24, 0.18);
}

.btn-primary-action i {
    font-size: 0.82rem;
}

/* 2. PERSONAL ANALYTICS (Thin Maroon Border on Analytics Cards, Large Numbers) */
.writer-analytics-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 18px;
}

.writer-stat-card {
    background-color: #ffffff;
    border: 1px solid var(--sidebar-maroon, #5c0a18);
    border-radius: 12px;
    padding: 20px 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-shadow: 0 1px 3px rgba(92, 10, 24, 0.05);
    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease, border-color 0.2s ease;
    cursor: pointer;
    user-select: none;
}

.writer-stat-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px -2px rgba(92, 10, 24, 0.12);
    border-color: var(--sidebar-maroon-hover, #480612);
}

.stat-number {
    font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, sans-serif);
    font-size: 1.95rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    line-height: 1.05;
    letter-spacing: -0.025em;
}

.stat-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted, #667085);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-top: 8px;
}

/* 3. MY RECENT ARTICLES HEADER */
.writer-section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-top: 6px;
    margin-bottom: -6px;
}

.section-title-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
}

.writer-section-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.35rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    margin: 0;
    line-height: 1.25;
}

.view-all-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--sidebar-maroon, #5c0a18);
    text-decoration: none;
    transition: all 0.15s ease;
}

.view-all-link:hover {
    color: var(--sidebar-maroon-hover, #480712);
    text-decoration: underline;
    transform: translateX(2px);
}

.view-all-link i {
    font-size: 0.75rem;
}

/* 4. RECENT ARTICLES CARDS */
.writer-articles-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 40px;
    min-width: 0;
    width: 100%;
}

.writer-article-card {
    background-color: #ffffff;
    border: 1px solid var(--border-subtle, #eaecf0);
    border-radius: 10px;
    padding: 20px 24px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.03);
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    cursor: pointer;
    transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
}

.writer-article-card:hover {
    border-color: #5c0a18;
    box-shadow: 0 6px 16px rgba(92, 10, 24, 0.07);
    transform: translateY(-2px);
}

.article-card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
}

.article-card-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    flex: 1;
    min-width: 0;
}

.article-card-status-top {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.article-card-body {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
}

.article-card-thumb {
    width: 112px;
    height: 80px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    background: #f8f5f6;
    border: 1px solid #eaecf0;
}

.article-card-thumb.is-blank {
    background: transparent;
    border-color: transparent;
}

.article-card-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.ranked-thumb {
    width: 54px;
    height: 54px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    background: #f8f5f6;
    border: 1px solid #eaecf0;
}

.ranked-thumb.is-blank {
    background: transparent;
    border-color: transparent;
}

.ranked-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

@media (max-width: 540px) {
    .article-card-thumb {
        width: 84px;
        height: 64px;
    }
}

.article-card-body-content {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
}

.article-card-actions {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-shrink: 0;
}

.article-card-category {
    font-size: 0.70rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--sidebar-maroon, #5c0a18);
    background-color: #fdf2f2;
    border: 1px solid #fde8e8;
    padding: 2px 7px;
    border-radius: 4px;
    line-height: 1.2;
}

.meta-dot {
    color: #98a2b3;
    font-size: 0.75rem;
}

.article-card-date {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.76rem;
    color: var(--text-muted, #667085);
    font-weight: 500;
}

.article-card-date i {
    font-size: 0.72rem;
    color: #98a2b3;
}

.article-card-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.05rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    line-height: 1.35;
    margin: 0;
    text-align: left;
    transition: color 0.15s ease;
    word-break: break-word;
}

.writer-article-card:hover .article-card-title {
    color: var(--sidebar-maroon, #5c0a18);
}

.article-card-stats-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-top: 6px;
}

.btn-box-edit {
    background-color: #f2f4f7;
    border: 1px solid #eaecf0;
    color: #344054;
    font-size: 0.80rem;
    font-weight: 600;
    height: 32px;
    padding: 0 12px;
    border-radius: 6px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: all 0.15s ease;
    white-space: nowrap;
}

.btn-box-edit:hover {
    background-color: #fef2f2;
    border-color: #fecdd3;
    color: var(--sidebar-maroon, #5c0a18);
    transform: translateY(-1px);
}

/* 5. STATUS BADGES */
.status-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 3px 10px;
    border-radius: 9999px;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    line-height: 1.3;
    white-space: nowrap;
}

.status-badge.status-published {
    background-color: #e6f4ea;
    color: #137333;
    border: 1px solid #cce8d4;
}

.status-badge.status-pending {
    background-color: #fef7e0;
    color: #b06000;
    border: 1px solid #fdeec2;
}

.status-badge.status-revision {
    background-color: #fef3f2;
    color: #b42318;
    border: 1px solid #fedfdb;
}

.status-badge.status-draft {
    background-color: #f2f4f7;
    color: #475467;
    border: 1px solid #eaecf0;
}

/* 6. EMPTY STATE */
.writer-empty-state {
    background-color: #ffffff;
    border: 1px solid var(--border-subtle, #eaecf0);
    border-radius: 12px;
    padding: 48px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    color: #98a2b3;
}

.writer-empty-state i {
    font-size: 2.2rem;
    color: #cbd5e1;
    margin-bottom: 12px;
}

.empty-title {
    font-size: 0.95rem;
    font-weight: 700;
    color: #344054;
    margin: 0 0 4px 0;
}

.empty-subtitle {
    font-size: 0.80rem;
    color: #98a2b3;
    margin: 0;
}

/* 7. 2-COLUMN CONTENT GRID & TOP PERFORMING PANEL */
.writer-dashboard-content-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.85fr) minmax(280px, 1fr);
    gap: 24px;
    align-items: start;
    margin-top: 8px;
    margin-bottom: 40px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
}

.writer-recent-column {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    max-width: 100%;
}

.writer-top-performing-column {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    max-width: 100%;
}

.writer-top-performing-column .card-panel {
    background-color: #ffffff;
    border: 1px solid var(--border-light, #eaecf0);
    border-radius: 12px;
    padding: 22px 24px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04);
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
}

.writer-top-performing-column .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px 12px;
    margin-bottom: 18px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border-light, #eaecf0);
}

.writer-top-performing-column .panel-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.15rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    margin: 0;
    line-height: 1.3;
}

.writer-top-performing-column .panel-badge {
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 3px 9px;
    border-radius: 999px;
    background-color: #fff1f2;
    color: var(--sidebar-maroon, #5c0a18);
    border: 1px solid #fecdd3;
    white-space: nowrap;
}

.writer-top-performing-column .ranked-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.writer-top-performing-column .ranked-item {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border-light, #eaecf0);
    border-radius: 8px;
    cursor: pointer;
    transition: transform 0.15s ease, background-color 0.15s ease;
}

.writer-top-performing-column .ranked-item:last-child {
    border-bottom: none;
}

.writer-top-performing-column .ranked-item:hover {
    transform: translateX(4px);
    background-color: #fafbfc;
}

.writer-top-performing-column .rank-number {
    font-size: 0.92rem;
    font-weight: 700;
    color: var(--text-muted, #667085);
    min-width: 22px;
    padding-top: 1px;
}

.writer-top-performing-column .rank-number.top-rank {
    color: var(--sidebar-maroon, #5c0a18);
}

.writer-top-performing-column .ranked-content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.writer-top-performing-column .ranked-category-tag {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--sidebar-maroon, #5c0a18);
    line-height: 1.2;
}

.writer-top-performing-column .ranked-title-btn {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    line-height: 1.35;
    text-align: left;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: normal;
    word-break: break-word;
    transition: color 0.15s ease;
}

.writer-top-performing-column .ranked-title-btn:hover {
    color: var(--sidebar-maroon, #5c0a18);
}

.writer-top-performing-column .ranked-meta-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    font-size: 0.75rem;
    color: var(--text-muted, #667085);
    margin-top: 4px;
    min-width: 0;
    width: 100%;
}

.writer-top-performing-column .ranked-author {
    display: flex;
    align-items: center;
    gap: 5px;
    font-weight: 700;
    color: var(--sidebar-maroon, #5c0a18);
    max-width: 100%;
    min-width: 0;
}

.writer-top-performing-column .ranked-author i {
    font-size: 0.70rem;
    flex-shrink: 0;
}

.writer-top-performing-column .ranked-author-name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}

.writer-top-performing-column .ranked-stats {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    color: #475467;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

.writer-top-performing-column .stat-metric {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.writer-top-performing-column .stat-metric i {
    color: #667085;
}

@media (max-width: 1080px) {
    .writer-dashboard-content-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

@media (max-width: 900px) {
    .writer-analytics-grid {
        grid-template-columns: repeat(2, 1fr);
        gap: 14px;
    }

    .writer-header-row {
        flex-direction: column;
        align-items: flex-start;
        gap: 14px;
    }

    .writer-header-left {
        flex: none;
        width: 100%;
    }

    .writer-header-right {
        width: 100%;
        justify-content: flex-start;
    }
}

.viewer-cover-img {
    width: auto;
    max-width: 100%;
    max-height: 460px;
    height: auto;
    object-fit: contain;
    display: block;
    margin: 0 auto 20px;
    border-radius: 10px;
}

@media (max-width: 768px) {
    .article-card-header {
        align-items: flex-start;
    }

    .article-card-meta {
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
    }

    .article-card-meta .meta-dot {
        display: none;
    }

    .article-card-meta .article-card-date {
        font-size: 0.72rem;
    }

    .article-card-thumb.is-blank,
    .ranked-thumb.is-blank {
        display: none !important;
    }
}

@media (max-width: 640px) {
    .staffer-dashboard-container {
        gap: 18px !important;
        padding: 16px 14px !important;
    }

    .writer-greeting {
        font-size: 1.5rem;
    }

    .writer-greeting-subtitle {
        font-size: 0.82rem;
    }

    .writer-analytics-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }

    .writer-stat-card {
        min-width: 0;
        padding: 14px;
        border-radius: 10px;
    }

    .stat-number {
        font-size: 1.5rem;
    }

    .stat-label {
        font-size: 0.68rem;
        margin-top: 6px;
    }

    .writer-article-card {
        padding: 14px 16px;
    }

    .writer-top-performing-column .card-panel {
        padding: 16px;
    }

    .article-card-body {
        flex-direction: row !important;
        flex-wrap: wrap !important;
        align-items: flex-start !important;
        gap: 12px !important;
        min-width: 0 !important;
        max-width: 100% !important;
    }

    .article-card-thumb {
        width: 80px !important;
        height: 80px !important;
        flex-shrink: 0 !important;
    }

    .article-card-body-content {
        flex: 1 1 0 !important;
        width: auto !important;
        min-width: 0 !important;
    }

    .article-card-title {
        width: 100% !important;
        max-width: 100% !important;
        overflow-wrap: break-word !important;
        word-break: break-word !important;
    }

    .article-card-actions {
        flex-basis: 100% !important;
        width: 100% !important;
        justify-content: flex-end !important;
        flex-wrap: wrap !important;
    }
}

@media (max-width: 380px) {
    .writer-analytics-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
    }

    .writer-stat-card {
        padding: 12px;
    }
}
</style>
