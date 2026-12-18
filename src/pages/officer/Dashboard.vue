<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import ArticleRichToolbar from '../../components/ArticleRichToolbar.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import {
    getOfficerDashboard,
    getOfficerArticle,
    sendOfficerPerformanceDigest,
    updateOfficerStafferSubmission,
    publishOfficerStafferSubmission,
    returnOfficerSubmissionToDraft,
    updateOfficerArticle,
} from '../../services/api.js';
import { setOfficerPendingSubmissionsCount } from '../../composables/useSidebarPendingCounts.js';
import { formatActivityStatement, formatPhilippineDateTime } from '../../utils/activityGrammar.js';
import { formatCleanArticleContent, formatContentForEditor, sanitizeRichArticleHtml, formatReadingTime } from '../../utils/articleContent.js';
import { handleRichEditorKeydown, handleRichEditorPaste, stripForeignStylesInEditor, handlePlainTextFieldPaste } from '../../utils/richEditor.js';
import { resolveUserAvatar } from '../../utils/image.js';
import { confirmAction, showToast } from '../../utils/modal.js';
import { prepareImageForUpload } from '../../utils/imageCompressor.js';
import { getRolePermissions } from '../../utils/permissions.js';
import { currentUser, useAuthStore } from '../../stores/auth.js';

const router = useRouter();
const authStore = useAuthStore();

const isLoading = ref(true);
const loadError = ref('');
const isReportMenuOpen = ref(false);
const reportMenuRef = ref(null);
const isSendingDigest = ref(false);
const hoveredCategory = ref(null);
const dashboardUser = ref(null);
const processingPendingId = ref(null);

const reportOptions = [
    { period: 'weekly', label: 'Weekly Digest', detail: 'Last 7 days summary' },
    { period: 'monthly', label: 'Monthly Report', detail: 'Last 30 days summary' },
    { period: 'yearly', label: 'Yearly Summary', detail: 'Last 365 days summary' },
];

const overview = ref({
    published: 0,
    pending_submissions: 0,
    drafts: 0,
    unpublished: 0,
    archived: 0,
    published_this_month: 0,
    transparency_docs: 0,
    active_members: 0,
});

const engagement = ref({
    views: 0,
    likes: 0,
    shares: 0,
    favorites: 0,
    current_month_views: 0,
});

const categoryBreakdown = ref([]);
const pendingSubmissions = ref([]);
const topArticles = ref([]);
const recentActivities = ref([]);

// Standard Viewer Modal
const isViewerOpen = ref(false);
const isViewerLoadingBody = ref(false);
const activeArticle = ref(null);
const activeContext = ref('published'); // 'pending' | 'published'

// Standard Edit Modal
const isEditOpen = ref(false);
const isSavingEdit = ref(false);
const editHeadlineRef = ref(null);
const editExcerptRef = ref(null);
const editBodyRef = ref(null);
const editCoverInputRef = ref(null);
const editContext = ref('pending');
const editForm = ref({
    id: null,
    title: '',
    category_id: '',
    category: 'News',
    excerpt: '',
    content: '',
    coverPreview: '',
    coverFile: null,
    removeCover: false,
});

// Revision Remarks Modal
const isRevisionOpen = ref(false);
const revisionTarget = ref(null);
const revisionRemarks = ref('');
const revisionError = ref('');
const revisionShake = ref(false);
const isSubmittingRevision = ref(false);
const revisionInputRef = ref(null);

const categoryOptions = computed(() => {
    if (categoryBreakdown.value.length > 0) {
        return categoryBreakdown.value
            .filter((c) => c.id || c.name)
            .map((c) => ({
                value: c.id ? Number(c.id) : c.name,
                label: c.name,
            }));
    }
    return [
        { value: 'News', label: 'News' },
        { value: 'Feature', label: 'Feature' },
        { value: 'Opinion', label: 'Opinion' },
        { value: 'Science & Technology', label: 'Science & Technology' },
        { value: 'Literature', label: 'Literature' },
    ];
});

const welcomeFirstName = computed(() => {
    const raw = dashboardUser.value?.full_name
        || dashboardUser.value?.name
        || authStore.user?.full_name
        || authStore.user?.name
        || currentUser.full_name
        || 'Officer';
    const first = String(raw).trim().split(/\s+/)[0];
    return first || 'Officer';
});

const canManageAccounts = computed(() => Boolean(authStore.permissions?.canManageAccounts || currentUser.permissions?.canManageAccounts));
const canSendReports = computed(() => {
    const rawRole = dashboardUser.value?.role || authStore.currentRole || currentUser.role || '';
    const serverPerms = dashboardUser.value?.permissions || authStore.user?.permissions || currentUser.permissions || null;
    return Boolean(getRolePermissions(rawRole, serverPerms).canSendReports);
});

const compactPending = computed(() => pendingSubmissions.value.slice(0, 3));
const compactActivities = computed(() => recentActivities.value.slice(0, 5));

async function loadDashboard(forceFresh = false) {
    isLoading.value = true;
    loadError.value = '';
    try {
        const data = await getOfficerDashboard(forceFresh);
        if (data?.user) {
            dashboardUser.value = data.user;
        }
        if (data?.overview) {
            overview.value = { ...overview.value, ...data.overview };
        }
        if (data?.engagement) {
            engagement.value = { ...engagement.value, ...data.engagement };
        }
        if (typeof overview.value.pending_submissions === 'number') {
            setOfficerPendingSubmissionsCount(overview.value.pending_submissions);
        } else if (typeof data?.metrics?.pendingStafferReviews === 'number') {
            setOfficerPendingSubmissionsCount(data.metrics.pendingStafferReviews);
        }

        categoryBreakdown.value = Array.isArray(data?.category_breakdown) ? data.category_breakdown : [];
        pendingSubmissions.value = Array.isArray(data?.pendingSubmissions)
            ? data.pendingSubmissions
            : (Array.isArray(data?.pending_submissions) ? data.pending_submissions : []);
        topArticles.value = Array.isArray(data?.top_articles)
            ? data.top_articles.slice(0, 5)
            : (Array.isArray(data?.recentPublished) ? data.recentPublished.slice(0, 5) : []);
        recentActivities.value = Array.isArray(data?.recentActivities) ? data.recentActivities : [];
    } catch (err) {
        console.error('Failed to load officer dashboard:', err);
        loadError.value = err?.response?.data?.message || 'Unable to load dashboard analytics right now.';
    } finally {
        isLoading.value = false;
    }
}

const maxCategoryViews = computed(() => {
    const maxVal = Math.max(...categoryBreakdown.value.map((c) => Number(c.views || 0)), 0);
    return maxVal > 0 ? maxVal : 1;
});

const totalCategoryViews = computed(() => {
    return categoryBreakdown.value.reduce((acc, c) => acc + Number(c.views || 0), 0);
});

function barHeightPct(value, max) {
    if (!value || value <= 0) return 4;
    return Math.max(10, Math.round((Number(value) / max) * 100));
}

function shortCategoryLabel(name) {
    const clean = String(name || '');
    if (clean.toLowerCase().includes('science')) return 'Sci-Tech';
    return clean;
}

function formatCategoryBadge(name) {
    const clean = String(name || '');
    if (clean.toLowerCase().includes('science')) return 'SCI-TECH';
    return clean;
}

function formatCount(n) {
    return Number(n || 0).toLocaleString('en-US');
}

function resolveAvatar(url) {
    return resolveUserAvatar(url) || '/images/member-placeholder.svg';
}

function getCauserRole(item) {
    if (!item) return 'Officer';
    return item.user?.role?.role_name || item.causerRole || 'Officer';
}

