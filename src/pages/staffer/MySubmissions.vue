<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getStafferSubmissions, deleteStafferDraft } from '../../services/api.js';
import { currentUser } from '../../stores/auth.js';
import { optimizeCloudinaryUrl } from '../../utils/image.js';
import { formatCleanArticleContent } from '../../utils/articleContent.js';
import { formatCategoryDisplay } from '../../utils/categoryFormat.js';
import { confirmAction, showToast as globalShowToast } from '../../utils/modal.js';

const router = useRouter();
const route = useRoute();

const isLoading = ref(true);
const loadError = ref('');
const articles = ref([]);
const activeTab = ref('all');
const searchQuery = ref('');
const currentSort = ref('newest');

const isViewerOpen = ref(false);
const activeArticle = ref(null);
const brokenImages = ref({});

function markImageBroken(id) {
    if (!id) return;
    brokenImages.value = { ...brokenImages.value, [id]: true };
}

const isRemarksModalOpen = ref(false);
const remarksArticle = ref(null);

function showToast(msg, type = 'success') {
    globalShowToast(msg, type);
}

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

function calculateReadingTime(text) {
    if (!text) return '1 min read';
    const plainText = String(text).replace(/<[^>]+>/g, '').trim();
    const words = plainText.split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.ceil(words / 200));
    return `${minutes} min read`;
}

function formatNumber(num) {
    if (!num) return '0';
    return Number(num).toLocaleString('en-US');
}

function resolveDisplayStatus(art) {
    const s = String(art?.status || 'Draft').trim().toLowerCase();
    const hasRemarks = Boolean(String(art?.remarks || '').trim());
    if (art?.isForRevision || s.includes('revision') || (s === 'draft' && hasRemarks)) {
        return 'For Revision';
    }
    if (s.includes('publish') || s.includes('approve')) return 'Published';
    if (s.includes('pending')) return 'Pending Review';
    if (s === 'archived') return 'Archived';
    return 'Draft';
}

function getBadgeClass(art) {
    const s = resolveDisplayStatus(art).toLowerCase();
    if (s.includes('publish')) return 'status-published';
    if (s.includes('pending')) return 'status-pending';
    if (s.includes('revision')) return 'status-revision';
    return 'status-draft';
}

const tabEmptyInfo = computed(() => {
    switch (activeTab.value) {
        case 'published':
            return { icon: 'fa-solid fa-circle-check', title: 'No published articles yet' };
        case 'pending':
            return { icon: 'fa-regular fa-clock', title: 'No pending articles' };
        case 'revision':
            return { icon: 'fa-solid fa-rotate-left', title: 'No articles for revision' };
        case 'drafts':
            return { icon: 'fa-regular fa-folder-open', title: 'No drafts yet' };
        default:
            return { icon: 'fa-regular fa-newspaper', title: 'No articles yet' };
    }
});

const tabCounts = computed(() => {
    const counts = { all: articles.value.length, published: 0, pending: 0, revision: 0, drafts: 0 };
    articles.value.forEach((art) => {
        const displayStatus = resolveDisplayStatus(art);
        if (displayStatus === 'Published') counts.published++;
        else if (displayStatus === 'Pending Review') counts.pending++;
        else if (displayStatus === 'For Revision') counts.revision++;
        else if (displayStatus === 'Draft') counts.drafts++;
    });
    return counts;
});

