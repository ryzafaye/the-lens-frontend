<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import PortalLayout from '../../layouts/PortalLayout.vue';
import ArticleRichToolbar from '../../components/ArticleRichToolbar.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import {
    getOfficerStafferSubmissions,
    getOfficerArticle,
    updateOfficerStafferSubmission,
    publishOfficerStafferSubmission,
    returnOfficerSubmissionToDraft,
} from '../../services/api.js';
import { setOfficerPendingSubmissionsCount } from '../../composables/useSidebarPendingCounts.js';
import { formatCleanArticleContent, formatContentForEditor, sanitizeRichArticleHtml, formatReadingTime } from '../../utils/articleContent.js';
import { handleRichEditorKeydown, handleRichEditorPaste, stripForeignStylesInEditor, handlePlainTextFieldPaste } from '../../utils/richEditor.js';
import { confirmAction, showToast } from '../../utils/modal.js';
import { ARTICLE_COVER_MAX_MB } from '../../utils/validation.js';
import { prepareImageForUpload } from '../../utils/imageCompressor.js';

const isLoading = ref(true);
const submissions = ref([]);
const categories = ref([]);
const searchQuery = ref('');
const sortBy = ref('newest');
const categoryFilter = ref('all');
const processingId = ref(null);
const isMobileFilterOpen = ref(false);
const mobileFilterShellRef = ref(null);
const brokenImages = ref({});

function markImageBroken(id) {
    if (!id) return;
    brokenImages.value = { ...brokenImages.value, [id]: true };
}

const hasActiveMobileFilters = computed(() =>
    String(categoryFilter.value) !== 'all' || sortBy.value !== 'newest'
);
const mobileCategoryFilterOptions = computed(() => [
    { value: 'all', label: 'All Categories' },
    ...categories.value.map((c) => ({ value: c.id, label: formatCategoryBadge(c.name) })),
]);
const mobileSortFilterOptions = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
];

function toggleMobileFilter() {
    isMobileFilterOpen.value = !isMobileFilterOpen.value;
}

function closeMobileFilter() {
    isMobileFilterOpen.value = false;
}

function resetMobileFilters() {
    categoryFilter.value = 'all';
    sortBy.value = 'newest';
    loadSubmissions(true);
}

function handleDocumentClick(e) {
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

// Viewer Modal
const isViewerOpen = ref(false);
const isViewerLoadingBody = ref(false);
const activeItem = ref(null);

// Edit Modal
const isEditOpen = ref(false);
const isProcessing = ref(false);
const editHeadlineRef = ref(null);
const editExcerptRef = ref(null);
const editBodyRef = ref(null);
const coverInputRef = ref(null);
const editTitle = ref('');
const editCategoryId = ref('');
const editExcerpt = ref('');
const editBodyHtml = ref('');
const coverFile = ref(null);
const coverPreview = ref('');
const removeCover = ref(false);

// Return for Revision Modal
const isRevisionOpen = ref(false);
const revisionTarget = ref(null);
const revisionRemarks = ref('');
const revisionError = ref('');
const revisionShake = ref(false);
const isSubmittingRevision = ref(false);
const revisionInputRef = ref(null);

const categoryOptions = computed(() =>
    categories.value.map((c) => ({
        value: Number(c.id),
        label: c.name,
    }))
);

const filteredSubmissions = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    if (!q) return submissions.value;
    return submissions.value.filter((item) =>
        (item.title || '').toLowerCase().includes(q)
        || (item.author || '').toLowerCase().includes(q)
        || (item.excerpt || '').toLowerCase().includes(q)
        || (item.category || '').toLowerCase().includes(q)
    );
});

function formatCategoryBadge(name) {
    const clean = String(name || '');
    if (clean.toLowerCase().includes('science')) return 'SCI-TECH';
    return clean;
}

function autoResizeEditField(el, minHeight = 44) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
}

async function loadSubmissions(forceFresh = true) {
    isLoading.value = true;
    try {
        const params = {
            sort: sortBy.value,
            category_id: categoryFilter.value,
        };
        const data = await getOfficerStafferSubmissions(params, forceFresh);
        submissions.value = Array.isArray(data?.submissions) ? data.submissions : [];
        categories.value = Array.isArray(data?.categories) ? data.categories : [];
        if (categoryFilter.value === 'all') {
            setOfficerPendingSubmissionsCount(submissions.value.length);
        }
    } catch (err) {
        console.error('Failed to load staffer submissions:', err);
        showToast('Could not load Staffer Submissions queue.', 'error');
    } finally {
        isLoading.value = false;
    }
}

