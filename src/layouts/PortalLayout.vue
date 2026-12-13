<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { currentUser, setAuthUser, clearAuthUser, useAuthStore } from '../stores/auth.js';
import { dismissPasswordChangePrompt, updatePassword } from '../services/api.js';
import { getRolePermissions } from '../utils/permissions.js';
import { useSidebarPendingCounts } from '../composables/useSidebarPendingCounts.js';
import { resolveUserAvatar } from '../utils/image.js';
import {
    validateStrongPassword,
    checkPasswordRules,
    validatePersonalEmail,
    normalizeEmail,
    extractApiErrorMessage,
} from '../utils/validation.js';
import { showToast } from '../utils/modal.js';
import LogoutModal from '../components/LogoutModal.vue';
import '../assets/css/executive-dashboard.css';
import '../assets/css/executive-modals.css';

const logoImg = '/images/logo.jpg';
const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const user = currentUser;

const perms = computed(() => {
    const rawRole = authStore.currentRole || user.role || '';
    const serverPerms = authStore.user?.permissions || user.permissions || null;
    return getRolePermissions(rawRole, serverPerms);
});

const isOfficer = computed(() => perms.value.isOfficer);
const canViewFeedback = computed(() => perms.value.canViewFeedback);
const profilePath = computed(() => (isOfficer.value ? '/officer/profile-settings' : '/staffer/profile-settings'));

const { pendingCounts } = useSidebarPendingCounts(isOfficer, canViewFeedback);

const navItems = computed(() => {
    if (!perms.value.isOfficer) {
        return [
            { label: 'Dashboard', to: '/staffer/dashboard', icon: 'fa-solid fa-chart-pie', exact: true },
            { label: 'Submit Article', to: '/staffer/submit-article', icon: 'fa-solid fa-feather-pointed' },
            { label: 'Manage My Articles', to: '/staffer/my-submissions', icon: 'fa-regular fa-file-lines' },
        ];
    }

    const items = [
        { label: 'Dashboard', to: '/officer/dashboard', icon: 'fa-solid fa-chart-pie', exact: true },
        { label: 'Write / Publish Article', to: '/officer/write', icon: 'fa-solid fa-feather-pointed' },
        { label: 'Manage Articles', to: '/officer/manage-articles', icon: 'fa-regular fa-newspaper' },
        {
            label: 'Staffer Submissions',
            to: '/officer/staffer-submissions',
            icon: 'fa-solid fa-inbox',
            badge: pendingCounts.stafferSubmissions > 0 ? pendingCounts.stafferSubmissions : null,
        },
    ];

    if (perms.value.canManageAccounts) {
        items.push({
            label: 'Account Management',
            to: '/officer/manage-accounts',
            icon: 'fa-solid fa-user-group',
        });
    }

    if (perms.value.canManageTransparency) {
        items.push({
            label: 'Transparency Documents',
            to: '/officer/transparency',
            icon: 'fa-solid fa-file-invoice-dollar',
        });
    }

    if (perms.value.canViewFeedback) {
        items.push({
            label: 'Feedback to the Editor',
            to: '/officer/feedback',
            icon: 'fa-regular fa-comments',
            badge: pendingCounts.feedbackUnread > 0 ? pendingCounts.feedbackUnread : null,
            badgeTitle: `${pendingCounts.feedbackUnread || 0} unread feedback message${pendingCounts.feedbackUnread === 1 ? '' : 's'}`,
        });
    }

    items.push({
        label: 'Activity Logs',
        to: '/officer/activity-logs',
        icon: 'fa-solid fa-clock-rotate-left',
    });

    return items;
});

function isRouteActive(item) {
    if (item.exact) {
        return route.path === item.to;
    }
    return route.path.startsWith(item.to);
}

const isMobileNavOpen = ref(false);
const clockDisplay = ref('');
let clockTimer = null;

function resolveAvatarUrl(url) {
    return resolveUserAvatar(url || user);
}

