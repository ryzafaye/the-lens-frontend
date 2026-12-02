<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getStafferDashboard } from '../../services/api.js';

const router = useRouter();
const isLoading = ref(true);
const metrics = ref({
    drafts: 0,
    pendingReview: 0,
    published: 0,
    totalViews: 0,
});
const recentSubmissions = ref([]);

async function loadDashboard() {
    isLoading.value = true;
    try {
        const data = await getStafferDashboard(true);
        if (data?.metrics) metrics.value = { ...metrics.value, ...data.metrics };
        recentSubmissions.value = Array.isArray(data?.recentSubmissions) ? data.recentSubmissions : [];
    } catch (err) {
        console.error('Failed to load staffer dashboard:', err);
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
        <main class="content-container">
            <div class="staffer-head">
                <h1 class="page-title">Staffer Dashboard</h1>
                <button type="button" class="btn-staffer-cta" @click="router.push('/staffer/submit-article')">
                    <i class="fa-solid fa-feather-pointed"></i>
                    <span>Submit Article</span>
                </button>
            </div>

            <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <template v-else>
                <section class="staffer-metrics">
                    <div class="metric-card">
                        <span>Saved Drafts</span>
                        <strong>{{ metrics.drafts }}</strong>
                    </div>
                    <div class="metric-card">
                        <span>Pending Review</span>
                        <strong>{{ metrics.pendingReview }}</strong>
                    </div>
                    <div class="metric-card">
                        <span>Published Articles</span>
                        <strong>{{ metrics.published }}</strong>
                    </div>
                    <div class="metric-card">
                        <span>Total Views</span>
                        <strong>{{ Number(metrics.totalViews || 0).toLocaleString('en-US') }}</strong>
                    </div>
                </section>

                <section class="staffer-panel">
                    <div class="panel-head">
                        <h2>Recent Submissions</h2>
                        <router-link to="/staffer/my-submissions" class="panel-link">View All</router-link>
                    </div>

                    <div v-if="recentSubmissions.length === 0" class="panel-empty">
                        <p>No submissions yet. Click "Submit Article" to get started.</p>
                    </div>

                    <ul v-else class="panel-list">
                        <li
                            v-for="item in recentSubmissions"
                            :key="item.id"
                            class="panel-row"
                            @click="item.canEdit ? router.push(`/staffer/submit-article?draft_id=${item.id}`) : router.push('/staffer/my-submissions')"
                        >
                            <div>
                                <span class="cat-badge">{{ item.category }}</span>
                                <h3>{{ item.title }}</h3>
                                <span class="row-date">{{ item.date }}</span>
                            </div>
                            <span class="status-tag">{{ item.status }}</span>
                        </li>
                    </ul>
                </section>
            </template>
        </main>
    </PortalLayout>
</template>

<style scoped>
.staffer-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 20px; }
.staffer-sub { font-size: 0.88rem; color: #667085; margin: 4px 0 0; }
.btn-staffer-cta { background: #5c0a18; color: #fff; border: none; border-radius: 10px; padding: 11px 20px; font-weight: 700; font-size: 0.88rem; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.staffer-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 20px; }
.metric-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px 20px; display: flex; flex-direction: column; gap: 6px; }
.metric-card span { font-size: 0.8rem; color: #667085; font-weight: 600; }
.metric-card strong { font-size: 1.7rem; font-weight: 800; color: #101828; font-variant-numeric: tabular-nums; }
.staffer-panel { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 20px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.panel-head h2 { margin: 0; font-size: 1rem; color: #101828; }
.panel-link { font-size: 0.84rem; font-weight: 700; color: #5c0a18; text-decoration: none; }
.panel-empty { text-align: center; padding: 32px 12px; color: #667085; font-size: 0.88rem; }
.panel-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
.panel-row { border: 1px solid #eaecf0; border-radius: 10px; padding: 12px 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; }
.panel-row:hover { border-color: #5c0a18; }
.panel-row h3 { margin: 4px 0 2px; font-size: 0.92rem; color: #101828; }
.cat-badge { font-size: 0.72rem; font-weight: 700; color: #5c0a18; background: #f3e8ea; padding: 2px 8px; border-radius: 999px; }
.row-date { font-size: 0.76rem; color: #667085; }
.status-tag { font-size: 0.76rem; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: #f2f4f7; color: #344054; }
</style>