function getFormattedLogDate(item) {
    if (!item) return '';
    if (item.formattedDate) return item.formattedDate;
    return formatPhilippineDateTime(item.isoDate || item.created_at || item.rawDate);
}

// ── Viewer Modal ────────────────────────────────────────────────────────────
async function openViewerModal(item, context = 'published') {
    if (!item) return;
    activeContext.value = context;
    activeArticle.value = { ...item };
    isViewerOpen.value = true;

    if (!item.content && item.id) {
        isViewerLoadingBody.value = true;
        try {
            const res = await getOfficerArticle(item.id);
            if (res?.article) {
                item.content = res.article.content || '';
                if (activeArticle.value?.id === item.id) {
                    activeArticle.value = { ...item, ...res.article };
                }
            }
        } catch (err) {
            console.error('Failed to load article body:', err);
            showToast('Could not load article content.', 'error');
        } finally {
            isViewerLoadingBody.value = false;
        }
    }
}

function closeViewerModal() {
    isViewerOpen.value = false;
    activeArticle.value = null;
}

// ── Edit Modal ──────────────────────────────────────────────────────────────
function autoResizeEditField(el, minHeight = 44) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
}

function syncEditBody() {
    if (editBodyRef.value) {
        stripForeignStylesInEditor(editBodyRef.value);
        editForm.value.content = editBodyRef.value.innerHTML;
    }
}

async function openEditModal(item, context = 'pending') {
    if (!item) return;
    closeViewerModal();
    editContext.value = context;

    const matchedCat = categoryBreakdown.value.find(
        (c) => Number(c.id) === Number(item.category_id) || c.name?.toLowerCase() === item.category?.toLowerCase()
    );

    editForm.value = {
        id: item.id,
        title: item.title || '',
        category_id: matchedCat?.id ? Number(matchedCat.id) : (item.category_id || item.category || 'News'),
        category: item.category || 'News',
        excerpt: item.excerpt || '',
        content: formatContentForEditor(item.content || ''),
        coverPreview: item.image || '',
        coverFile: null,
        removeCover: false,
    };
    isEditOpen.value = true;

    await nextTick();
    if (editBodyRef.value) {
        editBodyRef.value.innerHTML = editForm.value.content;
    }
    autoResizeEditField(editHeadlineRef.value, 46);
    autoResizeEditField(editExcerptRef.value, 54);

    if (!item.content && item.id) {
        try {
            const res = await getOfficerArticle(item.id);
            if (res?.article && isEditOpen.value && editForm.value.id === item.id) {
                item.content = res.article.content || '';
                const hydrated = formatContentForEditor(item.content);
                editForm.value.content = hydrated;
                await nextTick();
                if (editBodyRef.value) {
                    editBodyRef.value.innerHTML = hydrated;
                }
            }
        } catch (err) {
            console.error('Failed to hydrate article content:', err);
        }
    }
}