const filteredArticles = computed(() => {
    let list = articles.value.slice();

    if (activeTab.value !== 'all') {
        list = list.filter((art) => {
            const displayStatus = resolveDisplayStatus(art);
            if (activeTab.value === 'published') return displayStatus === 'Published';
            if (activeTab.value === 'pending') return displayStatus === 'Pending Review';
            if (activeTab.value === 'revision') return displayStatus === 'For Revision';
            if (activeTab.value === 'drafts') return displayStatus === 'Draft';
            return true;
        });
    }

    const q = searchQuery.value.trim().toLowerCase();
    if (q) {
        list = list.filter((art) => {
            const title = String(art.title || '').toLowerCase();
            const category = String(art.category || '').toLowerCase();
            const excerpt = String(art.excerpt || '').toLowerCase();
            return title.includes(q) || category.includes(q) || excerpt.includes(q);
        });
    }

    list.sort((a, b) => {
        if (currentSort.value === 'newest') {
            return new Date(b.rawDate || b.createdAt || b.created_at || 0) - new Date(a.rawDate || a.createdAt || a.created_at || 0);
        }
        if (currentSort.value === 'oldest') {
            return new Date(a.rawDate || a.createdAt || a.created_at || 0) - new Date(b.rawDate || b.createdAt || b.created_at || 0);
        }
        if (currentSort.value === 'popular') {
            return (Number(b.views) || 0) - (Number(a.views) || 0);
        }
        if (currentSort.value === 'az') {
            return String(a.title || '').localeCompare(String(b.title || ''));
        }
        return 0;
    });

    return list;
});

function clearSearch() {
    searchQuery.value = '';
}

function resetFilters() {
    searchQuery.value = '';
    activeTab.value = 'all';
    currentSort.value = 'newest';
}

function openViewer(art) {
    activeArticle.value = art;
    isViewerOpen.value = true;
}

function closeViewer() {
    isViewerOpen.value = false;
    activeArticle.value = null;
}

function openRemarksModal(art, event) {
    if (event) event.stopPropagation();
    remarksArticle.value = art;
    isRemarksModalOpen.value = true;
}

function closeRemarksModal() {
    isRemarksModalOpen.value = false;
    remarksArticle.value = null;
}

function editFromRemarks() {
    if (!remarksArticle.value) return;
    const id = remarksArticle.value.id;
    closeRemarksModal();
    router.push({ path: '/staffer/submit-article', query: { draft_id: id } });
}

function goToEdit(id, event) {
    if (event) event.stopPropagation();
    router.push({ path: '/staffer/submit-article', query: { draft_id: id } });
}

async function confirmDeleteDraft(art, event) {
    if (event) event.stopPropagation();

    const confirmed = await confirmAction({
        title: 'Delete Draft',
        message: `Are you sure you want to delete "${art.title}"?`,
        confirmText: 'Delete Draft',
        cancelText: 'Cancel',
        type: 'danger',
    });
    if (!confirmed) return;

    try {
        await deleteStafferDraft(art.id);
        articles.value = articles.value.filter((a) => Number(a.id) !== Number(art.id));
        showToast('Draft deleted successfully.', 'success');
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to delete draft.', 'danger');
    }
}

function syncFiltersFromRoute() {
    if (route.query.tab) {
        const tabLower = String(route.query.tab).toLowerCase();
        if (tabLower === 'draft') activeTab.value = 'drafts';
        else if (['all', 'published', 'pending', 'revision', 'drafts'].includes(tabLower)) {
            activeTab.value = tabLower;
        }
    }
    if (route.query.sort) {
        const validSorts = ['newest', 'oldest', 'popular', 'az'];
        const sortLower = String(route.query.sort).toLowerCase();
        if (validSorts.includes(sortLower)) {
            currentSort.value = sortLower;
        }
    }
}

watch(() => route.query.tab, syncFiltersFromRoute);
watch(() => route.query.sort, syncFiltersFromRoute);
watch(() => route.query.view, (viewId) => {
    if (viewId && articles.value.length > 0) {
        const match = articles.value.find((a) => String(a.id) === String(viewId));
        if (match) openViewer(match);
    }
});

async function loadSubmissions() {
    isLoading.value = true;
    loadError.value = '';
    try {
        const data = await getStafferSubmissions(true);
        articles.value = Array.isArray(data?.submissions) ? data.submissions : [];
        if (route.query.view) {
            const match = articles.value.find((a) => String(a.id) === String(route.query.view));
            if (match) openViewer(match);
        }
    } catch (err) {
        loadError.value = err?.response?.data?.message || 'Could not load submissions.';
    } finally {
        isLoading.value = false;
    }
}

