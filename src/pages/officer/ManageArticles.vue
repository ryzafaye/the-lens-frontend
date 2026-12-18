<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import ArticleRichToolbar from '../../components/ArticleRichToolbar.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import {
    getOfficerManageArticles,
    getOfficerArticle,
    publishOfficerArticle,
    unpublishOfficerArticle,
    archiveOfficerArticle,
    unarchiveOfficerArticle,
    featureOfficerArticle,
    updateOfficerArticle,
    destroyOfficerArticle,
} from '../../services/api.js';
import { formatCleanArticleContent, formatContentForEditor, sanitizeRichArticleHtml, formatReadingTime } from '../../utils/articleContent.js';
import { formatPublicCategory } from '../../utils/categoryFormat.js';
import { handleRichEditorKeydown, handleRichEditorPaste, stripForeignStylesInEditor, handlePlainTextFieldPaste } from '../../utils/richEditor.js';
import { confirmAction, showToast } from '../../utils/modal.js';
import { prepareImageForUpload } from '../../utils/imageCompressor.js';
import { ARTICLE_COVER_MAX_MB, validateArticleCoverFile } from '../../utils/validation.js';

const route = useRoute();
const isLoading = ref(true);
const articles = ref([]);
const activeTab = ref(['published', 'unpublished', 'archived'].includes(String(route.query.tab)) ? String(route.query.tab) : 'published');
const searchQuery = ref('');
const selectedCategory = ref('All');
const sortBy = ref('newest');
const openMenuId = ref(null);
const brokenImages = ref({});

function markImageBroken(id) {
    if (!id) return;
    brokenImages.value = { ...brokenImages.value, [id]: true };
}
const isMobileFilterOpen = ref(false);
const mobileFilterShellRef = ref(null);

const hasActiveMobileFilters = computed(() =>
    selectedCategory.value !== 'All' || sortBy.value !== 'newest'
);

function toggleMobileFilter() {
    isMobileFilterOpen.value = !isMobileFilterOpen.value;
}

function closeMobileFilter() {
    isMobileFilterOpen.value = false;
}

function resetMobileFilters() {
    selectedCategory.value = 'All';
    sortBy.value = 'newest';
}

function handleDocumentClick(e) {
    closeMoreMenu();
    if (
        isMobileFilterOpen.value &&
        mobileFilterShellRef.value &&
        e.target?.isConnected !== false &&
        !mobileFilterShellRef.value.contains(e.target)
    ) {
        closeMobileFilter();
    }
}

function handleDocumentKeydown(e) {
    if (e.key === 'Escape' && isMobileFilterOpen.value) {
        closeMobileFilter();
    }
}

function toggleMoreMenu(id) {
    openMenuId.value = openMenuId.value === id ? null : id;
}

function closeMoreMenu() {
    openMenuId.value = null;
}

// View modal
const isViewerOpen = ref(false);
const activeArticle = ref(null);

// Edit modal
const isEditOpen = ref(false);
const editHeadlineRef = ref(null);
const editExcerptRef = ref(null);
const editBodyRef = ref(null);
const editCoverInputRef = ref(null);
const isSavingEdit = ref(false);
const editSnapshot = ref(null);
const editForm = ref({
    id: null,
    title: '',
    category: 'News',
    excerpt: '',
    content: '',
    coverPreview: '',
    coverFile: null,
    removeCover: false,
    tab: '',
    isArchived: false,
});

const categoriesList = ['All', 'News', 'Feature', 'Opinion', 'Science & Technology', 'Literature'];
const editCategoryOptions = computed(() =>
    categoriesList.filter((c) => c !== 'All').map((c) => ({ value: c, label: c }))
);
const mobileCategoryFilterOptions = computed(() =>
    categoriesList.map((cat) => ({
        value: cat,
        label: cat === 'All' ? 'All Categories' : formatPublicCategory(cat),
    }))
);
const mobileSortFilterOptions = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
    { value: 'popular', label: 'Most Viewed' },
    { value: 'az', label: 'Title A-Z' },
];

const tabCounts = computed(() => ({
    published: articles.value.filter(a => a.tab === 'published').length,
    unpublished: articles.value.filter(a => a.tab === 'unpublished').length,
    archived: articles.value.filter(a => a.tab === 'archived').length,
}));

const filteredArticles = computed(() => {
    let list = articles.value.filter(a => a.tab === activeTab.value);

    const q = searchQuery.value.trim().toLowerCase();
    if (q) {
        list = list.filter(a =>
            (a.title || '').toLowerCase().includes(q)
            || (a.author || '').toLowerCase().includes(q)
            || (a.excerpt || '').toLowerCase().includes(q)
            || (a.category || '').toLowerCase().includes(q)
        );
    }

    if (selectedCategory.value !== 'All') {
        list = list.filter(a => (a.category || '').toLowerCase() === selectedCategory.value.toLowerCase());
    }

    const sorted = [...list];
    if (sortBy.value === 'oldest') {
        sorted.sort((a, b) => new Date(a.rawDate || 0) - new Date(b.rawDate || 0));
    } else if (sortBy.value === 'popular') {
        sorted.sort((a, b) => (b.views || 0) - (a.views || 0));
    } else if (sortBy.value === 'az') {
        sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else {
        sorted.sort((a, b) => new Date(b.rawDate || 0) - new Date(a.rawDate || 0));
    }

    return sorted;
});

async function loadArticles(forceFresh = true) {
    isLoading.value = true;
    try {
        const data = await getOfficerManageArticles('all', forceFresh);
        articles.value = Array.isArray(data?.articles) ? data.articles : [];
    } catch (err) {
        console.error('Failed to load articles:', err);
        showToast('Unable to load articles.', 'error');
    } finally {
        isLoading.value = false;
    }
}

async function openViewer(article) {
    activeArticle.value = article;
    isViewerOpen.value = true;

    if (!article?.content && article?.id) {
        try {
            const res = await getOfficerArticle(article.id);
            if (res?.article) {
                article.content = res.article.content || '';
                if (activeArticle.value?.id === article.id) {
                    activeArticle.value = { ...article, ...res.article };
                }
            }
        } catch (err) {
            console.error('Failed to load article body:', err);
        }
    }
}

function closeViewer() {
    isViewerOpen.value = false;
    activeArticle.value = null;
}

function autoResizeEditField(el, minHeight = 44) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
}

function captureEditSnapshot() {
    return JSON.stringify({
        title: editForm.value.title.trim(),
        category: String(editForm.value.category || ''),
        excerpt: editForm.value.excerpt.trim(),
        content: String(editBodyRef.value?.innerHTML ?? editForm.value.content ?? '').trim(),
        removeCover: Boolean(editForm.value.removeCover),
        hasNewCoverFile: Boolean(editForm.value.coverFile),
    });
}

function hasUnsavedEditChanges() {
    if (!editSnapshot.value) return false;
    return captureEditSnapshot() !== editSnapshot.value;
}

async function openEditModal(article) {
    closeViewer();
    editForm.value = {
        id: article.id,
        title: article.title || '',
        category: article.category || 'News',
        excerpt: article.excerpt || '',
        content: formatContentForEditor(article.content || ''),
        coverPreview: article.image || '',
        coverFile: null,
        removeCover: false,
        tab: article.tab || '',
        isArchived: Boolean(article.isArchived),
    };
    isEditOpen.value = true;
    nextTick(() => {
        if (editBodyRef.value) {
            editBodyRef.value.innerHTML = editForm.value.content;
        }
        autoResizeEditField(editHeadlineRef.value, 46);
        autoResizeEditField(editExcerptRef.value, 54);
        editSnapshot.value = captureEditSnapshot();
    });

    if (!article?.content && article?.id) {
        try {
            const res = await getOfficerArticle(article.id);
            if (res?.article && isEditOpen.value && editForm.value.id === article.id) {
                article.content = res.article.content || '';
                const hydrated = formatContentForEditor(article.content);
                editForm.value.content = hydrated;
                await nextTick();
                if (editBodyRef.value) {
                    editBodyRef.value.innerHTML = hydrated;
                }
                editSnapshot.value = captureEditSnapshot();
            }
        } catch (err) {
            console.error('Failed to hydrate article content for editing:', err);
        }
    }
}

