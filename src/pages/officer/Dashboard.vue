<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getOfficerDashboard, sendOfficerPerformanceDigest } from '../../services/api.js';
import { setOfficerPendingSubmissionsCount } from '../../composables/useSidebarPendingCounts.js';
import { formatActivityStatement, formatPhilippineRelativeTime } from '../../utils/activityGrammar.js';
import { resolveUserAvatar } from '../../utils/image.js';
import { confirmAction, showToast } from '../../utils/modal.js';

const router = useRouter();
const isLoading = ref(true);
const loadError = ref('');
const isReportMenuOpen = ref(false);
const reportMenuRef = ref(null);
const isSendingDigest = ref(false);
const hoveredMonthKey = ref(null);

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
});

const engagement = ref({
    views: 0,
    likes: 0,
    shares: 0,
    favorites: 0,
    current_month_views: 0,
});

const categoryBreakdown = ref([]);
const monthlyTrend = ref([]);
const topArticles = ref([]);
const recentActivities = ref([]);

const totalInteractions = computed(() => {
    return Number(engagement.value.likes || 0)
        + Number(engagement.value.shares || 0)
        + Number(engagement.value.favorites || 0);
});

const compactActivities = computed(() => recentActivities.value.slice(0, 5));

async function loadDashboard(forceFresh = false) {
    isLoading.value = true;
    loadError.value = '';
    try {
        const data = await getOfficerDashboard(forceFresh);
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
        monthlyTrend.value = Array.isArray(data?.monthly_trend) ? data.monthly_trend : [];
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

const maxMonthlyViews = computed(() => {
    const maxVal = Math.max(...monthlyTrend.value.map((m) => Number(m.total_views || 0)), 0);
    return maxVal > 0 ? maxVal : 1;
});

const maxMonthlyArticles = computed(() => {
    const maxVal = Math.max(...monthlyTrend.value.map((m) => Number(m.articles_published || 0)), 0);
    return maxVal > 0 ? maxVal : 1;
});

const maxCategoryViews = computed(() => {
    const maxVal = Math.max(...categoryBreakdown.value.map((c) => Number(c.views || 0)), 0);
    return maxVal > 0 ? maxVal : 1;
});

const totalCategoryViews = computed(() => {
    return categoryBreakdown.value.reduce((acc, c) => acc + Number(c.views || 0), 0);
});

function barHeightPct(value, max) {
    if (!value || value <= 0) return 6;
    return Math.max(10, Math.round((Number(value) / max) * 100));
}

function formatCount(n) {
    return Number(n || 0).toLocaleString('en-US');
}

function resolveAvatar(url) {
    return resolveUserAvatar(url) || '/images/member-placeholder.svg';
}

function csvCell(value) {
    const str = String(value ?? '');
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function exportCsvReport() {
    const rows = [
        ['The Lens Publication — Analytics Summary'],
        ['Generated At', new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' PHT'],
        [],
        ['Summary Metric', 'Value'],
        ['Published Articles', overview.value.published],
        ['Pending Review', overview.value.pending_submissions],
        ['Archived', overview.value.archived],
        ['Drafts', overview.value.drafts],
        ['Total Views', engagement.value.views],
        ['Views This Month', engagement.value.current_month_views],
        ['Reader Engagements', totalInteractions.value],
        ['Likes', engagement.value.likes],
        ['Shares', engagement.value.shares],
        ['Favorites', engagement.value.favorites],
        [],
        ['Monthly Trend', 'Articles Published', 'Total Views'],
        ...monthlyTrend.value.map((m) => [m.label, m.articles_published, m.total_views]),
        [],
        ['Category Breakdown', 'Articles', 'Views'],
        ...categoryBreakdown.value.map((c) => [c.name, c.articles, c.views]),
        [],
        ['Top 5 Articles', 'Category', 'Author', 'Views', 'Likes', 'Shares', 'Favorites'],
        ...topArticles.value.map((a) => [
            a.title,
            a.category,
            a.author,
            a.views,
            a.likes,
            a.shares,
            a.favorites,
        ]),
    ];

    const csvContent = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `the-lens-analytics-${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('CSV analytics report exported.', 'success');
}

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
    if (event.key === 'Escape' && isReportMenuOpen.value) {
        closeReportMenu();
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
        <main class="main-content officer-analytics-page">
            <!-- Header Bar -->
            <header class="dash-header">
                <div class="dash-title-wrap">
                    <h1 class="dash-page-title">Officer Dashboard</h1>
                    <p class="dash-subtitle">Overview of published content and reader engagement.</p>
                </div>

                <div class="dash-actions">
                    <button
                        type="button"
                        class="btn-dash-secondary"
                        :disabled="isLoading"
                        @click="exportCsvReport"
                    >
                        <i class="fa-solid fa-file-csv"></i>
                        <span>Export CSV</span>
                    </button>

                    <div ref="reportMenuRef" class="report-dropdown">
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
            <div v-if="isLoading" class="kpi-grid" aria-busy="true">
                <div v-for="n in 4" :key="n" class="skeleton-card"></div>
            </div>

            <template v-else>
                <!-- Single Row of 4 Summary KPI Cards -->
                <section class="kpi-grid" aria-label="Dashboard summary metrics">
                    <button
                        type="button"
                        class="kpi-card interactive"
                        @click="router.push('/officer/manage-articles?tab=published')"
                    >
                        <div class="kpi-card-top">
                            <span class="kpi-label">Published Articles</span>
                            <span class="kpi-icon"><i class="fa-regular fa-newspaper"></i></span>
                        </div>
                        <strong class="kpi-value tabular">{{ formatCount(overview.published) }}</strong>
                        <span class="kpi-foot tabular">{{ formatCount(overview.archived) }} archived &bull; {{ formatCount(overview.drafts) }} drafts</span>
                    </button>

                    <button
                        type="button"
                        class="kpi-card interactive"
                        :class="{ 'kpi-alert': overview.pending_submissions > 0 }"
                        @click="router.push('/officer/staffer-submissions')"
                    >
                        <div class="kpi-card-top">
                            <span class="kpi-label">Pending Review</span>
                            <span class="kpi-icon"><i class="fa-regular fa-hourglass-half"></i></span>
                        </div>
                        <strong class="kpi-value tabular">{{ formatCount(overview.pending_submissions) }}</strong>
                        <span class="kpi-foot">Staffer queue</span>
                    </button>

                    <div class="kpi-card">
                        <div class="kpi-card-top">
                            <span class="kpi-label">Total Views</span>
                            <span class="kpi-icon"><i class="fa-regular fa-eye"></i></span>
                        </div>
                        <strong class="kpi-value tabular maroon">{{ formatCount(engagement.views) }}</strong>
                        <span class="kpi-foot tabular">{{ formatCount(engagement.current_month_views) }} this month</span>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-card-top">
                            <span class="kpi-label">Reader Engagements</span>
                            <span class="kpi-icon"><i class="fa-regular fa-heart"></i></span>
                        </div>
                        <strong class="kpi-value tabular maroon">{{ formatCount(totalInteractions) }}</strong>
                        <span class="kpi-foot tabular">
                            {{ formatCount(engagement.likes) }} Likes &bull; {{ formatCount(engagement.shares) }} Shares &bull; {{ formatCount(engagement.favorites) }} Favorites
                        </span>
                    </div>
                </section>

                <!-- Compact 2-Column Charts Row -->
                <div class="charts-grid">
                    <!-- Monthly Publishing & Views Trend -->
                    <section class="dash-panel" aria-labelledby="section-monthly-trend">
                        <div class="dash-panel-head">
                            <div>
                                <h2 id="section-monthly-trend">Monthly Publishing &amp; Views Trend</h2>
                                <p class="panel-sub">Last 6 months</p>
                            </div>
                            <div class="chart-legend">
                                <span class="legend-item"><span class="swatch swatch-views"></span> Views</span>
                                <span class="swatch-gap"></span>
                                <span class="legend-item"><span class="swatch swatch-articles"></span> Stories</span>
                            </div>
                        </div>

                        <div v-if="monthlyTrend.length === 0" class="dash-empty">
                            <i class="fa-regular fa-chart-bar"></i>
                            <p>No monthly publishing history yet.</p>
                        </div>

                        <div v-else class="trend-chart-wrap">
                            <div class="trend-bars-row" role="list">
                                <div
                                    v-for="item in monthlyTrend"
                                    :key="item.month_key"
                                    class="trend-col"
                                    role="listitem"
                                    tabindex="0"
                                    @mouseenter="hoveredMonthKey = item.month_key"
                                    @mouseleave="hoveredMonthKey = null"
                                    @focus="hoveredMonthKey = item.month_key"
                                    @blur="hoveredMonthKey = null"
                                >
                                    <div v-if="hoveredMonthKey === item.month_key" class="trend-tooltip tabular">
                                        <strong>{{ item.label }}</strong>
                                        <span>{{ formatCount(item.total_views) }} views &middot; {{ formatCount(item.articles_published) }} stories</span>
                                    </div>

                                    <div class="trend-bar-stage">
                                        <div class="bar-pair">
                                            <div
                                                class="bar-col bar-views"
                                                :style="{ height: barHeightPct(item.total_views, maxMonthlyViews) + '%' }"
                                                :aria-label="`${item.label}: ${formatCount(item.total_views)} views`"
                                            >
                                                <span class="bar-val tabular">{{ formatCount(item.total_views) }}</span>
                                            </div>
                                            <div
                                                class="bar-col bar-articles"
                                                :style="{ height: barHeightPct(item.articles_published, maxMonthlyArticles) + '%' }"
                                                :aria-label="`${item.label}: ${formatCount(item.articles_published)} stories published`"
                                            >
                                                <span class="bar-val tabular">{{ formatCount(item.articles_published) }}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <span class="trend-month-label">{{ item.short_label }}</span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- Category Breakdown -->
                    <section class="dash-panel" aria-labelledby="section-category-breakdown">
                        <div class="dash-panel-head">
                            <div>
                                <h2 id="section-category-breakdown">Category Breakdown</h2>
                                <p class="panel-sub">Views and story volume by desk</p>
                            </div>
                            <span class="panel-badge tabular">{{ formatCount(totalCategoryViews) }} views</span>
                        </div>

                        <div v-if="categoryBreakdown.length === 0" class="dash-empty">
                            <i class="fa-regular fa-folder"></i>
                            <p>No category telemetry available yet.</p>
                        </div>

                        <ul v-else class="category-bar-list">
                            <li v-for="cat in categoryBreakdown" :key="cat.name" class="category-bar-row">
                                <div class="category-bar-meta">
                                    <span class="cat-name">{{ cat.name }}</span>
                                    <span class="cat-numbers tabular">
                                        <strong>{{ formatCount(cat.views) }}</strong> views &middot; {{ formatCount(cat.articles) }} stories
                                    </span>
                                </div>
                                <div class="category-progress-track">
                                    <div
                                        class="category-progress-fill"
                                        :style="{ width: Math.max(cat.views > 0 ? 6 : 0, Math.round((cat.views / maxCategoryViews) * 100)) + '%' }"
                                    ></div>
                                </div>
                            </li>
                        </ul>
                    </section>
                </div>

                <!-- Compact Bottom Row: Top 5 Articles (65%) + Recent Activity (35%) -->
                <div class="bottom-grid">
                    <!-- Top 5 Articles -->
                    <section class="dash-panel" aria-labelledby="section-top-articles">
                        <div class="dash-panel-head">
                            <h2>Top 5 Articles</h2>
                            <router-link to="/officer/manage-articles" class="dash-link">Manage articles</router-link>
                        </div>

                        <div v-if="topArticles.length === 0" class="dash-empty">
                            <i class="fa-regular fa-newspaper"></i>
                            <p>No published articles yet.</p>
                        </div>

                        <div v-else class="leaderboard-table-wrap">
                            <table class="leaderboard-table">
                                <thead>
                                    <tr>
                                        <th>Story</th>
                                        <th class="num">Views</th>
                                        <th class="num">Likes</th>
                                        <th class="num">Shares</th>
                                        <th class="num">Favorites</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr
                                        v-for="art in topArticles"
                                        :key="art.id"
                                        class="leaderboard-row"
                                        @click="router.push('/officer/manage-articles')"
                                    >
                                        <td>
                                            <div class="story-cell">
                                                <div class="story-title-row">
                                                    <span class="cat-badge">{{ art.category }}</span>
                                                    <strong class="story-title">{{ art.title }}</strong>
                                                </div>
                                                <span class="story-meta">{{ art.author }} &bull; {{ art.date }}</span>
                                            </div>
                                        </td>
                                        <td class="num tabular strong">{{ formatCount(art.views) }}</td>
                                        <td class="num tabular">{{ formatCount(art.likes) }}</td>
                                        <td class="num tabular">{{ formatCount(art.shares) }}</td>
                                        <td class="num tabular">{{ formatCount(art.favorites) }}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <!-- Recent Activity -->
                    <section class="dash-panel" aria-labelledby="section-recent-activity">
                        <div class="dash-panel-head">
                            <h2>Recent Activity</h2>
                            <router-link to="/officer/activity-logs" class="dash-link">View all</router-link>
                        </div>

                        <div v-if="compactActivities.length === 0" class="dash-empty">
                            <i class="fa-regular fa-clock"></i>
                            <p>No recent activity recorded.</p>
                        </div>

                        <ul v-else class="dash-activity-list">
                            <li v-for="(act, idx) in compactActivities" :key="act.id || idx" class="dash-activity-row">
                                <img
                                    :src="resolveAvatar(act.causerAvatar || act.user?.avatar_url)"
                                    :alt="act.causer || 'User'"
                                    class="activity-mini-avatar"
                                    @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                                >
                                <div class="activity-mini-body">
                                    <p class="activity-statement-line">
                                        <span>{{ act.causer || act.user?.full_name || 'Officer' }}</span>
                                        <template v-if="act.statementBefore">
                                            {{ ' ' + act.statementBefore + ' ' }}
                                            <strong class="activity-subject-quote">"{{ act.subjectName || act.subject_name }}"</strong>
                                            <span v-if="act.statementAfter">{{ ' ' + act.statementAfter }}</span>
                                        </template>
                                        <template v-else>
                                            {{ ' ' + formatActivityStatement(act).fullStatement }}
                                        </template>
                                    </p>
                                    <span class="activity-time">{{ formatPhilippineRelativeTime(act.isoDate || act.created_at) }}</span>
                                </div>
                            </li>
                        </ul>
                    </section>
                </div>
            </template>
        </main>
    </PortalLayout>
</template>

<style scoped>
.officer-analytics-page {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
}

.tabular {
    font-variant-numeric: tabular-nums;
}

.dash-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
}

.dash-page-title {
    font-family: 'Merriweather', Georgia, serif;
    font-size: clamp(1.35rem, 2vw, 1.65rem);
    font-weight: 700;
    color: #1c1917;
    margin: 0;
    letter-spacing: -0.015em;
}

.dash-subtitle {
    font-size: 0.86rem;
    color: #57534e;
    margin: 3px 0 0;
}

.dash-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.btn-dash-secondary {
    background: #ffffff;
    color: #1c1917;
    border: 1px solid #d6d3d1;
    border-radius: 9px;
    padding: 8px 14px;
    font-weight: 600;
    font-size: 0.82rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    transition: border-color 0.15s, background-color 0.15s;
}

.btn-dash-secondary:hover:not(:disabled) {
    border-color: #5c0a18;
    background: #faf9f7;
}

.report-dropdown {
    position: relative;
}

.btn-dash-primary {
    background: #5c0a18;
    color: #ffffff;
    border: none;
    border-radius: 9px;
    padding: 9px 14px;
    font-weight: 700;
    font-size: 0.82rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: background-color 0.15s;
}

.btn-dash-primary:hover:not(:disabled) {
    background: #781022;
}

.btn-dash-primary:disabled,
.btn-dash-secondary:disabled {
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
    min-width: 210px;
    background: #ffffff;
    border: 1px solid #e7e2dc;
    border-radius: 10px;
    padding: 6px;
    box-shadow: 0 12px 28px rgba(28, 25, 23, 0.12);
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.report-menu-item {
    width: 100%;
    text-align: left;
    border: none;
    background: transparent;
    padding: 8px 10px;
    border-radius: 7px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: background-color 0.12s;
}

.report-menu-item:hover {
    background: #fdf6f7;
}

.report-menu-label {
    font-size: 0.82rem;
    font-weight: 700;
    color: #1c1917;
}

.report-menu-item:hover .report-menu-label {
    color: #5c0a18;
}

.report-menu-detail {
    font-size: 0.72rem;
    color: #78716c;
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

/* 4-Card Summary KPI Grid */
.kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
}

@media (max-width: 1024px) {
    .kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@media (max-width: 560px) {
    .kpi-grid {
        grid-template-columns: 1fr;
    }
}

.skeleton-card {
    height: 104px;
    border-radius: 12px;
    border: 1px solid #e7e2dc;
    background: #f5f5f4;
    animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
    0%, 100% { opacity: 0.65; }
    50% { opacity: 1; }
}

.kpi-card {
    text-align: left;
    background: #ffffff;
    border: 1px solid #e7e2dc;
    border-radius: 12px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    transition: border-color 0.15s, box-shadow 0.15s;
}

.kpi-card.interactive {
    cursor: pointer;
}

.kpi-card.interactive:hover {
    border-color: #5c0a18;
    box-shadow: 0 4px 14px rgba(92, 10, 24, 0.06);
}

.kpi-card.kpi-alert {
    background: #fdf6f7;
    border-color: #e9bfc6;
}

.kpi-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.kpi-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: #57534e;
}

.kpi-icon {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: #f5f3f0;
    color: #5c0a18;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.8rem;
    flex-shrink: 0;
}

.kpi-value {
    font-size: 1.65rem;
    font-weight: 800;
    color: #1c1917;
    line-height: 1.15;
}

.kpi-value.maroon {
    color: #5c0a18;
}

.kpi-foot {
    font-size: 0.74rem;
    color: #78716c;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* Charts 2-Column Row */
.charts-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

@media (max-width: 960px) {
    .charts-grid {
        grid-template-columns: 1fr;
    }
}

/* Bottom Row: Top 5 Articles (~65%) + Recent Activity (~35%) */
.bottom-grid {
    display: grid;
    grid-template-columns: minmax(0, 65fr) minmax(0, 35fr);
    gap: 16px;
    align-items: stretch;
}

@media (max-width: 1024px) {
    .bottom-grid {
        grid-template-columns: 1fr;
    }
}

.dash-panel {
    background: #ffffff;
    border: 1px solid #e7e2dc;
    border-radius: 12px;
    padding: 18px 20px;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.dash-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
}

.dash-panel-head h2 {
    font-family: 'Merriweather', Georgia, serif;
    font-size: 0.95rem;
    font-weight: 700;
    color: #1c1917;
    margin: 0;
}

.panel-sub {
    font-size: 0.74rem;
    color: #78716c;
    margin: 2px 0 0;
}

.panel-badge {
    font-size: 0.73rem;
    font-weight: 700;
    color: #5c0a18;
    background: #f3e8ea;
    padding: 3px 9px;
    border-radius: 999px;
    white-space: nowrap;
}

.dash-link {
    font-size: 0.78rem;
    font-weight: 700;
    color: #5c0a18;
    text-decoration: none;
    white-space: nowrap;
}

.dash-link:hover {
    text-decoration: underline;
}

.chart-legend {
    display: inline-flex;
    align-items: center;
    font-size: 0.73rem;
    color: #57534e;
    font-weight: 600;
    white-space: nowrap;
}

.swatch-gap {
    width: 10px;
}

.legend-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.swatch {
    width: 9px;
    height: 9px;
    border-radius: 3px;
}

.swatch-views {
    background: #5c0a18;
}

.swatch-articles {
    background: #d97706;
}

.trend-chart-wrap {
    height: 180px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
}

.trend-bars-row {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
    align-items: end;
    height: 100%;
}

.trend-col {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    height: 100%;
    outline: none;
}

.trend-tooltip {
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    background: #1c1917;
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

.trend-bar-stage {
    width: 100%;
    height: 142px;
    border-bottom: 1px solid #e7e2dc;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 18px 2px 0;
}

.bar-pair {
    display: flex;
    align-items: flex-end;
    gap: 5px;
    height: 100%;
    width: 100%;
    max-width: 50px;
}

.bar-col {
    flex: 1;
    border-radius: 5px 5px 0 0;
    position: relative;
    transition: opacity 0.15s, transform 0.15s;
    min-height: 6px;
}

.trend-col:hover .bar-col,
.trend-col:focus-visible .bar-col {
    opacity: 0.88;
    transform: translateY(-2px);
}

.bar-views {
    background: #5c0a18;
}

.bar-articles {
    background: #d97706;
}

.bar-val {
    position: absolute;
    bottom: calc(100% + 3px);
    left: 50%;
    transform: translateX(-50%);
    font-size: 0.66rem;
    font-weight: 700;
    color: #44403c;
    white-space: nowrap;
}

.trend-month-label {
    font-size: 0.73rem;
    font-weight: 700;
    color: #57534e;
}

.category-bar-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 11px;
    min-height: 180px;
}

.category-bar-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.category-bar-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.78rem;
}

.cat-name {
    font-weight: 700;
    color: #1c1917;
}

.cat-numbers {
    font-size: 0.73rem;
    color: #57534e;
}

.category-progress-track {
    width: 100%;
    height: 8px;
    background: #f5f3f0;
    border-radius: 999px;
    overflow: hidden;
}

.category-progress-fill {
    height: 100%;
    background: #5c0a18;
    border-radius: 999px;
    transition: width 0.3s ease;
}

/* Compact Top 5 Articles Table */
.leaderboard-table-wrap {
    overflow-x: auto;
}

.leaderboard-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.82rem;
}

.leaderboard-table th {
    text-align: left;
    font-size: 0.72rem;
    font-weight: 700;
    color: #57534e;
    padding: 8px 12px;
    border-bottom: 1px solid #e7e2dc;
    white-space: nowrap;
}

.leaderboard-table td {
    padding: 10px 12px;
    border-bottom: 1px solid #f2efeb;
    vertical-align: middle;
}

.leaderboard-table th.num,
.leaderboard-table td.num {
    text-align: right;
    white-space: nowrap;
}

.leaderboard-table td.strong {
    font-weight: 800;
    color: #5c0a18;
}

.leaderboard-row {
    cursor: pointer;
    transition: background-color 0.12s;
}

.leaderboard-row:hover {
    background: #faf9f7;
}

.leaderboard-row:last-child td {
    border-bottom: none;
}

.story-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.story-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
}

.story-title {
    font-size: 0.84rem;
    color: #1c1917;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.story-meta {
    font-size: 0.72rem;
    color: #78716c;
}

.cat-badge {
    font-size: 0.67rem;
    font-weight: 700;
    color: #5c0a18;
    background: #f3e8ea;
    padding: 2px 7px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
}

/* Compact Recent Activity Feed */
.dash-empty {
    text-align: center;
    padding: 28px 10px;
    color: #78716c;
    font-size: 0.84rem;
}

.dash-empty i {
    font-size: 1.25rem;
    margin-bottom: 5px;
    display: block;
    color: #a8a29e;
}

.dash-activity-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.dash-activity-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding-bottom: 10px;
    border-bottom: 1px solid #f2efeb;
}

.dash-activity-row:last-child {
    border-bottom: none;
    padding-bottom: 0;
}

.activity-mini-avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    object-fit: cover;
    flex-shrink: 0;
}

.activity-mini-body {
    min-width: 0;
}

.activity-mini-body p {
    font-size: 0.8rem;
    color: #1c1917;
    margin: 0 0 2px;
    line-height: 1.35;
    word-break: break-word;
}

.activity-subject-quote {
    color: #5c0a18;
    font-weight: 700;
}

.activity-time {
    font-size: 0.71rem;
    color: #78716c;
}
</style>
