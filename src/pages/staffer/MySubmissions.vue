<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getStafferSubmissions, deleteStafferDraft } from '../../services/api.js';
import { formatCleanArticleContent } from '../../utils/articleContent.js';
import { confirmAction, showToast } from '../../utils/modal.js';

const router = useRouter();
const isLoading = ref(true);
const submissions = ref([]);
const activeTab = ref('all');
const searchQuery = ref('');
const viewerArticle = ref(null);

const counts = computed(() => ({
    all: submissions.value.length,
    draft: submissions.value.filter(s => s.status.toLowerCase() === 'draft').length,
    pending: submissions.value.filter(s => s.status.toLowerCase() === 'pending review').length,
    published: submissions.value.filter(s => s.status.toLowerCase() === 'published').length,
}));

const filteredSubmissions = computed(() => {
    let list = submissions.value;
    if (activeTab.value === 'draft') {
        list = list.filter(s => s.status.toLowerCase() === 'draft');
    } else if (activeTab.value === 'pending') {
        list = list.filter(s => s.status.toLowerCase() === 'pending review');
    } else if (activeTab.value === 'published') {
        list = list.filter(s => s.status.toLowerCase() === 'published');
    }

    const q = searchQuery.value.trim().toLowerCase();
    if (q) {
        list = list.filter(s =>
            (s.title || '').toLowerCase().includes(q)
            || (s.category || '').toLowerCase().includes(q)
        );
    }

    return list;
});

async function loadSubmissions() {
    isLoading.value = true;
    try {
        const data = await getStafferSubmissions(true);
        submissions.value = Array.isArray(data?.submissions) ? data.submissions : [];
    } catch (err) {
        console.error('Failed to load staffer submissions:', err);
        showToast('Could not load submissions.', 'error');
    } finally {
        isLoading.value = false;
    }
}

async function handleDeleteDraft(item) {
    const confirmed = await confirmAction({
        title: 'Delete Draft',
        message: `Delete draft "${item.title}"?`,
        confirmText: 'Delete Draft',
        cancelText: 'Cancel',
        type: 'danger',
    });
    if (!confirmed) return;

    try {
        await deleteStafferDraft(item.id);
        submissions.value = submissions.value.filter(s => s.id !== item.id);
        showToast('Draft deleted.', 'success');
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to delete draft.', 'error');
    }
}

