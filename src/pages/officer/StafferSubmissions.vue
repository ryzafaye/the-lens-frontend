<script setup>
import { ref, onMounted, nextTick } from 'vue';
import PortalLayout from '../../layouts/PortalLayout.vue';
import ArticleRichToolbar from '../../components/ArticleRichToolbar.vue';
import {
    getOfficerStafferSubmissions,
    getOfficerArticle,
    updateOfficerStafferSubmission,
    publishOfficerStafferSubmission,
    returnOfficerSubmissionToDraft,
    deleteOfficerStafferSubmission,
} from '../../services/api.js';
import { formatContentForEditor, sanitizeRichArticleHtml } from '../../utils/articleContent.js';
import { handleRichEditorKeydown, handleRichEditorPaste, stripForeignStylesInEditor } from '../../utils/richEditor.js';
import { confirmAction, showToast } from '../../utils/modal.js';

const isLoading = ref(true);
const submissions = ref([]);
const categories = ref([]);
const sortBy = ref('newest');
const categoryFilter = ref('all');

// Review / Edit Modal State
const isModalOpen = ref(false);
const activeItem = ref(null);
const editTitle = ref('');
const editCategoryId = ref('');
const editExcerpt = ref('');
const editBodyHtml = ref('');
const editBodyRef = ref(null);
const coverFile = ref(null);
const coverPreview = ref('');
const removeCover = ref(false);
const coverInputRef = ref(null);
const isProcessing = ref(false);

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
    } catch (err) {
        console.error('Failed to load staffer submissions:', err);
        showToast('Could not load Staffer Submissions queue.', 'error');
    } finally {
        isLoading.value = false;
    }
}