function handleEscape(e) {
    if (e.key === 'Escape') {
        if (isRemarksModalOpen.value) closeRemarksModal();
        else if (isViewerOpen.value) closeViewer();
    }
}

onMounted(() => {
    window.addEventListener('keydown', handleEscape);
    syncFiltersFromRoute();
    loadSubmissions();
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleEscape);
});
</script>

<template>
    <PortalLayout>
        <main class="content-container staffer-submissions-container">
            <!-- Header Row -->
            <div class="writer-header-row animate-fade-in delay-1">
                <div class="writer-header-left">
                    <h1 class="page-title">Manage My Articles</h1>
                </div>
                <div class="writer-header-right">
                    <router-link to="/staffer/submit-article" class="btn-primary-action">
                        <i class="fa-solid fa-feather-pointed"></i>
                        <span>New Article</span>
                    </router-link>
                </div>
            </div>

            <!-- Tabs Navigation (References 1 & 2) -->
            <div class="manage-tabs-container animate-fade-in delay-2" role="tablist" aria-label="Filter my articles">
                <button
                    type="button"
                    class="manage-tab-btn"
                    :class="{ active: activeTab === 'all' }"
                    @click="activeTab = 'all'"
                    role="tab"
                    :aria-selected="activeTab === 'all'"
                >
                    <i class="fa-solid fa-layer-group"></i>
                    <span>All Articles</span>
                    <span id="badge-count-all" class="tab-count-badge">{{ tabCounts.all }}</span>
                </button>
                <button
                    type="button"
                    class="manage-tab-btn"
                    :class="{ active: activeTab === 'published' }"
                    @click="activeTab = 'published'"
                    role="tab"
                    :aria-selected="activeTab === 'published'"
                >
                    <i class="fa-solid fa-circle-check"></i>
                    <span>Published</span>
                    <span id="badge-count-published" class="tab-count-badge">{{ tabCounts.published }}</span>
                </button>
                <button
                    type="button"
                    class="manage-tab-btn"
                    :class="{ active: activeTab === 'pending' }"
                    @click="activeTab = 'pending'"
                    role="tab"
                    :aria-selected="activeTab === 'pending'"
                >
                    <i class="fa-regular fa-clock"></i>
                    <span>Pending Review</span>
                    <span id="badge-count-pending" class="tab-count-badge">{{ tabCounts.pending }}</span>
                </button>
                <button
                    type="button"
                    class="manage-tab-btn"
                    :class="{ active: activeTab === 'revision' }"
                    @click="activeTab = 'revision'"
                    role="tab"
                    :aria-selected="activeTab === 'revision'"
                >
                    <i class="fa-solid fa-rotate-left"></i>
                    <span>For Revision</span>
                    <span id="badge-count-revision" class="tab-count-badge">{{ tabCounts.revision }}</span>
                </button>
                <button
                    type="button"
                    class="manage-tab-btn"
                    :class="{ active: activeTab === 'drafts' }"
                    @click="activeTab = 'drafts'"
                    role="tab"
                    :aria-selected="activeTab === 'drafts'"
                >
                    <i class="fa-regular fa-folder-open"></i>
                    <span>Drafts</span>
                    <span id="badge-count-drafts" class="tab-count-badge">{{ tabCounts.drafts }}</span>
                </button>
            </div>

            <!-- Toolbar: Search Bar & Sort Dropdown -->
            <div class="manage-toolbar animate-fade-in delay-2">
                <div class="manage-search-shell">
                    <i class="fa-solid fa-magnifying-glass search-leading-icon" aria-hidden="true"></i>
                    <input
                        type="text"
                        id="writer-search-input"
                        class="manage-search-input"
                        v-model="searchQuery"
                        placeholder="Search my articles by title, section, or keyword..."
                        aria-label="Search my articles"
                        autocomplete="off"
                    >
                    <button
                        v-if="searchQuery"
                        type="button"
                        id="clear-search-btn"
                        class="clear-search-icon"
                        @click="clearSearch"
                        title="Clear search"
                    >
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div class="review-sort-container">
                    <label for="writer-sort-select" class="review-sort-label">
                        <i class="fa-solid fa-arrow-down-short-wide"></i>
                        <span>Sort:</span>
                    </label>
                    <div class="sort-select-wrapper">
                        <select
                            id="writer-sort-select"
                            v-model="currentSort"
                            class="review-sort-select"
                            aria-label="Sort articles"
                        >
                            <option value="newest">Newest</option>
                            <option value="oldest">Oldest</option>
                            <option value="popular">Most Viewed</option>
                            <option value="az">A–Z</option>
                        </select>
                        <i class="fa-solid fa-chevron-down sort-chevron" aria-hidden="true"></i>
                    </div>
                </div>
            </div>

            <!-- Error Banner -->
            <div v-if="loadError" class="dash-error-banner" role="alert">
                <span>{{ loadError }}</span>
                <button type="button" class="btn-retry" @click="loadSubmissions">Retry</button>
            </div>

            <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <!-- Articles List -->
            <section v-else class="writer-articles-list animate-fade-in delay-3" id="writer-manage-list" aria-label="My articles list">
                <article
                    v-for="art in filteredArticles"
                    :key="art.id"
                    class="writer-article-card manage-article-card"
                    tabindex="0"
                    role="button"
                    :aria-label="'View article: ' + art.title"
                    @click="openViewer(art)"
                    @keydown.enter="openViewer(art)"
                >
                    <div class="article-card-split">
                        <div v-if="art.image && !brokenImages[art.id]" class="card-thumb">
                            <img
                                :src="art.image"
                                :alt="art.coverTitle || art.title"
                                loading="lazy"
                                decoding="async"
                                @error="markImageBroken(art.id)"
                            >
                        </div>

                        <div class="article-card-content-col">
                            <div class="article-card-header">
                                <div class="article-card-meta">
                                    <span class="article-card-category">{{ formatCategoryDisplay(art.category) }}</span>
                                    <span class="meta-dot">&bull;</span>
                                    <span class="article-card-date">
                                        <i class="fa-regular fa-calendar"></i> {{ art.date }}
                                    </span>
                                    <template v-if="resolveDisplayStatus(art) === 'Published' && art.views !== undefined">
                                        <span class="meta-dot">&bull;</span>
                                        <span class="article-card-date">
                                            <i class="fa-regular fa-eye"></i> {{ formatNumber(art.views) }} views
                                        </span>
                                    </template>
                                    <template v-if="art.content">
                                        <span class="meta-dot">&bull;</span>
                                        <span class="article-card-date">
                                            <i class="fa-regular fa-clock"></i> {{ calculateReadingTime(art.content) }}
                                        </span>
                                    </template>
                                    <template v-if="art.remarks && resolveDisplayStatus(art) === 'For Revision'">
                                        <span class="meta-dot">&bull;</span>
                                        <span
                                            class="btn-show-remarks"
                                            @click="openRemarksModal(art, $event)"
                                            style="color: #700f2b; font-size: 0.74rem; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; cursor: pointer;"
                                            title="View feedback"
                                        >
                                            <i class="fa-solid fa-comment-dots"></i> Feedback
                                        </span>
                                    </template>
                                </div>
                                <div class="article-card-status-top">
                                    <span class="status-badge" :class="getBadgeClass(art)">{{ resolveDisplayStatus(art) }}</span>
                                </div>
                            </div>

                            <div class="article-card-body">
                                <div class="article-card-body-content">
                                    <h3 class="article-card-title">{{ art.title }}</h3>
                                    <p v-if="art.excerpt" class="article-card-excerpt">{{ art.excerpt }}</p>
                                </div>

                                <div
                                    v-if="resolveDisplayStatus(art) === 'Draft' || resolveDisplayStatus(art) === 'For Revision'"
                                    class="article-card-actions"
                                >
                                    <button
                                        type="button"
                                        class="btn-box-view btn-box-edit"
                                        :title="resolveDisplayStatus(art) === 'Draft' ? 'Edit draft in editor' : 'Edit and revise manuscript'"
                                        @click.stop="goToEdit(art.id, $event)"
                                    >
                                        <i class="fa-solid fa-pen-to-square"></i>
                                        <span>Edit</span>
                                    </button>

                                    <button
                                        v-if="resolveDisplayStatus(art) === 'Draft'"
                                        type="button"
                                        class="btn-box-delete btn-delete-draft"
                                        title="Delete draft"
                                        @click.stop="confirmDeleteDraft(art, $event)"
                                    >
                                        <i class="fa-regular fa-trash-can"></i>
                                        <span>Delete</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </article>

                <!-- Search Empty State -->
                <div v-if="filteredArticles.length === 0 && searchQuery.trim()" class="manage-empty-state">
                    <div class="manage-empty-icon">
                        <i class="fa-solid fa-magnifying-glass"></i>
                    </div>
                    <h3 class="manage-empty-title">No articles found</h3>
                    <p class="manage-empty-desc">No articles matched "{{ searchQuery.trim() }}" in this tab.</p>
                    <button type="button" class="btn-reset-filters" @click="resetFilters">
                        <i class="fa-solid fa-rotate-left"></i>
                        <span>Reset Filters</span>
                    </button>
                </div>

                <!-- Tab Empty State -->
                <div v-else-if="filteredArticles.length === 0" class="writer-empty-state">
                    <i :class="tabEmptyInfo.icon"></i>
                    <p class="empty-title">{{ tabEmptyInfo.title }}</p>
                    <p class="empty-subtitle">Articles matching this status will appear here.</p>
                </div>
            </section>
        </main>

        <!-- Article Viewer Modal -->
        <div
            v-if="isViewerOpen && activeArticle"
            id="article-viewer-modal"
            class="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="viewer-title"
            @click.self="closeViewer"
        >
            <div class="modal-card viewer-modal-card">
                <div class="viewer-modal-header">
                    <div class="viewer-meta-row">
                        <span class="viewer-category-tag">{{ formatCategoryDisplay(activeArticle.category) }}</span>
                        <span class="viewer-dot">&middot;</span>
                        <span class="viewer-date">{{ activeArticle.date }}</span>
                    </div>
                    <div class="viewer-header-right">
                        <span class="viewer-reading-time">
                            <i class="fa-regular fa-clock"></i>
                            <span>{{ calculateReadingTime(activeArticle.content) }}</span>
                        </span>
                        <button type="button" class="viewer-close-btn" @click="closeViewer" aria-label="Close modal">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                </div>

                <div class="viewer-modal-body">
                    <h1 id="viewer-title" class="viewer-title">{{ activeArticle.title }}</h1>
                    <div class="viewer-byline-row">
                        <div class="viewer-author-avatar">
                            <img
                                :src="getAuthorAvatar(activeArticle)"
                                :alt="(activeArticle.author || 'Author') + ' avatar'"
                                loading="lazy"
                            >
                        </div>
                        <div class="viewer-byline-text">
                            <span class="viewer-by">By <strong>{{ activeArticle.author }}</strong></span>
                        </div>
                    </div>

                    <div v-if="activeArticle.remarks && resolveDisplayStatus(activeArticle) === 'For Revision'" class="viewer-remarks-container" style="margin-bottom: 20px; padding: 12px 16px; background-color: #fff1f2; border-left: 4px solid #e11d48; border-radius: 4px;">
                        <h4 style="margin: 0 0 4px; font-size: 0.85rem; font-weight: 700; color: #9f1239;">Revision Remarks:</h4>
                        <p style="margin: 0; font-size: 0.85rem; color: #4c0519; white-space: pre-wrap;">{{ activeArticle.remarks }}</p>
                    </div>

                    <img
                        v-if="activeArticle.image && !brokenImages[activeArticle.id]"
                        :src="activeArticle.image"
                        :alt="activeArticle.coverTitle || activeArticle.title"
                        class="viewer-cover-img"
                        @error="markImageBroken(activeArticle.id)"
                    >

                    <div class="viewer-content-text" v-html="formatCleanArticleContent(activeArticle.content || activeArticle.excerpt)"></div>
                </div>
            </div>
        </div>

        <!-- Remarks Modal -->
        <div
            v-if="isRemarksModalOpen && remarksArticle"
            id="remarks-modal"
            class="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="remarks-modal-title"
            @click.self="closeRemarksModal"
        >
            <div class="modal-card remarks-modal-card" style="max-width: 560px; width: 100%; border-radius: 14px; background: #ffffff; box-shadow: 0 20px 45px rgba(0, 0, 0, 0.18); overflow: hidden;">
                <div class="remarks-modal-header" style="display: flex; justify-content: space-between; align-items: center; padding: 18px 24px; border-bottom: 1px solid #eaecf0; background: #fafbfc;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <i class="fa-solid fa-comment-dots" style="color: #700f2b; font-size: 1.1rem;"></i>
                        <h2 id="remarks-modal-title" style="margin: 0; font-size: 1.05rem; font-weight: 700; color: #111827;">Revision Remarks</h2>
                    </div>
                    <button
                        type="button"
                        class="viewer-close-btn"
                        @click="closeRemarksModal"
                        aria-label="Close modal"
                    >
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="remarks-modal-body" style="padding: 24px;">
                    <p style="font-size: 1.05rem; font-weight: 700; color: #101828; margin: 0 0 14px 0; line-height: 1.4;">
                        {{ remarksArticle.title }}
                    </p>
                    <div class="remarks-content-box" style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 16px;">
                        <div style="display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 0.85rem; color: #9f1239; margin-bottom: 6px;">
                            <i class="fa-solid fa-circle-exclamation"></i>
                            <span>Feedback:</span>
                        </div>
                        <p style="margin: 0; color: #4c0519; font-size: 0.92rem; line-height: 1.55; white-space: pre-wrap;">
                            {{ remarksArticle.remarks || 'No remarks provided.' }}
                        </p>
                    </div>
                    <div class="remarks-modal-footer" style="margin-top: 24px; display: flex; justify-content: flex-end; align-items: center; gap: 10px;">
                        <button
                            type="button"
                            class="btn-cancel"
                            @click="closeRemarksModal"
                            style="height: 38px; padding: 0 16px; border: 1px solid #d0d5dd; background: #ffffff; color: #344054; border-radius: 8px; font-weight: 600; font-size: 0.88rem; cursor: pointer;"
                        >
                            Close
                        </button>
                        <button
                            type="button"
                            class="btn-primary-action btn-edit-revise-now"
                            style="height: 38px; padding: 0 18px; background-color: #700f2b !important; color: #ffffff !important; border: 1px solid #700f2b !important; border-radius: 8px; font-weight: 600; font-size: 0.88rem; display: inline-flex; align-items: center; gap: 8px; cursor: pointer;"
                            @click="editFromRemarks"
                        >
                            <i class="fa-solid fa-pen-to-square"></i>
                            <span>Edit and Revise Now</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </PortalLayout>
