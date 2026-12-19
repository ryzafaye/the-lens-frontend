import axios from 'axios';

// In staging and production (e.g. Vercel), use VITE_API_BASE_URL (pointing to Render backend).
// In local development, if VITE_API_BASE_URL is not set or defaults to localhost:8000,
// use relative paths ('') so requests are proxied transparently by Vite's dev server without CORS hurdles.
const rawApiBase = import.meta.env.VITE_API_BASE_URL;
const apiOrigin = (import.meta.env.DEV && (!rawApiBase || rawApiBase === 'http://localhost:8000'))
    ? ''
    : (rawApiBase || '').replace(/\/+$/, '');

export const apiClient = axios.create({
    baseURL: apiOrigin,
    timeout: 30000,
    withCredentials: true,
    withXSRFToken: true,
    headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    },
});

const AUTH_TOKEN_STORAGE_KEY = 'lens_auth_token';
let inMemoryAuthToken = null;

export function getStoredAuthToken() {
    if (inMemoryAuthToken) return inMemoryAuthToken;
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const stored = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
            if (stored) {
                inMemoryAuthToken = stored;
                return stored;
            }
        }
    } catch {}
    return null;
}

export function setStoredAuthToken(token) {
    const clean = typeof token === 'string' && token.trim() ? token.trim() : null;
    inMemoryAuthToken = clean;
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            if (clean) {
                window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, clean);
            } else {
                window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
            }
        }
    } catch {}
}

export function clearStoredAuthToken() {
    setStoredAuthToken(null);
}

let csrfPromise = null;
let csrfInitialized = false;

// Stale-while-revalidate in-memory cache & in-flight GET deduplication for instantaneous tab switching
const apiCache = new Map();
const inFlightRequests = new Map();

function getCache(key, maxAgeMs = 60000) {
    const item = apiCache.get(key);
    if (!item) return null;
    if (Date.now() - item.time > maxAgeMs) {
        apiCache.delete(key);
        return null;
    }
    return item.data;
}

function setCache(key, data) {
    apiCache.set(key, { data, time: Date.now() });
}

async function cachedGet(cacheKey, requestFn, { ttlMs = 60000, forceFresh = false, staleWhileRevalidate = false } = {}) {
    if (!forceFresh) {
        const entry = apiCache.get(cacheKey);
        if (entry) {
            const age = Date.now() - entry.time;
            if (age <= ttlMs) {
                return entry.data;
            }
            if (staleWhileRevalidate && age <= ttlMs * 3) {
                if (!inFlightRequests.has(cacheKey)) {
                    const bgPromise = Promise.resolve()
                        .then(requestFn)
                        .then((response) => {
                            const freshData = response?.data !== undefined ? response.data : response;
                            setCache(cacheKey, freshData);
                            return freshData;
                        })
                        .catch(() => null)
                        .finally(() => {
                            inFlightRequests.delete(cacheKey);
                        });
                    inFlightRequests.set(cacheKey, bgPromise);
                }
                return entry.data;
            }
            apiCache.delete(cacheKey);
        }

        if (inFlightRequests.has(cacheKey)) {
            return inFlightRequests.get(cacheKey);
        }
    }

    const promise = Promise.resolve()
        .then(requestFn)
        .then((response) => {
            const data = response?.data !== undefined ? response.data : response;
            setCache(cacheKey, data);
            return data;
        })
        .finally(() => {
            inFlightRequests.delete(cacheKey);
        });

    inFlightRequests.set(cacheKey, promise);
    return promise;
}

export function clearApiCache(prefix = '') {
    if (!prefix) {
        apiCache.clear();
        inFlightRequests.clear();
        return;
    }
    for (const key of apiCache.keys()) {
        if (key.startsWith(prefix)) {
            apiCache.delete(key);
        }
    }
    for (const key of inFlightRequests.keys()) {
        if (key.startsWith(prefix)) {
            inFlightRequests.delete(key);
        }
    }
}


/**
 * Initializes CSRF token via /api/ping only when necessary.
 * Deduplicates in-flight calls so multiple mutations in the same tick share one promise.
 */
export async function ensureCsrfToken(force = false) {
    if (csrfInitialized && !force) return;

    if (!csrfPromise || force) {
        csrfPromise = apiClient.get('/api/ping', { timeout: 12000 })
            .then((response) => {
                if (response.data?.csrf_token) {
                    apiClient.defaults.headers.common['X-CSRF-TOKEN'] = response.data.csrf_token;
                }
                csrfInitialized = true;
            })
            .catch((err) => {
                console.warn('Could not initialize CSRF token via /api/ping:', err.message);
                csrfInitialized = true; // Avoid blocking mutations if ping endpoint fails
            })
            .finally(() => {
                csrfPromise = null;
            });
    }

    await csrfPromise;
}

