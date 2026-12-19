<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router';
import PortalLayout from '../layouts/PortalLayout.vue';
import ArticleRichToolbar from './ArticleRichToolbar.vue';
import LensDropdown from './LensDropdown.vue';
import {
    getOfficerWriteArticle,
    saveOfficerArticle,
    deleteOfficerDraft,
    getStafferSubmitArticle,
    saveStafferArticle,
    deleteStafferDraft,
} from '../services/api.js';
import { formatContentForEditor, sanitizeRichArticleHtml } from '../utils/articleContent.js';
import {
    handleRichEditorKeydown,
    handleRichEditorPaste,
    normalizePlainTextPaste,
    stripForeignStylesInEditor,
} from '../utils/richEditor.js';
import { confirmAction, showToast } from '../utils/modal.js';
import { ARTICLE_COVER_MAX_MB } from '../utils/validation.js';
import { prepareImageForUpload, buildUploadFilename } from '../utils/imageCompressor.js';
import { currentUser } from '../stores/auth.js';
import '../assets/css/shared-submit-article.css';

const props = defineProps({
    mode: {
        type: String,
        default: 'officer', // 'officer' | 'staffer'
    },
});

const router = useRouter();
const route = useRoute();

const isOfficer = computed(() => props.mode === 'officer');

// Tabs ('write' | 'drafts')
const activeTab = ref('write');

// Loaded reference data
const isLoading = ref(true);
const isSubmitting = ref(false);
const submittingAction = ref('');
const categories = ref([]);
const usersList = ref([]);
const drafts = ref([]);
const brokenDraftImages = ref({});

function markDraftImageBroken(id) {
    if (!id) return;
    brokenDraftImages.value = { ...brokenDraftImages.value, [id]: true };
}

// Manuscript state
const editingDraftId = ref(null);
const editingDraftRemarks = ref('');
const title = ref('');
const categoryId = ref('');
const excerpt = ref('');
const bodyHtml = ref('');

// Author(s) state
const selectedAuthorIds = ref([]);
const coAuthorPick = ref('');

// Cover photo studio state
const OTHER_CREDIT_VALUE = '__other__';
const coverFile = ref(null);
const coverPreview = ref('');
const coverTitle = ref('');
const coverFileSize = ref('');
const coverUploaderId = ref('');
const coverCreditCustom = ref('');
const isEditingCoverTitle = ref(false);
const removeCover = ref(false);
const isPreparingCover = ref(false);

// Element refs
const headlineBoxRef = ref(null);
const headlineInput = ref(null);
const categoryRowRef = ref(null);
const excerptBoxRef = ref(null);
const excerptInput = ref(null);
const bodyBoxRef = ref(null);
const editorRef = ref(null);
const toolbarRef = ref(null);
const coverInputRef = ref(null);
const coverTitleInputRef = ref(null);
const coverCreditBoxRef = ref(null);
const coverCreditCustomRef = ref(null);

// Inline field validation messages + shake flags
const fieldErrors = ref({
    title: '',
    category: '',
    excerpt: '',
    photoCredit: '',
    body: '',
});

const shakingFields = ref({
    title: false,
    category: false,
    excerpt: false,
    photoCredit: false,
    body: false,
});

let shakeTimer = null;

function clearFieldValidation() {
    fieldErrors.value = { title: '', category: '', excerpt: '', photoCredit: '', body: '' };
    shakingFields.value = { title: false, category: false, excerpt: false, photoCredit: false, body: false };
}

function triggerFieldShake(keys) {
    if (shakeTimer) clearTimeout(shakeTimer);
    keys.forEach((k) => {
        shakingFields.value[k] = false;
    });
    nextTick(() => {
        keys.forEach((k) => {
            shakingFields.value[k] = true;
        });
        shakeTimer = setTimeout(() => {
            keys.forEach((k) => {
                shakingFields.value[k] = false;
            });
        }, 420);
    });
}

const primaryTabLabel = computed(() => (isOfficer.value ? 'Publish' : 'Write Article'));
const primaryActionLabel = computed(() => (isOfficer.value ? 'Publish Article' : 'Submit for Review'));
const pageHeading = computed(() => (isOfficer.value ? 'Write / Publish Article' : 'Submit Article'));

const defaultUserId = computed(() => {
    const id = currentUser?.id ? Number(currentUser.id) : null;
    if (id && usersList.value.some((u) => Number(u.id) === id)) {
        return id;
    }
    return usersList.value[0]?.id ? Number(usersList.value[0].id) : null;
});

const categoryOptions = computed(() =>
    categories.value.map((cat) => ({
        value: cat.id,
        label: cat.name,
    }))
);

const userNameOptions = computed(() =>
    usersList.value.map((u) => ({
        value: u.id,
        label: u.name,
    }))
);

const photoCreditOptions = computed(() => [
    ...userNameOptions.value,
    { value: OTHER_CREDIT_VALUE, label: 'Others (External Source)' },
]);

const isOtherPhotoCredit = computed(() => coverUploaderId.value === OTHER_CREDIT_VALUE);

const primaryAuthorId = computed({
    get() {
        return selectedAuthorIds.value[0] || defaultUserId.value || '';
    },
    set(val) {
        const nextId = Number(val);
        if (!nextId) return;
        const coAuthors = selectedAuthorIds.value
            .slice(1)
            .filter((id) => Number(id) !== nextId);
        selectedAuthorIds.value = [nextId, ...coAuthors];
    },
});

const selectedAuthorObjects = computed(() => {
    return selectedAuthorIds.value
        .map((id) => usersList.value.find((u) => Number(u.id) === Number(id)))
        .filter(Boolean);
});

const availableCoAuthorOptions = computed(() => {
    return usersList.value
        .filter((u) => !selectedAuthorIds.value.some((id) => Number(id) === Number(u.id)))
        .map((u) => ({
            value: u.id,
            label: u.name,
        }));
});

function addCoAuthor(val) {
    const picked = Number(val ?? coAuthorPick.value);
    if (!picked) return;
    if (!selectedAuthorIds.value.some((id) => Number(id) === picked)) {
        selectedAuthorIds.value = [...selectedAuthorIds.value, picked];
    }
    coAuthorPick.value = '';
}

function removeAuthor(idToRemove) {
    if (selectedAuthorIds.value.length <= 1) return;
    if (!isOfficer.value && Number(idToRemove) === Number(currentUser?.id)) return;
    selectedAuthorIds.value = selectedAuthorIds.value.filter((id) => Number(id) !== Number(idToRemove));
}