function closeEditModal() {
    isEditOpen.value = false;
    editForm.value.coverFile = null;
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

function buildEditFormData() {
    syncEditBody();
    const fd = new FormData();
    fd.append('title', editForm.value.title.trim());

    const catVal = editForm.value.category_id;
    if (typeof catVal === 'number' && catVal > 0) {
        fd.append('category_id', String(catVal));
        const catObj = categoryBreakdown.value.find((c) => Number(c.id) === catVal);
        if (catObj?.name) fd.append('category', catObj.name);
    } else {
        fd.append('category', String(catVal || editForm.value.category || 'News'));
    }

    fd.append('excerpt', editForm.value.excerpt.trim());
    fd.append('content', sanitizeRichArticleHtml(editForm.value.content));
    if (editForm.value.coverFile) {
        fd.append('cover_image', editForm.value.coverFile);
    } else if (editForm.value.removeCover) {
        fd.append('remove_cover', '1');
    }
    return fd;
}

async function saveEditModal({ publishAfterSave = false } = {}) {
    if (!editForm.value.id || isSavingEdit.value) return;
    if (!editForm.value.title.trim()) {
        showToast('Headline is required.', 'error');
        return;
    }

    isSavingEdit.value = true;
    try {
        const fd = buildEditFormData();
        if (editContext.value === 'pending' && publishAfterSave) {
            await publishOfficerStafferSubmission(editForm.value.id, fd);
            showToast('Submission approved and published.', 'success');
        } else if (editContext.value === 'pending') {
            await updateOfficerStafferSubmission(editForm.value.id, fd);
            showToast('Submission edits saved.', 'success');
        } else {
            await updateOfficerArticle(editForm.value.id, fd);
            showToast('Article updated successfully.', 'success');
        }
        closeEditModal();
        await loadDashboard(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to save changes.', 'error');
    } finally {
        isSavingEdit.value = false;
    }
}

// ── Pending Queue Shortcuts ──────────────────────────────────────────────────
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
        showToast('Returned to staffer for revision.', 'success');
        closeRevisionModal();
        await loadDashboard(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to return submission for revision.', 'error');
    } finally {
        isSubmittingRevision.value = false;
    }
}

async function handlePublishPending(item) {
    if (!item || processingPendingId.value) return;
    const confirmed = await confirmAction({
        title: 'Approve & Publish Submission',
        message: `Publish "${item.title}" directly to the live site?`,
        confirmText: 'Approve & Publish',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    processingPendingId.value = item.id;
    try {
        await publishOfficerStafferSubmission(item.id, {});
        showToast('Submission approved and published.', 'success');
        closeViewerModal();
        await loadDashboard(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Publish failed.', 'error');
    } finally {
        processingPendingId.value = null;
    }
}

// ── Report Dropdown ──────────────────────────────────────────────────────────
function toggleReportMenu() {
    if (isSendingDigest.value || isLoading.value) return;
    isReportMenuOpen.value = !isReportMenuOpen.value;
}

function closeReportMenu() {
    isReportMenuOpen.value = false;
}

function onDocumentClick(event) {
    if (!isReportMenuOpen.value) return;
    if (reportMenuRef.value && !reportMenuRef.value.contains(event.target)) {
        closeReportMenu();
    }
}

function onDocumentKeydown(event) {
    if (event.key === 'Escape') {
        if (isReportMenuOpen.value) closeReportMenu();
        if (isRevisionOpen.value) closeRevisionModal();
        else if (isViewerOpen.value) closeViewerModal();
    }
}

async function handleSelectReport(option) {
    closeReportMenu();
    if (isSendingDigest.value) return;

    const confirmed = await confirmAction({
        title: `Send ${option.label}?`,
        message: `Dispatch the ${option.label.toLowerCase()} via Brevo to all active executive and communications officers.`,
        confirmText: `Send ${option.label}`,
        cancelText: 'Cancel',
        type: 'maroon',
    });

    if (!confirmed) return;

    isSendingDigest.value = true;
    try {
        const res = await sendOfficerPerformanceDigest(option.period);
        showToast(res?.message || `${option.label} sent via Brevo.`, 'success');
        await loadDashboard(true);
    } catch (err) {
        const msg = err?.response?.data?.message || 'Failed to send performance digest email.';
        showToast(msg, 'error');
    } finally {
        isSendingDigest.value = false;
    }
}

onMounted(() => {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeydown);
    loadDashboard();
});

onUnmounted(() => {
    document.removeEventListener('click', onDocumentClick);
    document.removeEventListener('keydown', onDocumentKeydown);
});
</script>

<template>
    <PortalLayout role="officer">
        <main class="content-container officer-dash-page">
            <!-- Header Bar -->
            <header class="dash-header">
                <h1 class="page-title">
                    Welcome back, <span class="welcome-name-maroon">{{ welcomeFirstName }}</span>!
                </h1>

                <div v-if="canSendReports" ref="reportMenuRef" class="report-dropdown">
                    <button
                        type="button"
                        class="btn-dash-primary"
                        aria-haspopup="menu"
                        :aria-expanded="isReportMenuOpen"
                        :disabled="isSendingDigest || isLoading"
                        @click="toggleReportMenu"
                    >
                        <i v-if="isSendingDigest" class="fa-solid fa-circle-notch fa-spin"></i>
                        <i v-else class="fa-regular fa-paper-plane"></i>
                        <span>{{ isSendingDigest ? 'Sending...' : 'Send Report' }}</span>
                        <i class="fa-solid fa-chevron-down chevron-icon" :class="{ open: isReportMenuOpen }"></i>
                    </button>

                    <div v-if="isReportMenuOpen" class="report-menu" role="menu">
                        <button
                            v-for="opt in reportOptions"
                            :key="opt.period"
                            type="button"
                            class="report-menu-item"
                            role="menuitem"
                            @click="handleSelectReport(opt)"
                        >
                            <span class="report-menu-label">{{ opt.label }}</span>
                            <span class="report-menu-detail">{{ opt.detail }}</span>
                        </button>
                    </div>
                </div>
            </header>

            <!-- Error Banner -->
            <div v-if="loadError" class="dash-error-banner" role="alert">
                <div>
                    <strong>Failed to load analytics.</strong>
                    <span> {{ loadError }}</span>
                </div>
                <button type="button" class="btn-retry" @click="loadDashboard(true)">Retry</button>
            </div>

            <!-- Loading Skeleton -->
            <div v-if="isLoading" class="metrics-grid-4" aria-busy="true">
                <div v-for="n in 4" :key="n" class="skeleton-card"></div>
            </div>

            <template v-else>
                <!-- 4 Uniform Summary KPI Cards -->
                <section class="metrics-grid-4" aria-label="Dashboard summary">
                    <button
                        type="button"
                        class="metric-card interactive"
                        @click="router.push('/officer/manage-articles?tab=published')"
                    >
                        <div class="metric-header">
                            <span class="metric-label">Published Articles</span>
                            <span class="metric-icon-box"><i class="fa-regular fa-newspaper"></i></span>
                        </div>
                        <div class="metric-value tabular">{{ formatCount(overview.published_this_month) }}</div>
                        <div class="metric-subtitle">Published this month</div>
                    </button>

                    <button
                        type="button"
                        class="metric-card interactive"
                        @click="router.push('/officer/staffer-submissions')"
                    >
                        <div class="metric-header">
                            <span class="metric-label">Pending Review</span>
                            <span class="metric-icon-box"><i class="fa-regular fa-hourglass-half"></i></span>
                        </div>
                        <div class="metric-value tabular">{{ formatCount(overview.pending_submissions) }}</div>
                        <div class="metric-subtitle">Awaiting editorial review</div>
                    </button>

                    <div class="metric-card">
                        <div class="metric-header">
                            <span class="metric-label">Total Views</span>
                            <span class="metric-icon-box"><i class="fa-regular fa-eye"></i></span>
                        </div>
                        <div class="metric-value tabular">{{ formatCount(engagement.current_month_views) }}</div>
                        <div class="metric-subtitle">Reader views this month</div>
                    </div>

                    <button
                        v-if="canManageAccounts"
                        type="button"
                        class="metric-card interactive"
                        @click="router.push('/officer/manage-accounts')"
                    >
                        <div class="metric-header">
                            <span class="metric-label">Active Members</span>
                            <span class="metric-icon-box"><i class="fa-solid fa-users"></i></span>
                        </div>
                        <div class="metric-value tabular">{{ formatCount(overview.active_members) }}</div>
                        <div class="metric-subtitle">Active editorial roster</div>
                    </button>

                    <div v-else class="metric-card">
                        <div class="metric-header">
                            <span class="metric-label">Active Members</span>
                            <span class="metric-icon-box"><i class="fa-solid fa-users"></i></span>
                        </div>
                        <div class="metric-value tabular">{{ formatCount(overview.active_members) }}</div>
                        <div class="metric-subtitle">Active editorial roster</div>
                    </div>
                </section>

                <!-- Row 2: Category Breakdown Bar Graph (Left) + Pending Staffer Approvals (Right) -->
                <div class="middle-grid">
                    <!-- Category Breakdown Vertical Bar Graph (Last 6 Months) -->
                    <section class="card-panel" aria-labelledby="section-category-breakdown">
                        <div class="panel-header">
                            <div class="panel-heading-stack">
                                <h2 id="section-category-breakdown" class="panel-title">Category Breakdown</h2>
                                <span class="panel-sub">Last 6 months</span>
                            </div>
                            <span class="panel-count-badge tabular">{{ formatCount(totalCategoryViews) }} views</span>
                        </div>

                        <div v-if="categoryBreakdown.length === 0" class="dash-empty">
                            <i class="fa-regular fa-chart-bar"></i>
                            <p>No category activity in the last 6 months.</p>
                        </div>

                        <div v-else class="cat-bar-chart">
                            <div
                                class="cat-bars-grid"
                                :style="{ gridTemplateColumns: `repeat(${categoryBreakdown.length}, minmax(0, 1fr))` }"
                                role="list"
                            >
                                <div
                                    v-for="cat in categoryBreakdown"
                                    :key="cat.name"
                                    class="cat-bar-col"
                                    role="listitem"
                                    tabindex="0"
                                    @mouseenter="hoveredCategory = cat.name"
                                    @mouseleave="hoveredCategory = null"
                                    @focus="hoveredCategory = cat.name"
                                    @blur="hoveredCategory = null"
                                >
                                    <div v-if="hoveredCategory === cat.name" class="cat-tooltip tabular">
                                        <strong>{{ cat.name }}</strong>
                                        <span>{{ formatCount(cat.views) }} views &middot; {{ formatCount(cat.articles) }} {{ cat.articles === 1 ? 'article' : 'articles' }}</span>
                                    </div>

                                    <div class="cat-bar-stage">
                                        <div
                                            class="cat-bar-pillar"
                                            :style="{ height: barHeightPct(cat.views, maxCategoryViews) + '%' }"
                                            :aria-label="`${cat.name}: ${formatCount(cat.views)} views`"
                                        >
                                            <span class="cat-bar-top-val tabular">{{ formatCount(cat.views) }}</span>
                                        </div>
                                    </div>

                                    <div class="cat-bar-label-group">
                                        <span class="cat-bar-name" :title="cat.name">{{ shortCategoryLabel(cat.name) }}</span>
                                        <span class="cat-bar-stories tabular">{{ formatCount(cat.articles) }} {{ cat.articles === 1 ? 'article' : 'articles' }}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- Pending Staffer Approvals (Top 3 Latest + Edit / For Revision / Publish + Standard Viewer Modal) -->
                    <section class="card-panel" aria-labelledby="section-pending-staffers">
                        <div class="panel-header">
                            <div class="panel-heading-stack">
                                <h2 id="section-pending-staffers" class="panel-title">Pending Staffer Approvals</h2>
                                <span class="panel-sub">Top 3 latest submissions</span>
                            </div>
                            <router-link to="/officer/staffer-submissions" class="panel-action-link">
                                <span>View all</span>
                                <i class="fa-solid fa-arrow-right"></i>
                            </router-link>
                        </div>

                        <div v-if="compactPending.length === 0" class="dash-empty">
                            <i class="fa-regular fa-circle-check"></i>
                            <p>All staffer submissions have been reviewed.</p>
                        </div>

                        <ul v-else class="pending-list">
                            <li
                                v-for="sub in compactPending"
                                :key="sub.id"
                                class="pending-item"
                                tabindex="0"
                                @click="openViewerModal(sub, 'pending')"
                                @keydown.enter="openViewerModal(sub, 'pending')"
                            >
                                <img
                                    :src="resolveAvatar(sub.authorAvatar)"
                                    :alt="sub.author || 'Staffer'"
                                    class="pending-avatar"
                                    @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                                >
                                <div class="pending-body">
                                    <div class="pending-cat-row">
                                        <span class="pending-cat">{{ formatCategoryBadge(sub.category) }}</span>
                                        <span class="meta-sep">&bull;</span>
                                        <span class="status-pill-pending">Pending</span>
                                        <span class="pending-date-mobile">
                                            <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                            {{ sub.date }}
                                        </span>
                                    </div>
                                    <strong class="pending-title" :title="sub.title">{{ sub.title }}</strong>
                                    <span class="pending-meta">
                                        <span>{{ sub.author }}</span>
                                        <span class="pending-meta-date-desktop"> &bull; {{ sub.date }}</span>
                                    </span>
                                </div>

                                <div class="pending-shortcuts" @click.stop>
                                    <button
                                        type="button"
                                        class="btn-shortcut"
                                        title="Edit submission"
                                        aria-label="Edit submission"
                                        :disabled="processingPendingId === sub.id"
                                        @click="openEditModal(sub, 'pending')"
                                    >
                                        <i class="fa-regular fa-pen-to-square"></i>
                                    </button>
                                    <button
                                        type="button"
                                        class="btn-shortcut warn"
                                        title="Return for revision"
                                        aria-label="Return for revision"
                                        :disabled="processingPendingId === sub.id"
                                        @click="openRevisionModal(sub)"
                                    >
                                        <i class="fa-solid fa-rotate-left"></i>
                                    </button>
                                    <button
                                        type="button"
                                        class="btn-shortcut primary"
                                        title="Approve & publish"
                                        aria-label="Approve and publish submission"
                                        :disabled="processingPendingId === sub.id"
                                        @click="handlePublishPending(sub)"
                                    >
                                        <i v-if="processingPendingId === sub.id" class="fa-solid fa-circle-notch fa-spin"></i>
                                        <i v-else class="fa-solid fa-check"></i>
                                    </button>
                                </div>
                            </li>
                        </ul>
                    </section>
                </div>

                <!-- Row 3: Top Performing Articles + Activity Logs Side-by-Side -->
                <div class="bottom-grid">
                    <!-- Top Performing Articles -->
                    <section class="card-panel" aria-labelledby="section-top-articles">
                        <div class="panel-header">
                            <h2 id="section-top-articles" class="panel-title">Top Performing Articles</h2>
                            <span class="panel-badge">Most Viewed</span>
                        </div>

                        <div v-if="topArticles.length === 0" class="dash-empty">
                            <i class="fa-regular fa-newspaper"></i>
                            <p>No published articles yet.</p>
                        </div>

                        <div v-else class="ranked-list">
                            <article v-for="(art, idx) in topArticles" :key="art.id" class="ranked-item">
                                <span class="rank-number tabular" :class="{ 'top-rank': idx === 0 }">{{ idx + 1 }}.</span>
                                <div class="ranked-content">
                                    <div class="ranked-category-tag">{{ formatCategoryBadge(art.category) }}</div>
                                    <button type="button" class="ranked-title-btn" @click="openViewerModal(art, 'published')">
                                        {{ art.title }}
                                    </button>
                                    <div class="ranked-meta-row">
                                        <span class="ranked-author-maroon">
                                            <i class="fa-solid fa-pen-nib"></i>
                                            <span>{{ art.author }}</span>
                                        </span>
                                        <div class="ranked-stats tabular">
                                            <span class="stat-metric" title="Views">
                                                <i class="fa-regular fa-eye"></i> {{ formatCount(art.views) }}
                                            </span>
                                            <span class="stat-metric" title="Likes">
                                                <i class="fa-regular fa-heart"></i> {{ formatCount(art.likes) }}
                                            </span>
                                            <span class="stat-metric" title="Shares">
                                                <i class="fa-solid fa-share-nodes"></i> {{ formatCount(art.shares) }}
                                            </span>
                                            <span class="stat-metric" title="Favorites">
                                                <i class="fa-regular fa-bookmark"></i> {{ formatCount(art.favorites) }}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </article>
                        </div>
                    </section>

                    <!-- Activity Logs -->
                    <section class="card-panel" aria-labelledby="section-recent-activity">
                        <div class="panel-header">
                            <h2 id="section-recent-activity" class="panel-title">Activity Logs</h2>
                            <router-link to="/officer/activity-logs" class="panel-action-link">
                                <span>View all</span>
                                <i class="fa-solid fa-arrow-right"></i>
                            </router-link>
                        </div>

                        <div v-if="compactActivities.length === 0" class="dash-empty">
                            <i class="fa-regular fa-clock"></i>
                            <p>No recent activity recorded.</p>
                        </div>

                        <div v-else class="activity-stream-timeline">
                            <div
                                v-for="(item, idx) in compactActivities"
                                :key="item.id || idx"
                                class="activity-event-card"
                            >
                                <div class="activity-event-node"></div>

                                <div class="activity-card-inner">
                                    <div class="activity-avatar-wrap">
                                        <img
                                            :src="resolveAvatar(item.causerAvatar || item.user?.avatar_url)"
                                            :alt="formatActivityStatement(item).causer"
                                            class="activity-avatar-img"
                                            loading="lazy"
                                            @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                                        >
                                    </div>

                                    <div class="activity-content-col">
                                        <p class="activity-sentence-statement">
                                            <strong class="causer-name-token">{{ formatActivityStatement(item).causer }}</strong>
                                            <span> {{ formatActivityStatement(item).beforeSubject }}</span>
                                            <template v-if="formatActivityStatement(item).subjectName">
                                                <span class="subject-name-token">
                                                    "<span class="subject-name-inner">{{ formatActivityStatement(item).subjectName }}</span>"
                                                </span>
                                            </template>
                                            <span v-if="formatActivityStatement(item).afterSubject" :style="{ marginLeft: formatActivityStatement(item).subjectName ? '0px' : '4px' }">
                                                {{ formatActivityStatement(item).afterSubject }}
                                            </span>
                                        </p>

                                        <div class="activity-subrow">
                                            <span class="activity-role-text">{{ getCauserRole(item) }}</span>
                                            <span class="activity-subrow-dot">&bull;</span>
                                            <span class="activity-exact-time">{{ getFormattedLogDate(item) }}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>
                </div>
            </template>

            <!-- Standard Article / Submission Viewer Modal -->
            <div v-if="isViewerOpen && activeArticle" class="modal-overlay viewer-modal-overlay active" @click.self="closeViewerModal">
                <div class="modal-card-wide viewer-modal-card">
                    <div class="modal-head viewer-modal-head">
                        <div class="viewer-head-top">
                            <div class="card-top-badges viewer-top-badges">
                                <span class="cat-badge">{{ formatCategoryBadge(activeArticle.category) }}</span>
                                <template v-if="activeContext === 'pending'">
                                    <span class="meta-sep">&bull;</span>
                                    <span class="status-pill-pending">Pending Review</span>
                                </template>
                                <span v-else class="status-badge state-published">Published</span>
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
                                <button type="button" class="logout-modal-close-btn viewer-close-inline" aria-label="Close modal" @click="closeViewerModal">
                                    <i class="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        </div>
                        <h2 class="viewer-headline">{{ activeArticle.title }}</h2>
                        <div class="viewer-meta-line viewer-byline-meta">
                            <span class="ranked-author-maroon">
                                <i class="fa-solid fa-pen-nib"></i> By {{ activeArticle.author }}
                            </span>
                            <template v-if="activeContext !== 'pending'">
                                <span class="meta-sep viewer-desktop-sep">&bull;</span>
                                <div class="viewer-date-stats-row">
                                    <span class="card-date-inline viewer-sub-date-mobile">
                                        <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                        {{ activeArticle.date }}
                                    </span>
                                    <div class="viewer-stats-inline">
                                        <span class="card-stat-pill" title="Views"><i class="fa-regular fa-eye"></i> {{ formatCount(activeArticle.views) }}</span>
                                        <span class="card-stat-pill" title="Likes"><i class="fa-regular fa-heart"></i> {{ formatCount(activeArticle.likes) }}</span>
                                        <span class="card-stat-pill" title="Shares"><i class="fa-solid fa-share-nodes"></i> {{ formatCount(activeArticle.shares) }}</span>
                                        <span class="card-stat-pill" title="Favorites"><i class="fa-regular fa-bookmark"></i> {{ formatCount(activeArticle.favorites) }}</span>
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

                    <div class="modal-scroll-body">
                        <p v-if="activeArticle.excerpt" class="viewer-excerpt">{{ activeArticle.excerpt }}</p>
                        <img v-if="activeArticle.image" :src="activeArticle.image" :alt="activeArticle.title" class="viewer-cover-img">
                        <div v-if="isViewerLoadingBody" class="viewer-loading-body">
                            <i class="fa-solid fa-circle-notch fa-spin"></i>
                            <span>Loading article body...</span>
                        </div>
                        <div v-else class="viewer-html-body" v-html="formatCleanArticleContent(activeArticle.content)"></div>
                    </div>

                    <div class="modal-foot viewer-modal-foot" :class="{ 'is-empty-mobile': activeContext !== 'pending' }">
                        <button type="button" class="btn-act viewer-close-foot-btn" @click="closeViewerModal">Close</button>
                        <template v-if="activeContext === 'pending'">
                            <button type="button" class="btn-act" @click="openEditModal(activeArticle, 'pending')">
                                <i class="fa-regular fa-pen-to-square"></i> Edit
                            </button>
                            <button type="button" class="btn-act warn" @click="openRevisionModal(activeArticle)">
                                <i class="fa-solid fa-rotate-left"></i> For Revision
                            </button>
                            <button
                                type="button"
                                class="btn-act primary"
                                :disabled="processingPendingId === activeArticle.id"
                                @click="handlePublishPending(activeArticle)"
                            >
                                <i class="fa-solid fa-check"></i> Publish
                            </button>
                        </template>
                    </div>
                </div>
            </div>

            <!-- Standard Edit Modal -->
            <div v-if="isEditOpen" class="modal-overlay edit-modal-overlay active" @click.self="closeEditModal">
                <div class="modal-card-wide edit-modal-card">
                    <div class="modal-head">
                        <h2 class="edit-modal-title">
                            {{ editContext === 'pending' ? 'Edit Staffer Submission' : 'Edit Article' }}
                        </h2>
                        <button type="button" class="logout-modal-close-btn" aria-label="Close editor" @click="closeEditModal">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>

                    <div class="modal-scroll-body">
                        <div class="edit-composer-shell">
                            <div class="edit-field">
                                <label for="dash-edit-headline">Headline <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <textarea
                                    id="dash-edit-headline"
                                    ref="editHeadlineRef"
                                    v-model="editForm.title"
                                    rows="1"
                                    maxlength="255"
                                    class="edit-input edit-headline-input edit-autoresize"
                                    placeholder="Write headline..."
                                    @input="editForm.title = editForm.title.replace(/[\r\n]+/g, ' '); autoResizeEditField(editHeadlineRef, 46)"
                                    @paste="(e) => handlePlainTextFieldPaste(e, editForm.title, (val) => { editForm.title = val; }, { singleLine: true, maxLength: 255, afterUpdate: () => autoResizeEditField(editHeadlineRef, 46) })"
                                ></textarea>
                            </div>

                            <div class="edit-field">
                                <label>Section Category <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <div class="edit-category-dropdown-wrap">
                                    <LensDropdown
                                        v-model="editForm.category_id"
                                        :options="categoryOptions"
                                        placeholder="Select category"
                                        :searchable="false"
                                        aria-label="Article section category"
                                    />
                                </div>
                            </div>

                            <div class="edit-field">
                                <label for="dash-edit-excerpt">Excerpt <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <textarea
                                    id="dash-edit-excerpt"
                                    ref="editExcerptRef"
                                    v-model="editForm.excerpt"
                                    rows="2"
                                    maxlength="255"
                                    class="edit-input edit-autoresize"
                                    placeholder="Brief summary..."
                                    @input="autoResizeEditField(editExcerptRef, 54)"
                                    @paste="(e) => handlePlainTextFieldPaste(e, editForm.excerpt, (val) => { editForm.excerpt = val; }, { singleLine: false, maxLength: 255, afterUpdate: () => autoResizeEditField(editExcerptRef, 54) })"
                                ></textarea>
                            </div>

                            <div class="edit-field">
                                <label>Cover Image (Optional &bull; Max file size: 30MB)</label>
                                <div class="edit-cover-box">
                                    <input ref="editCoverInputRef" type="file" accept="image/jpeg,image/png,image/webp" style="display: none;" @change="onEditCoverChange">
                                    <img v-if="editForm.coverPreview" :src="editForm.coverPreview" alt="Cover preview" class="edit-cover-thumb">
                                    <div class="edit-cover-actions">
                                        <button type="button" class="btn-act" @click="editCoverInputRef?.click()">
                                            <i class="fa-regular fa-image"></i>
                                            <template v-if="editForm.coverPreview">
                                                <span class="hidden md:inline">Replace Photo</span>
                                                <span class="md:hidden">Replace</span>
                                            </template>
                                            <span v-else>Upload Cover Photo</span>
                                        </button>
                                        <button v-if="editForm.coverPreview" type="button" class="btn-act danger" @click="clearEditCover">
                                            Remove Photo
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div class="edit-field">
                                <label>Article Body <span class="text-rose-600" aria-hidden="true">*</span></label>
                                <div class="edit-editor-box">
                                    <ArticleRichToolbar :target="editBodyRef" @change="syncEditBody" />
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

                    <div class="modal-foot edit-modal-foot" :class="{ 'is-single-action': editContext !== 'pending' }">
                        <button type="button" class="btn-act edit-cancel-btn" @click="closeEditModal">Cancel</button>
                        <button type="button" class="btn-act edit-save-btn" :disabled="isSavingEdit" @click="saveEditModal({ publishAfterSave: false })">
                            {{ isSavingEdit ? 'Saving...' : 'Save Changes' }}
                        </button>
                        <button
                            v-if="editContext === 'pending'"
                            type="button"
                            class="btn-act primary edit-approve-btn"
                            :disabled="isSavingEdit"
                            @click="saveEditModal({ publishAfterSave: true })"
                        >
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
                                <label for="dash-revision-remarks">Editorial Remarks <span class="req-star">*</span></label>
                                <textarea
                                    id="dash-revision-remarks"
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
        </main>
    </PortalLayout>
</template>

<style scoped>
.officer-dash-page {
    padding: 28px 36px 40px;
    max-width: 1380px;
    width: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
    box-sizing: border-box;
}

@media (max-width: 768px) {
    .officer-dash-page {
        padding: 20px 18px 32px;
        gap: 16px;
    }
}

.tabular {
    font-variant-numeric: tabular-nums;
}

/* Header */
.dash-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
}

.welcome-name-maroon {
    color: #5c0a18;
}

/* Send Report Dropdown */
.report-dropdown {
    position: relative;
}

@media (max-width: 768px) {
    .dash-header {
        flex-direction: column;
        align-items: flex-start;
        gap: 10px;
    }

    .report-menu {
        left: 0 !important;
        right: auto !important;
        min-width: 0 !important;
        width: max-content !important;
        max-width: calc(100vw - 36px) !important;
    }
}

.btn-dash-primary {
    background: #5c0a18;
    color: #ffffff;
    border: none;
    border-radius: 9px;
    padding: 9px 15px;
    font-weight: 700;
    font-size: 0.82rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: background-color 0.15s ease, box-shadow 0.15s ease;
}

.btn-dash-primary:hover:not(:disabled) {
    background: #480712;
    box-shadow: 0 3px 10px rgba(92, 10, 24, 0.22);
}

.btn-dash-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.chevron-icon {
    font-size: 0.7rem;
    transition: transform 0.15s ease;
}

.chevron-icon.open {
    transform: rotate(180deg);
}

.report-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    min-width: 0;
    width: max-content;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    background: #ffffff;
    border: 1px solid #eaecf0;
    border-radius: 10px;
    padding: 6px;
    box-shadow: 0 12px 28px rgba(16, 24, 40, 0.12);
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.report-menu-item {
    width: 100%;
    text-align: left !important;
    border: none;
    background: transparent;
    padding: 8px 12px;
    border-radius: 7px;
    cursor: pointer;
    display: flex !important;
    flex-direction: column !important;
    align-items: flex-start !important;
    justify-content: flex-start !important;
    gap: 2px;
    white-space: nowrap;
    transition: background-color 0.12s;
}

.report-menu-item:hover {
    background: #fdf6f7;
}

.report-menu-label {
    font-size: 0.82rem;
    font-weight: 700;
    color: #101828;
}

.report-menu-item:hover .report-menu-label {
    color: #5c0a18;
}

.report-menu-detail {
    font-size: 0.72rem;
    color: #667085;
}

.dash-error-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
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
    padding: 5px 12px;
    font-weight: 700;
    font-size: 0.78rem;
    cursor: pointer;
}

/* 4 Uniform Analytics Cards Row */
.metrics-grid-4 {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
    width: 100%;
}

@media (max-width: 1024px) {
    .metrics-grid-4 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@media (max-width: 560px) {
    .metrics-grid-4 {
        grid-template-columns: 1fr;
    }
}

.skeleton-card {
    height: 118px;
    border-radius: 12px;
    border: 1px solid #eaecf0;
    background: #f2f4f7;
    animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
    0%, 100% { opacity: 0.65; }
    50% { opacity: 1; }
}

.metric-card {
    width: 100%;
    text-align: left;
    align-items: stretch;
    background-color: #ffffff;
    border: 1px solid #eaecf0;
    border-radius: 12px;
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease, border-color 0.2s ease;
    font-family: inherit;
}

.metric-card.interactive {
    cursor: pointer;
}

.metric-card.interactive:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 18px -4px rgba(92, 10, 24, 0.12);
    border-color: #5c0a18;
}

.metric-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
}

