<script setup>
import { ref, computed, onMounted } from 'vue';
import PortalLayout from '../../layouts/PortalLayout.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import MobileFilterPopover from '../../components/MobileFilterPopover.vue';
import {
    getOfficerAccounts,
    createOfficerAccount,
    updateOfficerAccountRole,
    toggleOfficerAccountStatus,
} from '../../services/api.js';
import { optimizeCloudinaryUrl } from '../../utils/image.js';
import { validatePupWebmail, validatePersonalEmail, normalizeEmail, extractApiErrorMessage } from '../../utils/validation.js';
import { currentUser } from '../../stores/auth.js';
import { getRolePermissions } from '../../utils/permissions.js';
import { confirmAction, showToast as globalShowToast } from '../../utils/modal.js';
import '../../assets/css/executive-manage-accounts.css';

const user = currentUser;

// RBAC: President, Executive Vice President, Secretary, Associate Secretary ONLY
const canManageAccounts = computed(() => {
    return getRolePermissions(user?.role, user?.permissions).canManageAccounts;
});

// State
const isLoading = ref(true);
const isSubmitting = ref(false);
const officers = ref([]);
const roles = ref([]);
const searchQuery = ref('');
const statusFilter = ref('all');
const statusFilterOptions = [
    { value: 'all', label: 'All Accounts' },
    { value: 'active', label: 'Active Only' },
    { value: 'deactivated', label: 'Deactivated Only' },
];

// Modals State
const isAddModalOpen = ref(false);
const newStudentNumber = ref('');
const studentNumberError = ref('');
const newEmail = ref('');
const emailError = ref('');
const newPersonalEmail = ref('');

// Duplicate officer position confirmation modal state
const isDuplicateRoleModalOpen = ref(false);
const existingRoleHolders = ref([]);
const duplicateRoleName = ref('');
const duplicateRoleMode = ref('add'); // 'add' | 'edit'
const pendingAddPayload = ref(null);
const pendingRoleUpdate = ref(null);

const existingHolderSummary = computed(() => {
    const list = existingRoleHolders.value;
    if (list.length === 0) return '';
    if (list.length === 1) return list[0].name;
    return `${list[0].name} and ${list.length - 1} other${list.length - 1 === 1 ? '' : 's'}`;
});

const isOnlySelfHoldingRole = computed(() => {
    const list = existingRoleHolders.value;
    return list.length > 0 && Boolean(user?.id) && list.every(o => String(o.id) === String(user.id));
});

const isEditRoleUnchanged = computed(() => {
    if (!officerToEdit.value || !editRoleId.value) return false;
    const matchedRole = displayRoles.value.find(r => String(r.id) === String(editRoleId.value));
    if (!matchedRole) return false;
    return (
        String(officerToEdit.value.role_id) === String(matchedRole.id) ||
        (officerToEdit.value.role || '').trim().toLowerCase() === (matchedRole.role_name || '').trim().toLowerCase()
    );
});
const personalEmailError = ref('');
const newFullName = ref('');
const fullNameError = ref('');
const newRoleId = ref('');
const showDefaultPassword = ref(false);

const isEditRoleModalOpen = ref(false);
const officerToEdit = ref(null);
const editRoleId = ref('');

const isDeactivateModalOpen = ref(false);
const officerToDeactivate = ref(null);

// Toast notification replacement
function showToast(message, type = 'success') {
    globalShowToast(message, type);
}

// Fallback roles for resilience
const defaultRoles = [
    { id: 1, role_name: 'President' },
    { id: 2, role_name: 'Executive Vice President' },
    { id: 3, role_name: 'Secretary' },
    { id: 4, role_name: 'Associate Secretary' },
    { id: 5, role_name: 'Treasurer' },
    { id: 6, role_name: 'Auditor' },
    { id: 7, role_name: 'Public Relations Officer' },
    { id: 8, role_name: 'Editor-in-Chief' },
    { id: 9, role_name: 'Associate Editor-in-Chief' },
    { id: 10, role_name: 'News Head' },
    { id: 11, role_name: 'Literary Head' },
    { id: 12, role_name: 'Feature Head' },
    { id: 13, role_name: 'Science and Technology Head' },
    { id: 14, role_name: 'Documentary and Podcast Head' },
    { id: 15, role_name: 'Media and Public Communications Head' },
    { id: 16, role_name: 'Associate Media and Public Communications Head' },
    { id: 17, role_name: 'Photojournalist Head' },
    { id: 18, role_name: 'Cartoonist Head' },
    { id: 19, role_name: 'Staffer' },
];

const displayRoles = computed(() => {
    return (roles.value && roles.value.length > 0) ? roles.value : defaultRoles;
});

const roleOptions = computed(() =>
    displayRoles.value.map((r) => ({
        value: r.id,
        label: r.role_name,
    }))
);

// Stats indicator
const totalCount = computed(() => officers.value.length);
const activeCount = computed(() => officers.value.filter(o => o.status === 'active').length);
const deactivatedCount = computed(() => totalCount.value - activeCount.value);