function updateClock() {
    const now = new Date();
    const datePart = now.toLocaleDateString('en-US', {
        timeZone: 'Asia/Manila',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
    const timePart = now.toLocaleTimeString('en-US', {
        timeZone: 'Asia/Manila',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    });
    clockDisplay.value = `${datePart} | ${timePart}`;
}

function toggleMobileNav() {
    isMobileNavOpen.value = !isMobileNavOpen.value;
    document.body.classList.toggle('mobile-nav-open', isMobileNavOpen.value);
}

function closeMobileNav() {
    isMobileNavOpen.value = false;
    document.body.classList.remove('mobile-nav-open');
}

function openPublicSite(event) {
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1)) {
        return;
    }
    if (event) event.preventDefault();
    closeMobileNav();
    router.push('/').catch(() => {
        window.location.href = '/';
    });
}

const showLogoutModal = ref(false);
const isLoggingOut = ref(false);

const passwordPromptDismissedThisSession = ref(false);
const isDismissingPasswordPrompt = ref(false);

// First-login onboarding modal state
const onboardingCurrentPassword = ref('thelenspupBN0');
const onboardingNewPassword = ref('');
const onboardingConfirmPassword = ref('');
const showOnboardingCurrentPw = ref(false);
const showOnboardingNewPw = ref(false);
const showOnboardingConfirmPw = ref(false);
const onboardingPersonalEmail = ref('');
const onboardingNotifPref = ref('pup_webmail');
const onboardingErrors = ref({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    personalEmail: '',
    general: '',
});
const isSavingOnboarding = ref(false);

const onboardingPwRules = computed(() => checkPasswordRules(onboardingNewPassword.value));
const onboardingHasValidPersonalEmail = computed(() => {
    const trimmed = normalizeEmail(onboardingPersonalEmail.value);
    if (!trimmed) return false;
    return !validatePersonalEmail(trimmed, authStore.user?.email || currentUser.email || '');
});

watch(onboardingHasValidPersonalEmail, (isValid) => {
    if (!isValid && onboardingNotifPref.value === 'personal_email') {
        onboardingNotifPref.value = 'pup_webmail';
    }
});

function hydrateOnboardingFields() {
    const u = authStore.user || currentUser;
    onboardingCurrentPassword.value = 'thelenspupBN0';
    onboardingNewPassword.value = '';
    onboardingConfirmPassword.value = '';
    onboardingPersonalEmail.value = u?.personal_email || '';
    onboardingNotifPref.value = (u?.notification_email_preference === 'personal_email' && u?.personal_email)
        ? 'personal_email'
        : 'pup_webmail';
    onboardingErrors.value = {
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
        personalEmail: '',
        general: '',
    };
}

function getSessionPromptKey() {
    const uid = authStore.user?.id || currentUser.id || 'anon';
    return `lens_pw_prompt_deferred_${uid}`;
}

function readSessionPromptDeferred() {
    try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
            return window.sessionStorage.getItem(getSessionPromptKey()) === '1';
        }
    } catch {}
    return false;
}

function markSessionPromptDeferred() {
    passwordPromptDismissedThisSession.value = true;
    try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(getSessionPromptKey(), '1');
        }
    } catch {}
}

const showFirstLoginPasswordPrompt = computed(() => {
    if (!authStore.sessionVerified) return false;
    if (route.path.includes('/profile-settings')) return false;
    if (passwordPromptDismissedThisSession.value || readSessionPromptDeferred()) return false;
    return Boolean(authStore.user?.recommend_password_change || currentUser.recommend_password_change);
});

watch(
    showFirstLoginPasswordPrompt,
    (isOpen) => {
        if (isOpen) {
            hydrateOnboardingFields();
        }
    },
    { immediate: true }
);

async function handleSkipPasswordPrompt() {
    if (isDismissingPasswordPrompt.value || isSavingOnboarding.value) return;
    isDismissingPasswordPrompt.value = true;
    try {
        const res = await dismissPasswordChangePrompt();
        if (res?.user) {
            authStore.setUser(res.user);
        } else {
            authStore.setUser({ recommend_password_change: false });
        }
    } catch {
        authStore.setUser({ recommend_password_change: false });
    } finally {
        markSessionPromptDeferred();
        isDismissingPasswordPrompt.value = false;
    }
}

