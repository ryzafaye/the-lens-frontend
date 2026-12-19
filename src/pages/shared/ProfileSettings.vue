<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue';
import { useRoute } from 'vue-router';
import PortalLayout from '../../layouts/PortalLayout.vue';
import { getUser, updateProfileInfo, updatePassword } from '../../services/api.js';
import { setAuthUser, useAuthStore } from '../../stores/auth.js';
import { optimizeCloudinaryUrl, resolveUserAvatar } from '../../utils/image.js';
import {
    validatePupWebmail,
    validatePersonalEmail,
    normalizeEmail,
    extractApiErrorMessage,
    formatStudentNumberInput,
    validateStudentNumber,
    validateFullName,
    checkPasswordRules,
    validateStrongPassword,
} from '../../utils/validation.js';
import { confirmAction, showToast as globalShowToast } from '../../utils/modal.js';
import { prepareImageForUpload } from '../../utils/imageCompressor.js';
import '../../assets/css/shared-profile-settings.css';

// State
const route = useRoute();
const authStore = useAuthStore();
const isLoading = ref(true);
const activeTab = ref(route.query?.focus === 'password' || route.query?.tab === 'security' ? 'security' : 'profile');

// Input DOM refs
const studentNumberInputRef = ref(null);
const fullNameInputRef = ref(null);
const emailInputRef = ref(null);
const personalEmailInputRef = ref(null);
const currentPasswordInputRef = ref(null);
const newPasswordInputRef = ref(null);
const confirmPasswordInputRef = ref(null);

// Profile form state
const fullName = ref('');
const fullNameError = ref('');
const studentNumber = ref('');
const studentNumberError = ref('');
const email = ref('');
const emailError = ref('');
const personalEmail = ref('');
const personalEmailError = ref('');
const notificationEmailPreference = ref('pup_webmail');
const userRole = ref(localStorage.getItem('userRole') || 'Member');
const avatarPreview = ref('/images/member-placeholder.svg');
const avatarFile = ref(null);
const avatarError = ref('');
const removeAvatar = ref(false);
const isPreparingAvatar = ref(false);
const fileInputRef = ref(null);
const isSavingProfile = ref(false);

// Password form state
const currentPassword = ref('');
const currentPasswordError = ref('');
const newPassword = ref('');
const newPasswordError = ref('');
const confirmPassword = ref('');
const confirmPasswordError = ref('');
const showCurrentPassword = ref(false);
const showNewPassword = ref(false);
const showConfirmPassword = ref(false);
const isSavingPassword = ref(false);

// Field shake animation state
const shakingFields = ref({
    studentNumber: false,
    fullName: false,
    email: false,
    personalEmail: false,
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
});
let shakeTimer = null;

function triggerFieldShake(keys) {
    if (!Array.isArray(keys) || keys.length === 0) return;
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

// Toast replacement
function showToast(msg, type = 'success') {
    globalShowToast(msg, type);
}

// Password criteria checks
const passwordRules = computed(() => checkPasswordRules(newPassword.value));
const isLengthValid = computed(() => passwordRules.value.hasLength);
const hasUppercase = computed(() => passwordRules.value.hasUpper);
const hasLowercase = computed(() => passwordRules.value.hasLower);
const hasNumber = computed(() => passwordRules.value.hasNumber);
const hasSymbol = computed(() => passwordRules.value.hasSymbol);

const isMatchValid = computed(() => {
    return newPassword.value.length > 0 && newPassword.value === confirmPassword.value;
});

// Avatar URL resolver: ensures Cloudinary and relative URLs render cleanly
function resolveAvatarUrl(url) {
    return resolveUserAvatar(url);
}

const computedAvatarSrc = computed(() => {
    return resolveAvatarUrl(avatarPreview.value);
});

// Avatar handlers
function triggerAvatarUpload() {
    if (isPreparingAvatar.value) return;
    if (fileInputRef.value) {
        fileInputRef.value.click();
    }
}

async function onAvatarFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    isPreparingAvatar.value = true;
    avatarError.value = '';

    // Allow the browser to paint "Uploading image..." before heavy canvas work begins
    await new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
            setTimeout(resolve, 0);
        }
    });

    let result;
    try {
        result = await prepareImageForUpload(file, {
            allowedTypesMessage: 'Please upload a valid image file (PNG, JPG, WEBP).',
        });
    } finally {
        isPreparingAvatar.value = false;
    }

    if (!result?.ok || !result.file) {
        avatarError.value = result?.error || 'Invalid image file.';
        showToast(avatarError.value, 'error');
        e.target.value = '';
        return;
    }

    const readyFile = result.file;
    avatarError.value = '';
    avatarFile.value = readyFile;
    removeAvatar.value = false;

    if (String(avatarPreview.value || '').startsWith('blob:')) {
        URL.revokeObjectURL(avatarPreview.value);
    }
    avatarPreview.value = URL.createObjectURL(readyFile);
}

