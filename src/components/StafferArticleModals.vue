<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import LensDropdown from './LensDropdown.vue';
import ArticleRichToolbar from './ArticleRichToolbar.vue';
import { getStafferArticle, getStafferSubmitArticle, saveStafferArticle } from '../services/api.js';
import { formatCleanArticleContent, formatContentForEditor, sanitizeRichArticleHtml } from '../utils/articleContent.js';
import { handleRichEditorKeydown, handleRichEditorPaste, stripForeignStylesInEditor, handlePlainTextFieldPaste } from '../utils/richEditor.js';
import { formatCategoryDisplay } from '../utils/categoryFormat.js';
import { confirmAction, showToast } from '../utils/modal.js';
import { prepareImageForUpload } from '../utils/imageCompressor.js';

const props = defineProps({
    viewerArticle: {
        type: Object,
        default: null,
    },
    editArticle: {
        type: Object,
        default: null,
    },
    categories: {
        type: Array,
        default: () => [],
    },
});

const emit = defineEmits(['close-viewer', 'close-edit', 'open-edit', 'saved']);

const brokenViewerImg = ref(false);
const viewerContent = ref('');
const isLoadingViewerBody = ref(false);
const isSavingEdit = ref(false);
const fetchedCategories = ref([]);

const editHeadlineRef = ref(null);
const editExcerptRef = ref(null);
const editBodyRef = ref(null);
const editCoverInputRef = ref(null);

const editForm = ref({
    id: null,
    title: '',
    category_id: '',
    excerpt: '',
    content: '',
    remarks: '',
    isForRevision: false,
    coverPreview: '',
    coverFile: null,
    removeCover: false,
    authorIds: [],
});
const initialSnapshot = ref('');

const resolvedCategories = computed(() =>
    (props.categories && props.categories.length > 0) ? props.categories : fetchedCategories.value
);

const categoryOptions = computed(() =>
    resolvedCategories.value.map((c) => ({
        value: Number(c.id),
        label: formatCategoryDisplay(c.name),
    }))
);