onMounted(() => {
    loadSubmissions();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="sub-head">
                <h1 class="page-title">My Submissions</h1>
                <router-link to="/staffer/submit-article" class="btn-sub-primary">
                    <i class="fa-solid fa-plus"></i>
                    <span>New Submission</span>
                </router-link>
            </div>

            <div class="sub-tabs">
                <button type="button" class="sub-tab" :class="{ active: activeTab === 'all' }" @click="activeTab = 'all'">
                    All ({{ counts.all }})
                </button>
                <button type="button" class="sub-tab" :class="{ active: activeTab === 'draft' }" @click="activeTab = 'draft'">
                    Drafts ({{ counts.draft }})
                </button>
                <button type="button" class="sub-tab" :class="{ active: activeTab === 'pending' }" @click="activeTab = 'pending'">
                    Pending Review ({{ counts.pending }})
                </button>
                <button type="button" class="sub-tab" :class="{ active: activeTab === 'published' }" @click="activeTab = 'published'">
                    Published ({{ counts.published }})
                </button>
            </div>

            <div class="sub-search-wrap">
                <i class="fa-solid fa-magnifying-glass"></i>
                <input v-model="searchQuery" type="text" placeholder="Search your submissions...">
            </div>

            <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <div v-else-if="filteredSubmissions.length === 0" class="sub-empty">
                <p>No submissions found in this view.</p>
            </div>

            <div v-else class="sub-list">
                <article v-for="item in filteredSubmissions" :key="item.id" class="sub-card">
                    <div class="sub-main" @click="viewerArticle = item">
                        <div class="sub-badges">
                            <span class="cat-badge">{{ item.category }}</span>
                            <span class="status-pill">{{ item.status }}</span>
                        </div>
                        <h3>{{ item.title }}</h3>
                        <p v-if="item.excerpt" class="sub-excerpt">{{ item.excerpt }}</p>
                        <span class="sub-date">{{ item.date }}</span>
                    </div>
                    <div class="sub-actions">
                        <button type="button" class="btn-s" @click="viewerArticle = item">Read</button>
                        <button
                            v-if="item.canEdit"
                            type="button"
                            class="btn-s primary"
                            @click="router.push(`/staffer/submit-article?draft_id=${item.id}`)"
                        >
                            Edit Draft
                        </button>
                        <button
                            v-if="item.canEdit"
                            type="button"
                            class="btn-s danger"
                            @click="handleDeleteDraft(item)"
                        >
                            Delete
                        </button>
                    </div>
                </article>
            </div>

            <div v-if="viewerArticle" class="modal-overlay active" @click.self="viewerArticle = null">
                <div class="modal-card-wide">
                    <div class="modal-head">
                        <div>
                            <span class="cat-badge">{{ viewerArticle.category }}</span>
                            <h2>{{ viewerArticle.title }}</h2>
                            <span class="sub-date">{{ viewerArticle.status }} &bull; {{ viewerArticle.date }}</span>
                        </div>
                        <button type="button" class="logout-modal-close-btn" aria-label="Close modal" @click="viewerArticle = null"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="modal-scroll-body">
                        <img v-if="viewerArticle.image" :src="viewerArticle.image" alt="Cover" style="max-height: 240px; width: 100%; object-fit: cover; border-radius: 10px;">
                        <p v-if="viewerArticle.excerpt" style="font-style: italic; color: #475467; margin: 0;">{{ viewerArticle.excerpt }}</p>
                        <div class="viewer-html-body" v-html="formatCleanArticleContent(viewerArticle.content)"></div>
                    </div>
                </div>
            </div>
        </main>
    </PortalLayout>
</template>

<style scoped>
.sub-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.sub-subtitle { font-size: 0.88rem; color: #667085; margin: 4px 0 0; }
.btn-sub-primary { background: #5c0a18; color: #fff; text-decoration: none; border-radius: 10px; padding: 10px 18px; font-weight: 700; font-size: 0.86rem; display: inline-flex; align-items: center; gap: 8px; }
.sub-tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.sub-tab { border: 1px solid #e5e7eb; background: #fff; border-radius: 999px; padding: 8px 15px; font-weight: 700; font-size: 0.82rem; color: #475467; cursor: pointer; }
.sub-tab.active { background: #5c0a18; color: #fff; border-color: #5c0a18; }
.sub-search-wrap { background: #fff; border: 1px solid #d0d5dd; border-radius: 10px; padding: 0 12px; display: flex; align-items: center; gap: 8px; margin-bottom: 16px; }
.sub-search-wrap input { width: 100%; border: none; outline: none; padding: 10px 0; font-size: 0.88rem; }
.sub-empty { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 48px 20px; text-align: center; color: #667085; }
.sub-list { display: flex; flex-direction: column; gap: 12px; }
.sub-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.sub-main { flex: 1; min-width: 240px; cursor: pointer; }
.sub-badges { display: flex; gap: 8px; margin-bottom: 6px; }
.cat-badge { font-size: 0.72rem; font-weight: 700; color: #5c0a18; background: #f3e8ea; padding: 2px 9px; border-radius: 999px; }
.status-pill { font-size: 0.72rem; font-weight: 700; background: #f2f4f7; color: #344054; padding: 2px 9px; border-radius: 999px; }
.sub-main h3 { margin: 0 0 4px; font-size: 1rem; color: #101828; }
.sub-excerpt { margin: 0 0 6px; font-size: 0.84rem; color: #475467; }
.sub-date { font-size: 0.76rem; color: #667085; }
.sub-actions { display: flex; gap: 8px; }
.btn-s { padding: 7px 12px; border-radius: 8px; border: 1px solid #d0d5dd; background: #fff; font-weight: 600; font-size: 0.8rem; color: #344054; cursor: pointer; }
.btn-s.primary { background: #5c0a18; color: #fff; border-color: #5c0a18; }
.btn-s.danger { color: #b91c1c; border-color: #fecaca; background: #fef2f2; }
.modal-overlay { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 20px; }
.modal-card-wide { background: #fff; border-radius: 16px; width: 100%; max-width: 740px; max-height: 88vh; display: flex; flex-direction: column; overflow: hidden; }
.modal-head { position: relative; padding: 22px 58px 18px 24px; border-bottom: 1px solid #eaecf0; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.modal-head h2 { margin: 12px 0 6px; font-family: var(--font-heading, 'Merriweather', Georgia, serif); font-size: 1.25rem; line-height: 1.35; color: #101828; }
.modal-scroll-body { padding: 20px 22px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
</style>