function handleRemoveAvatar() {
    avatarFile.value = null;
    avatarError.value = '';
    avatarPreview.value = '/images/member-placeholder.svg';
    removeAvatar.value = true;
    if (fileInputRef.value) fileInputRef.value.value = '';
}

function validateStudentNumberField() {
    const err = validateStudentNumber(studentNumber.value);
    studentNumberError.value = err;
    return !err;
}

function onStudentNumberInput(e) {
    const formatted = formatStudentNumberInput(e?.target?.value ?? studentNumber.value);
    studentNumber.value = formatted;
    if (e?.target) e.target.value = formatted;
    if (studentNumberError.value) {
        validateStudentNumberField();
    }
}

function validateFullNameField() {
    const err = validateFullName(fullName.value);
    fullNameError.value = err;
    return !err;
}

function onFullNameInput() {
    if (fullNameError.value) {
        validateFullNameField();
    }
}

function validateEmailField() {
    const err = validatePupWebmail(email.value);
    emailError.value = err;
    return !err;
}

function onEmailInput() {
    if (emailError.value) {
        validateEmailField();
    }
    if (personalEmailError.value && personalEmail.value) {
        validatePersonalEmailField();
    }
}

function validatePersonalEmailField() {
    const err = validatePersonalEmail(personalEmail.value, email.value);
    personalEmailError.value = err;
    return !err;
}

function onPersonalEmailInput() {
    if (personalEmailError.value) {
        validatePersonalEmailField();
    }
}

const hasValidPersonalEmail = computed(() => {
    const cleaned = normalizeEmail(personalEmail.value);
    if (!cleaned) return false;
    return !validatePersonalEmail(cleaned, email.value);
});

watch(hasValidPersonalEmail, (isValid) => {
    if (!isValid && notificationEmailPreference.value === 'personal_email') {
        notificationEmailPreference.value = 'pup_webmail';
    }
});