function closeEditModal(force = true) {
    if (!force) {
        requestCloseEditModal();
        return;
    }
    isEditOpen.value = false;
    editForm.value.coverFile = null;
    editSnapshot.value = null;
}

async function requestCloseEditModal() {
    if (isSavingEdit.value) return;
    syncEditBody();
    if (hasUnsavedEditChanges()) {
        const wantsSave = await confirmAction({
            title: 'Save Unsaved Changes?',
            message: 'You have unsaved edits to this article. Do you want to save them before closing?',
            confirmText: 'Save & Close',
            cancelText: 'Discard Changes',
            type: 'maroon',
        });
        if (wantsSave) {
            await saveEdit();
            return;
        }
    }
    closeEditModal(true);
}

function syncEditBody() {
    if (editBodyRef.value) {
        stripForeignStylesInEditor(editBodyRef.value);
        editForm.value.content = editBodyRef.value.innerHTML;
    }
}

async function onEditCoverChange(e) {
    const file = e.target?.files?.[0];
    if (!file) return;
    const result = await prepareImageForUpload(file);
    if (!result.ok || !result.file) {
        showToast(result.error || 'Invalid image file.', 'error');
        if (e.target) e.target.value = '';
        return;
    }
    const readyFile = result.file;
    editForm.value.coverFile = readyFile;
    editForm.value.removeCover = false;
    if (String(editForm.value.coverPreview || '').startsWith('blob:')) {
        URL.revokeObjectURL(editForm.value.coverPreview);
    }
    editForm.value.coverPreview = URL.createObjectURL(readyFile);
}

function clearEditCover() {
    editForm.value.coverFile = null;
    editForm.value.coverPreview = '';
    editForm.value.removeCover = true;
    if (editCoverInputRef.value) editCoverInputRef.value.value = '';
}

