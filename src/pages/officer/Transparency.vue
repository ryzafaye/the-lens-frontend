<script setup>
import { ref, computed, onMounted } from 'vue';
import PortalLayout from '../../layouts/PortalLayout.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import MobileFilterPopover from '../../components/MobileFilterPopover.vue';
import {
    getOfficerTransparency,
    createOfficerTransparency,
    updateOfficerTransparency,
    deleteOfficerTransparency,
} from '../../services/api.js';
import { confirmAction, showToast } from '../../utils/modal.js';
import { currentUser } from '../../stores/auth.js';
import { getRolePermissions } from '../../utils/permissions.js';
import {
    normalizeSchoolYear,
    suggestDefaultSchoolYear,
    buildSchoolYearOptions,
    parseGoogleDocUrl,
    resolveGoogleDocLinks,
} from '../../utils/googleDocs.js';
import '../../assets/css/executive-transparency.css';

const user = currentUser;
const canManageTransparency = computed(() => {
    return getRolePermissions(user?.role, user?.permissions).canManageTransparency;
});

const isLoading = ref(true);
const records = ref([]);
const searchQuery = ref('');
const selectedYearFilter = ref('all');
const yearFilterDropdownOptions = computed(() => [
    { value: 'all', label: 'All School Years' },
    ...distinctSchoolYears.value.map((sy) => ({ value: sy, label: `S.Y. ${sy}` })),
]);

// Link / Edit Google Docs Modal state
const showFormModal = ref(false);
const editingRecordId = ref(null);
const formSchoolYear = ref('');
const formTitle = ref('');
const formGoogleDocUrl = ref('');
const formError = ref('');
const isSaving = ref(false);

// Read-only Embedded Preview Modal
const showPreviewModal = ref(false);
const previewRecord = ref(null);

const isEditMode = computed(() => editingRecordId.value !== null);

const schoolYearOptions = computed(() => {
    const editingRec = isEditMode.value
        ? records.value.find(r => String(r.id) === String(editingRecordId.value))
        : null;
    return buildSchoolYearOptions(records.value, editingRec?.school_year || formSchoolYear.value);
});

const existingYearMap = computed(() => {
    const map = new Map();
    for (const rec of records.value || []) {
        const sy = normalizeSchoolYear(rec.school_year);
        if (sy) map.set(sy, rec);
    }
    return map;
});

const duplicateRecordForSelectedYear = computed(() => {
    const sy = normalizeSchoolYear(formSchoolYear.value);
    if (!sy) return null;
    const match = existingYearMap.value.get(sy);
    if (!match) return null;
    if (isEditMode.value && String(match.id) === String(editingRecordId.value)) {
        return null;
    }
    return match;
});

const parsedUrlPreview = computed(() => {
    const trimmed = formGoogleDocUrl.value.trim();
    if (!trimmed) return null;
    return parseGoogleDocUrl(trimmed);
});

const isFormReady = computed(() => {
    return Boolean(
        normalizeSchoolYear(formSchoolYear.value)
        && parsedUrlPreview.value
        && !duplicateRecordForSelectedYear.value
        && !isSaving.value
    );
});

const distinctSchoolYears = computed(() => {
    return records.value
        .map(r => r.school_year)
        .filter(Boolean)
        .sort((a, b) => b.localeCompare(a));
});

const latestSchoolYearLabel = computed(() => {
    return distinctSchoolYears.value[0] ? `S.Y. ${distinctSchoolYears.value[0]}` : 'None yet';
});

const filteredRecords = computed(() => {
    let list = [...(records.value || [])];

    if (selectedYearFilter.value !== 'all') {
        list = list.filter(r => r.school_year === selectedYearFilter.value);
    }

    const q = searchQuery.value.trim().toLowerCase();
    if (q) {
        list = list.filter(r =>
            String(r.title || '').toLowerCase().includes(q)
            || String(r.school_year || '').toLowerCase().includes(q)
            || String(r.uploader?.name || '').toLowerCase().includes(q)
        );
    }

    return list.sort((a, b) => String(b.school_year || '').localeCompare(String(a.school_year || '')));
});

async function loadRecords() {
    isLoading.value = true;
    try {
        const data = await getOfficerTransparency(true);
        records.value = Array.isArray(data?.records) ? data.records : [];
    } catch (err) {
        console.error('Failed to load transparency records:', err);
        showToast('Could not load financial transparency records.', 'error');
    } finally {
        isLoading.value = false;
    }
}

