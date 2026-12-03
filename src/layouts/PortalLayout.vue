<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { currentUser, setAuthUser, clearAuthUser, useAuthStore } from '../stores/auth.js';
import { getRolePermissions } from '../utils/permissions.js';
import { useSidebarPendingCounts } from '../composables/useSidebarPendingCounts.js';
import { resolveUserAvatar } from '../utils/image.js';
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
    </div>
</template>