function extractPlainText(html) {
    return String(html || '')
        .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;|&#160;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0?39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

const plainBodyText = computed(() => extractPlainText(bodyHtml.value));
const currentWords = computed(() => (plainBodyText.value ? plainBodyText.value.split(' ').filter(Boolean).length : 0));
const currentChars = computed(() => plainBodyText.value.length);
const readMinutes = computed(() => (currentWords.value === 0 ? 0 : Math.max(1, Math.ceil(currentWords.value / 200))));

function syncEditorContent() {
    if (editorRef.value) {
        stripForeignStylesInEditor(editorRef.value);
        bodyHtml.value = editorRef.value.innerHTML;
        if (fieldErrors.value.body && currentWords.value > 0) {
            fieldErrors.value.body = '';
        }
        toolbarRef.value?.updateToolbarStates?.();
    }
}

function autoResizeHeadline() {
    if (!headlineInput.value) return;
    headlineInput.value.style.height = 'auto';
    headlineInput.value.style.height = `${Math.min(160, Math.max(44, headlineInput.value.scrollHeight))}px`;
}

function onHeadlineEnter() {
    if (excerptInput.value) {
        excerptInput.value.focus();
    } else {
        editorRef.value?.focus();
    }
}

/**
 * Insert normalized plain text at current selection inside standard inputs/textareas
 * so pasted copy with foreign line breaks, non-breaking spaces, or tabs stays tidy.
 */
function pasteIntoPlainModel(e, modelRef, { singleLine = false, maxLength = 255, afterInsert = null } = {}) {
    e.preventDefault();
    const clipboardData = e.clipboardData || window.clipboardData;
    const rawText = clipboardData?.getData('text/plain') || '';
    const cleanChunk = normalizePlainTextPaste(rawText, { singleLine });
    const el = e.target;

    if (!el || typeof el.selectionStart !== 'number') {
        modelRef.value = `${modelRef.value || ''}${cleanChunk}`.slice(0, maxLength);
        afterInsert?.();
        return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd ?? start;
    const current = String(modelRef.value || '');
    const merged = (current.slice(0, start) + cleanChunk + current.slice(end)).slice(0, maxLength);
    modelRef.value = merged;

    nextTick(() => {
        const nextPos = Math.min(start + cleanChunk.length, merged.length);
        try {
            el.setSelectionRange(nextPos, nextPos);
        } catch {}
        afterInsert?.();
    });
}

function onHeadlinePaste(e) {
    pasteIntoPlainModel(e, title, {
        singleLine: true,
        maxLength: 255,
        afterInsert: () => {
            autoResizeHeadline();
            if (title.value.trim()) fieldErrors.value.title = '';
        },
    });
}

function onExcerptPaste(e) {
    pasteIntoPlainModel(e, excerpt, {
        singleLine: false,
        maxLength: 255,
        afterInsert: () => {
            if (excerpt.value.trim()) fieldErrors.value.excerpt = '';
        },
    });
}

function onCoverTitlePaste(e) {
    pasteIntoPlainModel(e, coverTitle, {
        singleLine: true,
        maxLength: 255,
    });
}

function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

let activeCoverObjectUrl = '';
let inFlightCoverPrep = null;

function setCoverPreviewFromFile(file) {
    if (activeCoverObjectUrl) {
        URL.revokeObjectURL(activeCoverObjectUrl);
        activeCoverObjectUrl = '';
    }
    if (file) {
        activeCoverObjectUrl = URL.createObjectURL(file);
        coverPreview.value = activeCoverObjectUrl;
    }
}

async function processCoverFile(file) {
    if (!file) return;
    isPreparingCover.value = true;

    // Let the browser paint the "Uploading photo..." state before heavy canvas work begins
    await new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
            setTimeout(resolve, 0);
        }
    });

    const prepPromise = prepareImageForUpload(file);
    inFlightCoverPrep = prepPromise;

    let result;
    try {
        result = await prepPromise;
    } finally {
        if (inFlightCoverPrep === prepPromise) {
            inFlightCoverPrep = null;
            isPreparingCover.value = false;
        }
    }

    // Ignore stale result if user selected another image or cleared the cover mid-upload
    if (inFlightCoverPrep !== null && inFlightCoverPrep !== prepPromise) {
        return;
    }

    if (!result?.ok || !result.file) {
        showToast(result?.error || 'Invalid image file.', 'error');
        if (coverInputRef.value) coverInputRef.value.value = '';
        return;
    }

    const readyFile = result.file;
    const baseName = readyFile.name.replace(/\.[^/.]+$/, '').trim() || readyFile.name;
    coverFile.value = readyFile;
    coverTitle.value = baseName;
    coverFileSize.value = formatFileSize(readyFile.size);
    isEditingCoverTitle.value = false;
    removeCover.value = false;
    fieldErrors.value.photoCredit = '';
    setCoverPreviewFromFile(readyFile);
}

function onCoverFileChange(e) {
    const file = e.target?.files?.[0];
    if (file) processCoverFile(file);
}

function onCoverDrop(e) {
    e.preventDefault();
    if (isPreparingCover.value) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) processCoverFile(file);
}

function toggleEditCoverTitle() {
    isEditingCoverTitle.value = !isEditingCoverTitle.value;
    if (isEditingCoverTitle.value) {
        nextTick(() => {
            coverTitleInputRef.value?.focus();
            coverTitleInputRef.value?.select();
        });
    }
}

function clearCoverSelection() {
    inFlightCoverPrep = null;
    isPreparingCover.value = false;
    if (activeCoverObjectUrl) {
        URL.revokeObjectURL(activeCoverObjectUrl);
        activeCoverObjectUrl = '';
    }
    coverFile.value = null;
    coverPreview.value = '';
    coverTitle.value = '';
    coverFileSize.value = '';
    isEditingCoverTitle.value = false;
    removeCover.value = true;
    if (coverInputRef.value) {
        coverInputRef.value.value = '';
    }
}

async function switchTab(targetTab) {
    if (targetTab === activeTab.value) return;

    if (activeTab.value === 'write' && targetTab === 'drafts' && hasUnsavedChanges()) {
        const decision = await promptUnsavedDraft();
        if (decision === 'cancel') return;
        if (decision === 'save') {
            await handleSubmit('draft');
            return;
        }
        if (decision === 'discard') {
            resetComposer();
        }
    }

    activeTab.value = targetTab;
    if (targetTab === 'write') {
        nextTick(() => {
            autoResizeHeadline();
            toolbarRef.value?.updateToolbarStates?.();
        });
    }
}

const draftSnapshot = ref(null);

const unsavedPromptOpen = ref(false);
let unsavedPromptResolver = null;

function promptUnsavedDraft() {
    return new Promise((resolve) => {
        unsavedPromptResolver = resolve;
        unsavedPromptOpen.value = true;
    });
}