async function openViewerModal(item) {
    if (!item) return;
    activeItem.value = { ...item };
    isViewerOpen.value = true;

    if (!item.content && item.id) {
        isViewerLoadingBody.value = true;
        try {
            const res = await getOfficerArticle(item.id);
            if (res?.article) {
                item.content = res.article.content || '';
                if (activeItem.value?.id === item.id) {
                    activeItem.value = { ...item, ...res.article };
                }
            }
        } catch (err) {
            console.error('Failed to hydrate submission body:', err);
            showToast('Could not load submission body.', 'error');
        } finally {
            isViewerLoadingBody.value = false;
        }
    }
}

function closeViewerModal() {
    isViewerOpen.value = false;
    activeItem.value = null;
}

async function openEditModal(item) {
    if (!item) return;
    closeViewerModal();
    activeItem.value = item;
    editTitle.value = item.title || '';
    editCategoryId.value = Number(item.category_id || categories.value[0]?.id || 0);
    editExcerpt.value = item.excerpt || '';
    editBodyHtml.value = formatContentForEditor(item.content || '');
    coverPreview.value = item.image || '';
    coverFile.value = null;
    removeCover.value = false;
    isEditOpen.value = true;

    await nextTick();
    if (editBodyRef.value) {
        editBodyRef.value.innerHTML = editBodyHtml.value;
    }
    autoResizeEditField(editHeadlineRef.value, 46);
    autoResizeEditField(editExcerptRef.value, 54);

    if (!item.content && item.id) {
        try {
            const res = await getOfficerArticle(item.id);
            if (res?.article && isEditOpen.value && activeItem.value?.id === item.id) {
                item.content = res.article.content || '';
                editBodyHtml.value = formatContentForEditor(item.content);
                await nextTick();
                if (editBodyRef.value) {
                    editBodyRef.value.innerHTML = editBodyHtml.value;
                }
            }
        } catch (err) {
            console.error('Failed to hydrate submission body:', err);
        }
    }
}

function closeEditModal() {
    isEditOpen.value = false;
    coverFile.value = null;
}

function syncBody() {
    if (editBodyRef.value) {
        stripForeignStylesInEditor(editBodyRef.value);
        editBodyHtml.value = editBodyRef.value.innerHTML;
    }
}

async function onCoverChange(e) {
    const file = e.target?.files?.[0];
    if (!file) return;
    const result = await prepareImageForUpload(file);
    if (!result.ok || !result.file) {
        showToast(result.error || 'Invalid image file.', 'error');
        if (e.target) e.target.value = '';
        return;
    }
    const readyFile = result.file;
    coverFile.value = readyFile;
    removeCover.value = false;
    if (String(coverPreview.value || '').startsWith('blob:')) {
        URL.revokeObjectURL(coverPreview.value);
    }
    coverPreview.value = URL.createObjectURL(readyFile);
}

function clearCover() {
    coverFile.value = null;
    coverPreview.value = '';
    removeCover.value = true;
    if (coverInputRef.value) coverInputRef.value.value = '';
}

function buildFormData() {
    syncBody();
    const fd = new FormData();
    fd.append('title', editTitle.value.trim());
    fd.append('category_id', String(editCategoryId.value));
    fd.append('excerpt', editExcerpt.value.trim());
    fd.append('content', sanitizeRichArticleHtml(editBodyHtml.value));
    if (coverFile.value) {
        fd.append('cover_image', coverFile.value);
    } else if (removeCover.value) {
        fd.append('remove_cover', '1');
    }
    return fd;
}

async function handleSaveEdits() {
    if (!activeItem.value || isProcessing.value) return;
    isProcessing.value = true;
    try {
        const res = await updateOfficerStafferSubmission(activeItem.value.id, buildFormData());
        showToast(res?.message || 'Submission updated.', 'success');
        closeEditModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to save edits.', 'error');
    } finally {
        isProcessing.value = false;
    }
}