async function saveEdit() {
    if (isSavingEdit.value) return;
    syncEditBody();
    const cleanBody = sanitizeRichArticleHtml(editForm.value.content);

    isSavingEdit.value = true;
    try {
        const fd = new FormData();
        fd.append('title', editForm.value.title.trim());
        fd.append('category', editForm.value.category);
        fd.append('excerpt', editForm.value.excerpt.trim());
        fd.append('content', cleanBody);
        if (editForm.value.coverFile) {
            fd.append('cover_image', editForm.value.coverFile);
        } else if (editForm.value.removeCover) {
            fd.append('remove_cover', '1');
        }

        await updateOfficerArticle(editForm.value.id, fd);
        showToast('Article updated.', 'success');
        closeEditModal(true);
        await loadArticles(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to save changes.', 'error');
    } finally {
        isSavingEdit.value = false;
    }
}

async function runLifecycleAction(article, action) {
    const config = {
        publish: {
            title: 'Publish Article',
            message: `Publish "${article.title}" back to the live public site?`,
            confirmText: 'Publish',
            type: 'maroon',
            fn: () => publishOfficerArticle(article.id),
        },
        unpublish: {
            title: 'Unpublish Article',
            message: `Move "${article.title}" to Unpublished? It will no longer appear publicly.`,
            confirmText: 'Unpublish',
            type: 'warning',
            fn: () => unpublishOfficerArticle(article.id),
        },
        archive: {
            title: 'Move to Archive',
            message: `Archive "${article.title}"?`,
            confirmText: 'Archive',
            type: 'maroon',
            fn: () => archiveOfficerArticle(article.id),
        },
        unarchive: {
            title: 'Unarchive Article',
            message: `Unarchive "${article.title}" back to Published?`,
            confirmText: 'Unarchive',
            type: 'maroon',
            fn: () => unarchiveOfficerArticle(article.id),
        },
        delete_forever: {
            title: 'Permanently Delete Article',
            message: `Permanently delete "${article.title}"? This action cannot be undone and will remove all associated images.`,
            confirmText: 'Permanently Delete',
            type: 'danger',
            fn: () => destroyOfficerArticle(article.id),
        },
    }[action];

    if (!config) return;
    const confirmed = await confirmAction({
        title: config.title,
        message: config.message,
        confirmText: config.confirmText,
        cancelText: 'Cancel',
        type: config.type,
    });
    if (!confirmed) return;

    try {
        const res = await config.fn();
        closeViewer();
        showToast(res?.message || 'Action completed.', 'success');
        await loadArticles(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Action failed.', 'error');
    }
}

async function toggleFeature(article) {
    const nextState = !article.isFeatured;
    try {
        const res = await featureOfficerArticle(article.id, nextState);
        showToast(
            res?.message || (nextState ? 'Pinned as Homepage Top Headline.' : 'Removed from Homepage Top Headline.'),
            'success'
        );
        await loadArticles(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Unable to update featured headline.', 'error');
    }
}

onMounted(() => {
    loadArticles(true);
    if (typeof document !== 'undefined') {
        document.addEventListener('click', handleDocumentClick);
        document.addEventListener('keydown', handleDocumentKeydown);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('click', handleDocumentClick);
        document.removeEventListener('keydown', handleDocumentKeydown);
    }
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="manage-articles-container">
                <div class="page-title-section">
                    <div class="manage-header-row">
                        <h1 class="page-title">Manage Articles</h1>
                        <router-link to="/officer/write" class="btn-write-cta" title="Write / Publish" aria-label="Write / Publish Article">
                            <i class="fa-solid fa-plus" aria-hidden="true"></i>
                            <span class="btn-write-cta-label">Write / Publish</span>
                        </router-link>
                    </div>
                </div>

                <!-- Tabs: Published / Unpublished / Archive -->
                <div class="manage-tabs-bar" role="tablist">
                    <button type="button" class="manage-tab-btn" :class="{ active: activeTab === 'published' }" @click="activeTab = 'published'">
                        Published <span class="tab-count">{{ tabCounts.published }}</span>
                    </button>
                    <button type="button" class="manage-tab-btn" :class="{ active: activeTab === 'unpublished' }" @click="activeTab = 'unpublished'">
                        Unpublished <span class="tab-count">{{ tabCounts.unpublished }}</span>
                    </button>
                    <button type="button" class="manage-tab-btn" :class="{ active: activeTab === 'archived' }" @click="activeTab = 'archived'">
                        Archive <span class="tab-count">{{ tabCounts.archived }}</span>
                    </button>
                </div>

            <!-- Controls Bar -->
            <div class="manage-controls-bar">
                <div ref="mobileFilterShellRef" class="manage-search-box" :class="{ 'filter-open': isMobileFilterOpen }">
                    <i class="fa-solid fa-magnifying-glass search-icon-lead" aria-hidden="true"></i>
                    <input v-model="searchQuery" type="text" placeholder="Search by headline, author, or keyword..." aria-label="Search articles">

                    <!-- Mobile Sort & Filter Button (inside search bar, icon-only) -->
                    <button
                        type="button"
                        class="mobile-sort-filter-btn"
                        :class="{ 'has-active-filters': hasActiveMobileFilters }"
                        :aria-expanded="isMobileFilterOpen"
                        aria-controls="manage-mobile-filter-dropdown"
                        aria-label="Sort and filter articles"
                        title="Sort &amp; Filter"
                        @click.stop="toggleMobileFilter"
                    >
                        <i class="fa-solid fa-sliders" aria-hidden="true"></i>
                        <span v-if="hasActiveMobileFilters" class="mobile-filter-active-dot" aria-hidden="true"></span>
                        <i class="fa-solid fa-chevron-down mobile-filter-chevron" :class="{ open: isMobileFilterOpen }" aria-hidden="true"></i>
                    </button>

                    <!-- Mobile Sort & Filter Dropdown Panel -->
                    <div
                        v-if="isMobileFilterOpen"
                        id="manage-mobile-filter-dropdown"
                        class="mobile-filter-dropdown"
                        @click.stop
                    >
                        <div class="mobile-filter-head">
                            <span>Sort &amp; Filter</span>
                            <button type="button" class="mobile-filter-close" aria-label="Close filters" @click="closeMobileFilter">
                                <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                            </button>
                        </div>
                        <div class="mobile-filter-fields">
                            <div class="mobile-filter-field">
                                <label>Category</label>
                                <LensDropdown
                                    v-model="selectedCategory"
                                    :options="mobileCategoryFilterOptions"
                                    placeholder="All Categories"
                                    :searchable="false"
                                    aria-label="Filter by category"
                                />
                            </div>
                            <div class="mobile-filter-field">
                                <label>Sort by</label>
                                <LensDropdown
                                    v-model="sortBy"
                                    :options="mobileSortFilterOptions"
                                    placeholder="Newest"
                                    :searchable="false"
                                    aria-label="Sort articles"
                                />
                            </div>
                        </div>
                        <div class="mobile-filter-foot">
                            <button
                                type="button"
                                class="mobile-filter-reset"
                                :disabled="!hasActiveMobileFilters"
                                @click="resetMobileFilters"
                            >
                                Reset
                            </button>
                            <button type="button" class="mobile-filter-done" @click="closeMobileFilter">
                                Done
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Desktop Category & Sort Dropdowns -->
                <div class="desktop-manage-select min-w-[165px]">
                    <LensDropdown
                        v-model="selectedCategory"
                        :options="mobileCategoryFilterOptions"
                        placeholder="All Categories"
                        :searchable="false"
                        aria-label="Filter by category"
                    />
                </div>
                <div class="desktop-manage-select min-w-[145px]">
                    <LensDropdown
                        v-model="sortBy"
                        :options="mobileSortFilterOptions"
                        placeholder="Newest"
                        :searchable="false"
                        aria-label="Sort articles"
                    />
                </div>
            </div>

            <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <div v-else-if="filteredArticles.length === 0" class="manage-empty-box">
                <i class="fa-regular fa-newspaper"></i>
                <h3>No articles in {{ activeTab }}</h3>
                <p>Items matching your filter will appear here.</p>
            </div>

            <div v-else class="manage-articles-list">
                <article
                    v-for="art in filteredArticles"
                    :key="art.id"
                    class="manage-article-card"
                    :class="{
                        'has-top-tools': art.tab === 'published',
                        'no-cover': !art.image || brokenImages[art.id],
                    }"
                >
                    <!-- Upper-Right Top Headline Star Toggle (Published only) -->
                    <button
                        v-if="art.tab === 'published'"
                        type="button"
                        class="btn-star-top btn-star-corner"
                        :class="{ featured: art.isFeatured }"
                        :title="art.isFeatured ? 'Unpin Top Headline' : 'Pin as Top Headline'"
                        :aria-label="art.isFeatured ? 'Unpin Top Headline' : 'Pin as Top Headline'"
                        @click.stop="toggleFeature(art)"
                    >
                        <i :class="art.isFeatured ? 'fa-solid fa-star' : 'fa-regular fa-star'"></i>
                    </button>

                    <div class="card-thumb" :class="{ 'is-blank': !art.image || brokenImages[art.id] }" @click="openViewer(art)">
                        <img
                            v-if="art.image && !brokenImages[art.id]"
                            :src="art.image"
                            :alt="art.title"
                            loading="lazy"
                            decoding="async"
                            @error="markImageBroken(art.id)"
                        >
                        <span class="status-badge card-thumb-status-mobile" :class="`state-${art.tab}`">{{ art.status }}</span>
                    </div>

                    <div class="card-info" @click="openViewer(art)">
                        <div class="card-top-badges">
                            <span class="cat-badge">
                                <span class="cat-label-desktop">{{ art.category }}</span>
                                <span class="cat-label-mobile">{{ formatPublicCategory(art.category, 'General') }}</span>
                            </span>
                            <span class="status-badge card-status-desktop" :class="`state-${art.tab}`">{{ art.status }}</span>
                            <span class="card-date-inline">
                                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                {{ art.date }}
                            </span>
                        </div>
                        <h3 class="card-headline" :title="art.title">{{ art.title }}</h3>
                        <p class="card-excerpt" v-if="art.excerpt">{{ art.excerpt }}</p>
                        <div class="card-meta-line">
                            <span class="card-author-maroon" :title="`By ${art.author}`">
                                <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                <span class="card-author-text">By {{ art.author }}</span>
                            </span>
                            <span class="meta-sep">&bull;</span>
                            <div class="card-stats-group">
                                <span class="card-stat-pill" title="Views">
                                    <i class="fa-regular fa-eye" aria-hidden="true"></i>
                                    <span>{{ art.views ?? 0 }}</span>
                                </span>
                                <span class="card-stat-pill" title="Likes">
                                    <i class="fa-regular fa-heart" aria-hidden="true"></i>
                                    <span>{{ art.likes ?? 0 }}</span>
                                </span>
                                <span class="card-stat-pill" title="Shares">
                                    <i class="fa-solid fa-share-nodes" aria-hidden="true"></i>
                                    <span>{{ art.shares ?? 0 }}</span>
                                </span>
                                <span class="card-stat-pill" title="Favorites">
                                    <i class="fa-regular fa-bookmark" aria-hidden="true"></i>
                                    <span>{{ art.favorites ?? 0 }}</span>
                                </span>
                            </div>
                        </div>
                    </div>

                    <div class="card-actions" @click.stop>
                        <!-- Published tab: Maroon Unpublish + 3-dots side-by-side -->
                        <template v-if="art.tab === 'published'">
                            <button type="button" class="btn-act primary btn-unpublish" @click="runLifecycleAction(art, 'unpublish')">
                                Unpublish
                            </button>
                            <div class="more-menu-wrap">
                                <button
                                    type="button"
                                    class="btn-act btn-more-dots"
                                    title="More actions"
                                    aria-label="More actions"
                                    @click.stop="toggleMoreMenu(art.id)"
                                >
                                    <i class="fa-solid fa-ellipsis-vertical"></i>
                                </button>
                                <div v-if="openMenuId === art.id" class="more-menu-dropdown" @click.stop>
                                    <button
                                        type="button"
                                        class="more-menu-item"
                                        @click="closeMoreMenu(); openEditModal(art)"
                                    >
                                        <i class="fa-regular fa-pen-to-square"></i>
                                        <span>Edit Article</span>
                                    </button>
                                    <button
                                        type="button"
                                        class="more-menu-item"
                                        @click="closeMoreMenu(); runLifecycleAction(art, 'archive')"
                                    >
                                        <i class="fa-solid fa-box-archive"></i>
                                        <span>Archive</span>
                                    </button>
                                    <button
                                        type="button"
                                        class="more-menu-item danger"
                                        @click="closeMoreMenu(); runLifecycleAction(art, 'delete_forever')"
                                    >
                                        <i class="fa-regular fa-trash-can"></i>
                                        <span>Permanently Delete</span>
                                    </button>
                                </div>
                            </div>
                        </template>

                        <!-- Unpublished tab: Edit + Publish + Delete Icon (no Archive) -->
                        <template v-else-if="art.tab === 'unpublished'">
                            <button type="button" class="btn-act" @click="openEditModal(art)">
                                <i class="fa-regular fa-pen-to-square"></i> Edit
                            </button>
                            <button type="button" class="btn-act primary" @click="runLifecycleAction(art, 'publish')">
                                Publish
                            </button>
                            <button
                                type="button"
                                class="btn-act danger btn-icon-only"
                                title="Permanently Delete"
                                aria-label="Permanently Delete"
                                @click="runLifecycleAction(art, 'delete_forever')"
                            >
                                <i class="fa-regular fa-trash-can"></i>
                            </button>
                        </template>

                        <!-- Archive tab: Edit + Unarchive + Delete Icon -->
                        <template v-else-if="art.tab === 'archived'">
                            <button type="button" class="btn-act" @click="openEditModal(art)">
                                <i class="fa-regular fa-pen-to-square"></i> Edit
                            </button>
                            <button type="button" class="btn-act primary" @click="runLifecycleAction(art, 'unarchive')">
                                Unarchive
                            </button>
                            <button
                                type="button"
                                class="btn-act danger btn-icon-only"
                                title="Permanently Delete"
                                aria-label="Permanently Delete"
                                @click="runLifecycleAction(art, 'delete_forever')"
                            >
                                <i class="fa-regular fa-trash-can"></i>
                            </button>
                        </template>
                    </div>
                </article>
            </div>

            <!-- Viewer Modal -->
            <div v-if="isViewerOpen && activeArticle" class="modal-overlay viewer-modal-overlay active" @click.self="closeViewer">
                <div class="modal-card-wide viewer-modal-card">
                    <div class="modal-head viewer-modal-head">
                        <div class="viewer-head-top">
                            <div class="card-top-badges viewer-top-badges">
                                <span class="cat-badge">{{ activeArticle.category }}</span>
                                <span class="status-badge" :class="`state-${activeArticle.tab}`">{{ activeArticle.status }}</span>
                                <span class="card-date-inline viewer-top-date-desktop">
                                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                    {{ activeArticle.date }}
                                </span>
                            </div>
                            <div class="viewer-head-actions">
                                <span class="viewer-read-time-pill" title="Estimated reading time">
                                    <i class="fa-regular fa-clock" aria-hidden="true"></i>
                                    <span>{{ formatReadingTime(activeArticle.content || activeArticle.excerpt) }}</span>
                                </span>
                                <button type="button" class="logout-modal-close-btn viewer-close-inline" aria-label="Close reader" @click="closeViewer">
                                    <i class="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        </div>
                        <h2 class="viewer-headline">{{ activeArticle.title }}</h2>
                        <div class="card-meta-line viewer-byline-meta" style="margin-top: 12px;">
                            <span class="card-author-maroon">
                                <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                <span>By {{ activeArticle.author }}</span>
                            </span>
                            <template v-if="activeArticle.tab === 'published'">
                                <span class="meta-sep viewer-desktop-sep">&bull;</span>
                                <div class="viewer-date-stats-row">
                                    <span class="card-date-inline viewer-sub-date-mobile">
                                        <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                        {{ activeArticle.date }}
                                    </span>
                                    <div class="viewer-stats-inline">
                                        <span class="card-stat-pill" title="Views"><i class="fa-regular fa-eye"></i> {{ activeArticle.views ?? 0 }}</span>
                                        <span class="card-stat-pill" title="Likes"><i class="fa-regular fa-heart"></i> {{ activeArticle.likes ?? 0 }}</span>
                                        <span class="card-stat-pill" title="Shares"><i class="fa-solid fa-share-nodes"></i> {{ activeArticle.shares ?? 0 }}</span>
                                        <span class="card-stat-pill" title="Favorites"><i class="fa-regular fa-bookmark"></i> {{ activeArticle.favorites ?? 0 }}</span>
                                    </div>
                                </div>
                            </template>
                            <div v-else class="viewer-date-stats-row viewer-date-only-mobile">
                                <span class="card-date-inline viewer-sub-date-mobile">
                                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                    {{ activeArticle.date }}
                                </span>
                            </div>
                        </div>
                    </div>
                    <div class="modal-scroll-body viewer-scroll-body">
                        <p v-if="activeArticle.excerpt" class="viewer-excerpt">{{ activeArticle.excerpt }}</p>
                        <img v-if="activeArticle.image" :src="activeArticle.image" :alt="activeArticle.title" class="viewer-cover-img">
                        <div class="viewer-html-body" v-html="formatCleanArticleContent(activeArticle.content)"></div>
                    </div>
                    <div class="modal-foot viewer-modal-foot">
                        <button type="button" class="btn-act viewer-close-foot-btn" @click="closeViewer">Close</button>
                        <button type="button" class="btn-act primary" @click="openEditModal(activeArticle)">
                            <i class="fa-regular fa-pen-to-square"></i> Edit Article
                        </button>
                    </div>
                </div>
            </div>

            <!-- Edit Modal -->
            <div v-if="isEditOpen" class="modal-overlay edit-modal-overlay active" @click.self="requestCloseEditModal">
                <div class="modal-card-wide edit-modal-card">
                    <div class="modal-head edit-modal-head">
                        <h2 class="edit-modal-title">Edit Article</h2>
                        <button type="button" class="logout-modal-close-btn" aria-label="Close editor" @click="requestCloseEditModal">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                    <div class="modal-scroll-body edit-scroll-body">
                        <div class="edit-composer-shell">
                            <!-- Headline (Auto-resizing textarea) -->
                            <div class="edit-field">
                                <label for="edit-article-headline">Headline <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <textarea
                                    id="edit-article-headline"
                                    ref="editHeadlineRef"
                                    v-model="editForm.title"
                                    rows="1"
                                    maxlength="255"
                                    class="edit-input edit-headline-input edit-autoresize"
                                    placeholder="Write your headline here..."
                                    @input="editForm.title = editForm.title.replace(/[\r\n]+/g, ' '); autoResizeEditField(editHeadlineRef, 46)"
                                    @paste="(e) => handlePlainTextFieldPaste(e, editForm.title, (val) => { editForm.title = val; }, { singleLine: true, maxLength: 255, afterUpdate: () => autoResizeEditField(editHeadlineRef, 46) })"
                                ></textarea>
                            </div>

                            <!-- Section Category Dropdown -->
                            <div class="edit-field">
                                <label>Section Category <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <div class="edit-category-dropdown-wrap">
                                    <LensDropdown
                                        v-model="editForm.category"
                                        :options="editCategoryOptions"
                                        placeholder="Select category"
                                        :searchable="false"
                                        aria-label="Article section category"
                                    />
                                </div>
                            </div>

                            <!-- Excerpt (Directly under Category, auto-resizing) -->
                            <div class="edit-field">
                                <label for="edit-article-excerpt">Excerpt <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <textarea
                                    id="edit-article-excerpt"
                                    ref="editExcerptRef"
                                    v-model="editForm.excerpt"
                                    rows="2"
                                    maxlength="255"
                                    class="edit-input edit-autoresize"
                                    placeholder="Write a brief excerpt or teaser..."
                                    @input="autoResizeEditField(editExcerptRef, 54)"
                                    @paste="(e) => handlePlainTextFieldPaste(e, editForm.excerpt, (val) => { editForm.excerpt = val; }, { singleLine: false, maxLength: 255, afterUpdate: () => autoResizeEditField(editExcerptRef, 54) })"
                                ></textarea>
                            </div>

                            <!-- Cover Photo -->
                            <div class="edit-field">
                                <label>Cover Photo (Optional &bull; Max file size: {{ ARTICLE_COVER_MAX_MB }}MB)</label>
                                <div class="edit-cover-box">
                                    <img v-if="editForm.coverPreview" :src="editForm.coverPreview" alt="Cover preview" class="edit-cover-thumb">
                                    <div class="edit-cover-actions">
                                        <input ref="editCoverInputRef" type="file" accept="image/jpeg,image/png,image/webp" style="display: none;" @change="onEditCoverChange">
                                        <button type="button" class="btn-act" @click="editCoverInputRef?.click()">
                                            <i class="fa-regular fa-image"></i>
                                            <template v-if="editForm.coverPreview">
                                                <span class="hidden md:inline">Replace Cover</span>
                                                <span class="md:hidden">Replace</span>
                                            </template>
                                            <span v-else>Upload Cover</span>
                                        </button>
                                        <button v-if="editForm.coverPreview" type="button" class="btn-act danger" @click="clearEditCover">
                                            <i class="fa-regular fa-trash-can"></i>
                                            Remove Cover
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <!-- Rich Body Editor (Matches Write / Publish Article) -->
                            <div class="edit-field">
                                <label>Article Body <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <div class="edit-editor-box">
                                    <ArticleRichToolbar :target="editBodyRef" sticky-top="0px" @change="syncEditBody" />
                                    <div
                                        ref="editBodyRef"
                                        class="edit-rich-body"
                                        contenteditable="true"
                                        @input="syncEditBody"
                                        @keyup="syncEditBody"
                                        @cut="syncEditBody"
                                        @blur="syncEditBody"
                                        @keydown="(e) => handleRichEditorKeydown(e, editBodyRef, syncEditBody)"
                                        @paste="(e) => handleRichEditorPaste(e, syncEditBody, editBodyRef)"
                                    ></div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="modal-foot edit-modal-foot">
                        <button type="button" class="btn-act edit-cancel-btn" @click="requestCloseEditModal">Cancel</button>
                        <button type="button" class="btn-act primary" :disabled="isSavingEdit" @click="saveEdit">
                            <i class="fa-regular fa-floppy-disk"></i>
                            {{ isSavingEdit ? 'Saving…' : 'Save Changes' }}
                        </button>
                    </div>
                </div>
            </div>
            </div>
        </main>
    </PortalLayout>
</template>

<style scoped>
.manage-articles-container { max-width: 1140px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; }
.page-title-section { margin: 0 0 14px 0; }
.manage-header-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.page-title { font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.75rem; font-weight: 700; color: #101828; line-height: 1.2; letter-spacing: -0.01em; margin: 0; padding: 0; }
.btn-write-cta { background: #5c0a18; color: #fff; text-decoration: none; border-radius: 8px; padding: 10px 18px; font-weight: 600; font-size: 0.88rem; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 2px 6px rgba(92, 10, 24, 0.25); transition: background-color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease; }
.btn-write-cta:hover { background: #780c1a; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(92, 10, 24, 0.34); }
.manage-tabs-bar { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; white-space: nowrap; -webkit-overflow-scrolling: touch; width: 100%; max-width: 100%; min-width: 0; border-bottom: 1px solid #eaecf0; margin-bottom: 20px; margin-top: 0; scrollbar-width: none; -ms-overflow-style: none; }
.manage-tabs-bar::-webkit-scrollbar { display: none; width: 0; height: 0; }
.manage-tab-btn { border: none; border-bottom: 2px solid transparent; background: transparent; padding: 10px 18px 12px; font-weight: 600; font-size: 0.92rem; color: #667085; cursor: pointer; display: inline-flex; align-items: center; gap: 10px; margin-bottom: 0; flex-shrink: 0; white-space: nowrap; transition: color 0.18s ease, border-color 0.18s ease; }
.manage-tab-btn:hover { color: #5c0a18; }
.manage-tab-btn.active { color: #5c0a18; border-bottom-color: #5c0a18; }
.tab-count { background: #f2f4f7; color: #344054; border-radius: 9999px; padding: 2px 8px; font-size: 0.72rem; font-weight: 700; }
.manage-tab-btn.active .tab-count { background: #f8eef2; color: #5c0a18; }
.manage-controls-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 20px; }
.manage-search-box { position: relative; flex: 1; min-width: 240px; display: flex; align-items: center; gap: 10px; background: #fff; border: 1.5px solid #d0d5dd; border-radius: 10px; padding: 0 14px; color: #667085; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.manage-search-box:focus-within,
.manage-search-box.filter-open { border-color: #5c0a18; box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12); }
.manage-search-box input { flex: 1; min-width: 0; width: 100%; border: none; outline: none; padding: 10px 0; font-size: 0.88rem; color: #101828; background: transparent; }
.search-icon-lead { flex-shrink: 0; }
.mobile-sort-filter-btn { display: none; }
.mobile-filter-dropdown { display: none; }
.manage-select { background: #fff; border: 1.5px solid #d0d5dd; border-radius: 10px; padding: 9px 14px; font-size: 0.86rem; font-weight: 600; color: #344054; outline: none; cursor: pointer; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.manage-select:focus { border-color: #5c0a18; box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12); }
@media (max-width: 768px) {
    .manage-header-row {
        flex-wrap: nowrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .manage-header-row .page-title {
        min-width: 0;
    }

    .btn-write-cta {
        width: 38px;
        height: 38px;
        padding: 0;
        border-radius: 9px;
        justify-content: center;
        flex-shrink: 0;
    }

    .btn-write-cta-label {
        display: none;
    }

    .desktop-manage-select {
        display: none;
    }

    .manage-search-box {
        flex: 1 1 100%;
        min-width: 0;
        padding: 0 4px 0 12px;
        gap: 8px;
    }

    .manage-search-box input {
        font-size: 0.84rem;
        padding: 10px 0;
    }

    .mobile-sort-filter-btn {
        display: inline-flex;
        flex: 0 0 auto;
        align-items: center;
        gap: 6px;
        margin: 5px 0;
        padding: 5px 9px;
        border: 0;
        border-left: 1px solid #e5dce0;
        border-radius: 0 8px 8px 0;
        background: transparent;
        color: #571525;
        font-size: 0.74rem;
        font-weight: 700;
        white-space: nowrap;
        cursor: pointer;
    }

    .mobile-sort-filter-btn:hover,
    .mobile-sort-filter-btn:focus-visible {
        color: #4a091b;
        background: #fbf6f8;
        outline: none;
    }

    .mobile-filter-active-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #700f2b;
        flex-shrink: 0;
    }

    .mobile-filter-chevron {
        font-size: 0.62rem;
        transition: transform 0.16s ease;
    }

    .mobile-filter-chevron.open {
        transform: rotate(180deg);
    }

    .mobile-filter-dropdown {
        display: flex;
        flex-direction: column;
        gap: 12px;
        position: absolute;
        top: calc(100% + 8px);
        left: 0;
        right: 0;
        z-index: 60;
        padding: 14px;
        background: #ffffff;
        border: 1px solid #e5d9de;
        border-radius: 12px;
        box-shadow: 0 14px 32px rgba(35, 7, 18, 0.16);
    }

    .mobile-filter-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 10px;
        border-bottom: 1px solid #eee6e9;
        color: #571525;
        font-size: 0.84rem;
        font-weight: 800;
    }

    .mobile-filter-close {
        width: 28px;
        height: 28px;
        border: 0;
        border-radius: 50%;
        background: #f8f3f5;
        color: #57434b;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .mobile-filter-fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }

    .mobile-filter-field {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
    }

    .mobile-filter-field label {
        color: #59464e;
        font-size: 0.66rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }

    .mobile-panel-select {
        width: 100%;
        min-width: 0;
        padding: 8px 10px;
        font-size: 0.82rem;
        border-radius: 8px;
    }

    .mobile-filter-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 10px;
        border-top: 1px solid #eee6e9;
    }

    .mobile-filter-reset {
        border: 0;
        background: transparent;
        color: #5f4e55;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        padding: 4px 2px;
    }

    .mobile-filter-reset:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    .mobile-filter-done {
        border: 1px solid #571525;
        background: #571525;
        color: #ffffff;
        border-radius: 8px;
        padding: 7px 14px;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
    }
}
.manage-empty-box { min-height: 540px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #fff; border: 1px solid #eaecf0; border-radius: 14px; padding: 64px 24px; text-align: center; color: #667085; box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04); box-sizing: border-box; }
.manage-empty-box i { font-size: 2.2rem; color: #98a2b3; margin-bottom: 10px; display: block; }
.manage-empty-box h3 { font-size: 1.05rem; font-weight: 700; color: #101828; margin: 0 0 4px; }
.manage-empty-box p { font-size: 0.86rem; margin: 0; }
.manage-articles-list { min-height: 540px; display: flex; flex-direction: column; gap: 16px; }
.manage-article-card { position: relative; background: #fff; border: 1.5px solid #eaecf0; border-radius: 12px; padding: 22px 26px; display: flex; align-items: center; justify-content: space-between; gap: 22px; flex-wrap: wrap; box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04); transition: border-color 0.16s ease, box-shadow 0.16s ease; }
.manage-article-card.has-top-tools { padding-top: 22px; padding-right: 68px; }
.manage-article-card.has-top-tools .card-actions { align-self: center; margin-top: 0; }
.manage-article-card:hover { border-color: #5c0a18; box-shadow: 0 6px 18px rgba(92, 10, 24, 0.09); }
.btn-star-corner { position: absolute; top: 14px; right: 14px; z-index: 5; }
.btn-star-top { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #d0d5dd; background: #fff; color: #667085; display: inline-flex; align-items: center; justify-content: center; font-size: 1rem; cursor: pointer; transition: all 0.15s ease; }
.btn-star-top:hover { border-color: #5c0a18; color: #5c0a18; background: #fdf2f4; }
.btn-star-top.featured { border-color: #5c0a18; background: #5c0a18; color: #ffffff; box-shadow: 0 2px 8px rgba(92, 10, 24, 0.25); }
.btn-star-top.featured:hover { background: #780c1a; border-color: #780c1a; }
.card-thumb { position: relative; width: 112px; height: 112px; border-radius: 8px; overflow: hidden; flex-shrink: 0; cursor: pointer; border: 1px solid #eaecf0; background: #f2f4f7; }
.card-thumb-status-mobile { display: none; }
.card-thumb.is-blank { background: transparent; border-color: transparent; }
.card-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.card-info { flex: 1; min-width: 240px; cursor: pointer; }
.card-top-badges { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.cat-badge { font-size: 0.70rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #5c0a18; background: #fdf2f2; border: 1px solid #fde8e8; padding: 2px 7px; border-radius: 4px; line-height: 1.2; }
.cat-label-mobile { display: none; }
.status-badge { font-size: 0.70rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; padding: 2px 7px; border-radius: 4px; line-height: 1.2; }
.status-badge.state-published { background: #ecfdf3; color: #027a48; border: 1px solid #abefc6; }
.status-badge.state-unpublished { background: #fffaeb; color: #b54708; border: 1px solid #fedf89; }
.status-badge.state-archived { background: #f2f4f7; color: #475467; border: 1px solid #d0d5dd; }
.card-date-inline { font-size: 0.76rem; color: #667085; font-weight: 500; display: inline-flex; align-items: center; gap: 5px; }
.card-headline { font-family: var(--font-heading, 'Merriweather', Georgia, serif) !important; font-size: 1.05rem !important; font-weight: 700 !important; color: #101828; line-height: 1.38 !important; margin: 0 0 8px; word-break: break-word; }
.manage-article-card:hover .card-headline { color: #5c0a18; }
.card-excerpt { font-size: 0.86rem; color: #475467; line-height: 1.58; margin: 0 0 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.card-meta-line { font-size: 0.78rem; color: #667085; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.card-author-maroon { display: inline-flex; align-items: center; gap: 6px; color: #5c0a18; font-weight: 700; }
.card-stats-group { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.meta-sep { color: #98a2b3; }
.card-stat-pill { display: inline-flex; align-items: center; gap: 5px; color: #475467; font-weight: 600; font-size: 0.78rem; }
.card-stat-pill i { color: #667085; font-size: 0.78rem; }
.card-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.btn-act { padding: 8px 14px; border-radius: 7px; border: 1px solid #d0d5dd; background: #fff; font-weight: 600; font-size: 0.82rem; color: #344054; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s ease; }
.btn-act:hover { background: #fdf2f4; border-color: #5c0a18; color: #5c0a18; }
.btn-act.primary { background: #5c0a18; color: #fff; border-color: #5c0a18; box-shadow: 0 2px 6px rgba(92, 10, 24, 0.22); }
.btn-act.primary:hover { background: #780c1a; border-color: #780c1a; color: #fff; transform: translateY(-1px); box-shadow: 0 4px 10px rgba(92, 10, 24, 0.30); }
.btn-act.danger { color: #b42318; border-color: #fecaca; background: #fef2f2; }
.btn-act.danger:hover { background: #fee2e2; border-color: #d92d20; color: #991b1b; }
.btn-unpublish { min-width: 108px; height: 34px; padding: 0 14px; justify-content: center; }
.btn-icon-only { width: 34px; height: 34px; padding: 0; justify-content: center; }
.btn-more-dots { width: 34px; height: 34px; padding: 0; justify-content: center; }
.more-menu-wrap { position: relative; }
.more-menu-dropdown { position: absolute; right: 0; top: calc(100% + 6px); min-width: 196px; background: #fff; border: 1px solid #d0d5dd; border-radius: 10px; box-shadow: 0 10px 24px rgba(16, 24, 40, 0.14); padding: 6px; z-index: 40; display: flex; flex-direction: column; gap: 2px; }
.more-menu-item { width: 100%; border: none; background: transparent; padding: 9px 12px; border-radius: 7px; font-size: 0.83rem; font-weight: 600; color: #344054; display: flex; align-items: center; justify-content: flex-start; gap: 10px; cursor: pointer; text-align: left; transition: background-color 0.14s ease, color 0.14s ease; }
.more-menu-item i { width: 16px; text-align: center; flex-shrink: 0; }
.more-menu-item:hover { background: #fdf2f4; color: #5c0a18; }
.more-menu-item.danger { color: #b42318; }
.more-menu-item.danger:hover { background: #fef2f2; color: #991b1b; }

.edit-feature-toggle { display: flex; align-items: flex-start; gap: 10px; background: #fdf6f7; border: 1px solid #eedbe0; border-radius: 10px; padding: 12px 14px; cursor: pointer; }
.edit-feature-toggle input { margin-top: 3px; accent-color: #5c0a18; width: 16px; height: 16px; cursor: pointer; }
.edit-feature-toggle span { display: flex; flex-direction: column; gap: 2px; font-size: 0.85rem; color: #101828; }
.edit-feature-toggle small { font-size: 0.76rem; color: #667085; }

.modal-overlay { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 14px; }
.modal-card-wide { position: relative; background: #fff; border: 1px solid #5c0a18; border-radius: 14px; width: 96%; max-width: 1040px; max-height: 92vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 44px rgba(15, 23, 42, 0.22); }
.edit-modal-card { width: 96vw !important; max-width: 1400px !important; min-height: 82vh; max-height: 94vh; }
.modal-head { position: relative; padding: 24px 62px 20px 28px; border-bottom: 1px solid #eaecf0; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; background: #fff; }
.modal-head.viewer-modal-head { flex-direction: column; align-items: stretch; gap: 0; padding: 22px 24px 20px 28px; }
.viewer-head-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; width: 100%; margin-bottom: 14px; }
.viewer-head-top .viewer-top-badges { flex: 1 1 auto; min-width: 0; margin-bottom: 0; }
.viewer-modal-head .viewer-headline { width: 100%; }
.viewer-head-actions { display: inline-flex; align-items: center; gap: 10px; flex-shrink: 0; }
.viewer-read-time-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 0.76rem; font-weight: 600; color: #475467; background: #f9fafb; border: 1px solid #eaecf0; padding: 5px 10px; border-radius: 999px; white-space: nowrap; }
.viewer-read-time-pill i { color: #5c0a18; font-size: 0.74rem; }
.modal-head .viewer-close-inline { position: static !important; top: auto !important; right: auto !important; }
.viewer-top-badges { margin-bottom: 14px; }
.modal-head :deep(.logout-modal-close-btn),
.modal-head .logout-modal-close-btn { transition: transform 0.2s ease, background-color 0.15s ease, color 0.15s ease !important; }
.modal-head .logout-modal-close-btn:hover { transform: rotate(90deg) scale(1.06); }
.edit-modal-title { margin: 0; font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.3rem; font-weight: 800; color: #101828; }
.viewer-headline { margin: 0; font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.55rem; font-weight: 800; line-height: 1.38; color: #101828; }
.modal-scroll-body { padding: 26px 32px; overflow-y: auto; display: flex; flex-direction: column; gap: 20px; }
.modal-foot { padding: 16px 32px; border-top: 1px solid #eaecf0; display: flex; justify-content: flex-end; gap: 10px; background: #fafbfc; }
.viewer-cover-img { width: auto; max-width: 100%; max-height: 460px; height: auto; object-fit: contain; display: block; margin: 0 auto; border-radius: 10px; background: transparent; border: none; }
.viewer-excerpt { font-style: italic; color: #475467; margin: 0; padding: 14px 18px; border-left: 3px solid #5c0a18; background: #fdfafb; border-radius: 0 8px 8px 0; font-size: 0.96rem; line-height: 1.65; }
.viewer-html-body { font-family: 'DM Sans', sans-serif !important; font-size: 1.05rem !important; line-height: 1.75 !important; color: #1f2937 !important; max-width: 72ch; text-align: justify; text-justify: inter-word; }
.viewer-html-body :deep(p),
.viewer-html-body :deep(div) { margin: 0 !important; padding: 0 !important; line-height: inherit !important; min-height: 1.75em; text-align: justify; text-justify: inter-word; }
.viewer-html-body :deep(h2),
.viewer-html-body :deep(h3) { margin: 1.4em 0 0.6em; }
.edit-composer-shell { display: flex; flex-direction: column; gap: 18px; background: #fff; border: 1px solid #5c0a18; border-radius: 12px; padding: 24px 28px; box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04); }
.edit-category-dropdown-wrap { max-width: 280px; }
.edit-field { display: flex; flex-direction: column; gap: 8px; }
.edit-field label { font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #475467; }
.edit-input { width: 100%; box-sizing: border-box; padding: 11px 14px; border: 1.5px solid #d0d5dd; border-radius: 10px; font-size: 0.92rem; font-family: 'DM Sans', sans-serif; color: #101828; outline: none; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.edit-autoresize { resize: none; overflow: hidden; line-height: 1.45; }
.edit-input:hover { border-color: #98a2b3; }
.edit-input:focus { border-color: #5c0a18; box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12); }
.edit-headline-input { font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-weight: 700; font-size: 1.25rem; line-height: 1.35; padding: 14px 16px; }
.edit-cover-box { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; border: 1.5px dashed #d0d5dd; border-radius: 10px; padding: 14px 16px; background: #fafbfc; }
.edit-cover-thumb { width: 96px; height: 72px; object-fit: cover; border-radius: 8px; border: 1px solid #eaecf0; }
.edit-cover-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.edit-editor-box { border: 1.5px solid #d0d5dd; border-radius: 10px; overflow: visible; background: #fff; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.edit-editor-box:hover { border-color: #98a2b3; }
.edit-editor-box:focus-within { border-color: #5c0a18; box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12); }
.edit-rich-body { min-height: 440px; padding: 18px 20px; outline: none; font-family: 'DM Sans', sans-serif !important; font-size: 1.05rem !important; line-height: 1.75 !important; color: #1f2937 !important; text-align: justify; text-justify: inter-word; }
.edit-rich-body :deep(p),
.edit-rich-body :deep(div) { margin: 0 !important; padding: 0 !important; line-height: inherit !important; min-height: 1.75em; text-align: justify; text-justify: inter-word; }
.edit-rich-body :deep(h2),
.viewer-html-body :deep(h2) { font-size: 1.4rem !important; font-weight: 700 !important; line-height: 1.3 !important; margin: 1.2em 0 0.5em !important; }
.edit-rich-body :deep(h3),
.viewer-html-body :deep(h3) { font-size: 1.2rem !important; font-weight: 700 !important; line-height: 1.35 !important; margin: 1em 0 0.45em !important; }
.edit-rich-body :deep(blockquote),
.viewer-html-body :deep(blockquote) { border-left: 3px solid #5c0a18 !important; padding: 10px 16px !important; font-style: italic !important; color: #475467 !important; margin: 14px 0 !important; background-color: #fafbfc !important; border-radius: 0 6px 6px 0 !important; }
.edit-rich-body :deep(ul),
.viewer-html-body :deep(ul) { list-style-type: disc !important; list-style-position: outside !important; padding-left: 28px !important; margin: 10px 0 14px !important; }
.edit-rich-body :deep(ul ul),
.viewer-html-body :deep(ul ul) { list-style-type: circle !important; margin: 4px 0 !important; }
.edit-rich-body :deep(ul ul ul),
.viewer-html-body :deep(ul ul ul) { list-style-type: square !important; }
.edit-rich-body :deep(ol),
.viewer-html-body :deep(ol) { list-style-type: decimal !important; list-style-position: outside !important; padding-left: 28px !important; margin: 10px 0 14px !important; }
.edit-rich-body :deep(ol ol),
.viewer-html-body :deep(ol ol) { list-style-type: lower-alpha !important; margin: 4px 0 !important; }
.edit-rich-body :deep(ol ol ol),
.viewer-html-body :deep(ol ol ol) { list-style-type: lower-roman !important; }
.edit-rich-body :deep(ol[type="a"]),
.viewer-html-body :deep(ol[type="a"]) { list-style-type: lower-alpha !important; }
.edit-rich-body :deep(ol[type="A"]),
.viewer-html-body :deep(ol[type="A"]) { list-style-type: upper-alpha !important; }
.edit-rich-body :deep(ol[type="i"]),
.viewer-html-body :deep(ol[type="i"]) { list-style-type: lower-roman !important; }
.edit-rich-body :deep(ol[type="I"]),
.viewer-html-body :deep(ol[type="I"]) { list-style-type: upper-roman !important; }
.edit-rich-body :deep(li),
.viewer-html-body :deep(li) { display: list-item !important; list-style: inherit !important; margin-bottom: 5px !important; text-align: left !important; }
.edit-rich-body :deep(li > p),
.edit-rich-body :deep(li > div),
.viewer-html-body :deep(li > p),
.viewer-html-body :deep(li > div) { margin: 0 !important; padding: 0 !important; min-height: 0 !important; text-align: left !important; }
.edit-rich-body :deep(strong),
.edit-rich-body :deep(b),
.viewer-html-body :deep(strong),
.viewer-html-body :deep(b) { font-weight: 700 !important; }
.edit-rich-body :deep(em),
.edit-rich-body :deep(i),
.viewer-html-body :deep(em),
.viewer-html-body :deep(i) { font-style: italic !important; }
.edit-rich-body :deep(u),
.viewer-html-body :deep(u) { text-decoration: underline !important; }
.edit-rich-body :deep(s),
.edit-rich-body :deep(del),
.edit-rich-body :deep(strike),
.viewer-html-body :deep(s),
.viewer-html-body :deep(del) { text-decoration: line-through !important; }
.edit-rich-body :deep(sub),
.viewer-html-body :deep(sub) { vertical-align: sub !important; font-size: 0.78em !important; }
.edit-rich-body :deep(sup),
.viewer-html-body :deep(sup) { vertical-align: super !important; font-size: 0.78em !important; }
.edit-rich-body :deep(hr),
.viewer-html-body :deep(hr) { border: none !important; border-top: 1px solid #d0d5dd !important; margin: 16px 0 !important; }
.edit-rich-body :deep(a),
.viewer-html-body :deep(a) { color: #5c0a18 !important; text-decoration: underline !important; }
.edit-rich-body :deep(*),
.viewer-html-body :deep(*) { font-family: 'DM Sans', sans-serif !important; color: inherit !important; background-color: transparent !important; }
.edit-rich-body :deep(:is(h1, h2, h3, h4)),
.edit-rich-body :deep(:is(h1, h2, h3, h4) *),
.viewer-html-body :deep(:is(h1, h2, h3, h4)),
.viewer-html-body :deep(:is(h1, h2, h3, h4) *) { font-family: 'Merriweather', Georgia, serif !important; color: #101828 !important; }

.viewer-sub-date-mobile { display: none; }
.viewer-date-stats-row { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.viewer-date-stats-row.viewer-date-only-mobile { display: none; }
.viewer-stats-inline { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; }

@media (max-width: 768px) {
    .manage-article-card {
        padding: 14px;
        gap: 12px;
        align-items: flex-start;
    }

    .manage-article-card.has-top-tools {
        padding-top: 14px;
        padding-right: 14px;
    }

    .manage-article-card.has-top-tools .card-top-badges {
        padding-right: 40px;
    }

    .manage-article-card .card-thumb {
        width: 128px;
        height: 128px;
    }

    .manage-article-card .card-thumb.is-blank,
    .manage-article-card.no-cover .card-thumb {
        display: none !important;
    }

    .manage-article-card .card-thumb-status-mobile {
        display: inline-flex;
        align-items: center;
        position: absolute;
        top: 6px;
        left: 6px;
        z-index: 2;
        font-size: 0.62rem;
        padding: 2px 6px;
        border-radius: 5px;
        box-shadow: 0 2px 6px rgba(16, 24, 40, 0.18);
    }

    .manage-article-card .card-status-desktop {
        display: none;
    }

    .manage-article-card.no-cover .card-status-desktop {
        display: inline-flex;
    }

    .manage-article-card .card-info {
        min-width: 0;
        flex: 1 1 0;
        display: flex;
        flex-direction: column;
        min-height: 128px;
    }

    .manage-article-card.no-cover .card-info {
        min-height: 0;
    }

    .manage-article-card .cat-label-desktop {
        display: none;
    }

    .manage-article-card .cat-label-mobile {
        display: inline;
    }

    .manage-article-card .card-top-badges {
        gap: 4px 7px;
        margin-bottom: 6px;
    }

    .manage-article-card .card-top-badges .card-date-inline {
        flex-basis: 100%;
        width: 100%;
        order: 10;
        font-size: 0.72rem;
    }

    .manage-article-card .card-headline {
        font-size: 0.94rem !important;
        line-height: 1.32 !important;
        margin: 0 0 6px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .manage-article-card .card-excerpt {
        display: none;
    }

    .manage-article-card .card-meta-line {
        margin-top: auto;
        padding-top: 4px;
        flex-direction: column;
        align-items: flex-start;
        gap: 5px;
        font-size: 0.74rem;
        width: 100%;
        min-width: 0;
    }

    .manage-article-card .card-meta-line .meta-sep {
        display: none;
    }

    .manage-article-card .card-author-maroon {
        display: flex;
        align-items: center;
        gap: 5px;
        width: 100%;
        max-width: 100%;
        min-width: 0;
    }

    .manage-article-card .card-author-maroon i {
        flex-shrink: 0;
    }

    .manage-article-card .card-author-text {
        display: -webkit-box;
        -webkit-line-clamp: 1;
        line-clamp: 1;
        -webkit-box-orient: vertical;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
    }

    .manage-article-card .card-stats-group {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        width: 100%;
    }

    .card-actions {
        flex-basis: 100%;
        justify-content: flex-end;
        padding-top: 10px;
        border-top: 1px solid #f2f4f7;
    }

    .modal-overlay.viewer-modal-overlay,
    .modal-overlay.edit-modal-overlay {
        padding: 0 !important;
    }

    .viewer-modal-card,
    .edit-modal-card {
        width: 100vw !important;
        max-width: 100vw !important;
        height: 100dvh !important;
        min-height: 100dvh !important;
        max-height: 100dvh !important;
        border-radius: 0 !important;
        border: none !important;
        box-shadow: none !important;
    }

    .viewer-modal-card {
        overflow-y: auto !important;
        overflow-x: hidden !important;
        -webkit-overflow-scrolling: touch;
    }

    .edit-modal-card .modal-head {
        padding: 16px 52px 14px 16px;
        flex-shrink: 0;
    }

    .viewer-modal-card .modal-head.viewer-modal-head {
        position: static !important;
        padding: 16px;
        flex-shrink: 0;
    }

    .viewer-modal-card .viewer-top-date-desktop,
    .viewer-modal-card .viewer-desktop-sep {
        display: none !important;
    }

    .viewer-modal-card .viewer-byline-meta {
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
        width: 100%;
    }

    .viewer-modal-card .viewer-date-stats-row,
    .viewer-modal-card .viewer-date-only-mobile {
        display: flex !important;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        flex-wrap: wrap;
        width: 100%;
    }

    .viewer-modal-card .viewer-sub-date-mobile {
        display: inline-flex !important;
        font-size: 0.75rem;
    }

    .viewer-modal-card .viewer-stats-inline {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        margin-left: auto;
    }

    .viewer-modal-card .viewer-headline {
        font-size: 1.2rem;
    }

    .viewer-modal-card .modal-scroll-body {
        flex: 1 0 auto !important;
        overflow: visible !important;
        padding: 16px;
    }

    .edit-modal-card .modal-scroll-body {
        flex: 1;
        padding: 16px;
    }

    .edit-modal-card .edit-composer-shell {
        border: none !important;
        border-radius: 0 !important;
        padding: 0 !important;
        background: transparent !important;
        box-shadow: none !important;
    }

    .edit-modal-card .edit-category-dropdown-wrap {
        max-width: 100%;
    }

    .edit-modal-card .edit-cover-box {
        flex-wrap: nowrap;
        padding: 10px 12px;
        gap: 12px;
    }

    .edit-modal-card .edit-cover-thumb {
        width: 76px;
        height: 58px;
        flex-shrink: 0;
    }

    .viewer-modal-foot,
    .edit-modal-foot {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr);
        padding: 12px 16px;
        flex-shrink: 0;
    }

    .viewer-modal-foot .viewer-close-foot-btn,
    .edit-modal-foot .edit-cancel-btn {
        display: none !important;
    }

    .viewer-modal-foot .btn-act,
    .edit-modal-foot .btn-act {
        width: 100%;
        min-height: 42px;
        justify-content: center;
    }
}
</style>