function resolveUnsavedPrompt(choice = 'cancel') {
    unsavedPromptOpen.value = false;
    const resolver = unsavedPromptResolver;
    unsavedPromptResolver = null;
    if (resolver) resolver(choice);
}

function handleUnsavedKeydown(e) {
    if (e.key === 'Escape' && unsavedPromptOpen.value) {
        e.stopPropagation();
        resolveUnsavedPrompt('cancel');
    }
}

function captureComposerSnapshot() {
    const rawBody = String(editorRef.value?.innerHTML ?? bodyHtml.value ?? '');
    const cleanedBody = sanitizeRichArticleHtml(rawBody);
    const normalizedBody = extractPlainText(cleanedBody).length > 0 ? cleanedBody.trim() : '';
    return JSON.stringify({
        title: title.value.trim(),
        categoryId: String(categoryId.value || ''),
        excerpt: excerpt.value.trim(),
        bodyHtml: normalizedBody,
        authorIds: selectedAuthorIds.value.map((id) => Number(id)),
        coverTitle: coverTitle.value.trim(),
        coverUploaderId: String(coverUploaderId.value || ''),
        coverCreditCustom: coverCreditCustom.value.trim(),
        removeCover: Boolean(removeCover.value),
        hasNewCoverFile: Boolean(coverFile.value),
    });
}

function hasUnsavedDraftChanges() {
    if (!draftSnapshot.value) return false;
    return captureComposerSnapshot() !== draftSnapshot.value;
}

function hasUnsavedChanges() {
    if (isLoading.value) return false;
    if (editingDraftId.value) {
        return hasUnsavedDraftChanges();
    }
    const rawBody = String(editorRef.value?.innerHTML ?? bodyHtml.value ?? '');
    const hasBodyText = extractPlainText(rawBody).length > 0;
    const hasCustomCoAuthors = selectedAuthorIds.value.length > 1;
    const hasChangedPrimaryAuthor = Boolean(
        isOfficer.value &&
        defaultUserId.value &&
        selectedAuthorIds.value[0] &&
        Number(selectedAuthorIds.value[0]) !== Number(defaultUserId.value)
    );
    return Boolean(
        title.value.trim() ||
        excerpt.value.trim() ||
        hasBodyText ||
        coverFile.value ||
        coverPreview.value ||
        hasCustomCoAuthors ||
        hasChangedPrimaryAuthor
    );
}

function handleBeforeUnload(e) {
    if (!isSubmitting.value && hasUnsavedChanges()) {
        e.preventDefault();
        e.returnValue = '';
    }
}