async function handlePublishSubmission(item = activeItem.value, withFormEdits = false) {
    if (!item || isProcessing.value || processingId.value) return;
    const confirmed = await confirmAction({
        title: 'Approve & Publish Submission',
        message: `Publish "${withFormEdits ? editTitle.value : item.title}" directly to the live site?`,
        confirmText: 'Approve & Publish',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    isProcessing.value = true;
    processingId.value = item.id;
    try {
        const payload = withFormEdits ? buildFormData() : {};
        const res = await publishOfficerStafferSubmission(item.id, payload);
        showToast(res?.message || 'Submission published successfully.', 'success');
        if (withFormEdits) closeEditModal();
        else closeViewerModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Publish failed.', 'error');
    } finally {
        isProcessing.value = false;
        processingId.value = null;
    }
}

function triggerRevisionShake() {
    revisionShake.value = false;
    nextTick(() => {
        revisionShake.value = true;
        setTimeout(() => {
            revisionShake.value = false;
        }, 420);
    });
}

function openRevisionModal(item) {
    if (!item) return;
    closeViewerModal();
    closeEditModal();
    revisionTarget.value = item;
    revisionRemarks.value = '';
    revisionError.value = '';
    revisionShake.value = false;
    isRevisionOpen.value = true;
    nextTick(() => {
        revisionInputRef.value?.focus();
    });
}

function closeRevisionModal() {
    isRevisionOpen.value = false;
    revisionTarget.value = null;
    revisionRemarks.value = '';
    revisionError.value = '';
    revisionShake.value = false;
}

async function confirmRevisionReturn() {
    if (!revisionTarget.value || isSubmittingRevision.value) return;
    const trimmedRemarks = revisionRemarks.value.trim();
    if (!trimmedRemarks) {
        revisionError.value = 'Please enter editorial remarks explaining what needs revision.';
        triggerRevisionShake();
        revisionInputRef.value?.focus();
        return;
    }
    revisionError.value = '';
    isSubmittingRevision.value = true;
    try {
        await returnOfficerSubmissionToDraft(revisionTarget.value.id, trimmedRemarks);
        showToast('Submission returned for revision.', 'success');
        closeRevisionModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to return submission.', 'error');
    } finally {
        isSubmittingRevision.value = false;
    }
}

onMounted(() => {
    loadSubmissions(true);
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
    <PortalLayout role="officer">
        <main class="content-container">
            <div class="manage-articles-container">
                <!-- Page Header -->
                <div class="page-title-section">
                    <div class="manage-header-row">
                        <h1 class="page-title">Staffer Submissions</h1>
                    </div>
                </div>

                <!-- Controls Bar (Aligned with Manage Articles) -->
                <div class="manage-controls-bar">
                    <div ref="mobileFilterShellRef" class="manage-search-box" :class="{ 'filter-open': isMobileFilterOpen }">
                        <i class="fa-solid fa-magnifying-glass search-icon-lead" aria-hidden="true"></i>
                        <input
                            v-model="searchQuery"
                            type="text"
                            placeholder="Search pending submissions by headline, author, or category..."
                            aria-label="Search pending submissions"
                        >

                        <!-- Mobile Sort & Filter Button (inside search bar, icon-only) -->
                        <button
                            type="button"
                            class="mobile-sort-filter-btn"
                            :class="{ 'has-active-filters': hasActiveMobileFilters }"
                            :aria-expanded="isMobileFilterOpen"
                            aria-controls="staffer-subs-mobile-filter-dropdown"
                            aria-label="Sort and filter submissions"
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
                            id="staffer-subs-mobile-filter-dropdown"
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
                                        v-model="categoryFilter"
                                        :options="mobileCategoryFilterOptions"
                                        placeholder="All Categories"
                                        :searchable="false"
                                        aria-label="Filter by category"
                                        @change="loadSubmissions(true)"
                                    />
                                </div>
                                <div class="mobile-filter-field">
                                    <label>Sort by</label>
                                    <LensDropdown
                                        v-model="sortBy"
                                        :options="mobileSortFilterOptions"
                                        placeholder="Newest"
                                        :searchable="false"
                                        aria-label="Sort submissions"
                                        @change="loadSubmissions(true)"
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
                            v-model="categoryFilter"
                            :options="mobileCategoryFilterOptions"
                            placeholder="All Categories"
                            :searchable="false"
                            aria-label="Filter by category"
                            @change="loadSubmissions(true)"
                        />
                    </div>
                    <div class="desktop-manage-select min-w-[140px]">
                        <LensDropdown
                            v-model="sortBy"
                            :options="mobileSortFilterOptions"
                            placeholder="Newest"
                            :searchable="false"
                            aria-label="Sort submissions"
                            @change="loadSubmissions(true)"
                        />
                    </div>
                </div>

                <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                    <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
                </div>

                <div v-else-if="filteredSubmissions.length === 0" class="manage-empty-box">
                    <i class="fa-regular fa-circle-check"></i>
                    <h3>All caught up</h3>
                    <p>{{ searchQuery ? 'No pending submissions match your search.' : 'There are no Staffer submissions awaiting review.' }}</p>
                </div>

                <!-- Card Queue (Matching ManageArticles Layout & Dashboard Shortcut Icons) -->
                <div v-else class="manage-articles-list">
                    <article
                        v-for="item in filteredSubmissions"
                        :key="item.id"
                        class="manage-article-card"
                        :class="{ 'no-cover': !item.image || brokenImages[item.id] }"
                    >
                        <div class="card-thumb" :class="{ 'is-blank': !item.image || brokenImages[item.id] }" @click="openViewerModal(item)">
                            <img
                                v-if="item.image && !brokenImages[item.id]"
                                :src="item.image"
                                :alt="item.title"
                                loading="lazy"
                                decoding="async"
                                @error="markImageBroken(item.id)"
                            >
                            <span class="status-pending-thumb-mobile">Pending Review</span>
                        </div>

                        <div class="card-info" @click="openViewerModal(item)">
                            <div class="card-top-badges">
                                <span class="cat-badge">{{ formatCategoryBadge(item.category) }}</span>
                                <span class="meta-sep card-status-desktop">&bull;</span>
                                <span class="status-pending-inline card-status-desktop">Pending Review</span>
                                <span class="meta-sep card-date-sep">&bull;</span>
                                <span class="card-date-inline">
                                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                    {{ item.date }}
                                </span>
                            </div>
                            <h3 class="card-headline">{{ item.title }}</h3>
                            <p v-if="item.excerpt" class="card-excerpt">{{ item.excerpt }}</p>
                            <div class="card-meta-line">
                                <span class="card-author-maroon">
                                    <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                    <span>By {{ item.author }}</span>
                                </span>
                            </div>
                        </div>

                        <!-- Action Shortcuts (Synced with Dashboard) -->
                        <div class="card-actions" @click.stop>
                            <button
                                type="button"
                                class="btn-act btn-icon-only"
                                title="Edit submission"
                                aria-label="Edit submission"
                                :disabled="processingId === item.id"
                                @click="openEditModal(item)"
                            >
                                <i class="fa-regular fa-pen-to-square"></i>
                            </button>
                            <button
                                type="button"
                                class="btn-act warn btn-icon-only"
                                title="Return for revision"
                                aria-label="Return for revision"
                                :disabled="processingId === item.id"
                                @click="openRevisionModal(item)"
                            >
                                <i class="fa-solid fa-rotate-left"></i>
                            </button>
                            <button
                                type="button"
                                class="btn-act primary btn-icon-only"
                                title="Approve & publish"
                                aria-label="Approve and publish submission"
                                :disabled="processingId === item.id"
                                @click="handlePublishSubmission(item, false)"
                            >
                                <i v-if="processingId === item.id" class="fa-solid fa-circle-notch fa-spin"></i>
                                <i v-else class="fa-solid fa-check"></i>
                            </button>
                        </div>
                    </article>
                </div>

                <!-- Standard Viewer Modal -->
                <div v-if="isViewerOpen && activeItem" class="modal-overlay viewer-modal-overlay active" @click.self="closeViewerModal">
                    <div class="modal-card-wide viewer-modal-card">
                        <div class="modal-head viewer-modal-head">
                            <div class="viewer-head-top">
                                <div class="card-top-badges viewer-top-badges">
                                    <span class="cat-badge">{{ formatCategoryBadge(activeItem.category) }}</span>
                                    <span class="meta-sep">&bull;</span>
                                    <span class="status-pending-inline">Pending Review</span>
                                    <span class="card-date-inline viewer-top-date-desktop">
                                        <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                        {{ activeItem.date }}
                                    </span>
                                </div>
                                <div class="viewer-head-actions">
                                    <span class="viewer-read-time-pill" title="Estimated reading time">
                                        <i class="fa-regular fa-clock" aria-hidden="true"></i>
                                        <span>{{ formatReadingTime(activeItem.content || activeItem.excerpt) }}</span>
                                    </span>
                                    <button type="button" class="logout-modal-close-btn viewer-close-inline" aria-label="Close reader" @click="closeViewerModal">
                                        <i class="fa-solid fa-xmark"></i>
                                    </button>
                                </div>
                            </div>
                            <h2 class="viewer-headline">{{ activeItem.title }}</h2>
                            <div class="card-meta-line viewer-byline-meta" style="margin-top: 12px;">
                                <span class="card-author-maroon">
                                    <i class="fa-solid fa-pen-nib"></i> By {{ activeItem.author }}
                                </span>
                                <span class="card-date-inline viewer-sub-date-mobile">
                                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                    {{ activeItem.date }}
                                </span>
                            </div>
                        </div>

                        <div class="modal-scroll-body">
                            <p v-if="activeItem.excerpt" class="viewer-excerpt">{{ activeItem.excerpt }}</p>
                            <img v-if="activeItem.image" :src="activeItem.image" :alt="activeItem.title" class="viewer-cover-img">
                            <div v-if="isViewerLoadingBody" class="viewer-loading-body">
                                <i class="fa-solid fa-circle-notch fa-spin"></i>
                                <span>Loading submission body...</span>
                            </div>
                            <div v-else class="viewer-html-body" v-html="formatCleanArticleContent(activeItem.content)"></div>
                        </div>

                        <div class="modal-foot viewer-modal-foot">
                            <button type="button" class="btn-act viewer-close-foot-btn" @click="closeViewerModal">Close</button>
                            <button type="button" class="btn-act" @click="openEditModal(activeItem)">
                                <i class="fa-regular fa-pen-to-square"></i> Edit
                            </button>
                            <button type="button" class="btn-act warn" @click="openRevisionModal(activeItem)">
                                <i class="fa-solid fa-rotate-left"></i> For Revision
                            </button>
                            <button type="button" class="btn-act primary" :disabled="isProcessing" @click="handlePublishSubmission(activeItem, false)">
                                <i class="fa-solid fa-check"></i> Publish
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Standard Edit Modal -->
                <div v-if="isEditOpen && activeItem" class="modal-overlay edit-modal-overlay active" @click.self="closeEditModal">
                    <div class="modal-card-wide edit-modal-card">
                        <div class="modal-head">
                            <h2 class="edit-modal-title">Edit Staffer Submission</h2>
                            <button type="button" class="logout-modal-close-btn" aria-label="Close editor" @click="closeEditModal">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div class="modal-scroll-body">
                            <div class="edit-composer-shell">
                                <div class="edit-field">
                                    <label for="sub-edit-headline">Headline <span class="text-rose-600" aria-hidden="true">*</span></label>
                                    <textarea
                                        id="sub-edit-headline"
                                        ref="editHeadlineRef"
                                        v-model="editTitle"
                                        rows="1"
                                        maxlength="255"
                                        class="edit-input edit-headline-input edit-autoresize"
                                        placeholder="Write headline..."
                                        @input="editTitle = editTitle.replace(/[\r\n]+/g, ' '); autoResizeEditField(editHeadlineRef, 46)"
                                        @paste="(e) => handlePlainTextFieldPaste(e, editTitle, (val) => { editTitle = val; }, { singleLine: true, maxLength: 255, afterUpdate: () => autoResizeEditField(editHeadlineRef, 46) })"
                                    ></textarea>
                                </div>

                                <div class="edit-field">
                                    <label>Section Category <span class="text-rose-600" aria-hidden="true">*</span></label>
                                    <div class="edit-category-dropdown-wrap">
                                        <LensDropdown
                                            v-model="editCategoryId"
                                            :options="categoryOptions"
                                            placeholder="Select category"
                                            :searchable="false"
                                            aria-label="Article section category"
                                        />
                                    </div>
                                </div>

                                <div class="edit-field">
                                    <label for="sub-edit-excerpt">Excerpt <span class="text-rose-600" aria-hidden="true">*</span></label>
                                    <textarea
                                        id="sub-edit-excerpt"
                                        ref="editExcerptRef"
                                        v-model="editExcerpt"
                                        rows="2"
                                        maxlength="255"
                                        class="edit-input edit-autoresize"
                                        placeholder="Brief summary..."
                                        @input="autoResizeEditField(editExcerptRef, 54)"
                                        @paste="(e) => handlePlainTextFieldPaste(e, editExcerpt, (val) => { editExcerpt = val; }, { singleLine: false, maxLength: 255, afterUpdate: () => autoResizeEditField(editExcerptRef, 54) })"
                                    ></textarea>
                                </div>

                                <div class="edit-field">
                                    <label>Cover Photo (Optional &bull; Max file size: {{ ARTICLE_COVER_MAX_MB }}MB)</label>
                                    <div class="edit-cover-box">
                                        <input ref="coverInputRef" type="file" accept="image/jpeg,image/png,image/webp" style="display: none;" @change="onCoverChange">
                                        <img v-if="coverPreview" :src="coverPreview" alt="Cover preview" class="edit-cover-thumb">
                                        <div class="edit-cover-actions">
                                            <button type="button" class="btn-act" @click="coverInputRef?.click()">
                                                <i class="fa-regular fa-image"></i>
                                                <template v-if="coverPreview">
                                                    <span class="hidden md:inline">Replace Photo</span>
                                                    <span class="md:hidden">Replace</span>
                                                </template>
                                                <span v-else>Upload Cover Photo</span>
                                            </button>
                                            <button v-if="coverPreview" type="button" class="btn-act danger" @click="clearCover">Remove Photo</button>
                                        </div>
                                    </div>
                                </div>

                                <div class="edit-field">
                                    <label>Manuscript Body <span class="text-rose-600" aria-hidden="true">*</span></label>
                                    <div class="edit-editor-box">
                                        <ArticleRichToolbar :target="editBodyRef" sticky-top="0px" @change="syncBody" />
                                        <div
                                            ref="editBodyRef"
                                            class="edit-rich-body"
                                            contenteditable="true"
                                            @input="syncBody"
                                            @keyup="syncBody"
                                            @cut="syncBody"
                                            @blur="syncBody"
                                            @keydown="(e) => handleRichEditorKeydown(e, editBodyRef, syncBody)"
                                            @paste="(e) => handleRichEditorPaste(e, syncBody, editBodyRef)"
                                        ></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="modal-foot edit-modal-foot">
                            <button type="button" class="btn-act warn" @click="openRevisionModal(activeItem)">
                                <i class="fa-solid fa-rotate-left"></i> For Revision
                            </button>
                            <button type="button" class="btn-act" :disabled="isProcessing" @click="handleSaveEdits">Save Edits</button>
                            <button type="button" class="btn-act primary" :disabled="isProcessing" @click="handlePublishSubmission(activeItem, true)">
                                <i class="fa-solid fa-check"></i> Approve &amp; Publish
                            </button>
                        </div>
                    </div>
                </div>

                <!-- For Revision Remarks Modal -->
                <div v-if="isRevisionOpen && revisionTarget" class="modal-overlay active" @click.self="closeRevisionModal">
                    <div class="modal-card-wide revision-modal-card">
                        <div class="modal-head">
                            <div>
                                <h2 class="edit-modal-title">Return for Revision</h2>
                                <span class="panel-sub">{{ revisionTarget.title }}</span>
                            </div>
                            <button type="button" class="logout-modal-close-btn" aria-label="Close modal" @click="closeRevisionModal">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <form class="revision-modal-form" @submit.prevent="confirmRevisionReturn" novalidate>
                            <div class="modal-scroll-body">
                                <div class="edit-field">
                                    <label for="sub-revision-remarks">Editorial Remarks <span class="req-star">*</span></label>
                                    <textarea
                                        id="sub-revision-remarks"
                                        ref="revisionInputRef"
                                        v-model="revisionRemarks"
                                        rows="4"
                                        maxlength="2000"
                                        required
                                        aria-required="true"
                                        :aria-invalid="Boolean(revisionError)"
                                        class="edit-input"
                                        :class="{ 'field-invalid': revisionError, 'field-shake': revisionShake }"
                                        placeholder="Write notes or revision instructions for the staffer (required)..."
                                        @input="revisionRemarks.trim() && (revisionError = '')"
                                    ></textarea>
                                    <p v-if="revisionError" class="field-error-msg">{{ revisionError }}</p>
                                </div>
                            </div>

                            <div class="modal-foot">
                                <button type="button" class="btn-act" @click="closeRevisionModal">Cancel</button>
                                <button
                                    type="submit"
                                    class="btn-act primary"
                                    :disabled="isSubmittingRevision"
                                >
                                    {{ isSubmittingRevision ? 'Returning...' : 'Return for Revision' }}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        </main>
    </PortalLayout>
</template>

<style scoped>
.manage-articles-container { max-width: 1140px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; }
.page-title-section { margin: 0 0 18px 0; }
.manage-header-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.page-title { font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.75rem; font-weight: 700; color: #101828; line-height: 1.2; letter-spacing: -0.01em; margin: 0; padding: 0; }
.queue-count-pill { font-size: 0.78rem; font-weight: 700; color: #b06000; background: #fffaeb; border: 1px solid #fedf89; border-radius: 9999px; padding: 5px 12px; }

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

.manage-empty-box { min-height: 440px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #fff; border: 1px solid #eaecf0; border-radius: 14px; padding: 64px 24px; text-align: center; color: #667085; box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04); box-sizing: border-box; }
.manage-empty-box i { font-size: 2.2rem; color: #059669; margin-bottom: 10px; display: block; }
.manage-empty-box h3 { font-size: 1.05rem; font-weight: 700; color: #101828; margin: 0 0 4px; }
.manage-empty-box p { font-size: 0.86rem; margin: 0; }

.manage-articles-list { display: flex; flex-direction: column; gap: 16px; }
.manage-article-card { position: relative; background: #fff; border: 1.5px solid #eaecf0; border-radius: 12px; padding: 22px 26px; display: flex; align-items: center; justify-content: space-between; gap: 22px; flex-wrap: wrap; box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04); transition: border-color 0.16s ease, box-shadow 0.16s ease; }
.manage-article-card:hover { border-color: #5c0a18; box-shadow: 0 6px 18px rgba(92, 10, 24, 0.09); }

.card-thumb { position: relative; width: 112px; height: 112px; border-radius: 8px; overflow: hidden; flex-shrink: 0; cursor: pointer; border: 1px solid #eaecf0; background: #f2f4f7; }
.status-pending-thumb-mobile { display: none; }
.card-thumb.is-blank { background: transparent; border-color: transparent; }
.card-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.card-info { flex: 1; min-width: 240px; cursor: pointer; }
.card-top-badges { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.cat-badge { font-size: 0.70rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #5c0a18; background: #fdf2f2; border: 1px solid #fde8e8; padding: 2px 7px; border-radius: 4px; line-height: 1.2; }
.status-pending-inline { font-size: 0.72rem; font-weight: 700; color: #b06000; background: transparent; padding: 0; line-height: 1.2; }
.card-date-inline { font-size: 0.76rem; color: #667085; font-weight: 500; display: inline-flex; align-items: center; gap: 5px; }
.card-headline { font-family: var(--font-heading, 'Merriweather', Georgia, serif) !important; font-size: 1.05rem !important; font-weight: 700 !important; color: #101828; line-height: 1.38 !important; margin: 0 0 8px; word-break: break-word; }
.manage-article-card:hover .card-headline { color: #5c0a18; }
.card-excerpt { font-size: 0.86rem; color: #475467; line-height: 1.58; margin: 0 0 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.card-meta-line { font-size: 0.78rem; color: #667085; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.card-author-maroon { display: inline-flex; align-items: center; gap: 6px; color: #5c0a18; font-weight: 700; }
.meta-sep { color: #98a2b3; }
.card-stat-pill { display: inline-flex; align-items: center; gap: 5px; color: #475467; font-weight: 600; font-size: 0.78rem; }
.card-stat-pill i { color: #667085; font-size: 0.78rem; }

.card-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.btn-act { padding: 8px 14px; border-radius: 7px; border: 1px solid #d0d5dd; background: #fff; font-weight: 600; font-size: 0.82rem; color: #344054; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s ease; }
.btn-act:hover:not(:disabled) { background: #fdf2f4; border-color: #5c0a18; color: #5c0a18; }
.btn-act.warn { color: #b54708; border-color: #fedf89; background: #fffaeb; }
.btn-act.warn:hover:not(:disabled) { background: #fef0c7; border-color: #b54708; }
.btn-act.primary { background: #5c0a18; color: #fff; border-color: #5c0a18; box-shadow: 0 2px 6px rgba(92, 10, 24, 0.22); }
.btn-act.primary:hover:not(:disabled) { background: #480712; border-color: #480712; color: #fff; }
.btn-act.danger { color: #b42318; border-color: #fecaca; background: #fef2f2; }
.btn-act.danger:hover:not(:disabled) { background: #fee2e2; border-color: #d92d20; color: #991b1b; }
.btn-act:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-icon-only { width: 34px; height: 34px; padding: 0; justify-content: center; }

/* Standard Modals (Synced with ManageArticles & Dashboard) */
.modal-overlay { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 14px; }
.modal-card-wide { position: relative; background: #fff; border: 1px solid #5c0a18; border-radius: 14px; width: 96%; max-width: 1040px; max-height: 92vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 44px rgba(15, 23, 42, 0.22); }
.edit-modal-card { width: 96vw !important; max-width: 1400px !important; min-height: 82vh; max-height: 94vh; }
.revision-modal-card { max-width: 540px; }
.revision-modal-form { display: flex; flex-direction: column; min-height: 0; }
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
.panel-sub { font-size: 0.78rem; color: #667085; display: block; margin-top: 4px; }
.viewer-headline { margin: 0; font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.55rem; font-weight: 800; line-height: 1.38; color: #101828; }
.modal-scroll-body { padding: 26px 32px; overflow-y: auto; display: flex; flex-direction: column; gap: 20px; }
.modal-foot { padding: 16px 32px; border-top: 1px solid #eaecf0; display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; background: #fafbfc; }
.modal-foot.space-between { justify-content: space-between; }
.viewer-cover-img { width: auto; max-width: 100%; max-height: 460px; height: auto; object-fit: contain; display: block; margin: 0 auto; border-radius: 10px; }
.viewer-excerpt { font-style: italic; color: #475467; margin: 0; padding: 14px 18px; border-left: 3px solid #5c0a18; background: #fdfafb; border-radius: 0 8px 8px 0; font-size: 0.96rem; line-height: 1.65; }
.viewer-loading-body { display: flex; align-items: center; gap: 10px; color: #667085; padding: 24px 0; font-size: 0.9rem; }
.viewer-loading-body i { color: #5c0a18; }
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

.req-star { color: #dc2626; }
.edit-input.field-invalid { border-color: #dc2626 !important; box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.12) !important; }
.field-error-msg { margin: 4px 0 0; font-size: 0.78rem; font-weight: 600; color: #dc2626; }
@keyframes shakeField {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(-6px); }
    40% { transform: translateX(6px); }
    60% { transform: translateX(-4px); }
    80% { transform: translateX(4px); }
}
.field-shake { animation: shakeField 0.36s ease both; }

.viewer-sub-date-mobile { display: none; }

@media (max-width: 768px) {
    .manage-article-card {
        padding: 14px;
        gap: 12px;
        align-items: flex-start;
    }

    .manage-article-card .card-thumb {
        width: 108px;
        height: 108px;
    }

    .manage-article-card .card-thumb.is-blank,
    .manage-article-card.no-cover .card-thumb {
        display: none !important;
    }

    .manage-article-card .status-pending-thumb-mobile {
        display: inline-flex;
        align-items: center;
        position: absolute;
        top: 6px;
        left: 6px;
        z-index: 2;
        font-size: 0.58rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        line-height: 1.2;
        color: #b54708;
        background: #fffaeb;
        border: 1px solid #fedf89;
        padding: 2px 6px;
        border-radius: 5px;
        box-shadow: 0 2px 6px rgba(16, 24, 40, 0.18);
        max-width: calc(100% - 12px);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .manage-article-card .card-status-desktop,
    .manage-article-card .card-date-sep {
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
        min-height: 108px;
    }

    .manage-article-card.no-cover .card-info {
        min-height: 0;
    }

    .manage-article-card .card-top-badges {
        gap: 4px 7px;
        margin-bottom: 5px;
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
        margin: 0 0 4px;
    }

    .manage-article-card .card-excerpt {
        display: none;
    }

    .manage-article-card .card-meta-line {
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

    .viewer-modal-card .viewer-top-date-desktop {
        display: none !important;
    }

    .viewer-modal-card .viewer-byline-meta {
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
        width: 100%;
    }

    .viewer-modal-card .viewer-sub-date-mobile {
        display: inline-flex !important;
        font-size: 0.75rem;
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
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        padding: 12px 16px;
        flex-shrink: 0;
    }

    .viewer-modal-foot .viewer-close-foot-btn {
        display: none !important;
    }

    .viewer-modal-foot .btn-act,
    .edit-modal-foot .btn-act {
        width: 100%;
        min-height: 42px;
        justify-content: center;
        padding: 10px 6px;
        font-size: 0.75rem;
        white-space: nowrap;
    }
}
</style>
