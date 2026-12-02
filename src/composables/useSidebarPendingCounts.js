import { reactive, onMounted, onUnmounted, watch } from 'vue';
import { getOfficerStafferSubmissions } from '../services/api.js';

const countsState = reactive({
    stafferSubmissions: null,
});

let inFlightPromise = null;

export function setOfficerPendingSubmissionsCount(count) {
    if (typeof count === 'number' && !Number.isNaN(count)) {
        countsState.stafferSubmissions = Math.max(0, count);
    }
}

export async function refreshOfficerPendingCounts(forceFresh = false) {
    if (!forceFresh && countsState.stafferSubmissions !== null) {
        return countsState.stafferSubmissions;
    }

    if (inFlightPromise && !forceFresh) {
        return inFlightPromise;
    }

    inFlightPromise = (async () => {
        try {
            const data = await getOfficerStafferSubmissions({}, forceFresh);
            countsState.stafferSubmissions = typeof data?.pendingCount === 'number'
                ? data.pendingCount
                : (Array.isArray(data?.submissions) ? data.submissions.length : 0);
            return countsState.stafferSubmissions;
        } catch {
            return countsState.stafferSubmissions;
        } finally {
            inFlightPromise = null;
        }
    })();

    return inFlightPromise;
}

export function useSidebarPendingCounts(isOfficerRef = null) {
    const isEnabled = () => {
        if (isOfficerRef === null) return true;
        return typeof isOfficerRef === 'function' ? Boolean(isOfficerRef()) : Boolean(isOfficerRef.value);
    };

    const syncCounts = (forceFresh = false) => {
        if (!isEnabled()) return;
        if (!forceFresh && countsState.stafferSubmissions !== null) return;
        refreshOfficerPendingCounts(forceFresh);
    };

    const handleRefreshEvent = () => {
        syncCounts(true);
    };

    if (isOfficerRef && typeof isOfficerRef !== 'function') {
        watch(isOfficerRef, (val) => {
            if (val && countsState.stafferSubmissions === null) syncCounts(false);
        });
    }

    onMounted(() => {
        syncCounts(false);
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
