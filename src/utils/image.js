/**
 * Formats a Cloudinary URL with responsive transformations (f_auto, q_auto, width, crop).
 * Returns non-Cloudinary or already transformed URLs unmodified.
 *
 * @param {string|null} url
 * @param {object} options
 * @param {number} [options.width] - Desired width (e.g. 300 for avatar, 800 for thumbnail)
 * @param {number} [options.height] - Optional desired height
 * @param {string} [options.crop='limit'] - Cloudinary crop mode ('limit', 'fill', 'thumb', etc.)
 * @param {string} [options.gravity] - Gravity anchor ('face', 'center', etc.)
 * @returns {string}
 */
export function hasArticleImage(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    return !trimmed.toLowerCase().includes('/images/maroon.jpg');
}

export function optimizeCloudinaryUrl(url, { width = null, height = null, crop = 'limit', gravity = null } = {}) {
    if (!url || typeof url !== 'string') return url || '';

    const trimmed = url.trim();
    if (!trimmed.includes('res.cloudinary.com') || !trimmed.includes('/upload/')) {
        return trimmed;
    }

    // Do not double-transform
    if (trimmed.includes('f_auto') || trimmed.includes('q_auto')) {
        return trimmed;
    }

    const transforms = ['f_auto', 'q_auto'];

    if (width) {
        transforms.push(`w_${width}`);
    }
    if (height) {
        transforms.push(`h_${height}`);
    }
    if (gravity) {
        transforms.push(`g_${gravity}`);
    }
    if (crop) {
        transforms.push(`c_${crop}`);
    }

    const transformStr = transforms.join(',');
    return trimmed.replace('/upload/', `/upload/${transformStr}/`);
}

/**
 * Universal resolver for user avatars (handles user object, avatar URL, Cloudinary, relative, or placeholder).
 *
 * @param {object|string|null} userOrUrl
 * @returns {string}
 */
export function resolveUserAvatar(userOrUrl) {
    if (!userOrUrl) return '/images/member-placeholder.svg';

    let url = '';
    if (typeof userOrUrl === 'string') {
        url = userOrUrl.trim();
    } else if (typeof userOrUrl === 'object') {
        url = String(
            userOrUrl.avatar_url ||
            userOrUrl.avatarUrl ||
            userOrUrl.profile_picture_url ||
            userOrUrl.avatar ||
            ''
        ).trim();
    }

    if (!url || url === 'null' || url === 'undefined') {
        return '/images/member-placeholder.svg';
    }

    // Direct placeholder match or contains member-placeholder
    if (url.includes('member-placeholder.svg')) {
        return '/images/member-placeholder.svg';
    }

    // Data URLs and Blobs
    if (url.startsWith('data:image/') || url.startsWith('blob:')) {
        return url;
    }

    // Cloudinary URLs
    if (url.includes('res.cloudinary.com')) {
        return optimizeCloudinaryUrl(url, { width: 300, height: 300, crop: 'limit' });
    }

    // HTTP / HTTPS URLs (e.g. external or hosted)
    if (url.startsWith('https://') || url.startsWith('http://')) {
        if (url.includes('/images/member-placeholder.svg')) {
            return '/images/member-placeholder.svg';
        }
        return url;
    }

    // Relative paths
    if (url.startsWith('/')) {
        return url;
    }

    return `/${url}`;
}

export default optimizeCloudinaryUrl;