async function populateFromDraft(draft, { skipUnsavedCheck = false } = {}) {
    if (!draft) return;

    if (!skipUnsavedCheck && String(editingDraftId.value || '') !== String(draft.id) && hasUnsavedChanges()) {
        const decision = await promptUnsavedDraft();
        if (decision === 'cancel') return;
        if (decision === 'save') {
            const saved = await handleSubmit('draft', { skipPostSaveReload: true });
            if (!saved) return;
        }
    }

    let fullDraft = draft;
    if (!draft.content && draft.id) {
        try {
            const detailRes = isOfficer.value
                ? await getOfficerWriteArticle(draft.id)
                : await getStafferSubmitArticle(draft.id);
            if (detailRes?.editingDraft) {
                fullDraft = detailRes.editingDraft;
                draft.content = fullDraft.content || '';
            }
        } catch (err) {
            console.error('Failed to load draft body:', err);
        }
    }

    editingDraftId.value = fullDraft.id;
    editingDraftRemarks.value = fullDraft.remarks || '';
    title.value = fullDraft.title || '';
    categoryId.value = fullDraft.category_id || '';
    excerpt.value = fullDraft.excerpt || '';
    bodyHtml.value = formatContentForEditor(fullDraft.content || '');

    if (Array.isArray(fullDraft.authorIds) && fullDraft.authorIds.length > 0) {
        const mappedIds = fullDraft.authorIds.map((id) => Number(id));
        if (!isOfficer.value && defaultUserId.value) {
            const coAuthors = mappedIds.filter((id) => id !== Number(defaultUserId.value));
            selectedAuthorIds.value = [Number(defaultUserId.value), ...coAuthors];
        } else {
            selectedAuthorIds.value = mappedIds;
        }
    } else if (defaultUserId.value) {
        selectedAuthorIds.value = [defaultUserId.value];
    }

    coverPreview.value = fullDraft.image || '';
    coverTitle.value = fullDraft.coverTitle || '';
    if (fullDraft.coverCredit && String(fullDraft.coverCredit).trim()) {
        coverUploaderId.value = OTHER_CREDIT_VALUE;
        coverCreditCustom.value = String(fullDraft.coverCredit).trim();
    } else {
        coverUploaderId.value = fullDraft.coverUploaderId || '';
        coverCreditCustom.value = '';
    }
    coverFile.value = null;
    coverFileSize.value = '';
    isEditingCoverTitle.value = false;
    removeCover.value = false;

    clearFieldValidation();
    activeTab.value = 'write';

    nextTick(() => {
        if (editorRef.value) {
            editorRef.value.innerHTML = bodyHtml.value;
        }
        autoResizeHeadline();
        syncEditorContent();
        draftSnapshot.value = captureComposerSnapshot();
    });

    if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function resetComposer() {
    editingDraftId.value = null;
    editingDraftRemarks.value = '';
    draftSnapshot.value = null;
    title.value = '';
    categoryId.value = '';
    excerpt.value = '';
    bodyHtml.value = '';
    selectedAuthorIds.value = defaultUserId.value ? [defaultUserId.value] : [];
    coAuthorPick.value = '';
    inFlightCoverPrep = null;
    isPreparingCover.value = false;
    coverFile.value = null;
    coverPreview.value = '';
    coverTitle.value = '';
    coverFileSize.value = '';
    coverUploaderId.value = '';
    coverCreditCustom.value = '';
    isEditingCoverTitle.value = false;
    removeCover.value = false;
    clearFieldValidation();
    if (editorRef.value) {
        editorRef.value.innerHTML = '';
    }
    if (coverInputRef.value) {
        coverInputRef.value.value = '';
    }
    nextTick(() => {
        autoResizeHeadline();
    });
}

async function loadWorkspace(draftId = null) {
    isLoading.value = true;
    try {
        const targetDraftId = draftId || route.query.draft_id || route.query.id || null;
        const data = isOfficer.value
            ? await getOfficerWriteArticle(targetDraftId)
            : await getStafferSubmitArticle(targetDraftId);

        categories.value = Array.isArray(data?.categories) ? data.categories : [];
        usersList.value = Array.isArray(data?.users) ? data.users : [];
        const rawDrafts = Array.isArray(data?.drafts) ? data.drafts : [];
        drafts.value = isOfficer.value
            ? rawDrafts
            : rawDrafts.filter((d) => {
                const statusLower = String(d?.status || '').trim().toLowerCase();
                const hasRemarks = Boolean(String(d?.remarks || '').trim());
                return !d?.isForRevision && !hasRemarks && !statusLower.includes('revision');
            });

        if (selectedAuthorIds.value.length === 0 && defaultUserId.value) {
            selectedAuthorIds.value = [defaultUserId.value];
        }

        if (data?.editingDraft) {
            await populateFromDraft(data.editingDraft, { skipUnsavedCheck: true });
        } else {
            if (route.query.tab === 'drafts') {
                activeTab.value = 'drafts';
            }
        }
    } catch (err) {
        console.error('Failed to load article composer:', err);
        const msg = err?.response?.data?.message || 'Could not load categories and drafts.';
        showToast(msg, 'error');
        const status = err?.response?.status;
        if (!draftId && (route.query.draft_id || route.query.id) && (status === 403 || status === 404)) {
            router.replace({ path: route.path, query: {} }).catch(() => {});
            const fallbackData = isOfficer.value
                ? await getOfficerWriteArticle(null).catch(() => null)
                : await getStafferSubmitArticle(null).catch(() => null);
            if (fallbackData) {
                categories.value = Array.isArray(fallbackData.categories) ? fallbackData.categories : [];
                usersList.value = Array.isArray(fallbackData.users) ? fallbackData.users : [];
                drafts.value = Array.isArray(fallbackData.drafts) ? fallbackData.drafts : [];
            }
        }
    } finally {
        isLoading.value = false;
        nextTick(() => {
            autoResizeHeadline();
        });
    }
}

async function handleSubmit(actionType, { startNewAfter = false, leaveAfterSave = false, skipPostSaveReload = false } = {}) {
    if (isSubmitting.value) return false;
    syncEditorContent();

    const isDraft = actionType === 'draft';
    const trimmedTitle = title.value.trim();
    const trimmedExcerpt = excerpt.value.trim();
    const cleanedBody = sanitizeRichArticleHtml(bodyHtml.value);
    const hasBodyWords = extractPlainText(cleanedBody).length > 0;

    const hasCoverPhoto = Boolean((coverPreview.value || coverFile.value) && !removeCover.value);
    let photoCreditError = '';
    if (!isDraft && hasCoverPhoto) {
        if (!coverUploaderId.value) {
            photoCreditError = 'Please select a photo credit.';
        } else if (isOtherPhotoCredit.value && !coverCreditCustom.value.trim()) {
            photoCreditError = 'Please cite the external photo source.';
        }
    }

    fieldErrors.value = {
        title: !trimmedTitle ? 'Please enter an article headline.' : '',
        category: !categoryId.value ? 'Please select a section category.' : '',
        excerpt: !isDraft && !trimmedExcerpt ? 'Please enter a brief excerpt.' : '',
        photoCredit: photoCreditError,
        body: !isDraft && !hasBodyWords ? 'Please write the article body before publishing.' : '',
    };

    const invalidKeys = Object.entries(fieldErrors.value)
        .filter(([, msg]) => Boolean(msg))
        .map(([key]) => key);

    if (invalidKeys.length > 0) {
        activeTab.value = 'write';
        nextTick(() => {
            triggerFieldShake(invalidKeys);

            const firstInvalidEl = fieldErrors.value.title
                ? headlineBoxRef.value
                : fieldErrors.value.category
                    ? categoryRowRef.value
                    : fieldErrors.value.excerpt
                        ? excerptBoxRef.value
                        : fieldErrors.value.photoCredit
                            ? coverCreditBoxRef.value
                            : bodyBoxRef.value;

            firstInvalidEl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });

            if (fieldErrors.value.title) headlineInput.value?.focus?.();
            else if (fieldErrors.value.excerpt) excerptInput.value?.focus?.();
            else if (fieldErrors.value.photoCredit && isOtherPhotoCredit.value) coverCreditCustomRef.value?.focus?.();
            else if (fieldErrors.value.body) editorRef.value?.focus?.();
        });

        return false;
    }

    if (!isDraft) {
        const confirmed = await confirmAction({
            title: isOfficer.value ? 'Publish Article Immediately?' : 'Submit Article for Review?',
            message: isOfficer.value
                ? `"${trimmedTitle}" will be published live immediately.`
                : `"${trimmedTitle}" will be queued for Officer review.`,
            confirmText: primaryActionLabel.value,
            cancelText: 'Cancel',
            type: 'maroon',
        });
        if (!confirmed) return false;
    }

    isSubmitting.value = true;
    submittingAction.value = isDraft ? 'draft' : 'primary';
    try {
        const formData = new FormData();
        formData.append('title', trimmedTitle);
        formData.append('category_id', String(categoryId.value));
        formData.append('excerpt', trimmedExcerpt);
        formData.append('content', cleanedBody);
        formData.append('status', isDraft ? 'Draft' : (isOfficer.value ? 'Published' : 'Pending Review'));
        formData.append('action', isDraft ? 'draft' : (isOfficer.value ? 'publish' : 'submit'));
        if (editingDraftId.value) {
            formData.append('article_id', String(editingDraftId.value));
        }

        const authorsToSend = selectedAuthorIds.value.length > 0
            ? selectedAuthorIds.value
            : (defaultUserId.value ? [defaultUserId.value] : []);
        authorsToSend.forEach((id) => {
            formData.append('author_ids[]', String(id));
        });

        if (coverPreview.value || coverFile.value) {
            if (isOtherPhotoCredit.value) {
                formData.append('cover_credit', coverCreditCustom.value.trim());
            } else {
                if (coverUploaderId.value) {
                    formData.append('cover_uploader_id', String(coverUploaderId.value));
                }
                formData.append('cover_credit', '');
            }
            if (coverTitle.value.trim()) {
                formData.append('cover_title', coverTitle.value.trim());
            }
        }

        // Wait for any in-flight large-image optimization before building FormData
        if (inFlightCoverPrep) {
            await inFlightCoverPrep;
        }

        if (coverFile.value) {
            const uploadName = buildUploadFilename(coverFile.value, coverTitle.value);
            formData.append('cover_image', coverFile.value, uploadName);
        } else if (removeCover.value) {
            formData.append('remove_cover', '1');
        }

        const res = isOfficer.value
            ? await saveOfficerArticle(formData)
            : await saveStafferArticle(formData);

        showToast(res?.message || (isDraft ? 'Draft saved.' : 'Article saved successfully.'), 'success');

        if (isDraft) {
            if (leaveAfterSave) {
                resetComposer();
                return true;
            }
            if (skipPostSaveReload) {
                if (res?.article?.id) {
                    editingDraftId.value = res.article.id;
                }
                draftSnapshot.value = captureComposerSnapshot();
                return true;
            }
            if (startNewAfter) {
                resetComposer();
                await loadWorkspace();
                showToast('Draft saved. Started a new blank article.', 'success');
                return true;
            }
            if (res?.article?.id) {
                editingDraftId.value = res.article.id;
            }
            await loadWorkspace(editingDraftId.value);
            activeTab.value = 'drafts';
            return true;
        } else {
            resetComposer();
            await loadWorkspace();
            router.push(isOfficer.value ? '/officer/manage-articles' : '/staffer/my-submissions');
            return true;
        }
    } catch (err) {
        const msg = err?.response?.data?.message || 'Unable to save article. Please check your inputs.';
        showToast(msg, 'error');
        return false;
    } finally {
        isSubmitting.value = false;
        submittingAction.value = '';
    }
}