.metric-label {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #667085;
    text-align: left;
}

.metric-icon-box {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background-color: #f8f9fa;
    border: 1px solid #eaecf0;
    color: #5c0a18;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.9rem;
    flex-shrink: 0;
    transition: transform 0.2s ease, background-color 0.2s ease;
}

.metric-card.interactive:hover .metric-icon-box {
    transform: scale(1.06);
    background-color: #fdf2f4;
}

.metric-value {
    font-size: 1.8rem;
    font-weight: 800;
    color: #101828;
    line-height: 1.1;
    letter-spacing: -0.02em;
    text-align: left;
}

.metric-subtitle {
    font-size: 0.75rem;
    color: #667085;
    text-align: left;
}

/* Shared Card Panel Shell */
.card-panel {
    background-color: #ffffff;
    border: 1px solid #eaecf0;
    border-radius: 12px;
    padding: 20px 22px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.03);
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
    padding-bottom: 11px;
    border-bottom: 1px solid #f2f4f7;
}

.panel-heading-stack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.panel-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 0.98rem;
    font-weight: 700;
    color: #101828;
    margin: 0;
    letter-spacing: -0.01em;
}

.panel-sub {
    font-size: 0.74rem;
    color: #667085;
}

.panel-count-badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: 9999px;
    font-size: 0.73rem;
    font-weight: 700;
    color: #5c0a18;
    background-color: #fdf2f2;
    border: 1px solid #fecdca;
    white-space: nowrap;
}

