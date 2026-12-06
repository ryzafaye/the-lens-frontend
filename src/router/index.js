import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore, currentUser } from '../stores/auth.js';
import { getRolePermissions, resolveHomeRouteForRole } from '../utils/permissions.js';

function getCurrentPermissions(authStore) {
    const rawRole = authStore.currentRole || currentUser.role || '';
    const serverPerms = authStore.user?.permissions || currentUser.permissions || null;
    return {
        rawRole,
        perms: getRolePermissions(rawRole, serverPerms),
    };
}

const routes = [
    // Public Reader Website Routes
    {
        path: '/',
        name: 'public-home',
        component: () => import('../pages/public/Home.vue'),
        alias: ['/home'],
    },
    {
        path: '/article/:slug',
        name: 'public-article',
        alias: ['/articles/:slug'],
        component: () => import('../pages/public/Article.vue'),
    },
    {
        path: '/category/:slug',
        name: 'public-category',
        component: () => import('../pages/public/Category.vue'),
    },
    {
        path: '/archive',
        name: 'public-archives',
        alias: ['/archives'],
        component: () => import('../pages/public/Archives.vue'),
    },
    {
        path: '/search',
        name: 'public-search',
        component: () => import('../pages/public/Search.vue'),
    },
    {
        path: '/saved',
        name: 'public-saved',
        component: () => import('../pages/public/Saved.vue'),
    },
    {
        path: '/favorites',
        redirect: '/saved?tab=favorites',
    },
    {
        path: '/author/:id',
        name: 'public-author',
        component: () => import('../pages/public/Author.vue'),
    },
    {
        path: '/about',
        name: 'public-about',
        component: () => import('../pages/public/About.vue'),
    },
    {
        path: '/financial-reports',
        name: 'public-financial-reports',
        component: () => import('../pages/public/FinancialReports.vue'),
    },
    {
        path: '/members',
        name: 'public-members',
        component: () => import('../pages/public/Members.vue'),
    },
    {
        path: '/feedback',
        name: 'public-feedback',
        component: () => import('../pages/public/Feedback.vue'),
    },
    { path: '/latest', redirect: '/category/latest' },
    { path: '/news', redirect: '/category/news' },
    { path: '/features', redirect: '/category/feature' },
    { path: '/opinion', redirect: '/category/opinion' },
    { path: '/science', redirect: '/category/science-technology' },
    { path: '/literature', redirect: '/category/literature' },

    // Auth Pages
    {
        path: '/login',
        name: 'login',
        component: () => import('../pages/Login.vue'),
        meta: { guestOnly: true },
    },
    {
        path: '/forgot-password',
        name: 'forgot-password',
        component: () => import('../pages/ForgotPassword.vue'),
        meta: { guestOnly: true },
    },
    {
        path: '/reset-password',
        name: 'reset-password',
        component: () => import('../pages/ResetPassword.vue'),
        meta: { guestOnly: true },
    },

    // Unified Officer Portal Routes (All 18 Official Officer Positions)
    { path: '/officer', redirect: '/officer/dashboard' },
    {
        path: '/officer/dashboard',
        name: 'officer-dashboard',
        component: () => import('../pages/officer/Dashboard.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },
    {
        path: '/officer/write',
        name: 'officer-write',
        component: () => import('../pages/officer/WriteArticle.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },
    {
        path: '/officer/manage-articles',
        name: 'officer-manage-articles',
        component: () => import('../pages/officer/ManageArticles.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },
    {
        path: '/officer/staffer-submissions',
        name: 'officer-staffer-submissions',
        component: () => import('../pages/officer/StafferSubmissions.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },
    {
        path: '/officer/manage-accounts',
        name: 'officer-manage-accounts',
        component: () => import('../pages/officer/ManageAccounts.vue'),
        meta: { requiresAuth: true, requiresOfficer: true, permission: 'canManageAccounts' },
    },
    {
        path: '/officer/transparency',
        name: 'officer-transparency',
        component: () => import('../pages/officer/Transparency.vue'),
        meta: { requiresAuth: true, requiresOfficer: true, permission: 'canManageTransparency' },
    },
    {
        path: '/officer/feedback',
        name: 'officer-feedback',
        component: () => import('../pages/officer/FeedbackInbox.vue'),
        meta: { requiresAuth: true, requiresOfficer: true, permission: 'canViewFeedback' },
    },
    {
        path: '/officer/activity-logs',
        name: 'officer-activity-logs',
        component: () => import('../pages/officer/ActivityLogs.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },
    {
        path: '/officer/profile-settings',
        name: 'officer-profile-settings',
        component: () => import('../pages/shared/ProfileSettings.vue'),
        meta: { requiresAuth: true, requiresOfficer: true },
    },

    // Staffer Portal Routes (Submit Article & My Submissions ONLY)
    { path: '/staffer', redirect: '/staffer/dashboard' },
    {
        path: '/staffer/dashboard',
        name: 'staffer-dashboard',
        component: () => import('../pages/staffer/Dashboard.vue'),
        meta: { requiresAuth: true, requiresStaffer: true },
    },
    {
        path: '/staffer/submit-article',
        name: 'staffer-submit-article',
        component: () => import('../pages/staffer/SubmitArticle.vue'),
        meta: { requiresAuth: true, requiresStaffer: true },
    },
    {
        path: '/staffer/my-submissions',
        name: 'staffer-my-submissions',
        component: () => import('../pages/staffer/MySubmissions.vue'),
        meta: { requiresAuth: true, requiresStaffer: true },
    },
    {
        path: '/staffer/profile-settings',
        name: 'staffer-profile-settings',
        component: () => import('../pages/shared/ProfileSettings.vue'),
        meta: { requiresAuth: true, requiresStaffer: true },
    },

    // Legacy Portal Bookmark Redirects
    {
        path: '/:legacyPortal(writer|section-head|eic|aeic|executive|mpc|media|cartoonist)/:rest(.*)*',
        redirect: () => {
            const authStore = useAuthStore();
            if (!authStore.isAuthenticated) {
                return '/login';
            }
            return resolveHomeRouteForRole(authStore.currentRole || currentUser.role || '');
        },
    },

    // Fallback
    {
        path: '/:pathMatch(.*)*',
        redirect: () => {
            const authStore = useAuthStore();
            if (!authStore.isAuthenticated) {
                return '/';
            }
            return resolveHomeRouteForRole(authStore.currentRole || currentUser.role || '');
        },
    },
];

const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes,
    scrollBehavior(to, from, savedPosition) {
        if (savedPosition) {
            return savedPosition;
        }
        if (to.hash) {
            return new Promise((resolve) => {
                setTimeout(() => {
                    resolve({ el: to.hash, behavior: 'smooth', top: 150 });
                }, 90);
            });
        }
        return { left: 0, top: 0, behavior: 'instant' };
    },
});

router.afterEach((to) => {
    if (!to.hash && typeof window !== 'undefined') {
        window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    }
});

router.beforeEach(async (to, from, next) => {
    const authStore = useAuthStore();

    if (to.meta.requiresAuth && (!authStore.isAuthenticated || !authStore.sessionVerified)) {
        try {
            await authStore.fetchUser(!authStore.sessionVerified);
        } catch {
            // Unauthenticated or 401
        }
        if (!authStore.isAuthenticated) {
            return next('/login');
        }
    }

    if (to.meta.guestOnly && authStore.isAuthenticated) {
        if (!authStore.sessionVerified) {
            try {
                await authStore.fetchUser(true);
            } catch {
                // Expired session
            }
        }
        if (authStore.isAuthenticated) {
            return next(resolveHomeRouteForRole(authStore.currentRole || currentUser.role || ''));
        }
    }

    if (to.meta.requiresAuth && authStore.isAuthenticated) {
        const { perms } = getCurrentPermissions(authStore);

        if (to.meta.requiresOfficer && !perms.isOfficer) {
            return next('/staffer/dashboard');
        }

        if (to.meta.requiresStaffer && !perms.isStaffer) {
            return next('/officer/dashboard');
        }

        if (to.meta.permission && !perms[to.meta.permission]) {
            return next(perms.isOfficer ? '/officer/dashboard' : '/staffer/dashboard');
        }
    }

    next();
});

if (typeof window !== 'undefined') {
    window.addEventListener('auth-session-expired', () => {
        const authStore = useAuthStore();
        authStore.clearUser();
        if (router.currentRoute.value?.meta?.requiresAuth) {
            router.push('/login').catch(() => {});
        }
    });
}

router.onError((error) => {
    console.error('Router navigation error:', error);
});

export default router;