// Request Interceptor: Attach signed Bearer token (for iOS/macOS Safari ITP) and ensure CSRF token for mutations
apiClient.interceptors.request.use(async (config) => {
    const url = config.url || '';
    const authToken = getStoredAuthToken();
    if (authToken && !url.includes('/login') && !url.includes('/ping')) {
        config.headers = config.headers || {};
        if (!config.headers.Authorization) {
            config.headers.Authorization = `Bearer ${authToken}`;
        }
    }
    if (url.includes('/login') || url.includes('/ping') || url.includes('/csrf-cookie')) {
        return config;
    }
    const method = (config.method || 'get').toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        await ensureCsrfToken();
    }
    return config;
});

// Intercept 419 (CSRF Token Mismatch) and automatically refresh token and retry
apiClient.interceptors.response.use(
    (response) => {
        const method = (response.config?.method || 'get').toUpperCase();
        const url = response.config?.url || '';
        if (
            typeof window !== 'undefined' &&
            ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
            !url.includes('/login') &&
            !url.includes('/logout') &&
            !url.includes('/forgot-password') &&
            !url.includes('/reset-password') &&
            !url.includes('/ping') &&
            !url.includes('/public/favorites')
        ) {
            clearApiCache();
            if (url.includes('/feedback-inbox')) {
                window.dispatchEvent(new CustomEvent('sidebar-counts-refresh', { detail: { scope: 'feedback' } }));
            } else if (url.includes('/staffer-submissions') || url.includes('/submit-article')) {
                window.dispatchEvent(new CustomEvent('sidebar-counts-refresh', { detail: { scope: 'submissions' } }));
            }
        }
        return response;
    },
    async (error) => {
        const originalRequest = error.config;
        if (
            error.response &&
            error.response.status === 419 &&
            originalRequest &&
            !originalRequest._retry
        ) {
            originalRequest._retry = true;
            csrfInitialized = false;
            try {
                await ensureCsrfToken(true);
                const freshToken = apiClient.defaults.headers.common['X-CSRF-TOKEN'];
                if (freshToken) {
                    originalRequest.headers['X-CSRF-TOKEN'] = freshToken;
                }
                return apiClient(originalRequest);
            } catch (retryErr) {
                return Promise.reject(retryErr);
            }
        }

        const method = (originalRequest?.method || 'get').toUpperCase();
        const status = error.response?.status;
        const reqUrl = originalRequest?.url || '';

        if (status === 413 && error.response) {
            const baseData = (error.response.data && typeof error.response.data === 'object') ? error.response.data : {};
            const isProfileUpload = reqUrl.includes('/profile/');
            const serverMsg = typeof baseData.message === 'string' ? baseData.message.trim() : '';
            const hasMeaningfulServerMsg = Boolean(serverMsg && serverMsg.toLowerCase() !== 'payload too large');
            error.response.data = {
                ...baseData,
                message: hasMeaningfulServerMsg
                    ? serverMsg
                    : (isProfileUpload ? 'File size exceeds the 30MB limit.' : 'The server rejected the upload because it exceeded the server request size limit.'),
            };
        } else if (status === 422 && error.response?.data && typeof error.response.data === 'object') {
            const errs = error.response.data.errors;
            if (errs && typeof errs === 'object') {
                const firstMsg = Object.values(errs).flat().find((m) => typeof m === 'string' && m.trim());
                if (firstMsg && (!error.response.data.message || error.response.data.message === 'The given data was invalid.')) {
                    error.response.data.message = firstMsg;
                }
            }
        }

        if (
            status === 401 &&
            typeof window !== 'undefined' &&
            !reqUrl.includes('/login') &&
            !reqUrl.includes('/api/user') &&
            !reqUrl.includes('/public/')
        ) {
            clearStoredAuthToken();
            clearApiCache();
            window.dispatchEvent(new CustomEvent('auth-session-expired'));
        }

        // Resilient automatic retry on idempotent GET requests when server/DB just booted cold
        const isTransientStartupError =
            !error.response ||
            error.code === 'ECONNABORTED' ||
            error.code === 'ERR_NETWORK' ||
            status === 502 ||
            status === 503 ||
            status === 504;

        if (
            originalRequest &&
            method === 'GET' &&
            isTransientStartupError &&
            (originalRequest._startupRetryCount || 0) < 2
        ) {
            originalRequest._startupRetryCount = (originalRequest._startupRetryCount || 0) + 1;
            const backoffMs = originalRequest._startupRetryCount * 700;
            await new Promise((resolve) => setTimeout(resolve, backoffMs));
            return apiClient(originalRequest);
        }

        return Promise.reject(error);
    }
);