.panel-badge {
    font-size: 0.71rem;
    font-weight: 600;
    color: #667085;
    background: #f2f4f7;
    padding: 3px 9px;
    border-radius: 9999px;
    white-space: nowrap;
}

.panel-action-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8rem;
    font-weight: 700;
    color: #5c0a18;
    text-decoration: none;
    white-space: nowrap;
    transition: color 0.15s ease;
}

.panel-action-link i {
    font-size: 0.74rem;
    transition: transform 0.15s ease;
}

.panel-action-link:hover {
    color: #480712;
    text-decoration: underline;
}

.panel-action-link:hover i {
    transform: translateX(3px);
}

/* Row 2: Category Breakdown Bar Graph + Pending Staffer Approvals */
.middle-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
    align-items: stretch;
}

@media (max-width: 960px) {
    .middle-grid {
        grid-template-columns: 1fr;
    }
}

.cat-bar-chart {
    flex: 1;
    min-height: 240px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    padding-top: 8px;
}

.cat-bars-grid {
    flex: 1;
    display: grid;
    gap: 12px;
    align-items: stretch;
    height: 100%;
}

.cat-bar-col {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    height: 100%;
    outline: none;
    min-width: 0;
}

.cat-tooltip {
    position: absolute;
    top: -4px;
    left: 50%;
    transform: translateX(-50%);
    background: #101828;
    color: #ffffff;
    border-radius: 7px;
    padding: 5px 9px;
    font-size: 0.7rem;
    white-space: nowrap;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: center;
    pointer-events: none;
}