async function handleSubmitOnboarding() {
    if (isSavingOnboarding.value) return;

    onboardingErrors.value = {
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
        personalEmail: '',
        general: '',
    };

    let hasError = false;
    if (!onboardingCurrentPassword.value) {
        onboardingErrors.value.currentPassword = 'Current password is required.';
        hasError = true;
    }

    const pwErr = validateStrongPassword(onboardingNewPassword.value);
    if (pwErr) {
        onboardingErrors.value.newPassword = pwErr;
        hasError = true;
    } else if (onboardingNewPassword.value === onboardingCurrentPassword.value) {
        onboardingErrors.value.newPassword = 'New password must be different from your current password.';
        hasError = true;
    }

    if (!onboardingConfirmPassword.value) {
        onboardingErrors.value.confirmPassword = 'Please confirm your new password.';
        hasError = true;
    } else if (onboardingNewPassword.value !== onboardingConfirmPassword.value) {
        onboardingErrors.value.confirmPassword = 'New and confirm passwords do not match.';
        hasError = true;
    }

    const cleanedPersonalEmail = normalizeEmail(onboardingPersonalEmail.value);
    if (cleanedPersonalEmail) {
        const peErr = validatePersonalEmail(cleanedPersonalEmail, authStore.user?.email || currentUser.email || '');
        if (peErr) {
            onboardingErrors.value.personalEmail = peErr;
            hasError = true;
        }
    }

    if (hasError) return;

    isSavingOnboarding.value = true;
    try {
        const effectivePref = (cleanedPersonalEmail && onboardingNotifPref.value === 'personal_email')
            ? 'personal_email'
            : 'pup_webmail';

        const res = await updatePassword({
            current_password: onboardingCurrentPassword.value,
            new_password: onboardingNewPassword.value,
            new_password_confirmation: onboardingConfirmPassword.value,
            personal_email: cleanedPersonalEmail || null,
            notification_email_preference: effectivePref,
        });

        if (res?.user) {
            authStore.setUser(res.user);
        } else {
            authStore.setUser({
                recommend_password_change: false,
                personal_email: cleanedPersonalEmail || '',
                notification_email_preference: effectivePref,
            });
        }

        markSessionPromptDeferred();
        showToast(res?.message || 'Password and notification preferences saved.', 'success');
    } catch (err) {
        const apiErrors = err.response?.data?.errors || {};
        if (apiErrors.current_password) {
            onboardingErrors.value.currentPassword = Array.isArray(apiErrors.current_password) ? apiErrors.current_password[0] : apiErrors.current_password;
        }
        if (apiErrors.new_password) {
            onboardingErrors.value.newPassword = Array.isArray(apiErrors.new_password) ? apiErrors.new_password[0] : apiErrors.new_password;
        }
        if (apiErrors.personal_email) {
            onboardingErrors.value.personalEmail = Array.isArray(apiErrors.personal_email) ? apiErrors.personal_email[0] : apiErrors.personal_email;
        }
        if (!onboardingErrors.value.currentPassword && !onboardingErrors.value.newPassword && !onboardingErrors.value.personalEmail) {
            onboardingErrors.value.general = extractApiErrorMessage(err, 'Failed to update password. Please try again.');
        }
    } finally {
        isSavingOnboarding.value = false;
    }
}

function promptLogout() {
    closeMobileNav();
    showLogoutModal.value = true;
}

async function confirmLogout() {
    isLoggingOut.value = true;
    try {
        await authStore.logout();
    } catch (err) {
        console.warn('Logout API error:', err);
    } finally {
        isLoggingOut.value = false;
        showLogoutModal.value = false;
        clearAuthUser();
        router.push('/login');
    }
}

function onProfileUpdated(e) {
    if (e.detail) {
        setAuthUser(e.detail, { emitEvent: false });
    }
}

onMounted(async () => {
    updateClock();
    clockTimer = setInterval(updateClock, 1000);
    window.addEventListener('profile-updated', onProfileUpdated);

    if (!authStore.user || !authStore.sessionVerified) {
        try {
            await authStore.fetchUser();
        } catch {
            // Handled by router guard
        }
    }
});

onUnmounted(() => {
    if (clockTimer) clearInterval(clockTimer);
    window.removeEventListener('profile-updated', onProfileUpdated);
    document.body.classList.remove('mobile-nav-open');
});
</script>