export async function login(studentNumber, password) {
    clearApiCache();

    const response = await apiClient.post('/api/login', {
        student_number: studentNumber,
        password: password,
    });

    if (response.data?.auth_token) {
        setStoredAuthToken(response.data.auth_token);
    }

    if (response.data?.csrf_token) {
        apiClient.defaults.headers.common['X-CSRF-TOKEN'] = response.data.csrf_token;
        csrfInitialized = true;
    }

    return response.data;
}

export async function logout() {
    clearApiCache();
    try {
        const response = await apiClient.post('/api/logout');
        return response.data;
    } finally {
        clearStoredAuthToken();
        csrfInitialized = false;
        delete apiClient.defaults.headers.common['X-CSRF-TOKEN'];
    }
}

export async function requestPasswordReset({ student_number = null, email = null }) {
    const payload = {};
    if (student_number) payload.student_number = student_number;
    if (email) payload.email = email;
    const response = await apiClient.post('/api/forgot-password', payload);
    return response.data;
}

export async function resetPassword({ token, email, password, password_confirmation }) {
    const response = await apiClient.post('/api/reset-password', {
        token,
        email,
        password,
        password_confirmation,
    });
    return response.data;
}

// In-flight promise deduplicator for /api/user requests
let inFlightUserPromise = null;

export async function getUser(forceFresh = false) {
    const cacheKey = 'current_user';
    if (!forceFresh) {
        const cached = getCache(cacheKey, 60000); // 1 minute client cache
        if (cached) return cached;
    }

    if (inFlightUserPromise && !forceFresh) {
        return inFlightUserPromise;
    }

    inFlightUserPromise = apiClient.get('/api/user')
        .then((response) => {
            setCache(cacheKey, response.data);
            return response.data;
        })
        .finally(() => {
            inFlightUserPromise = null;
        });

    return inFlightUserPromise;
}

export async function updateProfileInfo(formData) {
    clearApiCache();
    const isFormData = formData instanceof FormData;
    const headers = isFormData ? { 'Content-Type': 'multipart/form-data' } : {};
    const response = await apiClient.post('/api/profile/update-info', formData, {
        headers,
        timeout: isFormData ? 120000 : 30000,
    });
    return response.data;
}

export async function updatePassword(currentPassword, newPassword, confirmPassword) {
    clearApiCache();
    let payload = {};
    if (typeof currentPassword === 'object' && currentPassword !== null) {
        payload = {
            current_password: currentPassword.current_password || currentPassword.currentPassword,
            new_password: currentPassword.new_password || currentPassword.password || currentPassword.newPassword,
            new_password_confirmation: currentPassword.new_password_confirmation || currentPassword.password_confirmation || currentPassword.confirmPassword,
        };
        if (currentPassword.personal_email !== undefined) {
            payload.personal_email = currentPassword.personal_email;
        }
        if (currentPassword.notification_email_preference !== undefined) {
            payload.notification_email_preference = currentPassword.notification_email_preference;
        }
    } else {
        payload = {
            current_password: currentPassword,
            new_password: newPassword,
            new_password_confirmation: confirmPassword,
        };
    }
    const response = await apiClient.post('/api/profile/update-password', payload);
    if (response.data?.auth_token) {
        setStoredAuthToken(response.data.auth_token);
    }
    return response.data;
}

export async function dismissPasswordChangePrompt() {
    clearApiCache('auth_user');
    const response = await apiClient.post('/api/profile/dismiss-password-prompt');
    return response.data;
}
// ============================================================================
// Public Reader Website API Endpoints
// ============================================================================

export async function getPublicHome(forceFresh = false) {
    return cachedGet('public_home', () => apiClient.get('/api/public/home'), {
        ttlMs: 60000,
        forceFresh,
        staleWhileRevalidate: true,
    });
}