async function handleNewBlank() {
    if (isSubmitting.value) return;
    if (hasUnsavedChanges()) {
        const decision = await promptUnsavedDraft();
        if (decision === 'cancel') return;
        if (decision === 'save') {
            await handleSubmit('draft', { startNewAfter: true });
            return;
        }
    }
    resetComposer();
    showToast('Started a new blank article.', 'success');
}

async function handleDeleteDraft(draft) {
    const confirmed = await confirmAction({
        title: 'Permanently Delete Draft',
        message: `Permanently delete draft "${draft.title || 'Untitled Draft'}"? This action cannot be undone.`,
        confirmText: 'Permanently Delete',
        cancelText: 'Cancel',
        type: 'danger',
    });
    if (!confirmed) return;

    try {
        if (isOfficer.value) {
            await deleteOfficerDraft(draft.id);
        } else {
            await deleteStafferDraft(draft.id);
        }
        drafts.value = drafts.value.filter(d => String(d.id) !== String(draft.id));
        if (String(editingDraftId.value) === String(draft.id)) {
            resetComposer();
        }
        showToast('Draft permanently deleted.', 'success');
    } catch (err) {
        showToast(err?.response?.data?.message || 'Failed to delete draft.', 'error');
    }
}

onBeforeRouteLeave(async () => {
    if (isSubmitting.value || !currentUser?.id || !hasUnsavedChanges()) {
        return true;
    }
    const decision = await promptUnsavedDraft();
    if (decision === 'cancel') return false;
    if (decision === 'discard') return true;
    if (decision === 'save') {
        const saved = await handleSubmit('draft', { leaveAfterSave: true });
        return Boolean(saved);
    }
    return false;
});