async function ensureCategoriesLoaded() {
    if (resolvedCategories.value.length > 0) return;
    try {
        const res = await getStafferSubmitArticle();
        if (Array.isArray(res?.categories)) {
            fetchedCategories.value = res.categories;
        }
    } catch {
        // Ignore; category_id from article is preserved
    }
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

function getStatusClass(art) {
    const label = resolveDisplayStatus(art).toLowerCase();
    if (label.includes('unpublish')) return 'state-archived';
    if (label.includes('publish')) return 'state-published';
    if (label.includes('pending')) return 'state-pending';
    if (label.includes('revision')) return 'state-revision';
    if (label.includes('archive')) return 'state-archived';
    return 'state-draft';
}

function canEditArticle(art) {
    if (!art) return false;
    if (art.canEdit) return true;
    const status = resolveDisplayStatus(art);
    return status === 'Draft' || status === 'For Revision';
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

function autoResizeEditField(elRef, minHeight = 46) {
    const el = elRef?.value;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
}

function syncEditBody() {
    if (editBodyRef.value) {
        stripForeignStylesInEditor(editBodyRef.value);
        editForm.value.content = editBodyRef.value.innerHTML;
    }
}

function onEditHeadlinePaste(e) {
    handlePlainTextFieldPaste(e, editForm.value.title, (val) => {
        editForm.value.title = val;
    }, { singleLine: true, maxLength: 255, afterUpdate: () => autoResizeEditField(editHeadlineRef, 46) });
}

function onEditExcerptPaste(e) {
    handlePlainTextFieldPaste(e, editForm.value.excerpt, (val) => {
        editForm.value.excerpt = val;
    }, { singleLine: false, maxLength: 255, afterUpdate: () => autoResizeEditField(editExcerptRef, 54) });
}

function buildSnapshot() {
    return JSON.stringify({
        title: String(editForm.value.title || '').trim(),
        category_id: Number(editForm.value.category_id || 0),
        excerpt: String(editForm.value.excerpt || '').trim(),
        content: sanitizeRichArticleHtml(editForm.value.content || ''),
        coverPreview: editForm.value.coverPreview || '',
        removeCover: Boolean(editForm.value.removeCover),
        hasFile: Boolean(editForm.value.coverFile),
    });
}

watch(
    () => props.viewerArticle,
    async (art) => {
        brokenViewerImg.value = false;
        viewerContent.value = art?.content || '';
        if (!art || art.content || !art.id) return;

        isLoadingViewerBody.value = true;
        try {
            const res = await getStafferArticle(art.id);
            if (props.viewerArticle?.id === art.id && res?.article) {
                viewerContent.value = res.article.content || '';
            }
        } catch (err) {
            console.error('Failed to load staffer article body:', err);
        } finally {
            isLoadingViewerBody.value = false;
        }
    },
    { immediate: true }
);

watch(
    () => props.editArticle,
    async (art) => {
        if (!art) return;
        await ensureCategoriesLoaded();
        let resolvedArticle = art;
        if (!art.content && art.id) {
            try {
                const res = await getStafferArticle(art.id);
                if (props.editArticle?.id !== art.id) return;
                if (res?.article) {
                    resolvedArticle = { ...art, ...res.article };
                }
            } catch (err) {
                console.error('Failed to load staffer draft body for editing:', err);
                showToast('Unable to load article content. Please try again.', 'error');
            }
        }
        const cats = resolvedCategories.value;
        const matchedCat = cats.find(
            (c) =>
                Number(c.id) === Number(resolvedArticle.category_id) ||
                String(c.name || '').toLowerCase() === String(resolvedArticle.category || '').toLowerCase()
        );
        const resolvedCatId = matchedCat
            ? Number(matchedCat.id)
            : (resolvedArticle.category_id ? Number(resolvedArticle.category_id) : (cats?.[0]?.id ? Number(cats[0].id) : ''));

        const editorHtml = formatContentForEditor(resolvedArticle.content || '');
        editForm.value = {
            id: resolvedArticle.id,
            title: String(resolvedArticle.title || ''),
            category_id: resolvedCatId,
            excerpt: String(resolvedArticle.excerpt || ''),
            content: editorHtml,
            remarks: String(resolvedArticle.remarks || ''),
            isForRevision: resolveDisplayStatus(resolvedArticle) === 'For Revision',
            coverPreview: resolvedArticle.image || '',
            coverFile: null,
            removeCover: false,
            authorIds: Array.isArray(resolvedArticle.authorIds) ? resolvedArticle.authorIds : [],
        };

        nextTick(() => {
            if (editBodyRef.value) {
                editBodyRef.value.innerHTML = editorHtml;
            }
            autoResizeEditField(editHeadlineRef, 46);
            autoResizeEditField(editExcerptRef, 54);
            initialSnapshot.value = buildSnapshot();
        });
    },
    { immediate: true }
);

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

async function requestCloseEdit() {
    syncEditBody();
    const dirty = initialSnapshot.value && buildSnapshot() !== initialSnapshot.value;
    if (dirty) {
        const leave = await confirmAction({
            title: 'Discard Unsaved Changes?',
            message: 'You have unsaved edits in this manuscript. Are you sure you want to close without saving?',
            confirmText: 'Discard Changes',
            cancelText: 'Keep Editing',
            type: 'danger',
        });
        if (!leave) return;
    }
    emit('close-edit');
}

async function saveEdit(actionType = 'draft') {
    if (!editForm.value.id || isSavingEdit.value) return;
    syncEditBody();

    const isDraft = actionType === 'draft';
    const trimmedTitle = String(editForm.value.title || '').trim();
    const trimmedExcerpt = String(editForm.value.excerpt || '').trim();
    const cleanedBody = sanitizeRichArticleHtml(editForm.value.content || '');
    const plainBody = cleanedBody.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').trim();

    if (!trimmedTitle) {
        showToast('Headline is required.', 'error');
        editHeadlineRef.value?.focus();
        return;
    }
    if (!editForm.value.category_id) {
        showToast('Please select a section category.', 'error');
        return;
    }
    if (!isDraft && !trimmedExcerpt) {
        showToast('Please enter a brief excerpt before submitting for review.', 'error');
        editExcerptRef.value?.focus();
        return;
    }
    if (!isDraft && !plainBody) {
        showToast('Please write the article body before submitting for review.', 'error');
        editBodyRef.value?.focus();
        return;
    }

    if (!isDraft) {
        const confirmed = await confirmAction({
            title: 'Submit Article for Review?',
            message: `"${trimmedTitle}" will be queued for Officer review.`,
            confirmText: 'Submit for Review',
            cancelText: 'Cancel',
            type: 'maroon',
        });
        if (!confirmed) return;
    }

    isSavingEdit.value = true;
    try {
        const fd = new FormData();
        fd.append('article_id', String(editForm.value.id));
        fd.append('title', trimmedTitle);
        fd.append('category_id', String(editForm.value.category_id));
        fd.append('excerpt', trimmedExcerpt);
        fd.append('content', cleanedBody);
        fd.append('status', isDraft ? 'Draft' : 'Pending Review');
        fd.append('action', isDraft ? 'draft' : 'submit');

        if (Array.isArray(editForm.value.authorIds) && editForm.value.authorIds.length > 0) {
            editForm.value.authorIds.forEach((id) => fd.append('author_ids[]', String(id)));
        }

        if (editForm.value.coverFile) {
            fd.append('cover_image', editForm.value.coverFile);
        } else if (editForm.value.removeCover) {
            fd.append('remove_cover', '1');
        }

        const res = await saveStafferArticle(fd);
        showToast(
            res?.message || (isDraft ? 'Draft changes saved.' : 'Article submitted for Officer review.'),
            'success'
        );
        emit('saved');
        emit('close-edit');
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to save changes.', 'error');
    } finally {
        isSavingEdit.value = false;
    }
}

function handleEscape(e) {
    if (e.key !== 'Escape') return;
    if (props.editArticle) {
        requestCloseEdit();
    } else if (props.viewerArticle) {
        emit('close-viewer');
    }
}

onMounted(() => {
    document.addEventListener('keydown', handleEscape);
});

onUnmounted(() => {
    document.removeEventListener('keydown', handleEscape);
});
</script>

<template>
    <Teleport to="body">
        <!-- Officer-Matched Article Viewer Modal -->
        <div
            v-if="viewerArticle"
            id="article-viewer-modal"
            class="modal-overlay active"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staffer-viewer-title"
            @click.self="emit('close-viewer')"
        >
            <div class="modal-card-wide viewer-modal-card">
                <div class="modal-head viewer-modal-head">
                    <div class="viewer-head-top">
                        <div class="card-top-badges viewer-top-badges">
                            <span class="cat-badge">{{ formatCategoryDisplay(viewerArticle.category) }}</span>
                            <span class="status-badge" :class="getStatusClass(viewerArticle)">
                                {{ resolveDisplayStatus(viewerArticle) }}
                            </span>
                            <span class="card-date-inline viewer-top-date-desktop">
                                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                {{ viewerArticle.date }}
                            </span>
                        </div>
                        <div class="viewer-head-actions">
                            <span class="viewer-read-time-pill" title="Estimated reading time">
                                <i class="fa-regular fa-clock" aria-hidden="true"></i>
                                <span>{{ calculateReadingTime(viewerContent || viewerArticle.content || viewerArticle.excerpt) }}</span>
                            </span>
                            <button type="button" class="logout-modal-close-btn viewer-close-inline" aria-label="Close reader" @click="emit('close-viewer')">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    </div>
                    <h2 id="staffer-viewer-title" class="viewer-headline">{{ viewerArticle.title }}</h2>
                    <div class="card-meta-line viewer-byline-meta" style="margin-top: 12px;">
                        <span class="card-author-maroon">
                            <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                            <span>By {{ viewerArticle.author }}</span>
                        </span>
                        <span class="card-date-inline viewer-sub-date-mobile">
                            <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                            {{ viewerArticle.date }}
                        </span>
                        <div
                            v-if="resolveDisplayStatus(viewerArticle) === 'Published' || resolveDisplayStatus(viewerArticle) === 'Archived'"
                            class="viewer-staffer-stats-desktop"
                        >
                            <span class="meta-sep">&bull;</span>
                            <span class="card-stat-pill" title="Views">
                                <i class="fa-regular fa-eye" aria-hidden="true"></i> {{ formatNumber(viewerArticle.views ?? 0) }}
                            </span>
                            <span class="card-stat-pill" title="Likes">
                                <i class="fa-regular fa-heart" aria-hidden="true"></i> {{ formatNumber(viewerArticle.likes ?? 0) }}
                            </span>
                            <span class="card-stat-pill" title="Shares">
                                <i class="fa-solid fa-share-nodes" aria-hidden="true"></i> {{ formatNumber(viewerArticle.shares ?? 0) }}
                            </span>
                            <span class="card-stat-pill" title="Favorites">
                                <i class="fa-regular fa-bookmark" aria-hidden="true"></i> {{ formatNumber(viewerArticle.favorites ?? 0) }}
                            </span>
                        </div>
                    </div>
                </div>

            <div class="modal-scroll-body viewer-scroll-body">
                <div
                    v-if="viewerArticle.remarks && resolveDisplayStatus(viewerArticle) === 'For Revision'"
                    class="viewer-remarks-banner"
                >
                    <div class="viewer-remarks-title">
                        <i class="fa-solid fa-comment-dots" aria-hidden="true"></i>
                        <span>Officer Revision Remarks</span>
                    </div>
                    <p class="viewer-remarks-text">{{ viewerArticle.remarks }}</p>
                </div>

                <p v-if="viewerArticle.excerpt" class="viewer-excerpt">{{ viewerArticle.excerpt }}</p>

                <img
                    v-if="viewerArticle.image && !brokenViewerImg"
                    :src="viewerArticle.image"
                    :alt="viewerArticle.coverTitle || viewerArticle.title"
                    class="viewer-cover-img"
                    @error="brokenViewerImg = true"
                >

                <div
                    v-if="isLoadingViewerBody"
                    class="viewer-html-body"
                    style="color: #667085; font-style: italic;"
                >
                    Loading article content...
                </div>
                <div
                    v-else
                    class="viewer-html-body"
                    v-html="formatCleanArticleContent(viewerContent || viewerArticle.content || viewerArticle.excerpt)"
                ></div>
            </div>

            <div class="modal-foot viewer-modal-foot" :class="{ 'is-empty-mobile': !canEditArticle(viewerArticle) }">
                <button type="button" class="btn-act viewer-close-foot-btn" @click="emit('close-viewer')">Close</button>
                <button
                    v-if="canEditArticle(viewerArticle)"
                    type="button"
                    class="btn-act primary"
                    @click="emit('open-edit', viewerArticle)"
                >
                    <i class="fa-regular fa-pen-to-square"></i> Edit Article
                </button>
            </div>
        </div>
    </div>

    <!-- Officer-Matched Edit Modal -->
    <div
        v-if="editArticle"
        class="modal-overlay active"
        role="dialog"
        aria-modal="true"
        aria-labelledby="staffer-edit-modal-title"
        @click.self="requestCloseEdit"
    >
        <div class="modal-card-wide edit-modal-card">
            <div class="modal-head edit-modal-head">
                <h2 id="staffer-edit-modal-title" class="edit-modal-title">
                    {{ editForm.isForRevision ? 'Revise Manuscript' : 'Edit Draft Article' }}
                </h2>
                <button type="button" class="logout-modal-close-btn" aria-label="Close editor" @click="requestCloseEdit">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>

            <div class="modal-scroll-body edit-scroll-body">
                <div v-if="editForm.isForRevision && editForm.remarks" class="viewer-remarks-banner">
                    <div class="viewer-remarks-title">
                        <i class="fa-solid fa-comment-dots" aria-hidden="true"></i>
                        <span>Officer Revision Remarks</span>
                    </div>
                    <p class="viewer-remarks-text">{{ editForm.remarks }}</p>
                </div>

                <div class="edit-composer-shell">
                    <!-- Headline -->
                    <div class="edit-field">
                        <label for="staffer-edit-headline">Headline <span class="text-rose-600" aria-hidden="true">*</span></label>
                        <textarea
                            id="staffer-edit-headline"
                            ref="editHeadlineRef"
                            v-model="editForm.title"
                            rows="1"
                            maxlength="255"
                            class="edit-input edit-headline-input edit-autoresize"
                            placeholder="Write your headline here..."
                            @input="editForm.title = editForm.title.replace(/[\r\n]+/g, ' '); autoResizeEditField(editHeadlineRef, 46)"
                            @paste="onEditHeadlinePaste"
                        ></textarea>
                    </div>

                    <!-- Section Category -->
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

                    <!-- Excerpt -->
                    <div class="edit-field">
                        <label for="staffer-edit-excerpt">Excerpt <span class="text-rose-600" aria-hidden="true">*</span></label>
                        <textarea
                            id="staffer-edit-excerpt"
                            ref="editExcerptRef"
                            v-model="editForm.excerpt"
                            rows="2"
                            maxlength="255"
                            class="edit-input edit-autoresize"
                            placeholder="Write a brief excerpt or teaser..."
                            @input="autoResizeEditField(editExcerptRef, 54)"
                            @paste="onEditExcerptPaste"
                        ></textarea>
                    </div>

                    <!-- Cover Photo -->
                    <div class="edit-field">
                        <label>Cover Photo (Optional &bull; Max file size: 30MB)</label>
                        <div class="edit-cover-box">
                            <img v-if="editForm.coverPreview" :src="editForm.coverPreview" alt="Cover preview" class="edit-cover-thumb">
                            <div class="edit-cover-actions">
                                <input
                                    ref="editCoverInputRef"
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    style="display: none;"
                                    @change="onEditCoverChange"
                                >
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

                    <!-- Rich Body Editor -->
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
                <button type="button" class="btn-act edit-cancel-btn" @click="requestCloseEdit">Cancel</button>
                <button type="button" class="btn-act" :disabled="isSavingEdit" @click="saveEdit('draft')">
                    <i class="fa-regular fa-floppy-disk"></i>
                    {{ isSavingEdit ? 'Saving…' : 'Save Draft' }}
                </button>
                <button type="button" class="btn-act primary" :disabled="isSavingEdit" @click="saveEdit('submit')">
                    <i class="fa-solid fa-paper-plane"></i>
                    {{ isSavingEdit ? 'Submitting…' : 'Submit for Review' }}
                </button>
            </div>
        </div>
    </div>
    </Teleport>
</template>

<style scoped>
.modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.55);
    z-index: 1200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
}