// Filtered Officers (Name, Role, Student Number + Status filter)
const filteredOfficers = computed(() => {
    let list = officers.value;

    if (statusFilter.value === 'active') {
        list = list.filter(o => o.status === 'active');
    } else if (statusFilter.value === 'deactivated') {
        list = list.filter(o => o.status === 'deactivated');
    }

    if (searchQuery.value.trim()) {
        const q = searchQuery.value.toLowerCase().trim();
        list = list.filter(o => {
            const name = (o.name || '').toLowerCase();
            const studentNo = (o.studentNumber || '').toLowerCase();
            const email = (o.email || '').toLowerCase();
            const role = (o.role || '').toLowerCase();
            return name.includes(q) || studentNo.includes(q) || email.includes(q) || role.includes(q);
        });
    }

    return list;
});

function getAvatar(avatar) {
    if (!avatar) return '/images/member-placeholder.svg';
    const trimmed = String(avatar).trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('data:')) {
        return optimizeCloudinaryUrl(trimmed, { width: 100, crop: 'limit' });
    }
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function onAvatarError(e) {
    e.target.src = '/images/member-placeholder.svg';
}

// Student Number formatting: YYYY-NNNNN-BN-0
function formatStudentNumber(val) {
    let clean = (val || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let parts = [];
    if (clean.length > 0) parts.push(clean.substring(0, 4));
    if (clean.length > 4) parts.push(clean.substring(4, 9));
    if (clean.length > 9) parts.push(clean.substring(9, 11));
    if (clean.length > 11) parts.push(clean.substring(11, 12));
    return parts.join('-');
}

function validateStudentNumber(val) {
    const regex = /^\d{4}-\d{5}-[A-Z]{2}-\d$/;
    if (!val) {
        studentNumberError.value = 'Student number is required.';
        return false;
    }
    if (!regex.test(val)) {
        studentNumberError.value = 'Invalid format. Use format: 2024-00010-BN-0';
        return false;
    }
    studentNumberError.value = '';
    return true;
}

function onStudentNumberInput(e) {
    const raw = e.target.value;
    const formatted = formatStudentNumber(raw);
    newStudentNumber.value = formatted;
    e.target.value = formatted;
    if (studentNumberError.value) {
        validateStudentNumber(formatted);
    }
}

// Load Accounts from Executive API
async function loadData() {
    isLoading.value = true;
    try {
        const data = await getOfficerAccounts(true);
        if (data) {
            if (Array.isArray(data.officers)) {
                officers.value = data.officers.map(o => ({
                    id: o.id,
                    name: o.name || o.full_name || 'Officer',
                    studentNumber: o.student_number || o.studentNumber || '—',
                    email: o.email || '',
                    personalEmail: o.personalEmail || o.personal_email || '',
                    role: o.role_name || o.role?.name || o.role || 'Officer',
                    role_id: o.role_id || o.role?.id || null,
                    status: (o.status || 'active').toLowerCase(),
                    avatar: o.avatar || null,
                }));
            }
            if (Array.isArray(data.roles) && data.roles.length > 0) {
                roles.value = data.roles;
            }
        }
    } catch (err) {
        console.error('Failed to load accounts directory:', err);
        showToast('Failed to load accounts directory.', 'danger');
    } finally {
        isLoading.value = false;
    }
}

// Add Officer Modal
function validateEmailField() {
    const err = validatePupWebmail(newEmail.value, { required: true, maxLength: 255 });
    emailError.value = err;
    return !err;
}

function onEmailInput() {
    if (emailError.value) {
        validateEmailField();
    }
    if (personalEmailError.value) {
        validatePersonalEmailField();
    }
}

function validatePersonalEmailField() {
    const err = validatePersonalEmail(newPersonalEmail.value, newEmail.value);
    personalEmailError.value = err;
    return !err;
}

function onPersonalEmailInput() {
    if (personalEmailError.value) {
        validatePersonalEmailField();
    }
}

function validateFullNameField() {
    const trimmed = newFullName.value.trim();
    if (!trimmed) {
        fullNameError.value = 'Full name is required.';
        return false;
    }
    const lower = trimmed.toLowerCase();
    const isDupName = officers.value.some(o => (o.name || '').trim().toLowerCase() === lower);
    if (isDupName) {
        fullNameError.value = 'This full name is already registered to another account.';
        return false;
    }
    fullNameError.value = '';
    return true;
}

function onFullNameInput() {
    if (fullNameError.value) {
        validateFullNameField();
    }
}

function openAddModal() {
    newStudentNumber.value = '';
    studentNumberError.value = '';
    newEmail.value = '';
    emailError.value = '';
    newPersonalEmail.value = '';
    personalEmailError.value = '';
    newFullName.value = '';
    fullNameError.value = '';
    newRoleId.value = '';
    showDefaultPassword.value = false;
    isAddModalOpen.value = true;
}

function closeAddModal() {
    isAddModalOpen.value = false;
    newStudentNumber.value = '';
    studentNumberError.value = '';
    newEmail.value = '';
    emailError.value = '';
    newPersonalEmail.value = '';
    personalEmailError.value = '';
    newFullName.value = '';
    fullNameError.value = '';
    newRoleId.value = '';
    showDefaultPassword.value = false;
}

function findActiveRoleHolders(roleId, excludeOfficerId = null) {
    const matchedRole = displayRoles.value.find(r => String(r.id) === String(roleId));
    const roleName = (matchedRole?.role_name || '').trim();
    if (!roleName || roleName.toLowerCase() === 'staffer') {
        return { roleName, holders: [] };
    }

    const holders = officers.value.filter(o => {
        if (excludeOfficerId !== null && String(o.id) === String(excludeOfficerId)) return false;
        if ((o.status || 'active').toLowerCase() === 'deactivated') return false;
        return (
            String(o.role_id) === String(matchedRole.id) ||
            (o.role || '').trim().toLowerCase() === roleName.toLowerCase()
        );
    });

    return { roleName, holders };
}

function closeDuplicateRoleModal() {
    if (isSubmitting.value) return;
    isDuplicateRoleModalOpen.value = false;
    existingRoleHolders.value = [];
    duplicateRoleName.value = '';
    duplicateRoleMode.value = 'add';
    pendingAddPayload.value = null;
    pendingRoleUpdate.value = null;
}

async function submitCreateOfficerAccount(payload) {
    isSubmitting.value = true;
    try {
        const res = await createOfficerAccount(payload);
        isDuplicateRoleModalOpen.value = false;
        existingRoleHolders.value = [];
        duplicateRoleName.value = '';
        pendingAddPayload.value = null;
        closeAddModal();
        showToast(res?.message || 'Account created successfully! Welcome email sent to PUP Webmail.', 'success');
        await loadData();
    } catch (err) {
        console.error('Failed to add officer:', err);
        isDuplicateRoleModalOpen.value = false;
        const msg = extractApiErrorMessage(err, 'Failed to create officer account.');
        showToast(msg, 'danger');
        if (err.response?.data?.errors?.student_number) {
            studentNumberError.value = Array.isArray(err.response.data.errors.student_number)
                ? err.response.data.errors.student_number[0]
                : err.response.data.errors.student_number;
        }
        if (err.response?.data?.errors?.email) {
            emailError.value = Array.isArray(err.response.data.errors.email)
                ? err.response.data.errors.email[0]
                : err.response.data.errors.email;
        }
        if (err.response?.data?.errors?.personal_email) {
            personalEmailError.value = Array.isArray(err.response.data.errors.personal_email)
                ? err.response.data.errors.personal_email[0]
                : err.response.data.errors.personal_email;
        }
        if (err.response?.data?.errors?.full_name) {
            fullNameError.value = Array.isArray(err.response.data.errors.full_name)
                ? err.response.data.errors.full_name[0]
                : err.response.data.errors.full_name;
        }
    } finally {
        isSubmitting.value = false;
    }
}

async function handleConfirmDuplicateRole(deactivateOld) {
    if (isSubmitting.value) return;
    if (duplicateRoleMode.value === 'edit') {
        if (!pendingRoleUpdate.value) return;
        await submitUpdateOfficerRole(pendingRoleUpdate.value, Boolean(deactivateOld));
        return;
    }
    if (!pendingAddPayload.value) return;
    await submitCreateOfficerAccount({
        ...pendingAddPayload.value,
        deactivate_existing_role_holders: Boolean(deactivateOld),
    });
}

async function handleAddOfficer() {
    const trimmedSn = newStudentNumber.value.trim().toUpperCase();
    const cleanedEmail = normalizeEmail(newEmail.value);
    const cleanedPersonalEmail = normalizeEmail(newPersonalEmail.value);
    newStudentNumber.value = trimmedSn;
    newEmail.value = cleanedEmail;
    newPersonalEmail.value = cleanedPersonalEmail;

    const isStudentNumberValid = validateStudentNumber(trimmedSn);
    const isEmailValid = validateEmailField();
    const isPersonalEmailValid = validatePersonalEmailField();
    const isFullNameValid = validateFullNameField();

    if (!isStudentNumberValid) {
        showToast(studentNumberError.value || 'Student number format must be YEAR-00000-BN-0 (e.g. 2024-00010-BN-0).', 'danger');
        return;
    }
    if (officers.value.some(o => (o.studentNumber || '').trim().toUpperCase() === trimmedSn)) {
        studentNumberError.value = 'This student number is already registered to another account.';
        showToast(studentNumberError.value, 'danger');
        return;
    }
    if (!isEmailValid) {
        showToast(emailError.value || 'Valid PUP Webmail is required.', 'danger');
        return;
    }
    if (officers.value.some(o => (o.email || '').trim().toLowerCase() === cleanedEmail)) {
        emailError.value = 'This PUP Webmail is already registered to another account.';
        showToast(emailError.value, 'danger');
        return;
    }
    if (!isPersonalEmailValid) {
        showToast(personalEmailError.value || 'Please enter a valid personal email.', 'danger');
        return;
    }
    if (cleanedPersonalEmail && officers.value.some(o => (o.personalEmail || '').trim().toLowerCase() === cleanedPersonalEmail)) {
        personalEmailError.value = 'This personal email is already registered to another account.';
        showToast(personalEmailError.value, 'danger');
        return;
    }
    if (!isFullNameValid) {
        showToast(fullNameError.value || 'Full name is required.', 'danger');
        return;
    }
    if (!newRoleId.value) {
        showToast('Please select a role.', 'danger');
        return;
    }

    const payload = {
        student_number: trimmedSn,
        email: cleanedEmail,
        personal_email: cleanedPersonalEmail || null,
        full_name: newFullName.value.trim(),
        role_id: newRoleId.value,
    };

    const { roleName, holders } = findActiveRoleHolders(newRoleId.value);
    if (holders.length > 0) {
        duplicateRoleMode.value = 'add';
        pendingAddPayload.value = payload;
        pendingRoleUpdate.value = null;
        existingRoleHolders.value = holders;
        duplicateRoleName.value = roleName;
        isDuplicateRoleModalOpen.value = true;
        return;
    }

    const confirmed = await confirmAction({
        title: 'Create Officer Account',
        message: `Are you sure you want to create an account for ${newFullName.value.trim()}?`,
        confirmText: 'Create Account',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    await submitCreateOfficerAccount(payload);
}

// Edit Role Modal
function openEditRoleModal(officer) {
    officerToEdit.value = officer;
    // Pre-select matching role id if available
    const matchedRole = displayRoles.value.find(r =>
        String(r.id) === String(officer.role_id) ||
        r.role_name?.toLowerCase() === (officer.role || '').toLowerCase()
    );
    editRoleId.value = matchedRole ? matchedRole.id : '';
    isEditRoleModalOpen.value = true;
}

function closeEditRoleModal() {
    isEditRoleModalOpen.value = false;
    officerToEdit.value = null;
    editRoleId.value = '';
}

async function submitUpdateOfficerRole(target, deactivateOld = false) {
    const { id, roleId, roleName, officerName } = target;
    isSubmitting.value = true;
    try {
        const res = await updateOfficerAccountRole(id, roleId, {
            deactivateExistingRoleHolders: Boolean(deactivateOld),
        });

        isDuplicateRoleModalOpen.value = false;
        existingRoleHolders.value = [];
        duplicateRoleName.value = '';
        duplicateRoleMode.value = 'add';
        pendingRoleUpdate.value = null;

        if (deactivateOld) {
            await loadData();
        } else if (res && res.officer) {
            const idx = officers.value.findIndex(o => String(o.id) === String(id));
            if (idx !== -1) {
                officers.value[idx] = res.officer;
            }
        } else {
            const targetOfficer = officers.value.find(o => String(o.id) === String(id));
            if (targetOfficer && roleName) {
                targetOfficer.role = roleName;
            }
            await loadData();
        }

        closeEditRoleModal();
        showToast(res?.message || `Role for ${officerName} updated to ${roleName}.`, 'success');
    } catch (err) {
        console.error('Failed to update role:', err);
        isDuplicateRoleModalOpen.value = false;
        const msg = err.response?.data?.message || 'Failed to update officer role.';
        showToast(msg, 'danger');
    } finally {
        isSubmitting.value = false;
    }
}

async function handleSaveRole() {
    if (!officerToEdit.value || !editRoleId.value) return;

    if (isEditRoleUnchanged.value) {
        closeEditRoleModal();
        return;
    }

    const id = officerToEdit.value.id;
    const matchedRole = displayRoles.value.find(r => String(r.id) === String(editRoleId.value));
    const roleName = matchedRole ? matchedRole.role_name : '';
    const officerName = officerToEdit.value?.name || 'Officer';

    const updateTarget = { id, roleId: editRoleId.value, roleName, officerName };
    const { roleName: occupiedRoleName, holders } = findActiveRoleHolders(editRoleId.value, id);
    if (holders.length > 0) {
        duplicateRoleMode.value = 'edit';
        pendingRoleUpdate.value = updateTarget;
        pendingAddPayload.value = null;
        existingRoleHolders.value = holders;
        duplicateRoleName.value = occupiedRoleName;
        isDuplicateRoleModalOpen.value = true;
        return;
    }

    const confirmed = await confirmAction({
        title: 'Update Officer Role',
        message: `Are you sure you want to change the role of ${officerName} to ${roleName}?`,
        confirmText: 'Save Role',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    await submitUpdateOfficerRole(updateTarget, false);
}

// Deactivate / Reactivate
async function openDeactivateModal(officer) {
    officerToDeactivate.value = officer;
    const confirmed = await confirmAction({
        title: 'Deactivate Account',
        message: `Are you sure you want to deactivate ${officer.name}'s account? The officer's administrative credentials will be temporarily suspended.`,
        confirmText: 'Deactivate Account',
        cancelText: 'Cancel',
        type: 'danger',
    });
    if (!confirmed) return;
    await handleConfirmDeactivate();
}

function closeDeactivateModal() {
    isDeactivateModalOpen.value = false;
    officerToDeactivate.value = null;
}

async function handleConfirmDeactivate() {
    if (!officerToDeactivate.value) return;

    const target = officerToDeactivate.value;
    isSubmitting.value = true;
    try {
        const res = await toggleOfficerAccountStatus(target.id, 'deactivated');
        target.status = 'deactivated';
        closeDeactivateModal();
        showToast(res?.message || `Account for ${target.name} deactivated.`, 'success');
    } catch (err) {
        console.error('Failed to deactivate account:', err);
        const msg = err.response?.data?.message || 'Failed to deactivate account.';
        showToast(msg, 'danger');
    } finally {
        isSubmitting.value = false;
    }
}

async function handleReactivate(officer) {
    const confirmed = await confirmAction({
        title: 'Reactivate Account',
        message: `Are you sure you want to reactivate ${officer.name}'s account?`,
        confirmText: 'Reactivate',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    isSubmitting.value = true;
    try {
        const res = await toggleOfficerAccountStatus(officer.id, 'active');
        officer.status = 'active';
        showToast(res?.message || `Account for ${officer.name} reactivated successfully.`, 'success');
    } catch (err) {
        console.error('Failed to reactivate account:', err);
        const msg = err.response?.data?.message || 'Failed to reactivate account.';
        showToast(msg, 'danger');
    } finally {
        isSubmitting.value = false;
    }
}

onMounted(() => {
    loadData();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div v-if="!canManageAccounts" class="card-panel text-center py-12">
                <i class="fa-solid fa-lock text-4xl text-[#700f2b] mb-4"></i>
                <h2 class="text-xl font-bold text-stone-800">Access Restricted</h2>
                <p class="text-stone-500 mt-2 max-w-md mx-auto text-sm">
                    This section is restricted to the President, Executive Vice President, Secretary, and Associate Secretary.
                </p>
                <router-link to="/officer/dashboard" class="btn-primary mt-6 inline-block">
                    Return to Dashboard
                </router-link>
            </div>

            <div v-else class="accounts-container">
                <!-- Header Row: Title & Active Stats Summary -->
                <div class="accounts-header-row">
                    <h1 class="accounts-page-title">Manage Accounts</h1>
                    <div id="accounts-stats-indicator" class="accounts-stats-indicator">
                        <span><strong class="stat-highlight">{{ totalCount }}</strong> Total Accounts</span>
                        <span class="stat-dot-separator">•</span>
                        <span><strong class="stat-highlight text-emerald-700">{{ activeCount }}</strong> Active</span>
                        <span class="stat-dot-separator">•</span>
                        <span><strong class="stat-highlight text-rose-700">{{ deactivatedCount }}</strong> Deactivated</span>
                    </div>
                </div>

                <!-- Controls Bar: Search Box + Status Filter + Add Officer Button -->
                <div class="accounts-controls-bar">
                    <div class="accounts-controls-left">
                        <!-- Search Box Input -->
                        <div class="accounts-search-wrapper">
                            <i class="fa-solid fa-magnifying-glass accounts-search-icon" aria-hidden="true"></i>
                            <input
                                v-model="searchQuery"
                                type="text"
                                class="accounts-search-input"
                                placeholder="Search officers by name, student number, or role..."
                                aria-label="Search officers"
                            >
                            <button
                                v-if="searchQuery"
                                type="button"
                                class="accounts-search-clear"
                                style="display: block;"
                                @click="searchQuery = ''"
                                aria-label="Clear search"
                            >
                                <i class="fa-solid fa-xmark"></i>
                            </button>

                            <MobileFilterPopover
                                title="Filter Accounts"
                                aria-label="Filter accounts by status"
                                :active="statusFilter !== 'all'"
                                @reset="statusFilter = 'all'"
                            >
                                <div class="mfilter-field">
                                    <label>Account Status</label>
                                    <LensDropdown
                                        v-model="statusFilter"
                                        :options="statusFilterOptions"
                                        placeholder="All Accounts"
                                        :searchable="false"
                                        aria-label="Filter by account status"
                                    />
                                </div>
                            </MobileFilterPopover>
                        </div>

                        <!-- Status Filter Dropdown -->
                        <div class="status-filter-wrapper min-w-[175px]">
                            <LensDropdown
                                v-model="statusFilter"
                                :options="statusFilterOptions"
                                placeholder="All Accounts"
                                :searchable="false"
                                aria-label="Filter by account status"
                            />
                        </div>
                    </div>

                    <!-- Add Officer Primary Button -->
                    <button
                        type="button"
                        class="btn-add-officer"
                        @click="openAddModal"
                        title="Add a new officer account"
                    >
                        <i class="fa-solid fa-user-plus" aria-hidden="true"></i>
                        <span>Add Officer</span>
                    </button>
                </div>

                <!-- Loading State -->
                <div v-if="isLoading" class="loading-state-container" style="text-align: center; padding: 60px 0;">
                    <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
                    <p style="margin-top: 12px; color: #667085; font-size: 0.95rem;">Loading accounts directory...</p>
                </div>

                <!-- Empty State -->
                <div v-else-if="filteredOfficers.length === 0" class="empty-accounts-box">
                    <i class="fa-solid fa-users-slash"></i>
                    <h4 class="empty-accounts-title">
                        {{ searchQuery || statusFilter !== 'all' ? 'No accounts found' : 'No accounts yet' }}
                    </h4>
                    <p v-if="searchQuery || statusFilter !== 'all'" class="empty-accounts-subtitle">
                        Try adjusting your search query or filter settings.
                    </p>
                </div>

                <!-- Accounts Dynamic List Container -->
                <div v-else class="accounts-list-container" aria-live="polite">
                    <div
                        v-for="officer in filteredOfficers"
                        :key="officer.id"
                        class="account-box"
                        :class="{ deactivated: officer.status === 'deactivated' }"
                        :id="'account-card-' + officer.id"
                    >
                        <!-- Left: Profile Picture + Details -->
                        <div class="account-info-stack">
                            <div class="officer-avatar-wrapper" :title="officer.name">
                                <img
                                    :src="getAvatar(officer.avatar)"
                                    :alt="officer.name"
                                    class="officer-profile-img"
                                    loading="lazy"
                                    @error="onAvatarError"
                                >
                            </div>

                            <div class="officer-details">
                                <!-- Top Line: Full Name + Role Tag -->
                                <div class="officer-primary-row">
                                    <h3 class="officer-name">{{ officer.name }}</h3>
                                    <span class="officer-role-tag">{{ officer.role }}</span>
                                </div>

                                <!-- Bottom Line: Account Status, Student Number & Email -->
                                <div class="officer-meta-row">
                                    <span class="status-pill" :class="officer.status === 'deactivated' ? 'deactivated' : 'active'">
                                        <span class="status-dot"></span>
                                        <span>{{ officer.status === 'deactivated' ? 'Deactivated' : 'Active' }}</span>
                                    </span>
                                    <span class="text-xs text-stone-500 font-mono ml-2">{{ officer.studentNumber }}</span>
                                    <span v-if="officer.email" class="officer-email-meta">
                                        <i class="fa-regular fa-envelope" aria-hidden="true"></i>
                                        <span>{{ officer.email }}</span>
                                    </span>
                                </div>
                            </div>
                        </div>

                        <!-- Right Actions: Edit Role + Deactivate / Activate -->
                        <div class="account-actions-stack">
                            <button
                                type="button"
                                class="btn-account-edit-role"
                                @click="openEditRoleModal(officer)"
                                title="Edit officer role"
                            >
                                <i class="fa-solid fa-user-pen"></i>
                                <span>Edit Role</span>
                            </button>

                            <button
                                v-if="officer.status === 'deactivated'"
                                type="button"
                                class="btn-account-activate"
                                :disabled="isSubmitting"
                                @click="handleReactivate(officer)"
                                title="Reactivate this account"
                            >
                                <i class="fa-solid fa-user-check"></i>
                                <span>Activate</span>
                            </button>
                            <button
                                v-else
                                type="button"
                                class="btn-account-deactivate"
                                :disabled="isSubmitting"
                                @click="openDeactivateModal(officer)"
                                title="Deactivate account credentials"
                            >
                                <i class="fa-solid fa-user-slash"></i>
                                <span>Deactivate</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </main>

        <!-- ====================================================================== -->
        <!-- MODAL 1: ADD OFFICER ACCOUNT MODAL                                     -->
        <!-- ====================================================================== -->
        <div
            v-if="isAddModalOpen"
            id="add-officer-modal"
            class="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-modal-title"
            @click.self="closeAddModal"
        >
            <div class="modal-card edit-modal-card add-officer-modal-card">
                <div class="modal-header-simple">
                    <h3 id="add-modal-title" class="modal-title font-semibold text-base">
                        <i class="fa-solid fa-user-plus text-[#5c0a18]"></i>
                        <span>Add New Officer Account</span>
                    </h3>
                    <button type="button" class="viewer-close-btn" @click="closeAddModal" aria-label="Close dialog">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <form id="add-officer-form" class="edit-modal-form" @submit.prevent="handleAddOfficer" novalidate>
                    <div class="form-row-2">
                        <div class="form-field">
                            <label for="officer-input-student-id">Student Number <span style="color:#dc2626" aria-hidden="true">*</span></label>
                            <input
                                id="officer-input-student-id"
                                :value="newStudentNumber"
                                @input="onStudentNumberInput"
                                @blur="validateStudentNumber(newStudentNumber)"
                                type="text"
                                name="student_number"
                                class="form-input"
                                :class="{ 'is-invalid': !!studentNumberError }"
                                placeholder="e.g. 2024-00010-BN-0"
                                maxlength="15"
                                required
                            >
                            <p v-if="studentNumberError" class="field-error-text">
                                <i class="fa-solid fa-circle-exclamation"></i>
                                <span>{{ studentNumberError }}</span>
                            </p>
                            <p v-else class="field-hint-text">
                                Format: YEAR-00000-BN-0
                            </p>
                        </div>

                        <div class="form-field">
                            <label for="officer-input-email">PUP Webmail <span style="color:#dc2626" aria-hidden="true">*</span></label>
                            <input
                                id="officer-input-email"
                                v-model="newEmail"
                                @input="onEmailInput"
                                @blur="validateEmailField"
                                type="email"
                                name="email"
                                class="form-input"
                                :class="{ 'is-invalid': !!emailError }"
                                placeholder="e.g. officer@iskolarngbayan.pup.edu.ph"
                                maxlength="255"
                                autocomplete="email"
                                required
                                aria-required="true"
                            >
                            <p v-if="emailError" class="field-error-text">
                                <i class="fa-solid fa-circle-exclamation"></i>
                                <span>{{ emailError }}</span>
                            </p>
                            <p v-else class="field-hint-text">
                                Must end in @iskolarngbayan.pup.edu.ph
                            </p>
                        </div>
                    </div>

                    <div class="form-field">
                        <label for="officer-input-personal-email">Personal Email <span style="font-weight:400; color:#667085;">(Optional)</span></label>
                        <input
                            id="officer-input-personal-email"
                            v-model="newPersonalEmail"
                            @input="onPersonalEmailInput"
                            @blur="validatePersonalEmailField"
                            type="email"
                            name="personal_email"
                            class="form-input"
                            :class="{ 'is-invalid': !!personalEmailError }"
                            placeholder="e.g. officer@gmail.com"
                            maxlength="255"
                            autocomplete="off"
                        >
                        <p v-if="personalEmailError" class="field-error-text">
                            <i class="fa-solid fa-circle-exclamation"></i>
                            <span>{{ personalEmailError }}</span>
                        </p>
                    </div>

                    <div class="form-field">
                        <label for="officer-input-name">Full Name <span style="color:#dc2626" aria-hidden="true">*</span></label>
                        <input
                            id="officer-input-name"
                            v-model="newFullName"
                            @input="onFullNameInput"
                            @blur="validateFullNameField"
                            type="text"
                            name="full_name"
                            class="form-input"
                            :class="{ 'is-invalid': !!fullNameError }"
                            placeholder="e.g. Maria Clara Santos"
                            required
                        >
                        <p v-if="fullNameError" class="field-error-text">
                            <i class="fa-solid fa-circle-exclamation"></i>
                            <span>{{ fullNameError }}</span>
                        </p>
                    </div>

                    <div class="form-field">
                        <label for="officer-input-role">Role <span style="color:#dc2626" aria-hidden="true">*</span></label>
                        <div id="officer-input-role" class="role-dropdown-wrap">
                            <LensDropdown
                                v-model="newRoleId"
                                :options="roleOptions"
                                placeholder="Select role..."
                                :searchable="true"
                                search-placeholder="Search role..."
                                aria-label="Officer role"
                            />
                        </div>
                    </div>

                    <div class="form-field">
                        <label for="officer-default-password">Default Password</label>
                        <div class="default-password-box" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; background-color: #fafbfc; border: 1px solid #eaecf0; border-radius: 8px; padding: 7px 12px; font-size: 0.84rem;">
                            <input
                                id="officer-default-password"
                                :type="showDefaultPassword ? 'text' : 'password'"
                                value="thelenspupBN0"
                                readonly
                                aria-label="Default password"
                                style="flex: 1; min-width: 0; border: none; background: transparent; font-family: monospace; font-weight: 700; color: #5c0a18; letter-spacing: 0.06em; outline: none; font-size: 0.86rem;"
                            >
                            <button
                                type="button"
                                @click="showDefaultPassword = !showDefaultPassword"
                                :aria-label="showDefaultPassword ? 'Hide default password' : 'Show default password'"
                                :title="showDefaultPassword ? 'Hide default password' : 'Show default password'"
                                style="display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: none; border-radius: 6px; background: transparent; color: #667085; cursor: pointer;"
                            >
                                <i :class="showDefaultPassword ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>

                    <div class="modal-single-btn-footer">
                        <button type="submit" class="btn-modal-submit-maroon btn-create-account" :disabled="isSubmitting">
                            <i v-if="isSubmitting" class="fa-solid fa-spinner fa-spin"></i>
                            <i v-else class="fa-solid fa-user-plus"></i>
                            <span>{{ isSubmitting ? 'Creating...' : 'Create Account' }}</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>

        <!-- ====================================================================== -->
        <!-- MODAL 3: EDIT OFFICER ROLE MODAL                                      -->
        <!-- ====================================================================== -->
        <div
            v-if="isEditRoleModalOpen"
            id="edit-role-modal"
            class="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-role-modal-title"
            @click.self="closeEditRoleModal"
        >
            <div class="modal-card edit-modal-card">
                <div class="modal-header-simple">
                    <h3 id="edit-role-modal-title" class="modal-title font-semibold text-base">
                        <i class="fa-solid fa-user-pen text-[#5c0a18]"></i>
                        <span>Edit Officer Role</span>
                    </h3>
                    <button type="button" class="viewer-close-btn" @click="closeEditRoleModal" aria-label="Close dialog">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <form id="edit-role-form" class="edit-modal-form" @submit.prevent="handleSaveRole" novalidate>
                    <!-- Target Officer Banner -->
                    <div class="edit-role-officer-banner">
                        <div class="edit-role-avatar-wrap">
                            <img
                                :src="getAvatar(officerToEdit?.avatar)"
                                alt="Officer Avatar"
                                class="edit-role-avatar-img"
                                @error="onAvatarError"
                            >
                        </div>
                        <div class="edit-role-officer-info">
                            <div class="edit-role-name">{{ officerToEdit?.name }}</div>
                            <div class="edit-role-current">Current Role: <strong>{{ officerToEdit?.role }}</strong></div>
                        </div>
                    </div>

                    <div class="form-field">
                        <label for="edit-role-select">Select New Role <span style="color:#dc2626" aria-hidden="true">*</span></label>
                        <div id="edit-role-select" class="role-dropdown-wrap">
                            <LensDropdown
                                v-model="editRoleId"
                                :options="roleOptions"
                                placeholder="Select role..."
                                :searchable="true"
                                search-placeholder="Search role..."
                                aria-label="Select new officer role"
                            />
                        </div>
                        <p v-if="isEditRoleUnchanged" class="edit-role-unchanged-hint" role="status">
                            <i class="fa-solid fa-circle-info" aria-hidden="true"></i>
                            <span>Select a different role to save changes.</span>
                        </p>
                    </div>

                    <div class="modal-single-btn-footer">
                        <button type="submit" class="btn-modal-submit-maroon btn-save-role" :disabled="isSubmitting || isEditRoleUnchanged">
                            <i v-if="isSubmitting" class="fa-solid fa-spinner fa-spin"></i>
                            <i v-else class="fa-solid fa-check"></i>
                            <span>{{ isSubmitting ? 'Saving...' : 'Save Role' }}</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
        <!-- ====================================================================== -->
        <!-- MODAL 4: EXISTING POSITION HOLDER CONFIRMATION MODAL                  -->
        <!-- ====================================================================== -->
        <div
            v-if="isDuplicateRoleModalOpen"
            id="duplicate-role-modal"
            class="modal-overlay"
            style="z-index: 10020;"
            role="dialog"
            aria-modal="true"
            aria-labelledby="duplicate-role-modal-title"
            @click.self="closeDuplicateRoleModal"
        >
            <div class="modal-card" style="max-width: 460px; padding: 24px 26px; text-align: left;">
                <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="width: 38px; height: 38px; border-radius: 10px; background: #fffbeb; color: #b45309; border: 1px solid #fde68a; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;">
                            <i class="fa-solid fa-user-check" aria-hidden="true"></i>
                        </span>
                        <h3 id="duplicate-role-modal-title" style="margin: 0; font-size: 1.05rem; font-weight: 700; color: #101828;">
                            Position Already Occupied
                        </h3>
                    </div>
                    <button
                        type="button"
                        class="viewer-close-btn"
                        :disabled="isSubmitting"
                        @click="closeDuplicateRoleModal"
                        aria-label="Cancel"
                    >
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <p v-if="isOnlySelfHoldingRole" style="margin: 0 0 20px; font-size: 0.9rem; line-height: 1.5; color: #475467;">
                    <strong>You ({{ existingHolderSummary }})</strong> currently hold the <strong>{{ duplicateRoleName }}</strong> position.
                    Your active account cannot be deactivated automatically—would you like to {{ duplicateRoleMode === 'edit' ? "update this officer's role" : 'add this officer' }} anyway?
                </p>
                <p v-else style="margin: 0 0 20px; font-size: 0.9rem; line-height: 1.5; color: #475467;">
                    <strong>{{ existingHolderSummary }}</strong> currently holds the <strong>{{ duplicateRoleName }}</strong> position.
                    {{ duplicateRoleMode === 'edit' ? "Deactivate the old account or update this officer's role anyway?" : 'Deactivate the old account or add this officer anyway?' }}
                </p>

                <div class="duplicate-role-actions">
                    <template v-if="isOnlySelfHoldingRole">
                        <button
                            type="button"
                            class="btn-modal-cancel duplicate-role-btn"
                            :disabled="isSubmitting"
                            @click="closeDuplicateRoleModal"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            class="btn-modal-confirm maroon duplicate-role-btn"
                            :disabled="isSubmitting"
                            @click="handleConfirmDuplicateRole(false)"
                        >
                            <i v-if="isSubmitting" class="fa-solid fa-spinner fa-spin" style="margin-right: 6px;"></i>
                            <span>{{ isSubmitting ? 'Saving...' : (duplicateRoleMode === 'edit' ? 'Update Anyway' : 'Add Anyway') }}</span>
                        </button>
                    </template>
                    <template v-else>
                        <button
                            type="button"
                            class="btn-modal-cancel btn-add-anyway-maroon duplicate-role-btn"
                            :disabled="isSubmitting"
                            @click="handleConfirmDuplicateRole(false)"
                        >
                            {{ duplicateRoleMode === 'edit' ? 'Update Anyway' : 'Add Anyway' }}
                        </button>
                        <button
                            type="button"
                            class="btn-modal-confirm maroon duplicate-role-btn"
                            :disabled="isSubmitting"
                            @click="handleConfirmDuplicateRole(true)"
                        >
                            <i v-if="isSubmitting" class="fa-solid fa-spinner fa-spin" style="margin-right: 6px;"></i>
                            <span>{{ isSubmitting ? 'Saving...' : (duplicateRoleMode === 'edit' ? 'Deactivate & Update' : 'Deactivate & Add') }}</span>
                        </button>
                    </template>
                </div>
            </div>
        </div>
    </PortalLayout>
</template>

<style scoped>
.btn-add-anyway-maroon {
    border: 1.5px solid #5c0a18 !important;
    color: #5c0a18 !important;
    background: #ffffff !important;
    transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.btn-add-anyway-maroon:hover:not(:disabled) {
    background: #fdf2f4 !important;
    border-color: #4a0813 !important;
    color: #4a0813 !important;
}
.edit-role-unchanged-hint {
    margin: 8px 0 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8rem;
    color: #667085;
}
.edit-role-unchanged-hint i {
    color: #98a2b3;
    font-size: 0.82rem;
}
.duplicate-role-actions {
    display: flex;
    flex-wrap: nowrap;
    justify-content: flex-end;
    gap: 10px;
}
.duplicate-role-btn {
    white-space: nowrap;
}
@media (max-width: 640px) {
    .duplicate-role-actions {
        gap: 8px;
    }
    .duplicate-role-btn {
        flex: 1 1 0;
        min-width: 0;
        padding: 10px 10px !important;
        font-size: 0.82rem !important;
        text-align: center;
        justify-content: center;
    }
}
</style>