function openCreateModal() {
    editingRecordId.value = null;
    formSchoolYear.value = '';
    formTitle.value = '';
    formGoogleDocUrl.value = '';
    formError.value = '';
    showFormModal.value = true;
    document.body.classList.add('modal-open');
}

function openEditModal(rec) {
    editingRecordId.value = rec.id;
    formSchoolYear.value = rec.school_year || suggestDefaultSchoolYear();
    formTitle.value = rec.title || '';
    formGoogleDocUrl.value = rec.open_url || rec.file_url || '';
    formError.value = '';
    showFormModal.value = true;
    document.body.classList.add('modal-open');
}

function closeFormModal() {
    showFormModal.value = false;
    editingRecordId.value = null;
    formError.value = '';
    document.body.classList.remove('modal-open');
}

function onSchoolYearChange() {
    const sy = normalizeSchoolYear(formSchoolYear.value);
    if (!sy) return;
    if (!isEditMode.value && (!formTitle.value.trim() || /^S\.Y\.\s+\d{4}-\d{4}\s+Financial Transparency Report$/i.test(formTitle.value.trim()))) {
        formTitle.value = `S.Y. ${sy} Financial Transparency Report`;
    }
}

function switchToEditExisting(rec) {
    if (!rec) return;
    openEditModal(rec);
}

async function submitForm() {
    formError.value = '';
    const sy = normalizeSchoolYear(formSchoolYear.value);
    if (!sy) {
        formError.value = 'Please choose or enter a valid School Year (e.g. 2026-2027).';
        return;
    }

    if (duplicateRecordForSelectedYear.value) {
        formError.value = `S.Y. ${sy} already has a linked Google Docs document. Edit that record instead.`;
        return;
    }

    const parsed = parseGoogleDocUrl(formGoogleDocUrl.value);
    if (!parsed) {
        formError.value = 'Only valid Google Docs document links (https://docs.google.com/document/d/...) are accepted.';
        return;
    }

    isSaving.value = true;
    const payload = {
        school_year: sy,
        title: formTitle.value.trim() || `S.Y. ${sy} Financial Transparency Report`,
        google_doc_url: formGoogleDocUrl.value.trim(),
    };

    try {
        if (isEditMode.value) {
            const res = await updateOfficerTransparency(editingRecordId.value, payload);
            if (res?.record) {
                const idx = records.value.findIndex(r => String(r.id) === String(editingRecordId.value));
                if (idx >= 0) records.value[idx] = res.record;
            } else {
                await loadRecords();
            }
            closeFormModal();
            showToast(res?.message || `Updated S.Y. ${sy} Google Docs record and synced with About page.`, 'success');
        } else {
            const res = await createOfficerTransparency(payload);
            if (res?.record) {
                records.value = [res.record, ...records.value];
            } else {
                await loadRecords();
            }
            closeFormModal();
            showToast(res?.message || `Linked S.Y. ${sy} Google Docs record and synced with About page.`, 'success');
        }
    } catch (err) {
        const apiErrors = err?.response?.data?.errors;
        const firstFieldMsg = apiErrors ? Object.values(apiErrors).flat()[0] : null;
        formError.value = firstFieldMsg || err?.response?.data?.message || 'Unable to save Google Docs transparency record.';
    } finally {
        isSaving.value = false;
    }
}

async function handleDelete(rec) {
    const confirmed = await confirmAction({
        title: 'Remove School Year Document',
        message: `Remove the Google Docs transparency link for S.Y. ${rec.school_year || 'this record'}? It will also be removed from the public About page.`,
        confirmText: 'Remove Document',
        cancelText: 'Cancel',
        type: 'danger',
    });

    if (!confirmed) return;

    try {
        await deleteOfficerTransparency(rec.id);
        records.value = records.value.filter(r => String(r.id) !== String(rec.id));
        showToast(`Removed S.Y. ${rec.school_year || ''} financial transparency record.`, 'success');
    } catch (err) {
        console.error('Delete transparency failed:', err);
        showToast(err?.response?.data?.message || 'Failed to remove record.', 'error');
    }
}

function openPreview(rec) {
    previewRecord.value = rec;
    showPreviewModal.value = true;
    document.body.classList.add('modal-open');
}

function closePreview() {
    showPreviewModal.value = false;
    previewRecord.value = null;
    document.body.classList.remove('modal-open');
}

function getLinks(rec) {
    return resolveGoogleDocLinks(rec);
}

