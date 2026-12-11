export const STAFFER_ROLE = 'Staffer';

export const OFFICER_ROLES = [
    'President',
    'Executive Vice President',
    'Secretary',
    'Associate Secretary',
    'Treasurer',
    'Auditor',
    'Public Relations Officer',
    'Editor-in-Chief',
    'Associate Editor-in-Chief',
    'News Head',
    'Literary Head',
    'Feature Head',
    'Science and Technology Head',
    'Documentary and Podcast Head',
    'Media and Public Communications Head',
    'Associate Media and Public Communications Head',
    'Photojournalist Head',
    'Cartoonist Head',
];

export const ACCOUNT_MANAGER_ROLES = [
    'President',
    'Executive Vice President',
    'Secretary',
    'Associate Secretary',
];

export const TRANSPARENCY_ROLES = [
    'Treasurer',
    'Auditor',
];

export const FEEDBACK_ROLES = [
    'President',
    'Executive Vice President',
    'Editor-in-Chief',
    'Associate Editor-in-Chief',
];

export const REPORT_DISPATCH_ROLES = [
    'President',
    'Executive Vice President',
];

export function normalizeRoleName(rawRole) {
    const str = typeof rawRole === 'string'
        ? rawRole
        : (rawRole?.role_name || rawRole?.name || '');
    const trimmed = String(str || '').trim();
    if (trimmed.toLowerCase() === 'vice president') {
        return 'Executive Vice President';
    }
    return trimmed;
}

export function isOfficerRole(rawRole) {
    const roleName = normalizeRoleName(rawRole).toLowerCase();
    if (!roleName) return false;
    return OFFICER_ROLES.some(r => r.toLowerCase() === roleName);
}

export function isStafferRole(rawRole) {
    return normalizeRoleName(rawRole).toLowerCase() === STAFFER_ROLE.toLowerCase();
}

export function hasRoleInList(rawRole, allowedList) {
    const roleName = normalizeRoleName(rawRole).toLowerCase();
    if (!roleName) return false;
    return allowedList.some(r => r.toLowerCase() === roleName);
}

export function getRolePermissions(rawRole, serverPermissions = null) {
    const roleName = normalizeRoleName(rawRole);
    const isOfficer = typeof serverPermissions?.isOfficer === 'boolean'
        ? serverPermissions.isOfficer
        : isOfficerRole(roleName);
    const isStaffer = typeof serverPermissions?.isStaffer === 'boolean'
        ? serverPermissions.isStaffer
        : isStafferRole(roleName);

    return {
        isOfficer,
        isStaffer,
        canDirectPublish: isOfficer,
        canReviewStafferSubmissions: isOfficer,
        canManageArticles: isOfficer,
        canViewActivityLogs: isOfficer,
        canManageAccounts: isOfficer && (
            typeof serverPermissions?.canManageAccounts === 'boolean'
                ? serverPermissions.canManageAccounts
                : hasRoleInList(roleName, ACCOUNT_MANAGER_ROLES)
        ),
        canManageTransparency: isOfficer && (
            typeof serverPermissions?.canManageTransparency === 'boolean'
                ? serverPermissions.canManageTransparency
                : hasRoleInList(roleName, TRANSPARENCY_ROLES)
        ),
        canViewFeedback: isOfficer && (
            typeof serverPermissions?.canViewFeedback === 'boolean'
                ? serverPermissions.canViewFeedback
                : hasRoleInList(roleName, FEEDBACK_ROLES)
        ),
        canSendReports: isOfficer && (
            typeof serverPermissions?.canSendReports === 'boolean'
                ? serverPermissions.canSendReports
                : hasRoleInList(roleName, REPORT_DISPATCH_ROLES)
        ),
        canSubmitArticle: isStaffer,
    };
}

export function resolveHomeRouteForRole(rawRole) {
    return isOfficerRole(rawRole) ? '/officer/dashboard' : '/staffer/dashboard';
}