.cat-bar-stage {
    width: 100%;
    flex: 1;
    min-height: 175px;
    border-bottom: 1px solid #eaecf0;
    background-image: linear-gradient(to top, rgba(234, 236, 240, 0.55) 1px, transparent 1px);
    background-size: 100% 25%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 24px 4px 0;
}

.cat-bar-pillar {
    width: 38px;
    max-width: 80%;
    background: #5c0a18;
    border-radius: 6px 6px 0 0;
    position: relative;
    transition: opacity 0.15s ease, transform 0.15s ease;
    min-height: 6px;
}

.cat-bar-col:hover .cat-bar-pillar,
.cat-bar-col:focus-visible .cat-bar-pillar {
    opacity: 0.88;
    transform: translateY(-2px);
}

.cat-bar-top-val {
    position: absolute;
    bottom: calc(100% + 4px);
    left: 50%;
    transform: translateX(-50%);
    font-size: 0.72rem;
    font-weight: 700;
    color: #344054;
    white-space: nowrap;
}

.cat-bar-label-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    min-width: 0;
    width: 100%;
}

.cat-bar-name {
    font-size: 0.74rem;
    font-weight: 700;
    color: #101828;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
}

.cat-bar-stories {
    font-size: 0.68rem;
    color: #667085;
}

/* Pending Staffer Approvals Queue (Top 3 Latest + Shortcut Buttons) */
.pending-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.pending-item {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid #eaecf0;
    border-radius: 10px;
    background: #ffffff;
    cursor: pointer;
    transition: border-color 0.15s ease, background-color 0.15s ease;
}

.pending-item:hover {
    border-color: #5c0a18;
    background: #fafbfc;
}

.pending-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
    border: 1px solid #eaecf0;
    flex-shrink: 0;
}