</template>

<style scoped>
.staffer-submissions-container {
    gap: 16px !important;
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

/* Header Row */
.writer-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 0;
    padding-bottom: 2px;
}

.writer-header-left {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.writer-header-right {
    display: flex;
    align-items: center;
    gap: 12px;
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

/* Locked Global Tabs styles live in src/assets/main.css (.manage-tabs-container, .manage-tab-btn, .tab-count-badge) */

/* Toolbar: Search + Sort */
.manage-toolbar {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    margin-bottom: 18px;
}

.manage-search-shell {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
}

.manage-search-shell .search-leading-icon {
    position: absolute;
    left: 14px;
    color: var(--text-muted, #98a2b3);
    font-size: 0.90rem;
    pointer-events: none;
}

.manage-search-input {
    width: 100%;
    min-height: 42px;
    padding: 10px 38px 10px 42px;
    background-color: #ffffff;
    border: 1px solid var(--border-subtle, #eaecf0);
    border-radius: 10px;
    font-family: var(--font-sans);
    font-size: 0.88rem;
    color: var(--text-primary, #101828);
    transition: all 0.15s ease;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.manage-search-input:focus {
    outline: none;
    border-color: var(--sidebar-maroon, #5c0a18);
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.08);
}

.manage-search-input::placeholder {
    color: var(--text-muted, #98a2b3);
}

.clear-search-icon {
    position: absolute;
    right: 12px;
    background: transparent;
    border: none;
    color: var(--text-muted, #98a2b3);
    cursor: pointer;
    font-size: 0.84rem;
    padding: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
}

.clear-search-icon:hover {
    color: var(--text-primary, #101828);
}

.review-sort-container {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.review-sort-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted, #475467);
    white-space: nowrap;
}

.review-sort-label i {
    color: var(--sidebar-maroon, #5c0a18);
    font-size: 0.82rem;
}

.sort-select-wrapper {
    position: relative;
    display: inline-flex;
    align-items: center;
}

.review-sort-select {
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
    background-color: #ffffff;
    border: 1px solid var(--border-subtle, #d0d5dd);
    border-radius: 9px;
    padding: 9px 34px 9px 12px;
    font-family: var(--font-sans);
    font-size: 0.84rem;
    font-weight: 500;
    color: var(--text-primary, #344054);
    cursor: pointer;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
    transition: all 0.15s ease;
    min-height: 42px;
    line-height: 1.4;
}

.review-sort-select:hover {
    border-color: #98a2b3;
    background-color: #fafbfc;
}

.review-sort-select:focus {
    outline: none;
    border-color: var(--sidebar-maroon, #5c0a18);
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.10);
    background-color: #ffffff;
}

.sort-chevron {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    font-size: 0.70rem;
    color: #667085;
}

/* Article Cards (Exact Original Card Styling) */
.writer-articles-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 40px;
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
    cursor: pointer;
    transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
    box-sizing: border-box;
}

.writer-article-card:hover {
    border-color: #5c0a18;
    box-shadow: 0 6px 16px rgba(92, 10, 24, 0.07);
    transform: translateY(-2px);
}

.article-card-split {
    display: flex;
    align-items: center;
    gap: 20px;
    width: 100%;
}

.card-thumb {
    width: 120px;
    height: 86px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    cursor: pointer;
    border: 1px solid #eaecf0;
    background: #f2f4f7;
}

.card-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.article-card-content-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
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

.article-card-body {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
}

.article-card-body-content {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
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

.article-card-excerpt {
    margin: 4px 0 0 0;
    font-size: 0.84rem;
    color: #667085;
    line-height: 1.45;
    word-break: break-word;
}

.article-card-actions {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-shrink: 0;
}

.btn-box-view,
.btn-box-edit,
.btn-delete-draft {
    height: 32px;
    padding: 0 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 0.80rem;
    font-weight: 600;
    border-radius: 6px;
    box-sizing: border-box;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: all 0.15s ease;
}

.btn-box-view,
.btn-box-edit {
    background-color: #f2f4f7;
    border: 1px solid #eaecf0;
    color: #344054;
}

.btn-box-view:hover,
.btn-box-edit:hover {
    background-color: #fef2f2;
    border-color: #fecdd3;
    color: var(--sidebar-maroon, #5c0a18);
    transform: translateY(-1px);
}

.btn-box-delete,
.btn-delete-draft {
    background-color: #f2f4f7;
    border: 1px solid #eaecf0;
    color: #b42318;
}

.btn-box-delete:hover,
.btn-delete-draft:hover {
    background-color: #fef3f2;
    border-color: #fecdca;
    color: #912018;
    transform: translateY(-1px);
}

/* Status Badges */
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

/* Empty States */
.manage-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 56px 24px;
    background-color: #ffffff;
    border: 1px dashed var(--border-subtle, #eaecf0);
    border-radius: 12px;
    gap: 12px;
    margin: 20px auto;
    width: 100%;
    box-sizing: border-box;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04);
}

.manage-empty-icon {
    width: 54px;
    height: 54px;
    border-radius: 50%;
    background-color: #fdf2f2;
    color: var(--sidebar-maroon, #5c0a18);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.4rem;
}

.manage-empty-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.18rem;
    font-weight: 700;
    color: var(--text-primary, #101828);
    margin: 0;
}

.manage-empty-desc {
    font-size: 0.86rem;
    color: var(--text-muted, #667085);
    max-width: 440px;
    margin: 0;
    line-height: 1.5;
}

.btn-reset-filters {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 20px;
    border-radius: 8px;
    background-color: var(--sidebar-maroon, #5c0a18);
    color: #ffffff;
    font-size: 0.85rem;
    font-weight: 600;
    border: 1px solid var(--sidebar-maroon, #5c0a18);
    cursor: pointer;
    transition: all 0.15s ease;
    box-shadow: 0 1px 3px rgba(92, 10, 24, 0.15);
    margin-top: 6px;
}

.btn-reset-filters:hover {
    background-color: #450612;
    border-color: #450612;
    transform: translateY(-1px);
}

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

.btn-edit-revise-now:hover {
    background-color: #580c22 !important;
    border-color: #580c22 !important;
}

@media (max-width: 900px) {
    .writer-header-row {
        flex-direction: column;
        align-items: flex-start;
        gap: 14px;
    }

    .writer-header-right {
        width: 100%;
        justify-content: flex-start;
    }
}

@media (max-width: 640px) {
    .manage-tabs-container {
        flex-wrap: nowrap !important;
        overflow-x: auto !important;
        overflow-y: hidden !important;
        white-space: nowrap !important;
        -webkit-overflow-scrolling: touch;
        width: 100% !important;
        max-width: 100% !important;
        min-width: 0 !important;
        scrollbar-width: none !important;
        -ms-overflow-style: none !important;
        gap: 4px !important;
        padding-bottom: 0 !important;
        margin-bottom: 14px !important;
    }

    .manage-tabs-container::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
    }

    .manage-tab-btn {
        padding: 8px 12px !important;
        font-size: 0.82rem !important;
        gap: 6px !important;
        flex-shrink: 0 !important;
        white-space: nowrap !important;
        margin-bottom: 0 !important;
    }

    .manage-toolbar {
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        margin-bottom: 14px;
    }

    .manage-search-shell {
        width: 100%;
    }

    .review-sort-container {
        width: 100%;
        justify-content: space-between;
    }

    .sort-select-wrapper {
        flex: 1;
    }

    .review-sort-select {
        width: 100%;
    }

    .writer-article-card {
        padding: 14px 16px;
    }

    .article-card-split {
        flex-direction: column;
        align-items: stretch;
        gap: 12px;
    }

    .card-thumb {
        width: 100%;
        height: 180px;
    }

    .article-card-body {
        flex-direction: column !important;
        align-items: stretch !important;
        gap: 10px !important;
    }

    .article-card-body-content {
        width: 100% !important;
        min-width: 0 !important;
    }

    .article-card-title {
        width: 100% !important;
        overflow-wrap: break-word !important;
        word-break: normal !important;
    }

    .article-card-actions {
        width: 100% !important;
        justify-content: flex-end !important;
        flex-wrap: wrap !important;
    }
}
</style>
