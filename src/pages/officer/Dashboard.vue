<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getOfficerDashboard } from '../../services/api.js';
import { setOfficerPendingSubmissionsCount } from '../../composables/useSidebarPendingCounts.js';
import { formatActivityStatement, formatPhilippineRelativeTime } from '../../utils/activityGrammar.js';
import { resolveUserAvatar } from '../../utils/image.js';

const router = useRouter();
const isLoading = ref(true);

const metrics = ref({
    publishedArticles: 0,
    unpublishedArticles: 0,
    archivedArticles: 0,
    pendingStafferReviews: 0,
    myDrafts: 0,
    totalViews: 0,
});
const pendingSubmissions = ref([]);
const recentPublished = ref([]);
const recentActivities = ref([]);

async function loadDashboard() {
    isLoading.value = true;
    try {
        const data = await getOfficerDashboard();
        if (data?.metrics) {
            metrics.value = { ...metrics.value, ...data.metrics };
            if (typeof data.metrics.pendingStafferReviews === 'number') {
                setOfficerPendingSubmissionsCount(data.metrics.pendingStafferReviews);
            }
        }
        pendingSubmissions.value = Array.isArray(data?.pendingSubmissions) ? data.pendingSubmissions : [];
        recentPublished.value = Array.isArray(data?.recentPublished) ? data.recentPublished : [];
        recentActivities.value = Array.isArray(data?.recentActivities) ? data.recentActivities : [];
    } catch (err) {
        console.error('Failed to load officer dashboard:', err);
    } finally {
        isLoading.value = false;
    }
}

function formatCount(n) {
    return Number(n || 0).toLocaleString('en-US');
}

function resolveAvatar(url) {
    return resolveUserAvatar(url);
}