<template>
    <div class="dashboard-body eic-theme">
        <aside id="sidebar" class="sidebar" aria-label="Editorial Portal Sidebar">
            <div class="sidebar-top-section">
                <div class="sidebar-header">
                    <div class="sidebar-brand-lockup">
                        <div class="sidebar-logo-square">
                            <img :src="logoImg" alt="The Lens Logo">
                        </div>
                        <span class="sidebar-brand-name">The Lens Publication</span>
                    </div>
                </div>

                <div
                    class="sidebar-profile"
                    style="cursor: pointer;"
                    title="View Profile Settings"
                    @click="router.push(profilePath)"
                >
                    <div class="profile-avatar">
                        <img
                            id="sidebar-user-avatar"
                            :src="resolveAvatarUrl(user?.avatar_url || user?.profile_picture_url || user?.avatar)"
                            :alt="`${user?.full_name || 'User'} Avatar`"
                            loading="lazy"
                            @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                        >
                    </div>
                    <div id="sidebar-user-name" class="profile-name">{{ user?.full_name || 'Member' }}</div>
                    <div id="sidebar-user-role" class="profile-role-text">{{ user?.role || 'Staffer' }}</div>
                </div>

                <nav class="sidebar-nav" aria-label="Main Navigation">
                    <router-link
                        v-for="item in navItems"
                        :key="item.to"
                        :to="item.to"
                        class="sidebar-nav-item"
                        :class="{ 'active active-manual': isRouteActive(item) }"
                        @click="closeMobileNav"
                    >
                        <i :class="item.icon"></i>
                        <span>{{ item.label }}</span>
                        <span
                            v-if="item.badge !== undefined && item.badge !== null"
                            class="sidebar-nav-badge"
                            :class="{ 'is-zero': item.badge === 0 }"
                            :title="item.badgeTitle || `${item.badge} pending staffer submission${item.badge === 1 ? '' : 's'}`"
                        >
                            {{ item.badge > 99 ? '99+' : item.badge }}
                        </span>
                    </router-link>
                </nav>
            </div>

            <div class="sidebar-footer" id="sidebar-footer">
                <router-link
                    :to="profilePath"
                    class="sidebar-footer-link"
                    :class="{ 'active active-manual': route.path.includes('/profile-settings') }"
                    @click="closeMobileNav"
                >
                    <i class="fa-solid fa-sliders"></i>
                    <span>Profile Settings</span>
                </router-link>

                <a href="/" class="sidebar-footer-link" @click="openPublicSite">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    <span>View public site</span>
                </a>

                <button
                    type="button"
                    id="logout-btn"
                    class="sidebar-footer-link logout-btn"
                    style="width: 100%; border: none; background: transparent; cursor: pointer; text-align: left;"
                    @click="promptLogout"
                >
                    <i class="fa-solid fa-right-from-bracket"></i>
                    <span>Logout</span>
                </button>
            </div>
        </aside>

        <div class="main-wrapper">
            <header class="topbar">
                <div class="topbar-left">
                    <div class="mobile-header-brand">
                        <button
                            type="button"
                            id="mobile-hamburger-btn"
                            class="mobile-hamburger-btn"
                            aria-label="Toggle navigation menu"
                            :aria-expanded="isMobileNavOpen"
                            @click="toggleMobileNav"
                        >
                            <i class="fa-solid fa-bars"></i>
                        </button>
                        <div class="mobile-brand-lockup">
                            <div class="mobile-logo-square">
                                <img :src="logoImg" alt="The Lens Logo">
                            </div>
                            <span class="mobile-brand-title">The Lens</span>
                        </div>
                    </div>

                    <div class="topbar-clock">
                        <i class="fa-regular fa-clock"></i>
                        <span id="topbar-clock-display">{{ clockDisplay || 'Loading date & time…' }}</span>
                    </div>
                </div>

                <div class="topbar-right">
                    <div
                        class="topbar-user-profile"
                        style="cursor: pointer;"
                        title="View Profile Settings"
                        @click="router.push(profilePath)"
                    >
                        <div class="topbar-avatar-circle" title="User Profile">
                            <img
                                id="topbar-user-avatar"
                                :src="resolveAvatarUrl(user?.avatar_url || user?.profile_picture_url || user?.avatar)"
                                :alt="`${user?.full_name || 'User'} Profile Picture`"
                                loading="lazy"
                                @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                            >
                        </div>
                        <span id="topbar-user-role" class="topbar-role-badge">{{ user?.role || 'Staffer' }}</span>
                    </div>
                </div>
            </header>

            <nav
                id="mobile-nav-dropdown"
                class="mobile-nav-dropdown"
                :class="{ 'open': isMobileNavOpen }"
                aria-label="Mobile Navigation Menu"
            >
                <div class="mobile-nav-profile">
                    <div class="mobile-nav-avatar">
                        <img
                            id="mobile-user-avatar"
                            :src="resolveAvatarUrl(user?.avatar_url || user?.profile_picture_url || user?.avatar)"
                            :alt="`${user?.full_name || 'User'} Avatar`"
                            loading="lazy"
                            @error="(e) => e.target.src = '/images/member-placeholder.svg'"
                        >
                    </div>
                    <div class="mobile-nav-user-info">
                        <div id="mobile-user-name" class="mobile-nav-name">{{ user?.full_name || 'Member' }}</div>
                        <div id="mobile-user-role" class="mobile-nav-role">{{ user?.role || 'Staffer' }}</div>
                    </div>
                </div>

                <div class="mobile-nav-links">
                    <router-link
                        v-for="item in navItems"
                        :key="`mobile-${item.to}`"
                        :to="item.to"
                        class="mobile-nav-link"
                        :class="{ 'active': isRouteActive(item) }"
                        @click="closeMobileNav"
                    >
                        <i :class="item.icon"></i>
                        <span>{{ item.label }}</span>
                        <span
                            v-if="item.badge !== undefined && item.badge !== null"
                            class="sidebar-nav-badge"
                            :class="{ 'is-zero': item.badge === 0 }"
                        >
                            {{ item.badge > 99 ? '99+' : item.badge }}
                        </span>
                    </router-link>
                </div>

                <div class="mobile-nav-footer">
                    <router-link
                        :to="profilePath"
                        class="mobile-nav-link mobile-nav-footer-link"
                        :class="{ 'active': route.path.includes('/profile-settings') }"
                        @click="closeMobileNav"
                    >
                        <i class="fa-solid fa-sliders"></i>
                        <span>Profile Settings</span>
                    </router-link>

                    <a href="/" class="mobile-nav-link mobile-nav-footer-link" @click="openPublicSite">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        <span>View public site</span>
                    </a>

                    <button
                        type="button"
                        id="mobile-logout-btn"
                        class="mobile-nav-link mobile-nav-footer-link mobile-logout logout-btn"
                        style="width: 100%; border: none; background: transparent; cursor: pointer; text-align: left;"
                        @click="promptLogout"
                    >
                        <i class="fa-solid fa-right-from-bracket"></i>
                        <span>Logout</span>
                    </button>
                </div>
            </nav>

            <main class="dashboard-content">
                <slot />
            </main>
        </div>

        <LogoutModal
            :show="showLogoutModal"
            :is-loading="isLoggingOut"
            @confirm="confirmLogout"
            @cancel="showLogoutModal = false"
        />

        <!-- First-Login Password Change & Optional Notification Email Setup Modal -->
        <div
            v-if="showFirstLoginPasswordPrompt"
            class="pw-onboarding-overlay p-4 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="first-login-pw-title"
        >
            <div class="pw-onboarding-modal w-full max-w-2xl rounded-2xl p-6 sm:p-8 overflow-x-hidden">
                <button
                    type="button"
                    class="logout-modal-close-btn pw-recommend-close"
                    aria-label="Close reminder"
                    :disabled="isDismissingPasswordPrompt || isSavingOnboarding"
                    @click="handleSkipPasswordPrompt"
                >
                    <i class="fa-solid fa-xmark"></i>
                </button>

                <div class="pw-onboarding-header">
                    <div class="pw-onboarding-icon">
                        <i class="fa-solid fa-shield-halved"></i>
                    </div>
                    <span class="pw-recommend-pill">First-Login Setup</span>
                    <h3 id="first-login-pw-title" class="pw-onboarding-title">Update Your Default Password</h3>
                    <p class="pw-onboarding-subtitle">
                        Change your initial password and optionally link a personal email for routine notifications.
                    </p>
                </div>

                <form class="pw-onboarding-form w-full" @submit.prevent="handleSubmitOnboarding" novalidate>
                    <div v-if="onboardingErrors.general" class="pw-onboarding-alert" role="alert">
                        <i class="fa-solid fa-circle-exclamation"></i>
                        <span>{{ onboardingErrors.general }}</span>
                    </div>

                    <div class="pw-onboarding-field">
                        <label for="onboarding-current-pw">Current Password <span class="pw-req">*</span></label>
                        <div class="pw-input-wrap w-full">
                            <input
                                :type="showOnboardingCurrentPw ? 'text' : 'password'"
                                id="onboarding-current-pw"
                                class="w-full"
                                v-model="onboardingCurrentPassword"
                                autocomplete="current-password"
                                placeholder="Enter current password"
                                :class="{ 'is-invalid': !!onboardingErrors.currentPassword }"
                            >
                            <button
                                type="button"
                                class="pw-eye-btn"
                                @click="showOnboardingCurrentPw = !showOnboardingCurrentPw"
                                :aria-label="showOnboardingCurrentPw ? 'Hide current password' : 'Show current password'"
                            >
                                <i :class="showOnboardingCurrentPw ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'"></i>
                            </button>
                        </div>
                        <p v-if="onboardingErrors.currentPassword" class="pw-field-err">{{ onboardingErrors.currentPassword }}</p>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div class="pw-onboarding-field min-w-0">
                            <label for="onboarding-new-pw">New Password <span class="pw-req">*</span></label>
                            <div class="pw-input-wrap w-full">
                                <input
                                    :type="showOnboardingNewPw ? 'text' : 'password'"
                                    id="onboarding-new-pw"
                                    class="w-full"
                                    v-model="onboardingNewPassword"
                                    autocomplete="new-password"
                                    placeholder="Create strong password"
                                    :class="{ 'is-invalid': !!onboardingErrors.newPassword }"
                                >
                                <button
                                    type="button"
                                    class="pw-eye-btn"
                                    @click="showOnboardingNewPw = !showOnboardingNewPw"
                                    :aria-label="showOnboardingNewPw ? 'Hide new password' : 'Show new password'"
                                >
                                    <i :class="showOnboardingNewPw ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'"></i>
                                </button>
                            </div>
                            <p v-if="onboardingErrors.newPassword" class="pw-field-err">{{ onboardingErrors.newPassword }}</p>
                        </div>

                        <div class="pw-onboarding-field min-w-0">
                            <label for="onboarding-confirm-pw">Confirm Password <span class="pw-req">*</span></label>
                            <div class="pw-input-wrap w-full">
                                <input
                                    :type="showOnboardingConfirmPw ? 'text' : 'password'"
                                    id="onboarding-confirm-pw"
                                    class="w-full"
                                    v-model="onboardingConfirmPassword"
                                    autocomplete="new-password"
                                    placeholder="Confirm new password"
                                    :class="{ 'is-invalid': !!onboardingErrors.confirmPassword }"
                                >
                                <button
                                    type="button"
                                    class="pw-eye-btn"
                                    @click="showOnboardingConfirmPw = !showOnboardingConfirmPw"
                                    :aria-label="showOnboardingConfirmPw ? 'Hide confirm password' : 'Show confirm password'"
                                >
                                    <i :class="showOnboardingConfirmPw ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'"></i>
                                </button>
                            </div>
                            <p v-if="onboardingErrors.confirmPassword" class="pw-field-err">{{ onboardingErrors.confirmPassword }}</p>
                        </div>
                    </div>

                    <div class="pw-rules-inline" aria-live="polite">
                        <span :class="{ ok: onboardingPwRules.hasLength }"><i class="fa-solid fa-check"></i> 8+ chars</span>
                        <span :class="{ ok: onboardingPwRules.hasUpper }"><i class="fa-solid fa-check"></i> Uppercase</span>
                        <span :class="{ ok: onboardingPwRules.hasLower }"><i class="fa-solid fa-check"></i> Lowercase</span>
                        <span :class="{ ok: onboardingPwRules.hasNumber }"><i class="fa-solid fa-check"></i> Number</span>
                        <span :class="{ ok: onboardingPwRules.hasSymbol }"><i class="fa-solid fa-check"></i> Symbol</span>
                    </div>

                    <!-- Optional Notification Email Setup -->
                    <div class="pw-notif-box w-full">
                        <div class="pw-notif-header">
                            <i class="fa-regular fa-envelope"></i>
                            <span>Notification Email Setup</span>
                            <span class="pw-optional-tag">Optional</span>
                        </div>

                        <div class="pw-onboarding-field" style="margin-bottom: 12px;">
                            <label for="onboarding-personal-email">Personal Email</label>
                            <input
                                type="email"
                                id="onboarding-personal-email"
                                class="w-full"
                                v-model="onboardingPersonalEmail"
                                placeholder="e.g. officer@gmail.com"
                                autocomplete="email"
                                :class="{ 'is-invalid': !!onboardingErrors.personalEmail }"
                            >
                            <p v-if="onboardingErrors.personalEmail" class="pw-field-err">{{ onboardingErrors.personalEmail }}</p>
                        </div>

                        <div class="pw-onboarding-field" style="margin-bottom: 0;">
                            <label>Preferred Notification Email</label>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label class="pw-pref-card min-w-0 h-full" :class="{ active: onboardingNotifPref === 'pup_webmail' }">
                                    <input
                                        type="radio"
                                        name="onboarding_notif_pref"
                                        value="pup_webmail"
                                        v-model="onboardingNotifPref"
                                    >
                                    <div class="min-w-0 flex-1">
                                        <span class="pw-pref-title">PUP Webmail</span>
                                        <span class="pw-pref-sub text-xs break-all">{{ authStore.user?.email || currentUser.email || 'Official PUP email' }}</span>
                                    </div>
                                </label>

                                <label
                                    class="pw-pref-card min-w-0 h-full"
                                    :class="{
                                        active: onboardingNotifPref === 'personal_email',
                                        disabled: !onboardingHasValidPersonalEmail,
                                    }"
                                >
                                    <input
                                        type="radio"
                                        name="onboarding_notif_pref"
                                        value="personal_email"
                                        v-model="onboardingNotifPref"
                                        :disabled="!onboardingHasValidPersonalEmail"
                                    >
                                    <div class="min-w-0 flex-1">
                                        <span class="pw-pref-title">Personal Email</span>
                                        <span
                                            class="pw-pref-sub text-xs"
                                            :class="onboardingHasValidPersonalEmail ? 'break-all' : 'break-words'"
                                        >
                                            {{ onboardingHasValidPersonalEmail ? onboardingPersonalEmail.trim() : 'Enter a valid personal email first' }}
                                        </span>
                                    </div>
                                </label>
                            </div>
                        </div>
                    </div>

                    <div class="pw-onboarding-actions">
                        <button
                            type="button"
                            class="btn-modal-cancel"
                            :disabled="isDismissingPasswordPrompt || isSavingOnboarding"
                            @click="handleSkipPasswordPrompt"
                        >
                            {{ isDismissingPasswordPrompt ? 'Saving...' : 'Keep for Now' }}
                        </button>
                        <button
                            type="submit"
                            class="btn-modal-confirm maroon"
                            :disabled="isDismissingPasswordPrompt || isSavingOnboarding"
                        >
                            <i class="fa-solid fa-key" style="margin-right: 6px;"></i>
                            <span>{{ isSavingOnboarding ? 'Saving...' : 'Save & Continue' }}</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    </div>
