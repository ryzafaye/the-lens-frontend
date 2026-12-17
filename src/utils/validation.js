// Shared form & email validation helpers for The Lens frontend

const EMAIL_FORMAT_REGEX = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/**
 * Normalize an email string for storage/comparison.
 * @param {string} value
 * @returns {string}
 */
export function normalizeEmail(value) {
    return String(value ?? '').trim().toLowerCase();
}

export const PUP_WEBMAIL_DOMAINS = ['@iskolarngbayan.pup.edu.ph', '@pup.edu.ph'];

export function isPupWebmail(value) {
    const clean = normalizeEmail(value);
    if (!clean || validateEmail(clean, { required: true })) return false;
    return PUP_WEBMAIL_DOMAINS.some((suffix) => clean.endsWith(suffix));
}

export function validatePupWebmail(value, options = {}) {
    const baseErr = validateEmail(value, {
        required: true,
        requiredMessage: 'PUP Webmail is required.',
        ...options,
    });
    if (baseErr) return baseErr;
    if (!isPupWebmail(value)) {
        return 'PUP Webmail must end in @iskolarngbayan.pup.edu.ph';
    }
    return '';
}

export function validatePersonalEmail(value, pupWebmail = '') {
    const clean = normalizeEmail(value);
    if (!clean) return '';
    const baseErr = validateEmail(clean, { required: false, maxLength: 255 });
    if (baseErr) return baseErr;
    if (pupWebmail && clean === normalizeEmail(pupWebmail)) {
        return 'Personal email must be different from your PUP Webmail.';
    }
    if (isPupWebmail(clean)) {
        return 'Personal email cannot use a PUP webmail domain.';
    }
    return '';
}

/**
 * Validate an email address field.
 * Returns an empty string when valid, or a user-facing validation error message.
 *
 * @param {string} value
 * @param {object} [options]
 * @param {boolean} [options.required=true]
 * @param {number} [options.maxLength=255]
 * @param {string} [options.requiredMessage='Email address is required.']
 * @returns {string}
 */
export function validateEmail(value, options = {}) {
    const {
        required = true,
        maxLength = 255,
        requiredMessage = 'Email address is required.',
    } = options;

    const trimmed = String(value ?? '').trim();

    if (!trimmed) {
        return required ? requiredMessage : '';
    }

    if (trimmed.length > maxLength) {
        return `Email address must not exceed ${maxLength} characters.`;
    }

    if (/\s/.test(trimmed)) {
        return 'Email address cannot contain spaces.';
    }

    const parts = trimmed.split('@');
    if (parts.length !== 2) {
        return 'Please enter a valid email address (e.g. name@example.com).';
    }

    const [localPart, domainPart] = parts;
    if (!localPart || localPart.length > 64 || !domainPart || domainPart.length > 253) {
        return 'Please enter a valid email address (e.g. name@example.com).';
    }

    if (
        localPart.startsWith('.') ||
        localPart.endsWith('.') ||
        localPart.includes('..') ||
        domainPart.includes('..')
    ) {
        return 'Please enter a valid email address (e.g. name@example.com).';
    }

    if (!EMAIL_FORMAT_REGEX.test(trimmed)) {
        return 'Please enter a valid email address (e.g. name@example.com).';
    }

    const domainLabels = domainPart.split('.');
    const tld = domainLabels[domainLabels.length - 1] || '';
    if (!/^[A-Za-z]{2,}$/.test(tld)) {
        return 'Please enter a valid email domain (e.g. name@example.com).';
    }

    return '';
}

/**
 * Extract the most helpful message from an Axios/Laravel error response.
 * @param {any} err
 * @param {string} fallback
 * @returns {string}
 */
export function extractApiErrorMessage(err, fallback = 'An error occurred. Please try again.') {
    const data = err?.response?.data;
    if (data?.errors && typeof data.errors === 'object') {
        const msgs = Object.values(data.errors).flat().filter(Boolean);
        if (msgs.length > 0) return msgs.join(' ');
    }
    return data?.message || fallback;
}

