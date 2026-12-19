import { reactive } from 'vue';
import { defineStore } from 'pinia';
import { getUser as fetchUserApi, logout as logoutApi, clearStoredAuthToken } from '../services/api.js';
import { getRolePermissions, normalizeRoleName } from '../utils/permissions.js';

function safeGetStorage(key, fallback = null) {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage.getItem(key) || fallback;
        }
    } catch (e) {}
    return fallback;
}

function safeSetStorage(key, value) {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(key, String(value));
        }
    } catch (e) {}
}

function safeRemoveStorage(key) {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem(key);
        }
    } catch (e) {}
}

/**
 * Shared reactive user object for backwards compatibility with existing components.
 */
function safeGetJson(key) {
    try {
        const raw = safeGetStorage(key);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export const currentUser = reactive({
    id: safeGetStorage('userId'),
    full_name: safeGetStorage('userName') || 'Member',
    email: safeGetStorage('userEmail') || '',
    personal_email: safeGetStorage('userPersonalEmail') || '',
    notification_email_preference: safeGetStorage('userNotifEmailPref') || 'pup_webmail',
    role: safeGetStorage('userRole') || 'Staffer',
    portal: safeGetStorage('userPortal') || 'staffer',
    permissions: safeGetJson('userPermissions') || getRolePermissions(safeGetStorage('userRole') || 'Staffer'),
    avatar_url: safeGetStorage('userAvatar') || '/images/member-placeholder.svg',
    profile_picture_url: safeGetStorage('userAvatar') || '/images/member-placeholder.svg',
    avatar: safeGetStorage('userAvatar') || '/images/member-placeholder.svg',
    student_number: safeGetStorage('studentNumber') || '',
    recommend_password_change: safeGetStorage('userRecommendPasswordChange') === 'true',
});

/**
 * Updates the global reactive user state, localStorage, and dispatches a window event
 * so all headers, sidebars, and avatar elements reflect changes immediately without page refresh.
 */
export function setAuthUser(userData, { emitEvent = true } = {}) {
    if (!userData) return;

    if (userData.full_name || userData.name) {
        const name = userData.full_name || userData.name;
        currentUser.full_name = name;
        safeSetStorage('userName', name);
        safeSetStorage('writerName', name);
        safeSetStorage('sectionHeadName', name);
    }

    if (userData.role) {
        const role = normalizeRoleName(userData.role) || currentUser.role;
        currentUser.role = role;
        safeSetStorage('userRole', role);
    }

    const resolvedPerms = getRolePermissions(currentUser.role, userData.permissions || null);
    currentUser.permissions = resolvedPerms;
    currentUser.portal = userData.portal || (resolvedPerms.isOfficer ? 'officer' : 'staffer');
    safeSetStorage('userPortal', currentUser.portal);
    safeSetStorage('userPermissions', JSON.stringify(resolvedPerms));

    const rawAvatar = userData.avatar_url || userData.avatarUrl || userData.profile_picture_url || userData.avatar;
    if (rawAvatar && rawAvatar !== 'null' && rawAvatar !== 'undefined') {
        currentUser.avatar_url = rawAvatar;
        currentUser.profile_picture_url = rawAvatar;
        currentUser.avatar = rawAvatar;
        safeSetStorage('userAvatar', rawAvatar);
    } else if (userData.avatar_url === null || userData.profile_picture_url === null || userData.avatar === null) {
        currentUser.avatar_url = '/images/member-placeholder.svg';
        currentUser.profile_picture_url = '/images/member-placeholder.svg';
        currentUser.avatar = '/images/member-placeholder.svg';
        safeSetStorage('userAvatar', '/images/member-placeholder.svg');
    }

    if (userData.student_number || userData.studentNumber) {
        const num = userData.student_number || userData.studentNumber;
        currentUser.student_number = num;
        safeSetStorage('studentNumber', num);
    }

    if (userData.email !== undefined) {
        currentUser.email = userData.email || '';
        safeSetStorage('userEmail', userData.email || '');
    }

    if (userData.personal_email !== undefined) {
        currentUser.personal_email = userData.personal_email || '';
        safeSetStorage('userPersonalEmail', userData.personal_email || '');
    }

    if (userData.notification_email_preference !== undefined) {
        currentUser.notification_email_preference = userData.notification_email_preference || 'pup_webmail';
        safeSetStorage('userNotifEmailPref', currentUser.notification_email_preference);
    }

    if (userData.id) {
        currentUser.id = userData.id;
        safeSetStorage('userId', String(userData.id));
    }

    if (typeof userData.recommend_password_change === 'boolean') {
        currentUser.recommend_password_change = userData.recommend_password_change;
        safeSetStorage('userRecommendPasswordChange', String(userData.recommend_password_change));
    }

    // Dispatch global event for instant updates across any component or layout
    if (emitEvent && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('profile-updated', {
            detail: {
                id: currentUser.id,
                full_name: currentUser.full_name,
                email: currentUser.email,
                personal_email: currentUser.personal_email,
                notification_email_preference: currentUser.notification_email_preference,
                avatar_url: currentUser.avatar_url,
                profile_picture_url: currentUser.profile_picture_url,
                avatar: currentUser.avatar,
                student_number: currentUser.student_number,
                role: currentUser.role,
                recommend_password_change: currentUser.recommend_password_change,
            }
        }));
    }
}

/**
 * Clears current user state and storage on logout.
 */
export function clearAuthUser() {
    currentUser.id = null;
    currentUser.full_name = 'Member';
    currentUser.role = 'Staffer';
    currentUser.portal = 'staffer';
    currentUser.permissions = getRolePermissions('Staffer');
    currentUser.avatar_url = '/images/member-placeholder.svg';
    currentUser.profile_picture_url = '/images/member-placeholder.svg';
    currentUser.avatar = '/images/member-placeholder.svg';
    currentUser.student_number = '';
    currentUser.email = '';
    currentUser.personal_email = '';
    currentUser.notification_email_preference = 'pup_webmail';
    currentUser.recommend_password_change = false;

    safeRemoveStorage('userRole');
    safeRemoveStorage('userPortal');
    safeRemoveStorage('userPermissions');
    safeRemoveStorage('userName');
    safeRemoveStorage('writerName');
    safeRemoveStorage('sectionHeadName');
    safeRemoveStorage('studentNumber');
    safeRemoveStorage('userEmail');
    safeRemoveStorage('userPersonalEmail');
    safeRemoveStorage('userNotifEmailPref');
    safeRemoveStorage('userAvatar');
    safeRemoveStorage('userId');
    safeRemoveStorage('userRecommendPasswordChange');
    clearStoredAuthToken();

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('profile-updated', {
            detail: {
                id: null,
                full_name: currentUser.full_name,
                avatar_url: currentUser.avatar_url,
                student_number: currentUser.student_number,
                role: currentUser.role,
                recommend_password_change: currentUser.recommend_password_change,
            }
        }));
    }
}