export async function getPublicCategory(slug, page = 1, forceFresh = false) {
    return cachedGet(
        `public_category_${slug}_${page}`,
        () => apiClient.get(`/api/public/category/${slug}`, { params: { page } }),
        { ttlMs: 60000, forceFresh, staleWhileRevalidate: true }
    );
}

export async function getPublicArticle(slug, forceFresh = false) {
    return cachedGet(
        `public_article_${slug}`,
        () => apiClient.get(`/api/public/article/${slug}`),
        { ttlMs: 45000, forceFresh }
    );
}

const DEVICE_ID_STORAGE_KEY = 'lens_device_id';

function generateDeviceUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function getOrCreateDeviceId() {
    try {
        let deviceId = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
        if (!deviceId) {
            deviceId = localStorage.getItem('lens_visitor_id') || generateDeviceUuid();
            localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
        }
        return deviceId;
    } catch {
        return generateDeviceUuid();
    }
}

export async function recordArticleView(slug, deviceId = '') {
    const resolvedDeviceId = deviceId || getOrCreateDeviceId();
    const headers = resolvedDeviceId ? { 'X-Device-Id': resolvedDeviceId } : {};
    const response = await apiClient.post(
        `/api/public/articles/${encodeURIComponent(slug)}/view`,
        {},
        { headers }
    );
    if (response.data?.counted) {
        clearApiCache(`public_article_${slug}`);
        clearApiCache('public_home');
    }
    return response.data;
}

export async function likeArticle(id, liked = true) {
    const deviceId = getOrCreateDeviceId();
    const headers = deviceId ? { 'X-Device-Id': deviceId } : {};
    const response = await apiClient.post(`/api/public/article/${id}/like`, { liked }, { headers });
    clearApiCache('public_home');
    clearApiCache('public_article');
    return response.data;
}

export async function shareArticle(id) {
    const deviceId = getOrCreateDeviceId();
    const headers = deviceId ? { 'X-Device-Id': deviceId } : {};
    const response = await apiClient.post(`/api/public/article/${id}/share`, {}, { headers });
    if (response.data?.counted) {
        clearApiCache('public_home');
        clearApiCache('public_article');
        clearApiCache('officer_dashboard');
    }
    return response.data;
}

export async function favoriteArticle(slug, action = 'add') {
    const deviceId = getOrCreateDeviceId();
    const headers = deviceId ? { 'X-Device-Id': deviceId } : {};
    const response = await apiClient.post(`/api/public/articles/${encodeURIComponent(slug)}/favorite`, { action }, { headers });
    clearApiCache('public_home');
    clearApiCache(`public_article_${slug}`);
    clearApiCache('public_category');
    clearApiCache('officer_dashboard');
    return response.data;
}

export async function getPublicSearch(params = {}, forceFresh = false) {
    const queryStr = new URLSearchParams(params).toString();
    return cachedGet(`public_search_${queryStr}`, () => apiClient.get('/api/public/search', { params }), { ttlMs: 30000, forceFresh });
}

export async function getPublicFavorites(ids = []) {
    const response = await apiClient.post('/api/public/favorites', { ids });
    return response.data;
}

export async function getPublicArchives(params = {}, forceFresh = false) {
    const queryStr = new URLSearchParams(params).toString();
    return cachedGet(`public_archives_${queryStr}`, () => apiClient.get('/api/public/archive', { params }), { ttlMs: 45000, forceFresh });
}

export async function getPublicAuthor(id, forceFresh = false) {
    return cachedGet(`public_author_${id}`, () => apiClient.get(`/api/public/author/${id}`), { ttlMs: 60000, forceFresh });
}

export async function getPublicOfficers(forceFresh = false) {
    return cachedGet('public_officers_list', () => apiClient.get('/api/public/officers'), { ttlMs: 60000, forceFresh });
}

export async function getPublicMembers(forceFresh = false) {
    return cachedGet('public_members_directory', () => apiClient.get('/api/public/members'), { ttlMs: 60000, forceFresh });
}

export async function getPublicTransparency(forceFresh = false) {
    return cachedGet('public_transparency', () => apiClient.get('/api/public/transparency'), { ttlMs: 60000, forceFresh });
}

export async function submitPublicFeedback(payload) {
    const response = await apiClient.post('/api/public/feedback', payload);
    clearApiCache('eic_feedback');
    clearApiCache('executive_feedback');
    clearApiCache('officer_feedback');
    return response.data;
}

// ============================================================================
// PHASE 1 UNIFIED OFFICER & STAFFER API
// ============================================================================