.pending-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.pending-cat-row {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 7px;
    flex-wrap: wrap;
}

.pending-cat {
    font-size: 0.67rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #5c0a18;
}

.pending-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 0.91rem;
    font-weight: 700;
    line-height: 1.35;
    color: #101828;
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: color 0.15s ease;
}

.pending-item:hover .pending-title {
    color: #5c0a18;
}

.pending-meta {
    font-size: 0.72rem;
    color: #667085;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.status-pill-pending {
    font-size: 0.68rem;
    font-weight: 700;
    color: #b06000;
    background: transparent;
    padding: 0;
    white-space: nowrap;
    flex-shrink: 0;
}

.pending-shortcuts {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

@media (max-width: 520px) {
    .pending-item {
        flex-wrap: wrap;
    }

    .pending-shortcuts {
        width: 100%;
        justify-content: flex-end;
    }
}

.btn-shortcut {
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: 7px;
    border: 1px solid #d0d5dd;
    background: #ffffff;
    font-size: 0.8rem;
    color: #344054;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.14s ease;
}

.btn-shortcut:hover:not(:disabled) {
    border-color: #5c0a18;
    color: #5c0a18;
    background: #fdf2f4;
}

.btn-shortcut.warn {
    color: #b54708;
    border-color: #fedf89;
    background: #fffaeb;
}

.btn-shortcut.warn:hover:not(:disabled) {
    background: #fef0c7;
    border-color: #b54708;
}

.btn-shortcut.primary {
    background: #5c0a18;
    color: #ffffff;
    border-color: #5c0a18;
}

.btn-shortcut.primary:hover:not(:disabled) {
    background: #480712;
    border-color: #480712;
    color: #ffffff;
}

.btn-shortcut:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

/* Row 3: Top Performing Articles + Activity Logs */
.bottom-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
    align-items: start;
}

@media (max-width: 1024px) {
    .bottom-grid {
        grid-template-columns: 1fr;
    }
}

/* Ranked List (Top Performing Articles) */
.ranked-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.ranked-item {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid #f2f4f7;
    transition: transform 0.15s ease;
}

.ranked-item:last-child {
    padding-bottom: 0;
    border-bottom: none;
}

.ranked-item:hover {
    transform: translateX(3px);
}

.rank-number {
    font-size: 0.88rem;
    font-weight: 700;
    color: #667085;
    min-width: 20px;
    padding-top: 2px;
}

.rank-number.top-rank {
    color: #5c0a18;
}

.ranked-content {
    flex: 1;
    min-width: 0;
}

.ranked-category-tag {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: #5c0a18;
    margin-bottom: 3px;
    line-height: 1.2;
}

.ranked-title-btn {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 0.91rem;
    font-weight: 700;
    color: #101828;
    line-height: 1.38;
    display: block;
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    word-break: break-word;
    transition: color 0.15s ease;
}

.ranked-title-btn:hover {
    color: #5c0a18;
    text-decoration: underline;
}

.ranked-meta-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    margin-top: 6px;
    font-size: 0.74rem;
    min-width: 0;
    width: 100%;
}

.ranked-author-maroon {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: #5c0a18;
    font-weight: 600;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ranked-author-maroon i {
    font-size: 0.7rem;
}

.ranked-stats {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.stat-metric {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 600;
    color: #475467;
    white-space: nowrap;
}

/* Activity Logs Timeline (Consistent with ActivityLogs.vue) */
.activity-stream-timeline {
    position: relative;
    padding-left: 24px;
}

.activity-stream-timeline::before {
    content: '';
    position: absolute;
    left: 9px;
    top: 14px;
    bottom: 18px;
    width: 2px;
    background-color: #e2e8f0;
    border-radius: 2px;
}

.activity-event-card {
    position: relative;
    background: #ffffff;
    border: 1px solid #eaecf0;
    border-radius: 11px;
    padding: 13px 15px;
    margin-bottom: 10px;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
    transition: box-shadow 0.15s ease, border-color 0.15s ease;
}

.activity-event-card:last-child {
    margin-bottom: 0;
}

.activity-event-card:hover {
    border-color: #d0d5dd;
    box-shadow: 0 3px 8px -1px rgba(16, 24, 40, 0.06);
}

.activity-event-node {
    position: absolute;
    left: -20px;
    top: 19px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background-color: #ffffff;
    border: 2.5px solid #5c0a18;
    box-shadow: 0 0 0 2px #ffffff;
    z-index: 2;
}

.activity-card-inner {
    display: flex;
    align-items: flex-start;
    gap: 12px;
}

.activity-avatar-wrap {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
    background-color: #f2f4f7;
    border: 1px solid #eaecf0;
}

.activity-avatar-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.activity-content-col {
    flex: 1;
    min-width: 0;
}

.activity-sentence-statement {
    font-size: 0.86rem;
    line-height: 1.48;
    color: #1f2937;
    margin: 0 0 6px 0;
    overflow-wrap: break-word;
    word-break: break-word;
}

.causer-name-token {
    font-weight: 700;
    color: #101828;
    margin-right: 4px;
    display: inline;
}

.subject-name-token {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-weight: 700;
    color: #101828;
}

.subject-name-inner {
    color: #5c0a18;
}

.activity-subrow {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.74rem;
    color: #667085;
    flex-wrap: wrap;
}

.activity-role-text {
    font-weight: 600;
    color: #475467;
}

.activity-subrow-dot {
    color: #98a2b3;
    font-size: 0.68rem;
}

.activity-exact-time {
    color: #98a2b3;
    font-weight: 400;
}

/* Empty State */
.dash-empty {
    text-align: center;
    padding: 32px 12px;
    color: #667085;
    font-size: 0.85rem;
}

.dash-empty i {
    font-size: 1.3rem;
    margin-bottom: 6px;
    display: block;
    color: #98a2b3;
}

/* Standard Modals (Aligned with ManageArticles & StafferSubmissions) */
.modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.55);
    z-index: 1200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
}

.modal-card-wide {
    position: relative;
    background: #ffffff;
    border: 1px solid #5c0a18;
    border-radius: 14px;
    width: 96%;
    max-width: 920px;
    max-height: 90vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 20px 44px rgba(15, 23, 42, 0.22);
}

.edit-modal-card {
    width: 96vw !important;
    max-width: 1400px !important;
    min-height: 82vh;
    max-height: 94vh;
}

.revision-modal-card {
    max-width: 540px;
}

.revision-modal-form {
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.modal-head {
    position: relative;
    padding: 24px 62px 20px 28px;
    border-bottom: 1px solid #eaecf0;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    background: #ffffff;
}

.viewer-top-badges {
    margin-bottom: 14px;
}

.modal-head .logout-modal-close-btn {
    transition: transform 0.2s ease, background-color 0.15s ease, color 0.15s ease;
}

.modal-head .logout-modal-close-btn:hover {
    transform: rotate(90deg) scale(1.06);
}

.edit-modal-title {
    margin: 0;
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.2rem;
    font-weight: 800;
    color: #101828;
}

.viewer-headline {
    margin: 0;
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1.38;
    color: #101828;
}

.viewer-meta-line {
    margin-top: 12px;
    font-size: 0.8rem;
    color: #667085;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.meta-sep {
    color: #98a2b3;
}

.card-top-badges {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
}

.cat-badge {
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #5c0a18;
    background: #fdf2f2;
    border: 1px solid #fde8e8;
    padding: 2px 7px;
    border-radius: 4px;
}

.status-badge.state-published {
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 4px;
    background: #ecfdf3;
    color: #027a48;
    border: 1px solid #abefc6;
}

.card-stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: #475467;
    font-weight: 600;
    font-size: 0.78rem;
}

.modal-scroll-body {
    padding: 22px 26px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
}

