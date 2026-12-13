<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import StafferArticleModals from '../../components/StafferArticleModals.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import MobileFilterPopover from '../../components/MobileFilterPopover.vue';
import { getStafferSubmissions, deleteStafferDraft } from '../../services/api.js';
import { currentUser } from '../../stores/auth.js';
import { optimizeCloudinaryUrl } from '../../utils/image.js';
import { formatCategoryDisplay } from '../../utils/categoryFormat.js';
import { confirmAction, showToast as globalShowToast } from '../../utils/modal.js';

const router = useRouter();
const route = useRoute();

const isLoading = ref(true);
const loadError = ref('');
const articles = ref([]);
const categories = ref([]);
const activeTab = ref('all');
const searchQuery = ref('');
const currentSort = ref('newest');
const sortOptions = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
    { value: 'popular', label: 'Most Viewed' },
    { value: 'az', label: 'A–Z' },
];

const isViewerOpen = ref(false);
const activeArticle = ref(null);
const editingArticle = ref(null);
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
    if (s.includes('unpublish')) return 'Unpublished';
    if (s.includes('publish') || s.includes('approve')) return 'Published';
    if (s.includes('pending')) return 'Pending Review';
    if (s === 'archived') return 'Archived';
    return 'Draft';
}

function getBadgeClass(art) {
    const s = resolveDisplayStatus(art).toLowerCase();
    if (s.includes('unpublish')) return 'status-unpublished';
    if (s.includes('publish')) return 'status-published';
    if (s.includes('pending')) return 'status-pending';
    if (s.includes('revision')) return 'status-revision';
    return 'status-draft';
}

const tabEmptyInfo = computed(() => {
    switch (activeTab.value) {
        case 'drafts':
            return { icon: 'fa-regular fa-folder-open', title: 'No drafts yet' };
        case 'pending':
            return { icon: 'fa-regular fa-clock', title: 'No pending articles' };
        case 'revision':
            return { icon: 'fa-solid fa-rotate-left', title: 'No articles for revision' };
        case 'published':
            return { icon: 'fa-solid fa-circle-check', title: 'No published articles yet' };
        case 'unpublished':
            return { icon: 'fa-regular fa-eye-slash', title: 'No unpublished articles' };
        default:
            return { icon: 'fa-regular fa-newspaper', title: 'No articles yet' };
    }
});

const tabCounts = computed(() => {
    const counts = { all: articles.value.length, drafts: 0, pending: 0, revision: 0, published: 0, unpublished: 0 };
    articles.value.forEach((art) => {
        const displayStatus = resolveDisplayStatus(art);
        if (displayStatus === 'Draft') counts.drafts++;
        else if (displayStatus === 'Pending Review') counts.pending++;
        else if (displayStatus === 'For Revision') counts.revision++;
        else if (displayStatus === 'Published') counts.published++;
        else if (displayStatus === 'Unpublished') counts.unpublished++;
    });
    return counts;
});