</template>

<style scoped>
.pw-onboarding-overlay {
    position: fixed;
    inset: 0;
    z-index: 1000000;
    background: rgba(16, 24, 40, 0.6);
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow-y: auto;
    box-sizing: border-box;
}
.pw-onboarding-modal {
    position: relative;
    margin: auto;
    background: #ffffff;
    box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.3), 0 0 1px 1px rgba(0, 0, 0, 0.05);
    box-sizing: border-box;
    text-align: left;
}
.pw-onboarding-header {
    text-align: center;
    margin-bottom: 18px;
}
.pw-onboarding-icon {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    margin: 0 auto 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.15rem;
    background: #fdf2f4;
    color: #5c0a18;
    border: 1px solid #f4c7d0;
}
.pw-onboarding-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.25rem;
    font-weight: 700;
    color: #101828;
    margin: 0 0 4px;
    line-height: 1.3;
}
.pw-onboarding-subtitle {
    font-family: var(--font-sans, -apple-system, sans-serif);
    font-size: 0.85rem;
    color: #475467;
    margin: 0;
    line-height: 1.45;
}
.pw-onboarding-form {
    width: 100%;
    min-width: 0;
    text-align: left;
}
.pw-recommend-close {
    position: absolute;
    top: 16px;
    right: 16px;
}
.pw-recommend-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    margin-bottom: 6px;
    border-radius: 9999px;
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #5c0a18;
    background: #fdf2f4;
    border: 1px solid #f4c7d0;
}
.pw-onboarding-alert {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    margin-bottom: 14px;
    border-radius: 10px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #b91c1c;
    font-size: 0.82rem;
    font-weight: 500;
    text-align: left;
}
.pw-onboarding-field {
    margin-bottom: 12px;
    text-align: left;
}
.pw-onboarding-field > label {
    display: block;
    text-align: left;
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #374151;
    margin-bottom: 5px;
}
.pw-req {
    color: #dc2626;
}
.pw-input-wrap {
    position: relative;
    width: 100%;
}
.pw-onboarding-field input[type="password"],
.pw-onboarding-field input[type="text"],
.pw-onboarding-field input[type="email"] {
    width: 100%;
    padding: 9px 13px;
    border: 1px solid #d1d5db;
    border-radius: 10px;
    font-size: 0.88rem;
    color: #111827;
    background: #ffffff;
    box-sizing: border-box;
    text-align: left;
}
.pw-input-wrap input[type="password"],
.pw-input-wrap input[type="text"] {
    padding-right: 42px;
}
.pw-onboarding-field input:focus {
    outline: none;
    border-color: #6b0f1a;
    box-shadow: 0 0 0 3px rgba(107, 15, 26, 0.12);
}
.pw-onboarding-field input.is-invalid {
    border-color: #dc2626;
}
.pw-eye-btn {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    border: none;
    background: transparent;
    color: #6b7280;
    cursor: pointer;
    padding: 4px 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.pw-eye-btn:hover {
    color: #6b0f1a;
}
.pw-field-err {
    margin: 5px 0 0;
    font-size: 0.76rem;
    color: #dc2626;
    font-weight: 500;
    text-align: left;
}
.pw-rules-inline {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: 0.75rem;
    color: #9ca3af;
    margin: -2px 0 14px;
    text-align: left;
}
.pw-rules-inline span.ok {
    color: #15803d;
    font-weight: 600;
}
.pw-notif-box {
    background: #faf8f8;
    border: 1px solid #eadfe1;
    border-radius: 12px;
    padding: 14px 16px;
    box-sizing: border-box;
    text-align: left;
}
.pw-notif-header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.84rem;
    font-weight: 700;
    color: #5c0a18;
    margin-bottom: 10px;
}
.pw-optional-tag {
    margin-left: auto;
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 2px 9px;
    border-radius: 9999px;
    background: #ffffff;
    border: 1px solid #e5d4d7;
    color: #6b7280;
}
.pw-pref-card {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 11px 13px;
    border-radius: 10px;
    border: 1px solid #d1d5db;
    background: #ffffff;
    cursor: pointer;
    box-sizing: border-box;
    text-align: left;
    transition: border-color 0.15s ease, background 0.15s ease;
}
.pw-pref-card.active {
    border-color: #6b0f1a;
    background: #fdf2f4;
}
.pw-pref-card.disabled {
    opacity: 0.6;
    cursor: not-allowed;
}
.pw-pref-card input[type="radio"] {
    margin-top: 3px;
    flex-shrink: 0;
    accent-color: #6b0f1a;
}
.pw-pref-title {
    display: block;
    font-size: 0.84rem;
    font-weight: 700;
    color: #1f2937;
    margin-bottom: 2px;
}
.pw-pref-sub {
    display: block;
    line-height: 1.35;
    color: #6b7280;
}
.pw-onboarding-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
    margin-top: 18px;
}
@media (max-width: 639px) {
    .pw-onboarding-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
    }
    .pw-onboarding-actions button {
        width: 100%;
        justify-content: center;
    }
}
</style>
