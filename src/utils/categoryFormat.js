/**
 * Shared category formatting helpers for internal officer dashboards & tables.
 * Abbreviates "Science & Technology" to "SciTech" for compact badge display
 * without mutating underlying database or API category values.
 */
export function formatCategoryDisplay(categoryName) {
    if (!categoryName) return 'General';
    const trimmed = String(categoryName).trim();
    if (!trimmed) return 'General';
    if (/^science\s*(&|and)\s*technology$/i.test(trimmed)) {
        return 'SciTech';
    }
    return trimmed;
}

/**
 * Formats category names for public website display.
 * Displays "Science & Technology" as "SCI-TECH" so navbars, badges, and headings stay compact.
 */
export function formatPublicCategory(categoryName, fallback = 'The Lens') {
    if (!categoryName) return fallback;
    const trimmed = String(categoryName).trim();
    if (!trimmed) return fallback;
    if (/^science\s*(&|and)\s*tech(nology)?$/i.test(trimmed) || /^sci[\s-]?tech$/i.test(trimmed)) {
        return 'SCI-TECH';
    }
    return trimmed;
}