async function openReviewModal(item) {
    activeItem.value = item;
    editTitle.value = item.title || '';
    editCategoryId.value = item.category_id || '';
    editExcerpt.value = item.excerpt || '';
    editBodyHtml.value = formatContentForEditor(item.content || '');
    coverPreview.value = item.image || '';
    coverFile.value = null;
    removeCover.value = false;
    isModalOpen.value = true;
    nextTick(() => {
        if (editBodyRef.value) {
            editBodyRef.value.innerHTML = editBodyHtml.value;
        }
    });

    if (!item?.content && item?.id) {
        try {
            const res = await getOfficerArticle(item.id);
            if (res?.article && isModalOpen.value && activeItem.value?.id === item.id) {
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

function closeReviewModal() {
    isModalOpen.value = false;
    activeItem.value = null;
    coverFile.value = null;
}

function syncBody() {
    if (editBodyRef.value) {
        stripForeignStylesInEditor(editBodyRef.value);
        editBodyHtml.value = editBodyRef.value.innerHTML;
    }
}

function onCoverChange(e) {
    const file = e.target?.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
        showToast('Cover image must not exceed 5MB.', 'error');
        return;
    }
    coverFile.value = file;
    removeCover.value = false;
    const reader = new FileReader();
    reader.onload = (ev) => {
        coverPreview.value = String(ev.target?.result || '');
    };
    reader.readAsDataURL(file);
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
        await loadSubmissions(true);
        closeReviewModal();
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to save edits.', 'error');
    } finally {
        isProcessing.value = false;
    }
}

async function handlePublishSubmission(item = activeItem.value, withFormEdits = false) {
    if (!item || isProcessing.value) return;
    const confirmed = await confirmAction({
        title: 'Approve & Publish Submission',
        message: `Publish "${withFormEdits ? editTitle.value : item.title}" directly to the live site?`,
        confirmText: 'Approve & Publish',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    isProcessing.value = true;
    try {
        const payload = withFormEdits ? buildFormData() : {};
        const res = await publishOfficerStafferSubmission(item.id, payload);
        showToast(res?.message || 'Submission published successfully.', 'success');
        if (withFormEdits) closeReviewModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Publish failed.', 'error');
    } finally {
        isProcessing.value = false;
    }
}

async function handleReturnToDraft(item) {
    const confirmed = await confirmAction({
        title: 'Return Submission to Draft',
        message: `Move "${item.title}" back to Draft so the Staffer can revise it?`,
        confirmText: 'Return to Draft',
        cancelText: 'Cancel',
        type: 'warning',
    });
    if (!confirmed) return;

    try {
        await returnOfficerSubmissionToDraft(item.id);
        showToast('Submission returned to Draft.', 'success');
        closeReviewModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to return submission.', 'error');
    }
}

async function handleDeleteSubmission(item) {
    const confirmed = await confirmAction({
        title: 'Permanently Delete Submission',
        message: `Permanently delete "${item.title}"? This action cannot be undone.`,
        confirmText: 'Permanently Delete',
        cancelText: 'Cancel',
        type: 'danger',
    });
    if (!confirmed) return;

    try {
        await deleteOfficerStafferSubmission(item.id);
        showToast('Submission permanently deleted.', 'success');
        closeReviewModal();
        await loadSubmissions(true);
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to delete submission.', 'error');
    }
}

onMounted(() => {
    loadSubmissions(true);
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="queue-header">
                <h1 class="page-title">Staffer Submissions</h1>

                <div class="queue-filters">
                    <select v-model="categoryFilter" class="queue-select" @change="loadSubmissions(true)">
                        <option value="all">All Categories</option>
                        <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
                    </select>
                    <select v-model="sortBy" class="queue-select" @change="loadSubmissions(true)">
                        <option value="newest">Newest First</option>
                        <option value="oldest">Oldest First</option>
                    </select>
                </div>
            </div>

            <div v-if="isLoading" style="padding: 60px 0; text-align: center;">
                <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
            </div>

            <div v-else-if="submissions.length === 0" class="queue-empty">
                <i class="fa-regular fa-circle-check"></i>
                <h3>All caught up</h3>
                <p>There are no Staffer submissions awaiting review.</p>
            </div>

            <div v-else class="queue-list">
                <article v-for="item in submissions" :key="item.id" class="queue-card">
                    <div class="queue-card-body" @click="openReviewModal(item)">
                        <div class="queue-badges">
                            <span class="cat-badge">{{ item.category }}</span>
                            <span class="pending-badge">Pending Review</span>
                        </div>
                        <h3 class="queue-title">{{ item.title }}</h3>
                        <p v-if="item.excerpt" class="queue-excerpt">{{ item.excerpt }}</p>
                        <span class="queue-meta">Submitted by {{ item.author }} &bull; {{ item.date }} &bull; {{ item.readTime }}</span>
                    </div>
                    <div class="queue-actions">
                        <button type="button" class="btn-q" @click="openReviewModal(item)">
                            <i class="fa-regular fa-pen-to-square"></i> Review &amp; Edit
                        </button>
                        <button type="button" class="btn-q primary" @click="handlePublishSubmission(item, false)">
                            <i class="fa-solid fa-check"></i> Approve &amp; Publish
                        </button>
                    </div>
                </article>
            </div>

            <!-- Review & Edit Modal -->
            <div v-if="isModalOpen && activeItem" class="modal-overlay active" @click.self="closeReviewModal">
                <div class="modal-card-wide">
                    <div class="modal-head">
                        <div>
                            <span class="pending-badge">Pending Review</span>
                            <h2>Review Staffer Submission</h2>
                            <span class="queue-meta">Submitted by {{ activeItem.author }} &bull; {{ activeItem.date }}</span>
                        </div>
                        <button type="button" class="modal-close-x" @click="closeReviewModal"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="modal-scroll-body">
                        <div class="edit-field">
                            <label>Headline</label>
                            <input v-model="editTitle" type="text" class="edit-input">
                        </div>
                        <div class="edit-field">
                            <label>Category</label>
                            <select v-model="editCategoryId" class="edit-input">
                                <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
                            </select>
                        </div>
                        <div class="edit-field">
                            <label>Excerpt</label>
                            <input v-model="editExcerpt" type="text" class="edit-input">
                        </div>
                        <div class="edit-field">
                            <label>Cover Photo (Optional)</label>
                            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                                <input ref="coverInputRef" type="file" accept="image/jpeg,image/png,image/webp,image/gif" style="display: none;" @change="onCoverChange">
                                <button type="button" class="btn-q" @click="coverInputRef?.click()">
                                    {{ coverPreview ? 'Replace Photo' : 'Upload Cover Photo' }}
                                </button>
                                <button v-if="coverPreview" type="button" class="btn-q danger" @click="clearCover">Remove Photo</button>
                            </div>
                            <img v-if="coverPreview" :src="coverPreview" alt="Cover preview" style="max-height: 180px; width: 100%; object-fit: cover; border-radius: 8px; margin-top: 8px;">
                        </div>
                        <div class="edit-field">
                            <label>Manuscript Body</label>
                            <div class="edit-editor-box">
                                <ArticleRichToolbar :target="editBodyRef" @change="syncBody" />
                                <div
                                    ref="editBodyRef"
                                    class="edit-rich-body"
                                    contenteditable="true"
                                    @input="syncBody"
                                    @keydown="(e) => handleRichEditorKeydown(e, editBodyRef, syncBody)"
                                    @paste="(e) => handleRichEditorPaste(e, syncBody, editBodyRef)"
                                ></div>
                            </div>
                        </div>
                    </div>
                    <div class="modal-foot space-between">
                        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                            <button type="button" class="btn-q" @click="handleReturnToDraft(activeItem)">Return to Draft</button>
                            <button type="button" class="btn-q danger" @click="handleDeleteSubmission(activeItem)">Permanently Delete</button>
                        </div>
                        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                            <button type="button" class="btn-q" :disabled="isProcessing" @click="handleSaveEdits">Save Edits</button>
                            <button type="button" class="btn-q primary" :disabled="isProcessing" @click="handlePublishSubmission(activeItem, true)">
                                Approve &amp; Publish
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    </PortalLayout>
</template>

<style scoped>
.queue-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
.queue-sub { font-size: 0.88rem; color: #667085; margin: 4px 0 0; }
.queue-filters { display: flex; gap: 10px; flex-wrap: wrap; }
.queue-select { background: #fff; border: 1px solid #d0d5dd; border-radius: 10px; padding: 9px 12px; font-size: 0.86rem; font-weight: 600; }
.queue-empty { background: #fff; border: 1px solid #e5e7eb; border-radius: 14px; padding: 52px 20px; text-align: center; color: #667085; }
.queue-empty i { font-size: 2rem; color: #059669; margin-bottom: 8px; display: block; }
.queue-list { display: flex; flex-direction: column; gap: 12px; }
.queue-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.queue-card-body { flex: 1; min-width: 240px; cursor: pointer; }
.queue-badges { display: flex; gap: 8px; margin-bottom: 6px; }
.cat-badge { font-size: 0.72rem; font-weight: 700; color: #5c0a18; background: #f3e8ea; padding: 2px 9px; border-radius: 999px; }
.pending-badge { font-size: 0.72rem; font-weight: 700; color: #92400e; background: #fef3c7; padding: 2px 9px; border-radius: 999px; }
.queue-title { font-size: 1rem; font-weight: 700; color: #101828; margin: 0 0 4px; }
.queue-excerpt { font-size: 0.84rem; color: #475467; margin: 0 0 6px; }
.queue-meta { font-size: 0.76rem; color: #667085; }
.queue-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.btn-q { padding: 8px 14px; border-radius: 8px; border: 1px solid #d0d5dd; background: #fff; font-weight: 600; font-size: 0.82rem; color: #344054; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.btn-q.primary { background: #5c0a18; color: #fff; border-color: #5c0a18; }
.btn-q.danger { color: #b91c1c; border-color: #fecaca; background: #fef2f2; }
.modal-overlay { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 20px; }
.modal-card-wide { background: #fff; border-radius: 16px; width: 100%; max-width: 780px; max-height: 90vh; display: flex; flex-direction: column; overflow: hidden; }
.modal-head { padding: 18px 22px; border-bottom: 1px solid #eaecf0; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.modal-head h2 { margin: 6px 0 4px; font-size: 1.15rem; color: #101828; }
.modal-close-x { border: none; background: transparent; font-size: 1.2rem; cursor: pointer; color: #667085; }
.modal-scroll-body { padding: 20px 22px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
.modal-foot.space-between { padding: 14px 22px; border-top: 1px solid #eaecf0; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.edit-field { display: flex; flex-direction: column; gap: 6px; }
.edit-field label { font-size: 0.82rem; font-weight: 700; color: #344054; }
.edit-input { padding: 9px 12px; border: 1px solid #d0d5dd; border-radius: 8px; font-size: 0.9rem; font-family: 'DM Sans', sans-serif; color: #101828; }
.edit-editor-box { border: 1px solid #d0d5dd; border-radius: 8px; overflow: hidden; }
.edit-rich-body { min-height: 220px; padding: 14px; outline: none; font-family: 'DM Sans', sans-serif !important; font-size: 1.05rem !important; line-height: 1.75 !important; color: #1f2937 !important; text-align: justify; text-justify: inter-word; }
.edit-rich-body :deep(p),
.edit-rich-body :deep(div) { margin: 0 !important; padding: 0 !important; line-height: inherit !important; min-height: 1.75em; text-align: justify; text-justify: inter-word; }
.edit-rich-body :deep(*) { font-family: 'DM Sans', sans-serif !important; color: inherit !important; background-color: transparent !important; }
.edit-rich-body :deep(:is(h1, h2, h3, h4)),
.edit-rich-body :deep(:is(h1, h2, h3, h4) *) { font-family: 'Merriweather', Georgia, serif !important; color: #101828 !important; }
</style>