function toArticlePayload(payload) {
    if (payload instanceof FormData) return payload;
    const hasFile = payload?.cover_image instanceof File || payload?.cover_image instanceof Blob;
    if (!hasFile) return payload;

    const fd = new FormData();
    Object.entries(payload || {}).forEach(([k, v]) => {
        if (v !== undefined && v !== null) {
            fd.append(k, v);
        }
    });
    return fd;
}

export async function getOfficerDashboard(forceFresh = false) {
    return cachedGet('officer_dashboard', () => apiClient.get('/api/officer/dashboard'), {
        ttlMs: 60000,
        forceFresh,
        staleWhileRevalidate: true,
    });
}

export async function sendOfficerPerformanceDigest(period = 'weekly') {
    const response = await apiClient.post('/api/officer/reports/send-digest', { period });
    clearApiCache('officer_activity_logs');
    return response.data;
}

export async function getOfficerArticle(id, forceFresh = false) {
    return cachedGet(`officer_article_${id}`, () => apiClient.get(`/api/officer/articles/${id}`), {
        ttlMs: 60000,
        forceFresh,
    });
}

export async function getOfficerWriteArticle(draftId = null, forceFresh = false) {
    const params = draftId ? { draft_id: draftId } : {};
    const cacheKey = draftId ? `officer_write_article_${draftId}` : 'officer_write_article';
    return cachedGet(
        cacheKey,
        () => apiClient.get('/api/officer/write-article', { params }),
        { ttlMs: 60000, forceFresh, staleWhileRevalidate: true }
    );
}