// In-flight promise variable to prevent concurrent fetchUser() calls across layout, router guard, and pages
let inFlightFetchPromise = null;

export const useAuthStore = defineStore('auth', {
    state: () => ({
        user: currentUser.id ? { ...currentUser } : null,
        loading: false,
        initialized: !!currentUser.id,
        sessionVerified: false,
    }),

    getters: {
        isAuthenticated: (state) => !!state.user?.id || !!currentUser.id,
        currentRole: (state) => {
            const r = state.user?.role || currentUser.role;
            if (!r) return '';
            if (typeof r === 'string') return r;
            return r.role_name || r.name || '';
        },
        fullName: (state) => {
            const u = state.user?.full_name || currentUser.full_name;
            if (!u) return 'Writer';
            if (typeof u === 'string') return u;
            return u.name || 'Writer';
        },
        avatarUrl: (state) => state.user?.avatar_url || currentUser.avatar_url,
    },

    actions: {
        /**
         * Fetches current authenticated user with in-flight promise deduplication.
         * Concurrent calls within the same page load will share the exact same network request.
         */
        async fetchUser(forceFresh = false) {
            if (!forceFresh && this.sessionVerified && this.user) {
                return this.user;
            }

            if (inFlightFetchPromise && !forceFresh) {
                return inFlightFetchPromise;
            }

            this.loading = true;
            inFlightFetchPromise = (async () => {
                try {
                    const data = await fetchUserApi(forceFresh);
                    const rawUser = data?.user || null;
                    if (rawUser && (rawUser.id || rawUser.student_number)) {
                        setAuthUser(rawUser);
                        this.user = {
                            id: currentUser.id,
                            full_name: currentUser.full_name,
                            email: currentUser.email,
                            role: currentUser.role,
                            portal: currentUser.portal,
                            permissions: currentUser.permissions,
                            avatar_url: currentUser.avatar_url,
                            profile_picture_url: currentUser.profile_picture_url,
                            avatar: currentUser.avatar,
                            student_number: currentUser.student_number,
                            recommend_password_change: currentUser.recommend_password_change,
                        };
                        this.initialized = true;
                        this.sessionVerified = true;
                        return this.user;
                    }
                    // Server reports no active session: wipe any stale localStorage user data
                    this.clearUser();
                    return null;
                } catch (err) {
                    if (err.response?.status === 401 || err.response?.status === 403) {
                        this.clearUser();
                    }
                    throw err;
                } finally {
                    this.loading = false;
                    inFlightFetchPromise = null;
                }
            })();

            return inFlightFetchPromise;
        },

        setUser(userData, emitEvent = true) {
            setAuthUser(userData, { emitEvent });
            this.user = {
                id: currentUser.id,
                full_name: currentUser.full_name,
                email: currentUser.email,
                role: currentUser.role,
                portal: currentUser.portal,
                permissions: currentUser.permissions,
                avatar_url: currentUser.avatar_url,
                profile_picture_url: currentUser.profile_picture_url,
                avatar: currentUser.avatar,
                student_number: currentUser.student_number,
                recommend_password_change: currentUser.recommend_password_change,
            };
            this.initialized = true;
            this.sessionVerified = true;
        },

        async logout() {
            try {
                await logoutApi();
            } catch (e) {
                console.warn('Logout API error:', e);
            } finally {
                this.clearUser();
            }
        },

        clearUser() {
            clearAuthUser();
            this.user = null;
            this.initialized = false;
            this.sessionVerified = false;
            inFlightFetchPromise = null;
        },
    },
});

export default useAuthStore;