const filteredArticles = computed(() => {
    let list = articles.value.slice();

    if (activeTab.value !== 'all') {
        list = list.filter((art) => {
            const displayStatus = resolveDisplayStatus(art);
            if (activeTab.value === 'drafts') return displayStatus === 'Draft';
            if (activeTab.value === 'pending') return displayStatus === 'Pending Review';
            if (activeTab.value === 'revision') return displayStatus === 'For Revision';
            if (activeTab.value === 'published') return displayStatus === 'Published';
            if (activeTab.value === 'unpublished') return displayStatus === 'Unpublished';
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

function openEditModal(art, event) {
    if (event) event.stopPropagation();
    closeViewer();
    editingArticle.value = art;
}

function closeEditModal() {
    editingArticle.value = null;
}

function editFromRemarks() {
    if (!remarksArticle.value) return;
    const target = remarksArticle.value;
    closeRemarksModal();
    openEditModal(target);
}

function goToEdit(art, event) {
    openEditModal(art, event);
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
        else if (tabLower === 'unpublish') activeTab.value = 'unpublished';
        else if (['all', 'drafts', 'pending', 'revision', 'published', 'unpublished'].includes(tabLower)) {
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
        if (Array.isArray(data?.categories)) {
            categories.value = data.categories;
        }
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

            <!-- Tabs Navigation (Process Order: All → Drafts → Pending Review → For Revision → Published → Unpublished) -->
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
                    <span>All</span>
                    <span id="badge-count-all" class="tab-count-badge">{{ tabCounts.all }}</span>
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
                    :class="{ active: activeTab === 'unpublished' }"
                    @click="activeTab = 'unpublished'"
                    role="tab"
                    :aria-selected="activeTab === 'unpublished'"
                >
                    <i class="fa-regular fa-eye-slash"></i>
                    <span>Unpublished</span>
                    <span id="badge-count-unpublished" class="tab-count-badge">{{ tabCounts.unpublished }}</span>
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

                    <MobileFilterPopover
                        title="Sort Articles"
                        aria-label="Sort my articles"
                        :active="currentSort !== 'newest'"
                        @reset="currentSort = 'newest'"
                    >
                        <div class="mfilter-field">
                            <label>Sort by</label>
                            <LensDropdown
                                v-model="currentSort"
                                :options="sortOptions"
                                placeholder="Newest"
                                :searchable="false"
                                aria-label="Sort my articles"
                            />
                        </div>
                    </MobileFilterPopover>
                </div>

                <div class="review-sort-container">
                    <span class="review-sort-label">
                        <i class="fa-solid fa-arrow-down-short-wide"></i>
                        <span>Sort:</span>
                    </span>
                    <div class="min-w-[145px]">
                        <LensDropdown
                            v-model="currentSort"
                            :options="sortOptions"
                            placeholder="Newest"
                            :searchable="false"
                            aria-label="Sort articles"
                        />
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
                    :class="{ 'no-cover': !art.image || brokenImages[art.id] }"
                    tabindex="0"
                    role="button"
                    :aria-label="'View article: ' + art.title"
                    @click="openViewer(art)"
                    @keydown.enter="openViewer(art)"
                >
                    <div class="card-thumb" :class="{ 'is-blank': !art.image || brokenImages[art.id] }">
                        <img
                            v-if="art.image && !brokenImages[art.id]"
                            :src="art.image"
                            :alt="art.coverTitle || art.title"
                            loading="lazy"
                            decoding="async"
                            @error="markImageBroken(art.id)"
                        >
                    </div>

                    <div class="card-info">
                        <div class="card-top-badges">
                            <span class="cat-badge">{{ formatCategoryDisplay(art.category) }}</span>
                            <span class="status-badge" :class="getBadgeClass(art)">{{ resolveDisplayStatus(art) }}</span>
                            <span class="card-date-inline">
                                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                {{ art.date }}
                            </span>
                            <button
                                v-if="art.remarks && resolveDisplayStatus(art) === 'For Revision'"
                                type="button"
                                class="btn-show-remarks"
                                title="View feedback"
                                @click.stop="openRemarksModal(art, $event)"
                            >
                                <i class="fa-solid fa-comment-dots" aria-hidden="true"></i>
                                <span>Feedback</span>
                            </button>
                        </div>

                        <h3 class="card-headline">{{ art.title }}</h3>
                        <p v-if="art.excerpt" class="card-excerpt">{{ art.excerpt }}</p>

                        <div
                            v-if="resolveDisplayStatus(art) === 'Published' || resolveDisplayStatus(art) === 'Archived' || art.content"
                            class="card-meta-line"
                        >
                            <template v-if="resolveDisplayStatus(art) === 'Published' || resolveDisplayStatus(art) === 'Archived'">
                                <span class="card-stat-pill" title="Views">
                                    <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                    <span>{{ formatNumber(art.views || 0) }}</span>
                                </span>
                                <span class="card-stat-pill" title="Likes">
                                    <i class="fa-regular fa-heart" aria-hidden="true"></i>
                                    <span>{{ formatNumber(art.likes || 0) }}</span>
                                </span>
                                <span class="card-stat-pill" title="Shares">
                                    <i class="fa-solid fa-share-nodes" aria-hidden="true"></i>
                                    <span>{{ formatNumber(art.shares || 0) }}</span>
                                </span>
                                <span class="card-stat-pill" title="Favorites">
                                    <i class="fa-regular fa-bookmark" aria-hidden="true"></i>
                                    <span>{{ formatNumber(art.favorites || 0) }}</span>
                                </span>
                            </template>
                            <span
                                v-if="art.content && (resolveDisplayStatus(art) === 'Published' || resolveDisplayStatus(art) === 'Archived')"
                                class="meta-sep"
                            >&bull;</span>
                            <span v-if="art.content" class="card-stat-pill" title="Estimated reading time">
                                <i class="fa-regular fa-clock" aria-hidden="true"></i>
                                <span>{{ calculateReadingTime(art.content) }}</span>
                            </span>
                        </div>
                    </div>

                    <div
                        v-if="resolveDisplayStatus(art) === 'Draft' || resolveDisplayStatus(art) === 'For Revision'"
                        class="card-actions"
                        @click.stop
                    >
                        <button
                            type="button"
                            class="btn-box-view btn-box-edit"
                            :title="resolveDisplayStatus(art) === 'Draft' ? 'Edit draft in editor' : 'Edit and revise manuscript'"
                            @click.stop="goToEdit(art, $event)"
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

        <!-- Officer-Matched Article Viewer & Edit Modals -->
        <StafferArticleModals
            :viewer-article="isViewerOpen ? activeArticle : null"
            :edit-article="editingArticle"
            :categories="categories"
            @close-viewer="closeViewer"
            @close-edit="closeEditModal"
            @open-edit="openEditModal"
            @saved="loadSubmissions"
        />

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
    gap: 16px;
    margin-bottom: 40px;
}

.writer-article-card {
    position: relative;
    background-color: #ffffff;
    border: 1.5px solid #eaecf0;
    border-radius: 12px;
    padding: 22px 26px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04);
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 22px;
    flex-wrap: wrap;
    cursor: pointer;
    transition: border-color 0.16s ease, box-shadow 0.16s ease;
    box-sizing: border-box;
}

.writer-article-card:hover {
    border-color: #5c0a18;
    box-shadow: 0 6px 18px rgba(92, 10, 24, 0.09);
    transform: none;
}

.card-thumb {
    width: 112px;
    height: 112px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    cursor: pointer;
    border: 1px solid #eaecf0;
    background: #f2f4f7;
}

.card-thumb.is-blank {
    background: transparent;
    border-color: transparent;
}

.card-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.card-info {
    flex: 1;
    min-width: 240px;
    cursor: pointer;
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

.card-top-badges {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 10px;
}

.cat-badge {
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

.card-date-inline {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.76rem;
    color: #667085;
    font-weight: 500;
}

.card-date-inline i {
    font-size: 0.72rem;
    color: #98a2b3;
}

.btn-show-remarks {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 4px;
    border: 1px solid #fecdd3;
    background: #fff5f6;
    color: #700f2b;
    font-size: 0.70rem;
    font-weight: 700;
    cursor: pointer;
    line-height: 1.2;
}

.btn-show-remarks:hover {
    background: #fdf2f4;
    border-color: #5c0a18;
    color: #5c0a18;
}

.card-headline {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif) !important;
    font-size: 1.05rem !important;
    font-weight: 700 !important;
    color: #101828;
    line-height: 1.38 !important;
    margin: 0 0 8px;
    text-align: left;
    word-break: break-word;
    transition: color 0.15s ease;
}

.writer-article-card:hover .card-headline {
    color: #5c0a18;
}

.card-excerpt {
    font-size: 0.86rem;
    color: #475467;
    line-height: 1.58;
    margin: 0 0 12px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
}

.card-meta-line {
    font-size: 0.78rem;
    color: #667085;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.meta-sep {
    color: #98a2b3;
}

.card-stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: #475467;
    font-weight: 600;
    font-size: 0.78rem;
}

.card-stat-pill i {
    color: #667085;
    font-size: 0.78rem;
}

.card-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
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
    font-size: 0.70rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 4px;
    line-height: 1.2;
    white-space: nowrap;
}

.status-badge.status-published {
    background-color: #ecfdf3;
    color: #027a48;
    border: 1px solid #abefc6;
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
    border: 1px solid #d0d5dd;
}

.status-badge.status-unpublished {
    background-color: #f8f5f6;
    color: #5c4b51;
    border: 1px solid #dfd3d7;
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
}

@media (max-width: 768px) {
    .manage-toolbar {
        margin-bottom: 14px;
    }

    .manage-search-shell {
        width: 100%;
        background-color: #ffffff;
        border: 1.5px solid #d0d5dd;
        border-radius: 10px;
        padding: 0 4px 0 12px;
        gap: 8px;
        box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
    }

    .manage-search-shell:focus-within {
        border-color: var(--sidebar-maroon, #5c0a18);
        box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.08);
    }

    .manage-search-shell .search-leading-icon {
        position: static;
        flex-shrink: 0;
    }

    .manage-search-input {
        flex: 1 1 auto;
        min-width: 0;
        border: none !important;
        box-shadow: none !important;
        padding: 10px 0 !important;
        background: transparent !important;
    }

    .clear-search-icon {
        position: static;
        flex-shrink: 0;
    }

    .review-sort-container {
        display: none !important;
    }

    .writer-article-card {
        padding: 14px;
        gap: 12px;
        align-items: flex-start;
    }

    .card-thumb {
        width: 108px;
        height: 108px;
    }

    .card-thumb.is-blank,
    .writer-article-card.no-cover .card-thumb {
        display: none !important;
    }

    .card-info {
        min-width: 0;
        flex: 1 1 0;
        display: flex;
        flex-direction: column;
        min-height: 108px;
    }

    .writer-article-card.no-cover .card-info {
        min-height: 0;
    }

    .card-top-badges {
        gap: 4px 7px;
        margin-bottom: 5px;
    }

    .card-top-badges .card-date-inline {
        flex-basis: 100%;
        width: 100%;
        order: 10;
        font-size: 0.72rem;
    }

    .card-headline {
        font-size: 0.94rem !important;
        line-height: 1.32 !important;
        margin: 0 0 4px;
    }

    .card-excerpt {
        font-size: 0.8rem;
        line-height: 1.45;
        margin: 0 0 6px;
    }

    .card-meta-line {
        margin-top: auto;
        padding-top: 4px;
        gap: 4px 10px;
        font-size: 0.74rem;
    }

    .card-actions {
        flex-basis: 100%;
        justify-content: flex-end;
        padding-top: 10px;
        border-top: 1px solid #f2f4f7;
    }
}
</style>
