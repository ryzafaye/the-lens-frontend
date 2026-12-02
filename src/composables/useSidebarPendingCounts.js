import { reactive, onMounted, onUnmounted, watch } from 'vue';
import { getOfficerStafferSubmissions, getOfficerFeedback } from '../services/api.js';

const countsState = reactive({
    stafferSubmissions: null,
    feedbackUnread: null,
});

let inFlightSubmissionsPromise = null;
let inFlightFeedbackPromise = null;

export function setOfficerPendingSubmissionsCount(count) {
    if (typeof count === 'number' && !Number.isNaN(count)) {
        countsState.stafferSubmissions = Math.max(0, count);
    }
}

export function setOfficerFeedbackUnreadCount(count) {
    if (typeof count === 'number' && !Number.isNaN(count)) {
        countsState.feedbackUnread = Math.max(0, count);
    }
}

export async function refreshOfficerPendingCounts(forceFresh = false) {
    if (!forceFresh && countsState.stafferSubmissions !== null) {
        return countsState.stafferSubmissions;
    }

    if (inFlightSubmissionsPromise && !forceFresh) {
        return inFlightSubmissionsPromise;
    }

    inFlightSubmissionsPromise = (async () => {
        try {
            const data = await getOfficerStafferSubmissions({}, forceFresh);
            countsState.stafferSubmissions = typeof data?.pendingCount === 'number'
                ? data.pendingCount
                : (Array.isArray(data?.submissions) ? data.submissions.length : 0);
            return countsState.stafferSubmissions;
        } catch {
            return countsState.stafferSubmissions;
        } finally {
            inFlightSubmissionsPromise = null;
        }
    })();

    return inFlightSubmissionsPromise;
}

export async function refreshOfficerFeedbackUnreadCount(forceFresh = false) {
    if (!forceFresh && countsState.feedbackUnread !== null) {
        return countsState.feedbackUnread;
    }

    if (inFlightFeedbackPromise && !forceFresh) {
        return inFlightFeedbackPromise;
    }

    inFlightFeedbackPromise = (async () => {
        try {
            const data = await getOfficerFeedback(forceFresh);
            if (typeof data?.unreadCount === 'number') {
                countsState.feedbackUnread = Math.max(0, data.unreadCount);
            } else {
                const list = Array.isArray(data?.feedbacks) ? data.feedbacks : (Array.isArray(data) ? data : []);
                countsState.feedbackUnread = list.filter(item => !item.isRead && !item.is_read).length;
            }
            return countsState.feedbackUnread;
        } catch {
            return countsState.feedbackUnread;
        } finally {
            inFlightFeedbackPromise = null;
        }
    })();

    return inFlightFeedbackPromise;
}

export function useSidebarPendingCounts(isOfficerRef = null, canViewFeedbackRef = null) {
    const isOfficerEnabled = () => {
        if (isOfficerRef === null) return true;
        return typeof isOfficerRef === 'function' ? Boolean(isOfficerRef()) : Boolean(isOfficerRef.value);
    };

    const isFeedbackEnabled = () => {
        if (!isOfficerEnabled()) return false;
        if (canViewFeedbackRef === null) return false;
        return typeof canViewFeedbackRef === 'function' ? Boolean(canViewFeedbackRef()) : Boolean(canViewFeedbackRef.value);
    };

    const syncCounts = (forceFresh = false, scope = 'all') => {
        if ((scope === 'all' || scope === 'submissions') && isOfficerEnabled()) {
            if (forceFresh || countsState.stafferSubmissions === null) {
                refreshOfficerPendingCounts(forceFresh);
            }
        }
        if ((scope === 'all' || scope === 'feedback') && isFeedbackEnabled()) {
            if (forceFresh || countsState.feedbackUnread === null) {
                refreshOfficerFeedbackUnreadCount(forceFresh);
            }
        }
    };

    const handleRefreshEvent = (e) => {
        const scope = e?.detail?.scope || 'all';
        syncCounts(true, scope);
    };

    if (isOfficerRef && typeof isOfficerRef !== 'function') {
        watch(isOfficerRef, (val) => {
            if (val && countsState.stafferSubmissions === null) syncCounts(false, 'submissions');
        });
    }

    if (canViewFeedbackRef && typeof canViewFeedbackRef !== 'function') {
        watch(canViewFeedbackRef, (val) => {
            if (val && countsState.feedbackUnread === null) syncCounts(false, 'feedback');
        });
    }

    onMounted(() => {
        syncCounts(false, 'all');
        if (typeof window !== 'undefined') {
            window.addEventListener('sidebar-counts-refresh', handleRefreshEvent);
        }
    });

    onUnmounted(() => {
        if (typeof window !== 'undefined') {
            window.removeEventListener('sidebar-counts-refresh', handleRefreshEvent);
        }
    });

    return {
        pendingCounts: countsState,
        syncCounts,
    };
}