/**
 * Auto-format a PUP Biñan student number into YYYY-NNNNN-BN-0 uppercase shape.
 * @param {string} value
 * @returns {string}
 */
export function formatStudentNumberInput(value) {
    const clean = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const parts = [];
    if (clean.length > 0) parts.push(clean.substring(0, 4));
    if (clean.length > 4) parts.push(clean.substring(4, 9));
    if (clean.length > 9) parts.push(clean.substring(9, 11));
    if (clean.length > 11) parts.push(clean.substring(11, 12));
    return parts.join('-');
}

/**
 * Validate a student number against the required YYYY-NNNNN-BN-0 format.
 * Returns an empty string when valid, or an error message.
 * @param {string} value
 * @returns {string}
 */
export function validateStudentNumber(value) {
    const trimmed = String(value ?? '').trim().toUpperCase();
    if (!trimmed) {
        return 'Student number is required.';
    }
    if (!/^\d{4}-\d{5}-BN-0$/.test(trimmed)) {
        return 'Invalid format. Use format: YEAR-00000-BN-0 (e.g. 2024-00010-BN-0).';
    }
    return '';
}

/**
 * Validate a user's full name.
 * @param {string} value
 * @returns {string}
 */
export function validateFullName(value) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) {
        return 'Full name is required.';
    }
    if (trimmed.length < 2 || !/[A-Za-z\u00C0-\u024F]/.test(trimmed)) {
        return 'Please enter a valid full name (at least 2 characters).';
    }
    if (trimmed.length > 80) {
        return 'Full name must not exceed 80 characters.';
    }
    return '';
}

/**
 * Evaluate password strength rule flags.
 * @param {string} password
 */
export function checkPasswordRules(password) {
    const pw = String(password ?? '');
    const hasLength = pw.length >= 6;
    const hasUpper = /[A-Z]/.test(pw);
    const hasLower = /[a-z]/.test(pw);
    const hasNumber = /[0-9]/.test(pw);
    const hasSymbol = /[^A-Za-z0-9\s]/.test(pw);
    return {
        hasLength,
        hasUpper,
        hasLower,
        hasNumber,
        hasSymbol,
        isStrong: hasLength && hasUpper && hasLower && hasNumber && hasSymbol,
    };
}

/**
 * Validate new password strength (min 6 chars, uppercase, lowercase, number, and symbol).
 * @param {string} password
 * @returns {string}
 */
export function validateStrongPassword(password) {
    const pw = String(password ?? '');
    if (!pw) {
        return 'New password is required.';
    }
    const rules = checkPasswordRules(pw);
    if (!rules.hasLength) {
        return 'Password must be at least 6 characters long.';
    }
    const missing = [];
    if (!rules.hasUpper) missing.push('uppercase letter');
    if (!rules.hasLower) missing.push('lowercase letter');
    if (!rules.hasNumber) missing.push('number');
    if (!rules.hasSymbol) missing.push('symbol');
    if (missing.length > 0) {
        return `Password must include at least one ${missing.join(', ')}.`;
    }
    return '';
}

export const ARTICLE_COVER_MAX_MB = 30;
export const ARTICLE_COVER_MAX_BYTES = ARTICLE_COVER_MAX_MB * 1024 * 1024;

/**
 * Validate an article cover image file against image type and the 30MB cap.
 * Returns an empty string when valid, or an error message.
 * @param {File|null|undefined} file
 * @returns {string}
 */
export function validateArticleCoverFile(file) {
    if (!file) return '';
    if (!String(file.type || '').startsWith('image/')) {
        return 'Please select a PNG, JPG, or WEBP image.';
    }
    if (file.size > ARTICLE_COVER_MAX_BYTES) {
        return `File size exceeds the ${ARTICLE_COVER_MAX_MB}MB limit.`;
    }
    return '';
}