onMounted(() => {
    window.addEventListener('resize', autoResizeHeadline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('keydown', handleUnsavedKeydown);
    loadWorkspace();
});

onUnmounted(() => {
    window.removeEventListener('resize', autoResizeHeadline);
    window.removeEventListener('beforeunload', handleBeforeUnload);
    window.removeEventListener('keydown', handleUnsavedKeydown);
    if (unsavedPromptOpen.value) {
        resolveUnsavedPrompt('cancel');
    }
    if (shakeTimer) clearTimeout(shakeTimer);
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="submit-article-container">
                <div class="page-title-section">
                    <div class="page-header-row">
                        <h1 class="page-title">{{ pageHeading }}</h1>
                    </div>
                </div>

                <!-- Standard Locked Global Tabs: Publish / Write Article & Drafts -->
                <div class="manage-tabs-container submit-tabs-nav" role="tablist" aria-label="Article Views">
                    <button
                        type="button"
                        class="manage-tab-btn submit-tab-btn"
                        :class="{ active: activeTab === 'write' }"
                        role="tab"
                        :aria-selected="activeTab === 'write'"
                        aria-controls="write-view"
                        @click="switchTab('write')"
                    >
                        <i class="fa-solid fa-pen-to-square"></i>
                        <span>{{ primaryTabLabel }}</span>
                    </button>
                    <button
                        type="button"
                        class="manage-tab-btn submit-tab-btn"
                        :class="{ active: activeTab === 'drafts' }"
                        role="tab"
                        :aria-selected="activeTab === 'drafts'"
                        aria-controls="drafts-view"
                        @click="switchTab('drafts')"
                    >
                        <i class="fa-regular fa-folder-open"></i>
                        <span>Drafts</span>
                        <span class="tab-count-badge drafts-tab-badge">{{ drafts.length }}</span>
                    </button>
                </div>

                <div v-if="isLoading" style="padding: 64px 0; text-align: center;">
                    <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
                </div>

                <template v-else>
                    <!-- PUBLISH / WRITE VIEW -->
                    <div
                        v-show="activeTab === 'write'"
                        id="write-view"
                        class="write-view view-container"
                        role="tabpanel"
                    >
                        <div class="writing-canvas-container">
                            <div v-if="editingDraftRemarks" class="draft-remarks-banner" role="status">
                                <i class="fa-solid fa-comment-dots" aria-hidden="true"></i>
                                <div>
                                    <strong>Officer Revision Remarks:</strong>
                                    <span>{{ editingDraftRemarks }}</span>
                                </div>
                            </div>
                            <!-- Headline Box -->
                            <div ref="headlineBoxRef" class="field-error-group">
                                <div
                                    class="headline-box-wrapper"
                                    :class="{
                                        'input-invalid': Boolean(fieldErrors.title),
                                        'is-shaking': shakingFields.title,
                                    }"
                                    @click="headlineInput?.focus()"
                                >
                                    <label for="article-headline" class="excerpt-label">
                                        <i class="fa-solid fa-heading"></i>
                                        <span>Headline <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                    </label>
                                    <textarea
                                        id="article-headline"
                                        ref="headlineInput"
                                        v-model="title"
                                        class="headline-input"
                                        rows="1"
                                        maxlength="255"
                                        placeholder="Write your headline here..."
                                        @input="title = title.replace(/[\r\n]+/g, ' '); autoResizeHeadline(); title.trim() && (fieldErrors.title = '')"
                                        @paste="onHeadlinePaste"
                                        @keydown.enter.prevent="onHeadlineEnter"
                                    ></textarea>
                                    <div class="headline-helper-row">
                                        <span :style="{ color: title.length > 230 ? '#d92d20' : '#667085' }">
                                            {{ title.length }} / 255
                                        </span>
                                    </div>
                                </div>
                                <p v-if="fieldErrors.title" class="field-error-msg" role="alert">
                                    <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                    <span>{{ fieldErrors.title }}</span>
                                </p>
                            </div>

                            <!-- Metadata Stack: Section first, Author(s) directly under Section -->
                            <div class="meta-controls-row">
                                <div ref="categoryRowRef">
                                    <div
                                        class="meta-field-row"
                                        :class="{ 'is-shaking': shakingFields.category }"
                                    >
                                        <span class="category-label">
                                            <i class="fa-solid fa-layer-group"></i>
                                            <span>Section <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                        </span>
                                        <div class="meta-left-group">
                                            <LensDropdown
                                                v-model="categoryId"
                                                :options="categoryOptions"
                                                placeholder="Select category"
                                                :searchable="false"
                                                :invalid="Boolean(fieldErrors.category)"
                                                aria-label="Article section category"
                                                @change="fieldErrors.category = ''"
                                            />
                                        </div>
                                    </div>
                                    <p v-if="fieldErrors.category" class="field-error-msg" style="margin-left: 108px;" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ fieldErrors.category }}</span>
                                    </p>
                                </div>

                                <div class="meta-field-row">
                                    <span class="category-label">
                                        <i class="fa-solid fa-pen-nib"></i>
                                        <span>Author(s)</span>
                                    </span>
                                    <div class="meta-authors-group">
                                        <!-- Searchable Primary Author Selector (Officers) -->
                                        <LensDropdown
                                            v-if="isOfficer && userNameOptions.length > 0"
                                            v-model="primaryAuthorId"
                                            :options="userNameOptions"
                                            placeholder="Select author"
                                            :searchable="true"
                                            search-placeholder="Search author name..."
                                            aria-label="Primary author"
                                        />

                                        <!-- Author Chips (shows co-authors, and primary for Staffer) -->
                                        <div class="author-chips-list">
                                            <template v-for="(authorObj, idx) in selectedAuthorObjects" :key="authorObj.id">
                                                <span
                                                    v-if="!isOfficer || idx > 0"
                                                    class="author-chip"
                                                >
                                                    <span>{{ authorObj.name }}</span>
                                                    <button
                                                        v-if="selectedAuthorIds.length > 1 && (isOfficer || Number(authorObj.id) !== Number(currentUser?.id))"
                                                        type="button"
                                                        class="author-chip-remove"
                                                        title="Remove co-author"
                                                        @click="removeAuthor(authorObj.id)"
                                                    >
                                                        <i class="fa-solid fa-xmark"></i>
                                                    </button>
                                                </span>
                                            </template>
                                        </div>

                                        <!-- Searchable Add Co-author Dropdown -->
                                        <LensDropdown
                                            v-if="availableCoAuthorOptions.length > 0"
                                            v-model="coAuthorPick"
                                            :options="availableCoAuthorOptions"
                                            placeholder="+ Add co-author"
                                            :searchable="true"
                                            search-placeholder="Search co-author name..."
                                            aria-label="Add co-author"
                                            @change="addCoAuthor"
                                        />
                                    </div>
                                </div>
                            </div>

                            <!-- Excerpt Box -->
                            <div ref="excerptBoxRef" class="field-error-group">
                                <div
                                    class="excerpt-box-wrapper"
                                    :class="{
                                        'input-invalid': Boolean(fieldErrors.excerpt),
                                        'is-shaking': shakingFields.excerpt,
                                    }"
                                    @click="excerptInput?.focus()"
                                >
                                    <label for="article-excerpt" class="excerpt-label">
                                        <i class="fa-solid fa-align-left"></i>
                                        <span>Excerpt <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                    </label>
                                    <textarea
                                        id="article-excerpt"
                                        ref="excerptInput"
                                        v-model="excerpt"
                                        class="excerpt-input"
                                        rows="2"
                                        maxlength="255"
                                        placeholder="Write a brief excerpt or teaser..."
                                        @input="excerpt.trim() && (fieldErrors.excerpt = '')"
                                        @paste="onExcerptPaste"
                                    ></textarea>
                                    <div class="excerpt-helper-row">
                                        <span :style="{ color: excerpt.length > 230 ? '#d92d20' : '#667085' }">
                                            {{ excerpt.length }} / 255
                                        </span>
                                    </div>
                                </div>
                                <p v-if="fieldErrors.excerpt" class="field-error-msg" role="alert">
                                    <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                    <span>{{ fieldErrors.excerpt }}</span>
                                </p>
                            </div>

                            <!-- Cover Photo Studio -->
                            <div class="cover-studio-card">
                                <div class="cover-studio-header">
                                    <span class="cover-studio-title">
                                        <i class="fa-solid fa-camera"></i>
                                        <span>Cover Photo (Optional)</span>
                                    </span>
                                    <button
                                        v-if="coverPreview"
                                        type="button"
                                        class="btn-maroon-solid cover-edit-btn"
                                        :disabled="isPreparingCover"
                                        @click="coverInputRef?.click()"
                                    >
                                        <i :class="isPreparingCover ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-arrow-up-from-bracket'"></i>
                                        <template v-if="isPreparingCover">
                                            <span>Uploading...</span>
                                        </template>
                                        <template v-else>
                                            <span class="hidden md:inline">Replace Photo</span>
                                            <span class="md:hidden">Replace</span>
                                        </template>
                                    </button>
                                </div>

                                <input
                                    ref="coverInputRef"
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    style="display: none;"
                                    @change="onCoverFileChange"
                                >

                                <div
                                    v-if="!coverPreview"
                                    class="cover-dropzone-box"
                                    :class="{ 'is-uploading': isPreparingCover }"
                                    role="button"
                                    :tabindex="isPreparingCover ? -1 : 0"
                                    :aria-busy="isPreparingCover ? 'true' : 'false'"
                                    aria-label="Upload cover photo"
                                    @click="!isPreparingCover && coverInputRef?.click()"
                                    @keydown.enter.prevent="!isPreparingCover && coverInputRef?.click()"
                                    @dragover.prevent
                                    @drop="onCoverDrop"
                                >
                                    <template v-if="isPreparingCover">
                                        <div class="cover-dropzone-icon">
                                            <i class="fa-solid fa-spinner fa-spin"></i>
                                        </div>
                                        <div class="cover-dropzone-primary">
                                            Uploading photo...
                                        </div>
                                        <div class="cover-dropzone-sub">
                                            Please wait while we prepare your image preview.
                                        </div>
                                    </template>
                                    <template v-else>
                                        <div class="cover-dropzone-icon">
                                            <i class="fa-solid fa-cloud-arrow-up"></i>
                                        </div>
                                        <div class="cover-dropzone-primary">
                                            Drop photo here, or <span class="cover-browse-link">browse</span>
                                        </div>
                                        <div class="cover-dropzone-sub">
                                            Supports PNG, JPG, or WEBP &bull; Max file size: {{ ARTICLE_COVER_MAX_MB }}MB
                                        </div>
                                    </template>
                                </div>

                                <template v-else>
                                    <div class="cover-preview-stage">
                                        <div class="cover-preview-wrapper">
                                            <img :src="coverPreview" :alt="coverTitle || 'Cover photo preview'" class="cover-preview-img">
                                            <div v-if="isPreparingCover" class="cover-uploading-overlay" role="status" aria-live="polite">
                                                <i class="fa-solid fa-spinner fa-spin"></i>
                                                <span>Uploading photo...</span>
                                            </div>
                                            <button
                                                v-if="!isPreparingCover"
                                                type="button"
                                                class="cover-remove-btn"
                                                title="Remove photo"
                                                aria-label="Remove cover photo"
                                                @click="clearCoverSelection"
                                            >
                                                <i class="fa-solid fa-xmark"></i>
                                            </button>
                                        </div>
                                    </div>

                                    <!-- File Info Bar with Editable File Name / Title -->
                                    <div class="cover-file-info-bar">
                                        <div class="cover-file-left">
                                            <i class="fa-solid fa-file-image" style="color: #5c0a18;"></i>
                                            <span class="cover-file-name">{{ coverTitle || 'Untitled Cover Photo' }}</span>
                                            <span v-if="coverFileSize" class="cover-file-size">&bull; {{ coverFileSize }}</span>
                                        </div>
                                        <button
                                            type="button"
                                            class="btn-maroon-solid cover-edit-btn"
                                            @click="toggleEditCoverTitle"
                                        >
                                            <i :class="isEditingCoverTitle ? 'fa-solid fa-check' : 'fa-solid fa-pen-to-square'"></i>
                                            <span>{{ isEditingCoverTitle ? 'Done' : 'Edit Name' }}</span>
                                        </button>
                                    </div>

                                    <div v-if="isEditingCoverTitle" class="cover-meta-edit-row">
                                        <input
                                            ref="coverTitleInputRef"
                                            v-model="coverTitle"
                                            type="text"
                                            maxlength="255"
                                            class="cover-title-input"
                                            placeholder="Enter photo title / filename..."
                                            @paste="onCoverTitlePaste"
                                            @keydown.enter.prevent="isEditingCoverTitle = false"
                                        >
                                    </div>

                                    <!-- Searchable Photo Credit Dropdown (All Users + Others) -->
                                    <div ref="coverCreditBoxRef" :class="{ 'is-shaking': shakingFields.photoCredit }">
                                        <div class="cover-credit-row">
                                            <label class="cover-credit-label">
                                                <i class="fa-solid fa-user-check"></i>
                                                <span>Photo Credit <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                            </label>
                                            <LensDropdown
                                                v-model="coverUploaderId"
                                                :options="photoCreditOptions"
                                                placeholder="Select credit"
                                                :searchable="true"
                                                search-placeholder="Search creator name or Others..."
                                                :invalid="Boolean(fieldErrors.photoCredit && !isOtherPhotoCredit)"
                                                aria-label="Photo credit creator"
                                                @change="fieldErrors.photoCredit = ''"
                                            />
                                        </div>
                                        <div v-if="isOtherPhotoCredit" class="cover-credit-row mt-2">
                                            <label for="composer-cover-credit-other" class="cover-credit-label">
                                                <i class="fa-solid fa-quote-left"></i>
                                                <span>External Source <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                            </label>
                                            <input
                                                id="composer-cover-credit-other"
                                                ref="coverCreditCustomRef"
                                                v-model="coverCreditCustom"
                                                type="text"
                                                maxlength="255"
                                                class="cover-title-input"
                                                :class="{ 'input-invalid': Boolean(fieldErrors.photoCredit && isOtherPhotoCredit) }"
                                                placeholder="Cite source (e.g., PUP Biñan Office of the Director, Facebook, Unsplash)..."
                                                @input="coverCreditCustom.trim() && (fieldErrors.photoCredit = '')"
                                            >
                                        </div>
                                        <p v-if="fieldErrors.photoCredit" class="field-error-msg mt-1.5" role="alert">
                                            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                            <span>{{ fieldErrors.photoCredit }}</span>
                                        </p>
                                    </div>
                                </template>
                            </div>

                            <!-- Sticky Rich Text Formatting Toolbar -->
                            <ArticleRichToolbar ref="toolbarRef" :target="editorRef" sticky-top="70px" @change="syncEditorContent" />

                            <!-- Rich Text Editor Body -->
                            <div ref="bodyBoxRef" class="field-error-group">
                                <div
                                    class="editor-body-wrapper"
                                    :class="{
                                        'input-invalid': Boolean(fieldErrors.body),
                                        'is-shaking': shakingFields.body,
                                    }"
                                >
                                    <label class="excerpt-label px-4 pt-3.5 pb-1" @click="editorRef?.focus()">
                                        <i class="fa-solid fa-file-lines"></i>
                                        <span>Article Content <span style="color:#dc2626" aria-hidden="true">*</span></span>
                                    </label>
                                    <div
                                        ref="editorRef"
                                        class="rich-editor-content"
                                        contenteditable="true"
                                        data-placeholder="Begin writing your article body here..."
                                        @input="syncEditorContent"
                                        @keyup="syncEditorContent"
                                        @cut="syncEditorContent"
                                        @blur="syncEditorContent"
                                        @keydown="(e) => handleRichEditorKeydown(e, editorRef, syncEditorContent, () => handleSubmit('draft'))"
                                        @paste="(e) => handleRichEditorPaste(e, syncEditorContent, editorRef)"
                                    ></div>
                                </div>
                                <p v-if="fieldErrors.body" class="field-error-msg" role="alert">
                                    <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                    <span>{{ fieldErrors.body }}</span>
                                </p>
                            </div>

                            <!-- Footer Bar: Metrics & Actions -->
                            <div class="editor-footer-bar">
                                <div class="editor-metrics-left">
                                    <span class="metric-pill">
                                        <i class="fa-regular fa-file-word"></i>
                                        <span>{{ currentWords }} {{ currentWords === 1 ? 'word' : 'words' }}</span>
                                    </span>
                                    <span class="metric-pill">
                                        <i class="fa-solid fa-text-width"></i>
                                        <span>{{ currentChars }} characters</span>
                                    </span>
                                    <span class="metric-pill">
                                        <i class="fa-regular fa-clock"></i>
                                        <span>{{ readMinutes }} min read</span>
                                    </span>
                                </div>

                                <div class="editor-actions-right">
                                    <button
                                        v-if="editingDraftId"
                                        type="button"
                                        class="btn-save-draft"
                                        :disabled="isSubmitting"
                                        @click="handleNewBlank"
                                    >
                                        <i class="fa-solid fa-plus"></i>
                                        <span>New Blank</span>
                                    </button>
                                    <button
                                        type="button"
                                        class="btn-save-draft"
                                        :disabled="isSubmitting"
                                        @click="handleSubmit('draft')"
                                    >
                                        <i class="fa-regular fa-floppy-disk"></i>
                                        <span>{{ isSubmitting && submittingAction === 'draft' ? 'Saving…' : 'Save Draft' }}</span>
                                    </button>
                                    <button
                                        type="button"
                                        class="btn-submit-article"
                                        :disabled="isSubmitting"
                                        @click="handleSubmit('primary')"
                                    >
                                        <i :class="isOfficer ? 'fa-solid fa-paper-plane' : 'fa-solid fa-check'"></i>
                                        <span>{{ isSubmitting && submittingAction === 'primary' ? 'Processing…' : primaryActionLabel }}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- DRAFTS VIEW -->
                    <div
                        v-show="activeTab === 'drafts'"
                        id="drafts-view"
                        class="drafts-view view-container"
                        role="tabpanel"
                    >
                        <div class="writing-canvas-container drafts-canvas-container">
                            <div class="drafts-view-container">
                                <div class="drafts-list-container">
                                <div
                                    v-for="draft in drafts"
                                    :key="draft.id"
                                    class="draft-box"
                                    @click="populateFromDraft(draft)"
                                >
                                    <div v-if="draft.image && !brokenDraftImages[draft.id]" class="draft-box-thumb">
                                        <img
                                            :src="draft.image"
                                            :alt="draft.title || 'Draft cover'"
                                            loading="lazy"
                                            decoding="async"
                                            @error="markDraftImageBroken(draft.id)"
                                        >
                                    </div>
                                    <div class="draft-box-content">
                                        <div class="draft-box-meta">
                                            <span class="draft-box-category">{{ draft.category || 'Uncategorized' }}</span>
                                            <span class="draft-box-status">Draft</span>
                                            <span class="draft-box-date">
                                                <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                                Saved {{ draft.date || 'Recently' }}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            class="draft-box-title"
                                            :title="draft.title"
                                            @click.stop="populateFromDraft(draft)"
                                        >
                                            {{ draft.title || 'Untitled Draft' }}
                                        </button>
                                        <p v-if="draft.excerpt" class="draft-box-excerpt">{{ draft.excerpt }}</p>
                                        <div v-if="draft.author" class="draft-box-byline">
                                            <span class="draft-box-author">
                                                <i class="fa-solid fa-pen-nib" aria-hidden="true"></i>
                                                <span>By {{ draft.author }}</span>
                                            </span>
                                        </div>
                                    </div>
                                    <div class="draft-box-actions">
                                        <button
                                            type="button"
                                            class="btn-draft-edit"
                                            @click.stop="populateFromDraft(draft)"
                                        >
                                            <i class="fa-solid fa-pen"></i>
                                            <span>Edit Draft</span>
                                        </button>
                                        <button
                                            type="button"
                                            class="btn-draft-delete"
                                            @click.stop="handleDeleteDraft(draft)"
                                        >
                                            <i class="fa-regular fa-trash-can"></i>
                                            <span>Delete</span>
                                        </button>
                                    </div>
                                </div>

                                    <div v-if="drafts.length === 0" class="empty-drafts-box">
                                        <i class="fa-regular fa-folder-open"></i>
                                        <h3 class="empty-drafts-title">No Drafts Saved</h3>
                                        <p class="empty-drafts-subtitle">Saved drafts will appear here for easy editing.</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </template>
            </div>
        </main>

        <teleport to="body">
            <div
                v-if="unsavedPromptOpen"
                class="global-modal-overlay"
                role="dialog"
                aria-modal="true"
                aria-labelledby="unsaved-draft-modal-title"
                @click.self="resolveUnsavedPrompt('cancel')"
            >
                <div class="global-modal-card unsaved-draft-modal-card">
                    <button
                        type="button"
                        class="logout-modal-close-btn unsaved-draft-close-btn"
                        aria-label="Stay on editor"
                        @click="resolveUnsavedPrompt('cancel')"
                    >
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                    <div class="global-modal-icon-badge maroon">
                        <i class="fa-regular fa-floppy-disk"></i>
                    </div>
                    <h3 id="unsaved-draft-modal-title" class="global-modal-title">Save Draft First?</h3>
                    <p class="global-modal-message">
                        You have unsaved work. Do you want to save it as a draft before leaving?
                    </p>
                    <div class="global-modal-actions unsaved-draft-modal-actions">
                        <button
                            type="button"
                            class="btn-modal-cancel"
                            @click="resolveUnsavedPrompt('discard')"
                        >
                            Discard
                        </button>
                        <button
                            type="button"
                            class="btn-modal-confirm maroon"
                            @click="resolveUnsavedPrompt('save')"
                        >
                            Save Draft
                        </button>
                    </div>
                </div>
            </div>
        </teleport>
    </PortalLayout>