onMounted(() => {
    loadRecords();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div v-if="!canManageTransparency" class="card-panel text-center py-12">
                <i class="fa-solid fa-lock text-4xl text-[#700f2b] mb-4"></i>
                <h2 class="text-xl font-bold text-stone-800">Access Restricted</h2>
                <p class="text-stone-500 mt-2 max-w-md mx-auto text-sm">
                    This section is restricted to the Treasurer and Auditor.
                </p>
                <router-link to="/officer/dashboard" class="btn-primary mt-6 inline-block">
                    Return to Dashboard
                </router-link>
            </div>
            <template v-else>
            <!-- Header -->
            <div class="page-title-section">
                <h1 class="page-title">Financial Transparency</h1>
            </div>

            <!-- Top 3-Box Row: Published Years, Latest Year, Upload CTA -->
                <section class="transparency-stats-grid">
                    <div class="stat-metric-card">
                        <div class="stat-icon-wrapper stat-icon-maroon">
                            <i class="fa-solid fa-file-shield"></i>
                        </div>
                        <div class="stat-metric-body">
                            <div class="stat-metric-label">Published School Years</div>
                            <div class="stat-metric-value">{{ records.length }}</div>
                        </div>
                    </div>

                    <div class="stat-metric-card">
                        <div class="stat-icon-wrapper stat-icon-gold">
                            <i class="fa-regular fa-calendar-check"></i>
                        </div>
                        <div class="stat-metric-body">
                            <div class="stat-metric-label">Latest School Year</div>
                            <div class="stat-metric-value" style="font-size: 1.35rem;">{{ latestSchoolYearLabel }}</div>
                        </div>
                    </div>

                    <button type="button" class="stat-upload-box" @click="openCreateModal">
                        <div class="stat-upload-icon-circle">
                            <i class="fa-solid fa-plus"></i>
                        </div>
                        <div>
                            <div class="stat-upload-title">
                                Upload School Year Doc
                                <i class="fa-solid fa-arrow-right"></i>
                            </div>
                            <div class="stat-upload-subtitle">
                                Link one Google Docs URL per School Year
                            </div>
                        </div>
                    </button>
                </section>

                <!-- Registry Content Card -->
                <section class="transparency-content-card">
                    <div class="transparency-toolbar">
                        <div class="transparency-search-box">
                            <i class="fa-solid fa-magnifying-glass transparency-search-icon"></i>
                            <input
                                v-model="searchQuery"
                                type="text"
                                class="transparency-search-input"
                                placeholder="Search by School Year (e.g. 2026-2027), title, or officer..."
                            />
                            <button
                                v-if="searchQuery"
                                type="button"
                                class="transparency-search-clear"
                                title="Clear search"
                                @click="searchQuery = ''"
                            >
                                <i class="fa-solid fa-xmark"></i>
                            </button>

                            <MobileFilterPopover
                                title="Filter by School Year"
                                aria-label="Filter transparency records by School Year"
                                :active="selectedYearFilter !== 'all'"
                                @reset="selectedYearFilter = 'all'"
                            >
                                <div class="mfilter-field">
                                    <label>School Year</label>
                                    <LensDropdown
                                        v-model="selectedYearFilter"
                                        :options="yearFilterDropdownOptions"
                                        placeholder="All School Years"
                                        :searchable="false"
                                        aria-label="Filter by School Year"
                                    />
                                </div>
                            </MobileFilterPopover>
                        </div>

                        <div class="transparency-filters-group">
                            <div class="min-w-[175px]">
                                <LensDropdown
                                    v-model="selectedYearFilter"
                                    :options="yearFilterDropdownOptions"
                                    placeholder="All School Years"
                                    :searchable="false"
                                    aria-label="Filter by School Year"
                                />
                            </div>

                            <button type="button" class="btn-secondary-white transparency-refresh-btn" title="Refresh records" @click="loadRecords" :disabled="isLoading">
                                <i class="fa-solid fa-rotate" :class="{ 'fa-spin': isLoading }"></i>
                                <span class="transparency-refresh-label">Refresh</span>
                            </button>
                        </div>
                    </div>

                    <div class="transparency-results-bar">
                        <span>Showing <strong>{{ filteredRecords.length }}</strong> of <strong>{{ records.length }}</strong> School Year Google Docs records</span>
                    </div>

                    <div style="padding: 22px;">
                        <div v-if="isLoading" style="text-align: center; padding: 48px 16px; color: #667085;">
                            <i class="fa-solid fa-spinner fa-spin" style="font-size: 1.5rem; color: #700f2b; margin-bottom: 10px; display: block;"></i>
                            Loading School Year Google Docs...
                        </div>

                        <div v-else-if="filteredRecords.length === 0" style="text-align: center; padding: 52px 20px;">
                            <div style="width: 56px; height: 56px; border-radius: 50%; background: #fdf2f5; color: #700f2b; display: flex; align-items: center; justify-content: center; margin: 0 auto 14px; font-size: 1.4rem;">
                                <i class="fa-solid fa-file-word"></i>
                            </div>
                            <h3 style="margin: 0 0 8px; color: #101828; font-size: 1.08rem;">No Google Docs Transparency Record Found</h3>
                            <p style="margin: 0 auto 20px; max-width: 440px; color: #667085; font-size: 0.88rem; line-height: 1.55;">
                                Upload the publication's official Google Docs link for a School Year.
                            </p>
                            <button type="button" class="btn-upload-record" @click="openCreateModal">
                                <i class="fa-solid fa-link"></i>
                                Link Google Docs Document
                            </button>
                        </div>

                        <div v-else class="sy-docs-grid">
                            <article v-for="rec in filteredRecords" :key="rec.id" class="sy-doc-card">
                                <div class="sy-doc-card-top">
                                    <span class="sy-badge">
                                        <i class="fa-regular fa-calendar-check"></i>
                                        S.Y. {{ rec.school_year || 'Unassigned' }}
                                    </span>
                                </div>

                                <h3 class="sy-doc-title">{{ rec.title }}</h3>

                                <div class="sy-doc-meta">
                                    <span>
                                        <i class="fa-regular fa-user"></i>
                                        {{ rec.uploader?.name || 'Officer' }} ({{ rec.uploader?.role || 'Executive' }})
                                    </span>
                                    <span v-if="rec.formatted_date">
                                        <i class="fa-regular fa-clock"></i>
                                        {{ rec.formatted_date }}
                                    </span>
                                </div>

                                <div class="sy-doc-actions-primary">
                                    <button type="button" class="sy-action-btn primary" @click="openPreview(rec)">
                                        <i class="fa-regular fa-eye"></i>
                                        View
                                    </button>
                                    <a
                                        :href="getLinks(rec).openUrl"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="sy-action-btn docs"
                                    >
                                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                                        Open Docs
                                    </a>
                                    <a
                                        v-if="getLinks(rec).downloadUrl"
                                        :href="getLinks(rec).downloadUrl"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="sy-action-btn"
                                    >
                                        <i class="fa-solid fa-download"></i>
                                        Download
                                    </a>
                                    <button
                                        v-else
                                        type="button"
                                        class="sy-action-btn"
                                        disabled
                                        title="PDF export requires a standard Google Docs /document/d/... link"
                                        style="opacity: 0.5; cursor: not-allowed;"
                                    >
                                        <i class="fa-solid fa-download"></i>
                                        PDF N/A
                                    </button>
                                </div>

                                <div class="sy-doc-actions-admin">
                                    <button type="button" class="btn-secondary-white" style="padding: 6px 12px; font-size: 0.78rem;" @click="openEditModal(rec)">
                                        <i class="fa-regular fa-pen-to-square"></i>
                                        Edit / Replace Link
                                    </button>
                                    <button type="button" class="btn-secondary-white btn-remove-outline" style="padding: 6px 12px; font-size: 0.78rem; color: #b42318; border-color: #fecdca;" @click="handleDelete(rec)">
                                        <i class="fa-regular fa-trash-can"></i>
                                        Remove
                                    </button>
                                </div>
                            </article>
                        </div>
                    </div>
                </section>
            </template>
        </main>

        <!-- Link / Edit Google Docs per School Year Modal -->
        <div v-if="showFormModal" class="modal-overlay" @click.self="closeFormModal">
            <div class="modal-card upload-modal-card">
                <div class="upload-modal-header">
                    <h2 class="upload-modal-title">
                        {{ isEditMode ? 'Update School Year Google Docs Link' : 'Upload School Year Google Docs Record' }}
                    </h2>
                    <button type="button" class="viewer-close-btn" @click="closeFormModal" aria-label="Close modal">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div class="upload-modal-body">
                    <div class="form-field-group">
                        <label class="field-label" for="sy-input">
                            School Year <span class="required-dot">*</span>
                        </label>
                        <input
                            id="sy-input"
                            v-model="formSchoolYear"
                            type="text"
                            class="field-input"
                            placeholder="e.g. 2026-2027"
                            maxlength="20"
                            @input="onSchoolYearChange"
                        />

                        <div v-if="formSchoolYear.trim() && !normalizeSchoolYear(formSchoolYear)" class="gdoc-validation-banner invalid">
                            <i class="fa-solid fa-triangle-exclamation" style="margin-top: 2px;"></i>
                            <div>Please enter a valid consecutive School Year starting from 2024 (e.g. <code>2024-2025</code> or <code>2026-2027</code>).</div>
                        </div>

                        <div v-else-if="duplicateRecordForSelectedYear" class="gdoc-validation-banner invalid">
                            <i class="fa-solid fa-circle-exclamation" style="margin-top: 2px;"></i>
                            <div>
                                Only <strong>one Google Docs document per School Year</strong> is allowed.
                                S.Y. {{ duplicateRecordForSelectedYear.school_year }} already exists.
                                <button
                                    type="button"
                                    @click="switchToEditExisting(duplicateRecordForSelectedYear)"
                                    style="background: none; border: none; padding: 0; color: #700f2b; font-weight: 700; text-decoration: underline; cursor: pointer; margin-left: 4px;"
                                >
                                    Edit existing record instead
                                </button>
                            </div>
                        </div>
                    </div>

                    <div class="form-field-group">
                        <label class="field-label" for="sy-doc-title">
                            Document Title
                        </label>
                        <input
                            id="sy-doc-title"
                            v-model="formTitle"
                            type="text"
                            class="field-input"
                            placeholder="e.g. S.Y. 2026-2027 Financial Transparency Report"
                        />
                    </div>

                    <div class="form-field-group">
                        <label class="field-label" for="sy-gdoc-url">
                            Google Docs URL (Google Docs Only) <span class="required-dot">*</span>
                        </label>
                        <input
                            id="sy-gdoc-url"
                            v-model="formGoogleDocUrl"
                            type="url"
                            class="field-input"
                            placeholder="https://docs.google.com/document/d/.../edit?usp=sharing"
                        />

                        <div v-if="formGoogleDocUrl.trim() && parsedUrlPreview" class="gdoc-validation-banner valid">
                            <i class="fa-solid fa-circle-check" style="margin-top: 2px;"></i>
                            <div>
                                Valid Google Docs link verified.
                            </div>
                        </div>

                        <div v-else-if="formGoogleDocUrl.trim() && !parsedUrlPreview" class="gdoc-validation-banner invalid">
                            <i class="fa-solid fa-triangle-exclamation" style="margin-top: 2px;"></i>
                            <div>
                                Invalid URL. Only <strong>Google Docs</strong> links (<code>https://docs.google.com/document/d/...</code>) are accepted.
                            </div>
                        </div>
                    </div>

                    <p v-if="formError" style="color: #b42318; font-size: 0.84rem; font-weight: 600; margin: 14px 0 0;">
                        {{ formError }}
                    </p>
                </div>

                <div class="modal-footer-actions">
                    <button type="button" class="btn-secondary-white" @click="closeFormModal" :disabled="isSaving">
                        Cancel
                    </button>
                    <button type="button" class="btn-upload-record" :disabled="!isFormReady" @click="submitForm">
                        <i v-if="isSaving" class="fa-solid fa-spinner fa-spin"></i>
                        <i v-else class="fa-solid fa-check"></i>
                        {{ isEditMode ? 'Save & Sync Changes' : 'Save School Year Doc' }}
                    </button>
                </div>
            </div>
        </div>

        <!-- View Google Docs Preview Modal -->
        <div v-if="showPreviewModal && previewRecord" class="modal-overlay transparency-preview-overlay" @click.self="closePreview">
            <div class="modal-card preview-modal-card transparency-fullscreen-card">
                <div class="upload-modal-header transparency-preview-header">
                    <div class="transparency-preview-heading">
                        <span class="sy-badge" style="margin-bottom: 6px;">
                            S.Y. {{ previewRecord.school_year }}
                        </span>
                        <h2 class="upload-modal-title">{{ previewRecord.title }}</h2>
                    </div>

                    <div class="transparency-preview-actions">
                        <a
                            :href="getLinks(previewRecord).openUrl"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="sy-action-btn docs"
                        >
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                            Open with Docs
                        </a>
                        <a
                            v-if="getLinks(previewRecord).downloadUrl"
                            :href="getLinks(previewRecord).downloadUrl"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="sy-action-btn primary"
                        >
                            <i class="fa-solid fa-download"></i>
                            Download
                        </a>
                    </div>

                    <button type="button" class="viewer-close-btn transparency-preview-close" @click="closePreview" aria-label="Close preview">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div class="preview-modal-body transparency-preview-body">
                    <iframe
                        :src="getLinks(previewRecord).previewUrl"
                        class="preview-embed-frame"
                        title="Google Docs View"
                    ></iframe>
                </div>
            </div>
        </div>
    </PortalLayout>
</template>