.modal-card-wide {
    position: relative;
    background: #ffffff;
    border: 1px solid #5c0a18;
    border-radius: 14px;
    width: 96%;
    max-width: 1040px;
    max-height: 92vh;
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

.viewer-head-copy {
    min-width: 0;
    flex: 1;
}

.card-top-badges {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
}

.viewer-top-badges {
    margin-bottom: 14px;
}

.cat-badge {
    font-size: 0.70rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #5c0a18;
    background: #fdf2f2;
    border: 1px solid #fde8e8;
    padding: 2px 7px;
    border-radius: 4px;
    line-height: 1.2;
}

.status-badge {
    font-size: 0.70rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 4px;
    line-height: 1.2;
}

.status-badge.state-published {
    background: #ecfdf3;
    color: #027a48;
    border: 1px solid #abefc6;
}

.status-badge.state-pending {
    background: #fffaeb;
    color: #b54708;
    border: 1px solid #fedf89;
}

.status-badge.state-revision {
    background: #fff1f2;
    color: #be123c;
    border: 1px solid #fecdd3;
}

.status-badge.state-draft,
.status-badge.state-archived {
    background: #f2f4f7;
    color: #475467;
    border: 1px solid #d0d5dd;
}

.card-date-inline {
    font-size: 0.76rem;
    color: #667085;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.edit-modal-title {
    margin: 0;
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.3rem;
    font-weight: 800;
    color: #101828;
}

.viewer-headline {
    margin: 0;
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1.38;
    color: #101828;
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

.card-author-maroon {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: #5c0a18;
    font-weight: 700;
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

.modal-head .logout-modal-close-btn {
    position: absolute;
    top: 18px;
    right: 18px;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    border: 1px solid #eaecf0;
    background: #ffffff;
    color: #667085;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 1rem;
    cursor: pointer;
    transition: transform 0.2s ease, background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease !important;
}

.modal-head .logout-modal-close-btn:hover {
    background: #fdf2f4;
    border-color: #5c0a18;
    color: #5c0a18;
    transform: rotate(90deg) scale(1.06);
}

.modal-scroll-body {
    padding: 26px 32px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.modal-foot {
    padding: 16px 32px;
    border-top: 1px solid #eaecf0;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
    background: #fafbfc;
}

.viewer-remarks-banner {
    padding: 14px 18px;
    background: #fff1f2;
    border-left: 4px solid #be123c;
    border-radius: 0 8px 8px 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.viewer-remarks-title {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 0.82rem;
    font-weight: 700;
    color: #9f1239;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}

.viewer-remarks-text {
    margin: 0;
    font-size: 0.9rem;
    color: #4c0519;
    line-height: 1.55;
    white-space: pre-wrap;
}

.viewer-excerpt {
    font-style: italic;
    color: #475467;
    margin: 0;
    padding: 14px 18px;
    border-left: 3px solid #5c0a18;
    background: #fdfafb;
    border-radius: 0 8px 8px 0;
    font-size: 0.96rem;
    line-height: 1.65;
}

.viewer-cover-img {
    width: auto;
    max-width: 100%;
    max-height: 460px;
    height: auto;
    object-fit: contain;
    display: block;
    margin: 0 auto;
    border-radius: 10px;
    background: transparent;
    border: none;
}

.viewer-html-body {
    font-family: 'DM Sans', sans-serif !important;
    font-size: 1.05rem !important;
    line-height: 1.75 !important;
    color: #1f2937 !important;
    max-width: 72ch;
    text-align: justify;
    text-justify: inter-word;
}

.viewer-html-body :deep(p),
.viewer-html-body :deep(div) {
    margin: 0 !important;
    padding: 0 !important;
    line-height: inherit !important;
    min-height: 1.75em;
    text-align: justify;
    text-justify: inter-word;
}

.edit-composer-shell {
    display: flex;
    flex-direction: column;
    gap: 18px;
    background: #ffffff;
    border: 1px solid #5c0a18;
    border-radius: 12px;
    padding: 24px 28px;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04);
}

.edit-category-dropdown-wrap {
    max-width: 280px;
}

.edit-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.edit-field label {
    font-size: 0.78rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #475467;
}

.edit-input {
    width: 100%;
    box-sizing: border-box;
    padding: 11px 14px;
    border: 1.5px solid #d0d5dd;
    border-radius: 10px;
    font-size: 0.92rem;
    font-family: 'DM Sans', sans-serif;
    color: #101828;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.edit-autoresize {
    resize: none;
    overflow: hidden;
    line-height: 1.45;
}

.edit-input:hover {
    border-color: #98a2b3;
}

.edit-input:focus {
    border-color: #5c0a18;
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12);
}

.edit-headline-input {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-weight: 700;
    font-size: 1.25rem;
    line-height: 1.35;
    padding: 14px 16px;
}

.edit-cover-box {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    border: 1.5px dashed #d0d5dd;
    border-radius: 10px;
    padding: 14px 16px;
    background: #fafbfc;
}

.edit-cover-thumb {
    width: 96px;
    height: 72px;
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
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.edit-editor-box:hover {
    border-color: #98a2b3;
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

.edit-rich-body :deep(p),
.edit-rich-body :deep(div) {
    margin: 0 !important;
    padding: 0 !important;
    line-height: inherit !important;
    min-height: 1.75em;
    text-align: justify;
    text-justify: inter-word;
}

.edit-rich-body :deep(h2),
.viewer-html-body :deep(h2) {
    font-size: 1.4rem !important;
    font-weight: 700 !important;
    line-height: 1.3 !important;
    margin: 1.2em 0 0.5em !important;
}

.edit-rich-body :deep(h3),
.viewer-html-body :deep(h3) {
    font-size: 1.2rem !important;
    font-weight: 700 !important;
    line-height: 1.35 !important;
    margin: 1em 0 0.45em !important;
}

.edit-rich-body :deep(blockquote),
.viewer-html-body :deep(blockquote) {
    border-left: 3px solid #5c0a18 !important;
    padding: 10px 16px !important;
    font-style: italic !important;
    color: #475467 !important;
    margin: 14px 0 !important;
    background-color: #fafbfc !important;
    border-radius: 0 6px 6px 0 !important;
}

.edit-rich-body :deep(ul),
.viewer-html-body :deep(ul) {
    list-style-type: disc !important;
    list-style-position: outside !important;
    padding-left: 28px !important;
    margin: 10px 0 14px !important;
}

.edit-rich-body :deep(ul ul),
.viewer-html-body :deep(ul ul) {
    list-style-type: circle !important;
    margin: 4px 0 !important;
}

.edit-rich-body :deep(ul ul ul),
.viewer-html-body :deep(ul ul ul) {
    list-style-type: square !important;
}

.edit-rich-body :deep(ol),
.viewer-html-body :deep(ol) {
    list-style-type: decimal !important;
    list-style-position: outside !important;
    padding-left: 28px !important;
    margin: 10px 0 14px !important;
}

.edit-rich-body :deep(ol ol),
.viewer-html-body :deep(ol ol) {
    list-style-type: lower-alpha !important;
    margin: 4px 0 !important;
}

.edit-rich-body :deep(ol ol ol),
.viewer-html-body :deep(ol ol ol) {
    list-style-type: lower-roman !important;
}

.edit-rich-body :deep(ol[type="a"]),
.viewer-html-body :deep(ol[type="a"]) {
    list-style-type: lower-alpha !important;
}

.edit-rich-body :deep(ol[type="A"]),
.viewer-html-body :deep(ol[type="A"]) {
    list-style-type: upper-alpha !important;
}

.edit-rich-body :deep(ol[type="i"]),
.viewer-html-body :deep(ol[type="i"]) {
    list-style-type: lower-roman !important;
}

.edit-rich-body :deep(ol[type="I"]),
.viewer-html-body :deep(ol[type="I"]) {
    list-style-type: upper-roman !important;
}

.edit-rich-body :deep(li),
.viewer-html-body :deep(li) {
    display: list-item !important;
    list-style: inherit !important;
    margin-bottom: 5px !important;
    text-align: left !important;
}

.edit-rich-body :deep(li > p),
.edit-rich-body :deep(li > div),
.viewer-html-body :deep(li > p),
.viewer-html-body :deep(li > div) {
    margin: 0 !important;
    padding: 0 !important;
    min-height: 0 !important;
    text-align: left !important;
}

.edit-rich-body :deep(strong),
.edit-rich-body :deep(b),
.viewer-html-body :deep(strong),
.viewer-html-body :deep(b) {
    font-weight: 700 !important;
}

.edit-rich-body :deep(em),
.edit-rich-body :deep(i),
.viewer-html-body :deep(em),
.viewer-html-body :deep(i) {
    font-style: italic !important;
}

.edit-rich-body :deep(u),
.viewer-html-body :deep(u) {
    text-decoration: underline !important;
}

.edit-rich-body :deep(s),
.edit-rich-body :deep(del),
.edit-rich-body :deep(strike),
.viewer-html-body :deep(s),
.viewer-html-body :deep(del) {
    text-decoration: line-through !important;
}

.edit-rich-body :deep(sub),
.viewer-html-body :deep(sub) {
    vertical-align: sub !important;
    font-size: 0.78em !important;
}

.edit-rich-body :deep(sup),
.viewer-html-body :deep(sup) {
    vertical-align: super !important;
    font-size: 0.78em !important;
}

.edit-rich-body :deep(hr),
.viewer-html-body :deep(hr) {
    border: none !important;
    border-top: 1px solid #d0d5dd !important;
    margin: 16px 0 !important;
}

.edit-rich-body :deep(a),
.viewer-html-body :deep(a) {
    color: #5c0a18 !important;
    text-decoration: underline !important;
}

.edit-rich-body :deep(*),
.viewer-html-body :deep(*) {
    font-family: 'DM Sans', sans-serif !important;
    color: inherit !important;
    background-color: transparent !important;
}

.edit-rich-body :deep(:is(h1, h2, h3, h4)),
.edit-rich-body :deep(:is(h1, h2, h3, h4) *),
.viewer-html-body :deep(:is(h1, h2, h3, h4)),
.viewer-html-body :deep(:is(h1, h2, h3, h4) *) {
    font-family: 'Merriweather', Georgia, serif !important;
    color: #101828 !important;
}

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

.btn-act.primary {
    background: #5c0a18;
    color: #ffffff;
    border-color: #5c0a18;
    box-shadow: 0 2px 6px rgba(92, 10, 24, 0.22);
}

.btn-act.primary:hover:not(:disabled) {
    background: #780c1a;
    border-color: #780c1a;
    color: #ffffff;
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(92, 10, 24, 0.30);
}

.btn-act.danger {
    color: #b42318;
    border-color: #fecaca;
    background: #fef2f2;
}

.btn-act.danger:hover:not(:disabled) {
    background: #fee2e2;
    border-color: #d92d20;
    color: #991b1b;
}

.btn-act:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.viewer-sub-date-mobile {
    display: none;
}

.viewer-staffer-stats-desktop {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

@media (max-width: 768px) {
    .modal-overlay {
        padding: 0 !important;
    }

    .modal-card-wide,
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
    .viewer-modal-card .viewer-staffer-stats-desktop {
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

    .viewer-headline {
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

    .edit-composer-shell {
        border: none !important;
        border-radius: 0 !important;
        padding: 0 !important;
        background: transparent !important;
        box-shadow: none !important;
    }

    .edit-category-dropdown-wrap {
        max-width: 100%;
    }

    .edit-cover-box {
        flex-wrap: nowrap;
        padding: 10px 12px;
        gap: 12px;
    }

    .edit-cover-thumb {
        width: 76px;
        height: 58px;
        flex-shrink: 0;
    }

    .viewer-modal-foot.is-empty-mobile {
        display: none !important;
    }

    .viewer-modal-foot {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr);
        padding: 12px 16px;
        flex-shrink: 0;
    }

    .edit-modal-foot {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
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
        padding: 10px 8px;
        font-size: 0.78rem;
        white-space: nowrap;
    }
}
</style>