export async function saveOfficerArticle(payload) {
    const body = toArticlePayload(payload);
    const config = body instanceof FormData ? { timeout: 120000 } : {};
    const response = await apiClient.post('/api/officer/write-article', body, config);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function deleteOfficerDraft(id) {
    const response = await apiClient.delete(`/api/officer/drafts/${id}`);
    clearApiCache('officer_');
    return response.data;
}

export async function getOfficerManageArticles(tab = 'all', forceFresh = false) {
    return cachedGet(
        `officer_manage_articles_${tab}`,
        () => apiClient.get('/api/officer/manage-articles', { params: { tab } }),
        { ttlMs: 45000, forceFresh }
    );
}

export async function publishOfficerArticle(id) {
    const response = await apiClient.post(`/api/officer/manage-articles/${id}/publish`);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function unpublishOfficerArticle(id) {
    const response = await apiClient.post(`/api/officer/manage-articles/${id}/unpublish`);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function archiveOfficerArticle(id) {
    const response = await apiClient.post(`/api/officer/manage-articles/${id}/archive`);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function unarchiveOfficerArticle(id) {
    const response = await apiClient.post(`/api/officer/manage-articles/${id}/unarchive`);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function featureOfficerArticle(id, featured = true) {
    const response = await apiClient.post(`/api/officer/manage-articles/${id}/feature`, { featured });
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function updateOfficerArticle(id, payload) {
    const body = toArticlePayload(payload);
    const config = body instanceof FormData ? { timeout: 120000 } : {};
    const response = await apiClient.post(`/api/officer/manage-articles/${id}`, body, config);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function destroyOfficerArticle(id) {
    const response = await apiClient.delete(`/api/officer/manage-articles/${id}`);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function getOfficerStafferSubmissions(params = {}, forceFresh = false) {
    const queryStr = new URLSearchParams(params).toString();
    return cachedGet(
        `officer_staffer_submissions_${queryStr}`,
        () => apiClient.get('/api/officer/staffer-submissions', { params }),
        { ttlMs: 45000, forceFresh }
    );
}

export async function updateOfficerStafferSubmission(id, payload) {
    const body = toArticlePayload(payload);
    const config = body instanceof FormData ? { timeout: 120000 } : {};
    const response = await apiClient.post(`/api/officer/staffer-submissions/${id}`, body, config);
    clearApiCache('officer_');
    return response.data;
}

export async function publishOfficerStafferSubmission(id, payload = {}) {
    const body = toArticlePayload(payload);
    const config = body instanceof FormData ? { timeout: 120000 } : {};
    const response = await apiClient.post(`/api/officer/staffer-submissions/${id}/publish`, body, config);
    clearApiCache('officer_');
    clearApiCache('public_');
    return response.data;
}

export async function returnOfficerSubmissionToDraft(id, remarks = '') {
    const trimmedRemarks = String(remarks ?? '').trim();
    if (!trimmedRemarks) {
        const err = new Error('Editorial remarks are required when returning a submission for revision.');
        err.response = {
            data: {
                message: err.message,
                errors: {
                    remarks: [err.message],
                },
            },
        };
        throw err;
    }
    const response = await apiClient.post(`/api/officer/staffer-submissions/${id}/draft`, { remarks: trimmedRemarks });
    clearApiCache('officer_');
    return response.data;
}

export async function getOfficerActivityLogs(forceFresh = false) {
    return cachedGet('officer_activity_logs', () => apiClient.get('/api/officer/activity-logs'), { ttlMs: 30000, forceFresh });
}

export async function getOfficerAccounts(forceFresh = false) {
    return cachedGet('officer_accounts', () => apiClient.get('/api/officer/manage-accounts'), { ttlMs: 45000, forceFresh });
}

export async function createOfficerAccount(payload) {
    const response = await apiClient.post('/api/officer/manage-accounts', payload);
    clearApiCache('officer_accounts');
    clearApiCache('public_');
    return response.data;
}

export async function updateOfficerAccountRole(id, roleId, options = {}) {
    const payload = { role_id: roleId };
    if (options && typeof options.deactivateExistingRoleHolders === 'boolean') {
        payload.deactivate_existing_role_holders = options.deactivateExistingRoleHolders;
    }
    const response = await apiClient.put(`/api/officer/manage-accounts/${id}/role`, payload);
    clearApiCache('officer_accounts');
    clearApiCache('public_');
    return response.data;
}

export async function toggleOfficerAccountStatus(id, status = null) {
    const response = await apiClient.patch(`/api/officer/manage-accounts/${id}/status`, status ? { status } : {});
    clearApiCache('officer_accounts');
    clearApiCache('public_');
    return response.data;
}

export async function getOfficerTransparency(forceFresh = false) {
    return cachedGet('officer_transparency', () => apiClient.get('/api/officer/transparency'), { ttlMs: 45000, forceFresh });
}

export async function createOfficerTransparency(payload) {
    const response = await apiClient.post('/api/officer/transparency', payload);
    clearApiCache('officer_transparency');
    clearApiCache('public_transparency');
    return response.data;
}

export async function updateOfficerTransparency(id, payload) {
    const response = await apiClient.put(`/api/officer/transparency/${id}`, payload);
    clearApiCache('officer_transparency');
    clearApiCache('public_transparency');
    return response.data;
}

export async function deleteOfficerTransparency(id) {
    const response = await apiClient.delete(`/api/officer/transparency/${id}`);
    clearApiCache('officer_transparency');
    clearApiCache('public_transparency');
    return response.data;
}

export async function getOfficerFeedback(forceFresh = false) {
    return cachedGet('officer_feedback', () => apiClient.get('/api/officer/feedback-inbox'), { ttlMs: 30000, forceFresh });
}

export async function markOfficerFeedbackRead(id) {
    const response = await apiClient.patch(`/api/officer/feedback-inbox/${id}/read`);
    clearApiCache('officer_feedback');
    return response.data;
}

// Staffer API
export async function getStafferDashboard(forceFresh = false) {
    return cachedGet('staffer_dashboard', () => apiClient.get('/api/staffer/dashboard'), { ttlMs: 45000, forceFresh });
}

export async function getStafferSubmitArticle(draftId = null, forceFresh = false) {
    const params = draftId ? { draft_id: draftId } : {};
    const cacheKey = draftId ? `staffer_submit_article_${draftId}` : 'staffer_submit_article';
    return cachedGet(
        cacheKey,
        () => apiClient.get('/api/staffer/submit-article', { params }),
        { ttlMs: 45000, forceFresh }
    );
}

export async function saveStafferArticle(payload) {
    const body = toArticlePayload(payload);
    const config = body instanceof FormData ? { timeout: 120000 } : {};
    const response = await apiClient.post('/api/staffer/submit-article', body, config);
    clearApiCache('staffer_');
    clearApiCache('officer_');
    return response.data;
}

export async function deleteStafferDraft(id) {
    const response = await apiClient.delete(`/api/staffer/drafts/${id}`);
    clearApiCache('staffer_');
    return response.data;
}

export async function getStafferSubmissions(forceFresh = false) {
    return cachedGet('staffer_submissions', () => apiClient.get('/api/staffer/my-submissions'), { ttlMs: 45000, forceFresh });
}

export async function getStafferArticle(articleId) {
    const response = await apiClient.get(`/api/staffer/articles/${articleId}`);
    return response.data;
}

export default apiClient;