</template>

<style scoped>
:deep(.rich-editor-content),
:deep(.rich-editor-content p),
:deep(.rich-editor-content div),
:deep(.rich-editor-content span),
:deep(.rich-editor-content *) {
    font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
}

:deep(.rich-editor-content :is(h1, h2, h3, h4, h5, h6)),
:deep(.rich-editor-content :is(h1, h2, h3, h4, h5, h6) *) {
    font-family: 'Merriweather', Georgia, serif !important;
}

.draft-remarks-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 16px;
    margin-bottom: 16px;
    border-radius: 12px;
    background: #fffbeb;
    border: 1px solid #fde68a;
    color: #78350f;
    font-size: 0.88rem;
    line-height: 1.45;
}

.draft-remarks-banner i {
    margin-top: 3px;
    color: #b45309;
    flex-shrink: 0;
}

.draft-remarks-banner strong {
    margin-right: 6px;
    color: #92400e;
}

.unsaved-draft-modal-card {
    position: relative;
    max-width: 420px;
}

.unsaved-draft-close-btn {
    position: absolute;
    top: 14px;
    right: 14px;
}

.unsaved-draft-modal-actions {
    display: flex;
    gap: 10px;
    justify-content: center;
}

.unsaved-draft-modal-actions button {
    flex: 1 1 0;
}
</style>