onMounted(() => {
    loadDashboard();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="officer-dash-header">
                <h1 class="page-title">Editorial Dashboard</h1>
                <div class="dash-cta-group">
                    <button type="button" class="btn-dash-primary" @click="router.push('/officer/write')">
                        <i class="fa-solid fa-feather-pointed"></i>
                        <span>Write / Publish Article</span>
                    </button>
                </div>
            </div>

            <div v-if="isLoading" style="padding: 64px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <template v-else>
                <!-- Key Editorial Metrics -->
                <section class="metrics-strip">
                    <div class="metric-tile" @click="router.push('/officer/manage-articles?tab=published')">
                        <span class="metric-label">Published Articles</span>
                        <strong class="metric-val">{{ formatCount(metrics.publishedArticles) }}</strong>
                    </div>
                    <div class="metric-tile highlight" @click="router.push('/officer/staffer-submissions')">
                        <span class="metric-label">Staffer Pending Review</span>
                        <strong class="metric-val">{{ formatCount(metrics.pendingStafferReviews) }}</strong>
                    </div>
                    <div class="metric-tile" @click="router.push('/officer/write')">
                        <span class="metric-label">My Drafts</span>
                        <strong class="metric-val">{{ formatCount(metrics.myDrafts) }}</strong>
                    </div>
                    <div class="metric-tile" @click="router.push('/officer/manage-articles?tab=published')">
                        <span class="metric-label">Total Published Views</span>
                        <strong class="metric-val">{{ formatCount(metrics.totalViews) }}</strong>
                    </div>
                </section>

                <div class="dash-two-col">
                    <!-- Staffer Review Queue Preview -->
                    <section class="dash-panel">
                        <div class="dash-panel-head">
                            <h2>Staffer Submissions Queue</h2>
                            <router-link to="/officer/staffer-submissions" class="dash-link">View All</router-link>
                        </div>

                        <div v-if="pendingSubmissions.length === 0" class="dash-empty">
                            <i class="fa-regular fa-circle-check"></i>
                            <p>No pending staffer submissions right now.</p>
                        </div>

                        <ul v-else class="dash-list">
                            <li
                                v-for="item in pendingSubmissions"
                                :key="item.id"
                                class="dash-list-row"
                                @click="router.push('/officer/staffer-submissions')"
                            >
                                <div class="dash-row-main">
                                    <span class="cat-badge">{{ item.category }}</span>
                                    <strong class="dash-row-title">{{ item.title }}</strong>
                                    <span class="dash-row-meta">By {{ item.author }} &bull; {{ item.date }}</span>
                                </div>
                                <span class="status-pill pending">Pending Review</span>
                            </li>
                        </ul>
                    </section>

                    <!-- Recent Activity Feed -->
                    <section class="dash-panel">
                        <div class="dash-panel-head">
                            <h2>Recent Activity</h2>
                            <router-link to="/officer/activity-logs" class="dash-link">Full Logs</router-link>
                        </div>

                        <div v-if="recentActivities.length === 0" class="dash-empty">
                            <i class="fa-regular fa-clock"></i>
                            <p>No recent activity recorded.</p>
                        </div>

                        <ul v-else class="dash-activity-list">
                            <li v-for="(act, idx) in recentActivities" :key="idx" class="dash-activity-row">
                                <img
                                    :src="resolveAvatar(act.causerAvatar || act.causer?.avatar)"
                                    alt="User"
                                    class="activity-mini-avatar"
                                    @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                                >
                                <div class="activity-mini-body">
                                    <p>{{ formatActivityStatement(act).fullStatement }}</p>
                                    <span>{{ formatPhilippineRelativeTime(act.isoDate || act.created_at || act.rawDate) }}</span>
                                </div>
                            </li>
                        </ul>
                    </section>
                </div>

                <!-- Recently Published -->
                <section class="dash-panel" style="margin-top: 20px;">
                    <div class="dash-panel-head">
                        <h2>Recently Published</h2>
                        <router-link to="/officer/manage-articles" class="dash-link">Manage Articles</router-link>
                    </div>
                    <div v-if="recentPublished.length === 0" class="dash-empty">
                        <p>No published articles yet.</p>
                    </div>
                    <div v-else class="recent-pub-grid">
                        <article
                            v-for="art in recentPublished"
                            :key="art.id"
                            class="recent-pub-row"
                            @click="router.push('/officer/manage-articles')"
                        >
                            <div>
                                <span class="cat-badge">{{ art.category }}</span>
                                <h3 class="recent-pub-title">{{ art.title }}</h3>
                                <span class="dash-row-meta">{{ art.author }} &bull; {{ art.date }}</span>
                            </div>
                            <span class="views-badge"><i class="fa-regular fa-eye"></i> {{ formatCount(art.views) }}</span>
                        </article>
                    </div>
                </section>
            </template>
        </main>
    </PortalLayout>
</template>

<style scoped>
.officer-dash-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
.dash-subtitle { font-size: 0.88rem; color: #667085; margin: 4px 0 0; }
.btn-dash-primary { background: #5c0a18; color: #fff; border: none; border-radius: 10px; padding: 11px 20px; font-weight: 700; font-size: 0.88rem; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.btn-dash-primary:hover { background: #781022; }
.metrics-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 20px; }
.metric-tile { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px 20px; cursor: pointer; transition: border-color 0.15s; display: flex; flex-direction: column; gap: 6px; }
.metric-tile:hover { border-color: #5c0a18; }
.metric-tile.highlight { border-color: #f3d0d6; background: #fdf6f7; }
.metric-label { font-size: 0.8rem; font-weight: 600; color: #667085; }
.metric-val { font-size: 1.75rem; font-weight: 800; color: #101828; font-variant-numeric: tabular-nums; }
.dash-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
@media (max-width: 960px) { .dash-two-col { grid-template-columns: 1fr; } }
.dash-panel { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 20px; }
.dash-panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.dash-panel-head h2 { font-size: 1rem; font-weight: 700; color: #101828; margin: 0; }
.dash-link { font-size: 0.82rem; font-weight: 700; color: #5c0a18; text-decoration: none; }
.dash-link:hover { text-decoration: underline; }
.dash-empty { text-align: center; padding: 30px 12px; color: #98a2b3; font-size: 0.86rem; }
.dash-empty i { font-size: 1.4rem; margin-bottom: 6px; display: block; }
.dash-list, .dash-activity-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
.dash-list-row { border: 1px solid #eaecf0; border-radius: 10px; padding: 12px 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; }
.dash-list-row:hover { border-color: #5c0a18; background: #fcfcfd; }
.dash-row-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dash-row-title { font-size: 0.9rem; color: #101828; }
.dash-row-meta { font-size: 0.76rem; color: #667085; }
.cat-badge { align-self: flex-start; font-size: 0.7rem; font-weight: 700; color: #5c0a18; background: #f3e8ea; padding: 2px 8px; border-radius: 999px; }
.status-pill.pending { font-size: 0.74rem; font-weight: 700; color: #92400e; background: #fef3c7; padding: 4px 10px; border-radius: 999px; white-space: nowrap; }
.dash-activity-row { display: flex; align-items: flex-start; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid #f2f4f7; }
.dash-activity-row:last-child { border-bottom: none; padding-bottom: 0; }
.activity-mini-avatar { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
.activity-mini-body p { font-size: 0.84rem; color: #1d2939; margin: 0 0 2px; }
.activity-mini-body span { font-size: 0.74rem; color: #667085; }
.recent-pub-grid { display: flex; flex-direction: column; gap: 10px; }
.recent-pub-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border: 1px solid #eaecf0; border-radius: 10px; cursor: pointer; }
.recent-pub-row:hover { border-color: #5c0a18; }
.recent-pub-title { font-size: 0.92rem; font-weight: 700; color: #101828; margin: 4px 0 2px; }
.views-badge { font-size: 0.8rem; font-weight: 700; color: #475467; white-space: nowrap; }
</style>