.modal-foot {
    padding: 14px 26px;
    border-top: 1px solid #eaecf0;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
    background: #fafbfc;
}

.viewer-cover-img {
    width: auto;
    max-width: 100%;
    max-height: 420px;
    object-fit: contain;
    display: block;
    margin: 0 auto;
    border-radius: 10px;
}

.viewer-excerpt {
    font-style: italic;
    color: #475467;
    margin: 0;
    padding: 12px 16px;
    border-left: 3px solid #5c0a18;
    background: #fdfafb;
    border-radius: 0 8px 8px 0;
    font-size: 0.94rem;
    line-height: 1.6;
}

.viewer-loading-body {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #667085;
    padding: 24px 0;
    font-size: 0.9rem;
}

.viewer-loading-body i {
    color: #5c0a18;
}

.viewer-html-body {
    font-family: 'DM Sans', sans-serif;
    font-size: 1.02rem;
    line-height: 1.75;
    color: #1f2937;
    text-align: justify;
    text-justify: inter-word;
}

.viewer-html-body :deep(p),
.viewer-html-body :deep(div) {
    margin: 0;
    padding: 0;
    line-height: inherit;
    min-height: 1.75em;
    text-align: justify;
    text-justify: inter-word;
}

.edit-composer-shell {
    display: flex;
    flex-direction: column;
    gap: 16px;
    background: #ffffff;
    border: 1px solid #eaecf0;
    border-radius: 12px;
    padding: 20px 22px;
}

.edit-category-dropdown-wrap {
    max-width: 280px;
}

.edit-field {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.edit-field label {
    font-size: 0.76rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #475467;
}

.edit-input {
    width: 100%;
    box-sizing: border-box;
    padding: 10px 13px;
    border: 1.5px solid #d0d5dd;
    border-radius: 9px;
    font-size: 0.9rem;
    font-family: 'DM Sans', sans-serif;
    color: #101828;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.edit-input:focus {
    border-color: #5c0a18;
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12);
}

.edit-autoresize {
    resize: none;
    overflow: hidden;
    line-height: 1.45;
}

.edit-headline-input {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-weight: 700;
    font-size: 1.18rem;
    padding: 12px 14px;
}

.edit-cover-box {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    border: 1.5px dashed #d0d5dd;
    border-radius: 10px;
    padding: 12px 14px;
    background: #fafbfc;
}

.edit-cover-thumb {
    width: 92px;
    height: 68px;
    object-fit: cover;
    border-radius: 8px;
    border: 1px solid #eaecf0;
}

.edit-cover-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.edit-editor-box {
    border: 1.5px solid #d0d5dd;
    border-radius: 10px;
    overflow: visible;
    background: #ffffff;
}

.edit-editor-box:focus-within {
    border-color: #5c0a18;
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12);
}

.edit-rich-body {
    min-height: 440px;
    padding: 18px 20px;
    outline: none;
    font-family: 'DM Sans', sans-serif !important;
    font-size: 1.05rem !important;
    line-height: 1.75 !important;
    color: #1f2937 !important;
    text-align: justify;
    text-justify: inter-word;
}

.req-star {
    color: #dc2626;
}

.edit-input.field-invalid {
    border-color: #dc2626 !important;
    box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.12) !important;
}

.field-error-msg {
    margin: 4px 0 0;
    font-size: 0.78rem;
    font-weight: 600;
    color: #dc2626;
}

@keyframes shakeField {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(-6px); }
    40% { transform: translateX(6px); }
    60% { transform: translateX(-4px); }
    80% { transform: translateX(4px); }
}

.field-shake {
    animation: shakeField 0.36s ease both;
}

.edit-rich-body :deep(p),
.edit-rich-body :deep(div) {
    margin: 0;
    padding: 0;
    line-height: inherit;
    min-height: 1.75em;
    text-align: justify;
    text-justify: inter-word;
}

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

.btn-act {
    padding: 8px 14px;
    border-radius: 7px;
    border: 1px solid #d0d5dd;
    background: #ffffff;
    font-weight: 600;
    font-size: 0.82rem;
    color: #344054;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: all 0.15s ease;
}

.btn-act:hover:not(:disabled) {
    background: #fdf2f4;
    border-color: #5c0a18;
    color: #5c0a18;
}

.btn-act.warn {
    color: #b54708;
    border-color: #fedf89;
    background: #fffaeb;
}

.btn-act.warn:hover:not(:disabled) {
    background: #fef0c7;
    border-color: #b54708;
}

.btn-act.primary {
    background: #5c0a18;
    color: #ffffff;
    border-color: #5c0a18;
}

.btn-act.primary:hover:not(:disabled) {
    background: #480712;
    border-color: #480712;
    color: #ffffff;
}

.btn-act.danger {
    color: #b42318;
    border-color: #fecaca;
    background: #fef2f2;
}

.btn-act:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.card-date-inline {
    font-size: 0.76rem;
    color: #667085;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.modal-head.viewer-modal-head {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    padding: 22px 24px 20px 28px;
}

.viewer-head-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    margin-bottom: 14px;
}

.viewer-head-top .viewer-top-badges {
    flex: 1 1 auto;
    min-width: 0;
    margin-bottom: 0;
}

.viewer-modal-head .viewer-headline {
    width: 100%;
}

.viewer-head-actions {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
}

.viewer-read-time-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.76rem;
    font-weight: 600;
    color: #475467;
    background: #f9fafb;
    border: 1px solid #eaecf0;
    padding: 5px 10px;
    border-radius: 999px;
    white-space: nowrap;
}

.viewer-read-time-pill i {
    color: #5c0a18;
    font-size: 0.74rem;
}

.modal-head .viewer-close-inline {
    position: static !important;
    top: auto !important;
    right: auto !important;
}

.pending-date-mobile {
    display: none;
}

.viewer-sub-date-mobile {
    display: none;
}

.viewer-date-stats-row,
.viewer-stats-inline {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.viewer-date-stats-row.viewer-date-only-mobile {
    display: none;
}

@media (max-width: 768px) {
    .pending-date-mobile {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-basis: 100%;
        width: 100%;
        font-size: 0.70rem;
        color: #667085;
        font-weight: 500;
    }

    .pending-meta-date-desktop {
        display: none;
    }

    .modal-overlay.edit-modal-overlay,
    .modal-overlay.viewer-modal-overlay {
        padding: 0 !important;
    }

    .edit-modal-card,
    .viewer-modal-card {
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
        display: flex;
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

    .edit-modal-card .modal-scroll-body {
        flex: 1;
        padding: 16px;
    }

    .viewer-modal-card .modal-scroll-body {
        flex: 1 0 auto !important;
        overflow: visible !important;
        padding: 16px;
    }

    .edit-modal-card .edit-composer-shell {
        border: none !important;
        border-radius: 0 !important;
        padding: 0 !important;
        background: transparent !important;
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

    .viewer-modal-foot.is-empty-mobile {
        display: none !important;
    }

    .viewer-modal-foot {
        display: grid !important;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        padding: 12px 16px;
        flex-shrink: 0;
    }

    .viewer-modal-foot .viewer-close-foot-btn {
        display: none !important;
    }

    .edit-modal-foot {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        padding: 12px 16px;
        flex-shrink: 0;
    }

    .edit-modal-foot.is-single-action {
        grid-template-columns: minmax(0, 1fr);
    }

    .edit-modal-foot .edit-cancel-btn {
        display: none !important;
    }

    .edit-modal-foot .btn-act,
    .viewer-modal-foot .btn-act {
        width: 100%;
        min-height: 42px;
        justify-content: center;
        padding: 10px 6px;
        font-size: 0.78rem;
        white-space: nowrap;
    }
}
</style>