// Save Profile Information
async function handleSaveProfile() {
    if (isSavingProfile.value) return;

    studentNumber.value = studentNumber.value.trim().toUpperCase();
    email.value = normalizeEmail(email.value);
    personalEmail.value = normalizeEmail(personalEmail.value);

    const invalidKeys = [];
    if (!validateStudentNumberField()) invalidKeys.push('studentNumber');
    if (!validateFullNameField()) invalidKeys.push('fullName');
    if (!validateEmailField()) invalidKeys.push('email');
    if (!validatePersonalEmailField()) invalidKeys.push('personalEmail');

    if (invalidKeys.length > 0) {
        triggerFieldShake(invalidKeys);
        const focusMap = {
            studentNumber: studentNumberInputRef.value,
            fullName: fullNameInputRef.value,
            email: emailInputRef.value,
            personalEmail: personalEmailInputRef.value,
        };
        focusMap[invalidKeys[0]]?.focus();
        return;
    }

    const cleanedEmail = normalizeEmail(email.value);
    const cleanedPersonalEmail = normalizeEmail(personalEmail.value);
    const effectiveNotifPref = (cleanedPersonalEmail && notificationEmailPreference.value === 'personal_email')
        ? 'personal_email'
        : 'pup_webmail';
    email.value = cleanedEmail;
    personalEmail.value = cleanedPersonalEmail;
    notificationEmailPreference.value = effectiveNotifPref;

    const confirmed = await confirmAction({
        title: 'Save Profile Changes',
        message: 'Are you sure you want to update your profile information?',
        confirmText: 'Save Profile',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    isSavingProfile.value = true;
    try {
        const formData = new FormData();
        formData.append('full_name', fullName.value.trim());
        formData.append('student_number', studentNumber.value.trim().toUpperCase());
        formData.append('email', cleanedEmail);
        formData.append('personal_email', cleanedPersonalEmail);
        formData.append('notification_email_preference', effectiveNotifPref);

        if (avatarFile.value) {
            formData.append('avatar', avatarFile.value);
        } else if (removeAvatar.value) {
            formData.append('remove_avatar', '1');
        }

        const res = await updateProfileInfo(formData);
        showToast(res.message || 'Profile information updated successfully.', 'success');

        const freshAvatar = res.profile_picture_url || res.user?.profile_picture_url || res.user?.avatar_url;
        const freshName = res.user?.full_name || fullName.value.trim();
        const freshStudent = res.user?.student_number || studentNumber.value.trim().toUpperCase();
        const freshEmail = res.user?.email || cleanedEmail;
        const freshPersonalEmail = res.user?.personal_email ?? cleanedPersonalEmail;
        const freshNotifPref = res.user?.notification_email_preference || effectiveNotifPref;
        email.value = freshEmail;
        personalEmail.value = freshPersonalEmail || '';
        notificationEmailPreference.value = freshNotifPref;
        studentNumberError.value = '';
        fullNameError.value = '';
        emailError.value = '';
        personalEmailError.value = '';

        const baseUserSync = {
            full_name: freshName,
            student_number: freshStudent,
            email: freshEmail,
            personal_email: freshPersonalEmail || '',
            notification_email_preference: freshNotifPref,
        };

        if (removeAvatar.value) {
            avatarPreview.value = '/images/member-placeholder.svg';
            setAuthUser({
                ...baseUserSync,
                avatar_url: '/images/member-placeholder.svg',
                profile_picture_url: null,
            });
        } else if (freshAvatar) {
            avatarPreview.value = resolveAvatarUrl(freshAvatar);
            setAuthUser({
                ...baseUserSync,
                avatar_url: freshAvatar,
                profile_picture_url: freshAvatar,
            });
        } else {
            setAuthUser(baseUserSync);
        }

        removeAvatar.value = false;
        avatarFile.value = null;
        if (fileInputRef.value) fileInputRef.value.value = '';
    } catch (err) {
        const apiErrors = err.response?.data?.errors || {};
        const shakeServerKeys = [];
        if (apiErrors.student_number) {
            studentNumberError.value = Array.isArray(apiErrors.student_number) ? apiErrors.student_number[0] : apiErrors.student_number;
            shakeServerKeys.push('studentNumber');
        }
        if (apiErrors.full_name) {
            fullNameError.value = Array.isArray(apiErrors.full_name) ? apiErrors.full_name[0] : apiErrors.full_name;
            shakeServerKeys.push('fullName');
        }
        if (apiErrors.email) {
            emailError.value = Array.isArray(apiErrors.email) ? apiErrors.email[0] : apiErrors.email;
            shakeServerKeys.push('email');
        }
        if (apiErrors.personal_email) {
            personalEmailError.value = Array.isArray(apiErrors.personal_email) ? apiErrors.personal_email[0] : apiErrors.personal_email;
            shakeServerKeys.push('personalEmail');
        }
        if (apiErrors.notification_email_preference) {
            personalEmailError.value = Array.isArray(apiErrors.notification_email_preference) ? apiErrors.notification_email_preference[0] : apiErrors.notification_email_preference;
            shakeServerKeys.push('personalEmail');
        }
        if (apiErrors.avatar) {
            avatarError.value = Array.isArray(apiErrors.avatar) ? apiErrors.avatar[0] : apiErrors.avatar;
        }
        if (shakeServerKeys.length > 0) {
            triggerFieldShake(shakeServerKeys);
        } else if (!avatarError.value) {
            showToast(extractApiErrorMessage(err, 'Failed to update profile.'), 'error');
        }
    } finally {
        isSavingProfile.value = false;
    }
}

function validateCurrentPasswordField() {
    if (!currentPassword.value) {
        currentPasswordError.value = 'Current password is required.';
        return false;
    }
    currentPasswordError.value = '';
    return true;
}

function validateNewPasswordField() {
    const err = validateStrongPassword(newPassword.value);
    if (err) {
        newPasswordError.value = err;
        return false;
    }
    if (currentPassword.value && newPassword.value === currentPassword.value) {
        newPasswordError.value = 'New password must be different from your current password.';
        return false;
    }
    newPasswordError.value = '';
    return true;
}

function validateConfirmPasswordField() {
    if (!confirmPassword.value) {
        confirmPasswordError.value = 'Please confirm your new password.';
        return false;
    }
    if (newPassword.value !== confirmPassword.value) {
        confirmPasswordError.value = 'New and confirm passwords do not match.';
        return false;
    }
    confirmPasswordError.value = '';
    return true;
}

function onCurrentPasswordInput() {
    if (currentPasswordError.value) validateCurrentPasswordField();
    if (newPasswordError.value && newPassword.value) validateNewPasswordField();
}

function onNewPasswordInput() {
    if (newPasswordError.value) validateNewPasswordField();
    if (confirmPasswordError.value && confirmPassword.value) validateConfirmPasswordField();
}

function onConfirmPasswordInput() {
    if (confirmPasswordError.value) validateConfirmPasswordField();
}

// Update Password
async function handleUpdatePassword() {
    if (isSavingPassword.value) return;

    const invalidKeys = [];
    if (!validateCurrentPasswordField()) invalidKeys.push('currentPassword');
    if (!validateNewPasswordField()) invalidKeys.push('newPassword');
    if (!validateConfirmPasswordField()) invalidKeys.push('confirmPassword');

    if (invalidKeys.length > 0) {
        triggerFieldShake(invalidKeys);
        const focusMap = {
            currentPassword: currentPasswordInputRef.value,
            newPassword: newPasswordInputRef.value,
            confirmPassword: confirmPasswordInputRef.value,
        };
        focusMap[invalidKeys[0]]?.focus();
        return;
    }

    const confirmed = await confirmAction({
        title: 'Update Password',
        message: 'Are you sure you want to change your account password?',
        confirmText: 'Change Password',
        cancelText: 'Cancel',
        type: 'maroon',
    });
    if (!confirmed) return;

    isSavingPassword.value = true;
    try {
        const res = await updatePassword({
            current_password: currentPassword.value,
            new_password: newPassword.value,
            new_password_confirmation: confirmPassword.value,
        });

        if (res?.user) {
            authStore.setUser(res.user);
        } else {
            authStore.setUser({ recommend_password_change: false });
        }

        showToast(res.message || 'Password changed successfully.', 'success');
        currentPassword.value = '';
        newPassword.value = '';
        confirmPassword.value = '';
        currentPasswordError.value = '';
        newPasswordError.value = '';
        confirmPasswordError.value = '';
    } catch (err) {
        const apiErrors = err.response?.data?.errors || {};
        const shakeKeys = [];
        if (apiErrors.current_password) {
            currentPasswordError.value = Array.isArray(apiErrors.current_password)
                ? apiErrors.current_password[0]
                : apiErrors.current_password;
            shakeKeys.push('currentPassword');
        }
        if (apiErrors.new_password) {
            newPasswordError.value = Array.isArray(apiErrors.new_password)
                ? apiErrors.new_password[0]
                : apiErrors.new_password;
            shakeKeys.push('newPassword');
        }
        if (!shakeKeys.length && (err.response?.status === 422 || /current password/i.test(err.response?.data?.message || ''))) {
            currentPasswordError.value = err.response?.data?.message || 'The provided current password does not match our records.';
            shakeKeys.push('currentPassword');
        }
        if (shakeKeys.length > 0) {
            triggerFieldShake(shakeKeys);
        } else {
            const errMsg = extractApiErrorMessage(err, 'Failed to update password. Please check your current password.');
            showToast(errMsg, 'error');
        }
    } finally {
        isSavingPassword.value = false;
    }
}

async function loadProfile() {
    // Immediate zero-latency hydration from cached user
    const cachedName = localStorage.getItem('userName') || localStorage.getItem('executiveName');
    const cachedStudent = localStorage.getItem('studentNumber');
    const cachedEmail = localStorage.getItem('userEmail');
    const cachedPersonalEmail = localStorage.getItem('userPersonalEmail');
    const cachedNotifPref = localStorage.getItem('userNotifEmailPref');
    const cachedAvatar = localStorage.getItem('userAvatar');
    if (cachedName) fullName.value = cachedName;
    if (cachedStudent) studentNumber.value = cachedStudent;
    if (cachedEmail) email.value = cachedEmail;
    if (cachedPersonalEmail) personalEmail.value = cachedPersonalEmail;
    if (cachedNotifPref) notificationEmailPreference.value = cachedNotifPref;
    if (cachedAvatar) avatarPreview.value = resolveAvatarUrl(cachedAvatar);

    try {
        const data = await getUser();
        const user = data?.user || data;
        if (user) {
            fullName.value = user.full_name || user.name || '';
            studentNumber.value = user.student_number || '';
            email.value = user.email || '';
            personalEmail.value = user.personal_email || '';
            notificationEmailPreference.value = (user.notification_email_preference === 'personal_email' && user.personal_email)
                ? 'personal_email'
                : 'pup_webmail';
            userRole.value = user.role?.role_name || user.role || 'Member';
            const userAvatar = user.profile_picture_url || user.avatar_url || user.avatar;
            if (userAvatar) {
                avatarPreview.value = resolveAvatarUrl(userAvatar);
            }
            setAuthUser(user);
        }
    } catch (err) {
        console.error('Failed to load profile data:', err);
    } finally {
        isLoading.value = false;
    }
}

function focusPasswordSectionIfRequested() {
    if (route.query?.focus === 'password' || route.query?.tab === 'security') {
        activeTab.value = 'security';
    } else if (route.query?.tab === 'profile') {
        activeTab.value = 'profile';
    }
    if (route.query?.focus !== 'password') return;
    nextTick(() => {
        const el = document.getElementById('security-heading');
        el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        setTimeout(() => {
            currentPasswordInputRef.value?.focus?.();
        }, 160);
    });
}

watch(
    () => [route.query?.focus, route.query?.tab],
    () => {
        focusPasswordSectionIfRequested();
    }
);

onMounted(async () => {
    await loadProfile();
    focusPasswordSectionIfRequested();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div class="profile-settings-container">
                <!-- Page Header (Standard Design) -->
                <div class="profile-header-row animate-fade-in delay-1">
                    <div class="profile-title-wrap">
                        <h1 class="page-title">Profile Settings</h1>
                    </div>
                </div>

                <!-- Standard Portal Tabs (Profile | Security) -->
                <div class="profile-tabs-nav animate-fade-in delay-1" role="tablist" aria-label="Profile settings sections">
                    <button
                        type="button"
                        id="tab-btn-profile"
                        class="profile-tab-btn"
                        :class="{ active: activeTab === 'profile' }"
                        role="tab"
                        :aria-selected="activeTab === 'profile'"
                        aria-controls="panel-profile"
                        @click="activeTab = 'profile'"
                    >
                        <i class="fa-regular fa-id-badge" aria-hidden="true"></i>
                        <span>Profile</span>
                    </button>
                    <button
                        type="button"
                        id="tab-btn-security"
                        class="profile-tab-btn"
                        :class="{ active: activeTab === 'security' }"
                        role="tab"
                        :aria-selected="activeTab === 'security'"
                        aria-controls="panel-security"
                        @click="activeTab = 'security'"
                    >
                        <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
                        <span>Security</span>
                    </button>
                </div>

                <!-- Tab Panels -->
                <div class="profile-tab-content animate-fade-in delay-2">
                    <!-- TAB 1: PROFILE INFORMATION -->
                    <section
                        v-show="activeTab === 'profile'"
                        id="panel-profile"
                        class="settings-card"
                        role="tabpanel"
                        aria-labelledby="tab-btn-profile"
                    >
                        <div class="settings-card-header">
                            <div class="settings-card-icon">
                                <i class="fa-regular fa-id-badge"></i>
                            </div>
                            <div class="settings-card-titles">
                                <h2 id="exec-info-heading">{{ userRole }} Profile</h2>
                                <p>Update your personal details, editorial photo, and notification email preferences.</p>
                            </div>
                        </div>

                        <form id="profile-info-form" @submit.prevent="handleSaveProfile" class="settings-card-body" novalidate>
                            <!-- Profile Picture Upload Row -->
                            <div class="profile-avatar-row">
                                <div class="avatar-preview-wrapper">
                                    <img
                                        id="avatar-preview-img"
                                        class="avatar-preview-img"
                                        :src="computedAvatarSrc"
                                        alt="Avatar"
                                    >
                                    <div v-if="isPreparingAvatar" class="avatar-uploading-overlay" role="status" aria-live="polite">
                                        <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                                    </div>
                                </div>
                                <div class="avatar-upload-info">
                                    <span class="settings-label">Profile Picture</span>
                                    <div class="avatar-actions-group">
                                        <button
                                            type="button"
                                            id="btn-change-avatar"
                                            class="btn-upload-avatar"
                                            :disabled="isPreparingAvatar"
                                            @click="triggerAvatarUpload"
                                        >
                                            <i :class="isPreparingAvatar ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-arrow-up-from-bracket'"></i>
                                            <span>{{ isPreparingAvatar ? 'Uploading image...' : 'Upload Photo' }}</span>
                                        </button>
                                        <button
                                            type="button"
                                            id="btn-reset-avatar"
                                            class="btn-reset-avatar"
                                            :disabled="isPreparingAvatar"
                                            @click="handleRemoveAvatar"
                                            title="Reset to default placeholder"
                                        >
                                            <i class="fa-regular fa-trash-can"></i>
                                            <span>Remove</span>
                                        </button>
                                        <input
                                            type="file"
                                            ref="fileInputRef"
                                            @change="onAvatarFileChange"
                                            accept="image/png, image/jpeg, image/webp"
                                            style="display: none;"
                                            aria-label="Upload profile picture"
                                        >
                                    </div>
                                    <p class="avatar-hint-text">Supported formats: JPG, PNG, or WEBP &bull; Max file size: 30MB.</p>
                                    <p v-if="avatarError" class="settings-field-error" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ avatarError }}</span>
                                    </p>
                                </div>
                            </div>

                            <!-- Row 1: Identity (Full Name | Student Number | Role) -->
                            <div class="profile-fields-row-3">
                                <div class="settings-field-group">
                                    <label for="input-full-name" class="settings-label">
                                        <span>Full Name <span class="req">*</span></span>
                                    </label>
                                    <input
                                        ref="fullNameInputRef"
                                        type="text"
                                        id="input-full-name"
                                        v-model="fullName"
                                        @input="onFullNameInput"
                                        @blur="validateFullNameField"
                                        class="settings-input"
                                        :class="{
                                            'is-invalid': !!fullNameError,
                                            'is-shaking': shakingFields.fullName,
                                        }"
                                        placeholder="Enter your full name"
                                        required
                                        maxlength="80"
                                        autocomplete="name"
                                    >
                                    <p v-if="fullNameError" class="settings-field-error" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ fullNameError }}</span>
                                    </p>
                                </div>

                                <div class="settings-field-group">
                                    <label for="input-student-number" class="settings-label">
                                        <span>Student Number <span class="req">*</span></span>
                                    </label>
                                    <input
                                        ref="studentNumberInputRef"
                                        type="text"
                                        id="input-student-number"
                                        :value="studentNumber"
                                        @input="onStudentNumberInput"
                                        @blur="validateStudentNumberField"
                                        class="settings-input"
                                        :class="{
                                            'is-invalid': !!studentNumberError,
                                            'is-shaking': shakingFields.studentNumber,
                                        }"
                                        placeholder="e.g. 2024-00010-BN-0"
                                        required
                                        maxlength="15"
                                        autocomplete="off"
                                    >
                                    <p v-if="studentNumberError" class="settings-field-error" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ studentNumberError }}</span>
                                    </p>
                                </div>

                                <div class="settings-field-group">
                                    <label for="input-officer-role" class="settings-label">
                                        <span>Role</span>
                                    </label>
                                    <input
                                        type="text"
                                        id="input-officer-role"
                                        class="settings-input"
                                        :value="userRole"
                                        readonly
                                        disabled
                                    >
                                </div>
                            </div>

                            <!-- Row 2: Email Addresses (PUP Webmail | Personal Email) -->
                            <div class="profile-fields-row-2">
                                <div class="settings-field-group">
                                    <label for="input-email" class="settings-label">
                                        <span>PUP Webmail <span class="req">*</span></span>
                                    </label>
                                    <input
                                        ref="emailInputRef"
                                        type="email"
                                        id="input-email"
                                        v-model="email"
                                        @input="onEmailInput"
                                        @blur="validateEmailField"
                                        class="settings-input"
                                        :class="{
                                            'is-invalid': !!emailError,
                                            'is-shaking': shakingFields.email,
                                        }"
                                        placeholder="e.g. name@iskolarngbayan.pup.edu.ph"
                                        required
                                        maxlength="255"
                                        autocomplete="email"
                                    >
                                    <p v-if="emailError" class="settings-field-error" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ emailError }}</span>
                                    </p>
                                    <p v-else class="settings-field-note">Must end in @iskolarngbayan.pup.edu.ph</p>
                                </div>

                                <div class="settings-field-group">
                                    <label for="input-personal-email" class="settings-label">
                                        <span>Personal Email <span class="optional-badge">(Optional)</span></span>
                                    </label>
                                    <input
                                        ref="personalEmailInputRef"
                                        type="email"
                                        id="input-personal-email"
                                        v-model="personalEmail"
                                        @input="onPersonalEmailInput"
                                        @blur="validatePersonalEmailField"
                                        class="settings-input"
                                        :class="{
                                            'is-invalid': !!personalEmailError,
                                            'is-shaking': shakingFields.personalEmail,
                                        }"
                                        placeholder="e.g. officer@gmail.com"
                                        maxlength="255"
                                        autocomplete="email"
                                    >
                                    <p v-if="personalEmailError" class="settings-field-error" role="alert">
                                        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                        <span>{{ personalEmailError }}</span>
                                    </p>
                                    <p v-else class="settings-field-note">Link a non-PUP email for routine notifications or password recovery.</p>
                                </div>
                            </div>

                            <!-- Row 3: Preferred Notification Email -->
                            <div class="settings-field-group profile-notif-section">
                                <label class="settings-label">
                                    <span>Preferred Notification Email</span>
                                </label>
                                <div class="profile-notif-cards">
                                    <label
                                        class="profile-notif-card"
                                        :class="{ active: notificationEmailPreference === 'pup_webmail' }"
                                    >
                                        <input
                                            type="radio"
                                            name="profile_notif_pref"
                                            value="pup_webmail"
                                            v-model="notificationEmailPreference"
                                        >
                                        <div class="profile-notif-card-copy">
                                            <div class="profile-notif-card-title">PUP Webmail</div>
                                            <div class="profile-notif-card-sub">{{ email || 'Official PUP email' }}</div>
                                        </div>
                                    </label>

                                    <label
                                        class="profile-notif-card"
                                        :class="{
                                            active: notificationEmailPreference === 'personal_email',
                                            disabled: !hasValidPersonalEmail,
                                        }"
                                    >
                                        <input
                                            type="radio"
                                            name="profile_notif_pref"
                                            value="personal_email"
                                            v-model="notificationEmailPreference"
                                            :disabled="!hasValidPersonalEmail"
                                        >
                                        <div class="profile-notif-card-copy">
                                            <div class="profile-notif-card-title">Personal Email</div>
                                            <div class="profile-notif-card-sub">
                                                {{ hasValidPersonalEmail ? personalEmail : 'Enter a valid personal email first' }}
                                            </div>
                                        </div>
                                    </label>
                                </div>
                                <p class="settings-field-note profile-notif-info">
                                    <i class="fa-solid fa-circle-info" aria-hidden="true"></i>
                                    <span>Routine notifications follow your preference above.</span>
                                </p>
                            </div>

                            <!-- Submit Action -->
                            <div class="card-actions-row">
                                <button
                                    type="submit"
                                    id="btn-save-profile"
                                    class="btn-save-primary"
                                    :disabled="isSavingProfile"
                                >
                                    <i class="fa-solid fa-check"></i>
                                    <span>{{ isSavingProfile ? 'Saving…' : 'Save Changes' }}</span>
                                </button>
                            </div>
                        </form>
                    </section>

                    <!-- TAB 2: SECURITY & PASSWORD -->
                    <section
                        v-show="activeTab === 'security'"
                        id="panel-security"
                        class="settings-card"
                        role="tabpanel"
                        aria-labelledby="tab-btn-security"
                    >
                        <div class="settings-card-header">
                            <div class="settings-card-icon">
                                <i class="fa-solid fa-shield-halved"></i>
                            </div>
                            <div class="settings-card-titles">
                                <h2 id="security-heading">Account Security</h2>
                                <p>Ensure your account remains safe with a strong, unique password.</p>
                            </div>
                        </div>

                        <form id="password-form" @submit.prevent="handleUpdatePassword" class="settings-card-body" novalidate>
                            <div class="security-tab-grid">
                                <!-- Left Column: Password Fields -->
                                <div class="security-fields-col">
                                    <!-- Current Password Field -->
                                    <div class="settings-field-group">
                                        <label for="input-current-password" class="settings-label">
                                            <span>Current Password <span class="req">*</span></span>
                                        </label>
                                        <div
                                            class="password-input-wrapper"
                                            :class="{ 'is-shaking': shakingFields.currentPassword }"
                                        >
                                            <input
                                                ref="currentPasswordInputRef"
                                                :type="showCurrentPassword ? 'text' : 'password'"
                                                id="input-current-password"
                                                v-model="currentPassword"
                                                @input="onCurrentPasswordInput"
                                                @blur="validateCurrentPasswordField"
                                                class="settings-input"
                                                :class="{ 'is-invalid': !!currentPasswordError }"
                                                placeholder="Enter current password"
                                                required
                                                autocomplete="current-password"
                                            >
                                            <button
                                                type="button"
                                                class="password-toggle-btn"
                                                @click="showCurrentPassword = !showCurrentPassword"
                                                aria-label="Toggle current password visibility"
                                            >
                                                <i class="fa-regular" :class="showCurrentPassword ? 'fa-eye-slash' : 'fa-eye'"></i>
                                            </button>
                                        </div>
                                        <p v-if="currentPasswordError" class="settings-field-error" role="alert">
                                            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                            <span>{{ currentPasswordError }}</span>
                                        </p>
                                    </div>

                                    <!-- New Password Field -->
                                    <div class="settings-field-group">
                                        <label for="input-new-password" class="settings-label">
                                            <span>New Password <span class="req">*</span></span>
                                        </label>
                                        <div
                                            class="password-input-wrapper"
                                            :class="{ 'is-shaking': shakingFields.newPassword }"
                                        >
                                            <input
                                                ref="newPasswordInputRef"
                                                :type="showNewPassword ? 'text' : 'password'"
                                                id="input-new-password"
                                                v-model="newPassword"
                                                @input="onNewPasswordInput"
                                                @blur="validateNewPasswordField"
                                                class="settings-input"
                                                :class="{ 'is-invalid': !!newPasswordError }"
                                                placeholder="Enter new password"
                                                required
                                                minlength="6"
                                                autocomplete="new-password"
                                            >
                                            <button
                                                type="button"
                                                class="password-toggle-btn"
                                                @click="showNewPassword = !showNewPassword"
                                                aria-label="Toggle new password visibility"
                                            >
                                                <i class="fa-regular" :class="showNewPassword ? 'fa-eye-slash' : 'fa-eye'"></i>
                                            </button>
                                        </div>
                                        <p v-if="newPasswordError" class="settings-field-error" role="alert">
                                            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                            <span>{{ newPasswordError }}</span>
                                        </p>
                                    </div>

                                    <!-- Confirm New Password Field -->
                                    <div class="settings-field-group">
                                        <label for="input-confirm-password" class="settings-label">
                                            <span>Confirm New Password <span class="req">*</span></span>
                                        </label>
                                        <div
                                            class="password-input-wrapper"
                                            :class="{ 'is-shaking': shakingFields.confirmPassword }"
                                        >
                                            <input
                                                ref="confirmPasswordInputRef"
                                                :type="showConfirmPassword ? 'text' : 'password'"
                                                id="input-confirm-password"
                                                v-model="confirmPassword"
                                                @input="onConfirmPasswordInput"
                                                @blur="validateConfirmPasswordField"
                                                class="settings-input"
                                                :class="{ 'is-invalid': !!confirmPasswordError }"
                                                placeholder="Re-enter new password"
                                                required
                                                minlength="6"
                                                autocomplete="new-password"
                                            >
                                            <button
                                                type="button"
                                                class="password-toggle-btn"
                                                @click="showConfirmPassword = !showConfirmPassword"
                                                aria-label="Toggle confirm password visibility"
                                            >
                                                <i class="fa-regular" :class="showConfirmPassword ? 'fa-eye-slash' : 'fa-eye'"></i>
                                            </button>
                                        </div>
                                        <p v-if="confirmPasswordError" class="settings-field-error" role="alert">
                                            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                            <span>{{ confirmPasswordError }}</span>
                                        </p>
                                    </div>
                                </div>

                                <!-- Right Column: Password Requirements Panel -->
                                <aside class="security-criteria-col" aria-label="Password requirements">
                                    <div class="password-criteria-list security-criteria-panel" aria-live="polite">
                                        <h3 class="security-criteria-heading">Password Requirements</h3>
                                        <p class="security-criteria-sub">Your new password must meet all of the following rules:</p>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: isLengthValid, 'unmet-error': newPassword && !isLengthValid }"
                                            id="crit-length"
                                        >
                                            <i :class="isLengthValid ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>Minimum 6 characters</span>
                                        </div>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: hasUppercase, 'unmet-error': newPassword && !hasUppercase }"
                                            id="crit-upper"
                                        >
                                            <i :class="hasUppercase ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>At least 1 uppercase letter (A–Z)</span>
                                        </div>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: hasLowercase, 'unmet-error': newPassword && !hasLowercase }"
                                            id="crit-lower"
                                        >
                                            <i :class="hasLowercase ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>At least 1 lowercase letter (a–z)</span>
                                        </div>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: hasNumber, 'unmet-error': newPassword && !hasNumber }"
                                            id="crit-number"
                                        >
                                            <i :class="hasNumber ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>At least 1 number (0–9)</span>
                                        </div>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: hasSymbol, 'unmet-error': newPassword && !hasSymbol }"
                                            id="crit-symbol"
                                        >
                                            <i :class="hasSymbol ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>At least 1 symbol (e.g. ! @ # $ %)</span>
                                        </div>
                                        <div
                                            class="password-criteria-item"
                                            :class="{ met: isMatchValid, 'unmet-error': confirmPassword && !isMatchValid }"
                                            id="crit-match"
                                        >
                                            <i :class="isMatchValid ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'"></i>
                                            <span>New and confirm passwords must match</span>
                                        </div>
                                    </div>
                                </aside>
                            </div>

                            <!-- Submit Action -->
                            <div class="card-actions-row">
                                <button
                                    type="submit"
                                    id="btn-update-password"
                                    class="btn-update-maroon"
                                    :disabled="isSavingPassword"
                                >
                                    <i class="fa-solid fa-key"></i>
                                    <span>{{ isSavingPassword ? 'Updating…' : 'Update Password' }}</span>
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            </div>
        </main>
    </PortalLayout>
</template>
