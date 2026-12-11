/**
 * Shared keydown, paste, and toolbar command helpers for contenteditable rich article bodies
 * and plain-text form fields.
 */

export function ensureParagraphSeparator() {
    try {
        if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
            document.execCommand('defaultParagraphSeparator', false, 'p');
        }
    } catch {
        // Ignore browsers without defaultParagraphSeparator support
    }
}

export function handleRichEditorKeydown(e, targetEl, onSync = null, onSave = null) {
    if (!targetEl) return;

    ensureParagraphSeparator();

    if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
            document.execCommand('outdent', false, null);
        } else {
            document.execCommand('indent', false, null);
        }
        onSync?.();
        return;
    }

    if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'b' || key === 'i' || key === 'u') {
            e.preventDefault();
            const cmd = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline';
            document.execCommand(cmd, false, null);
            onSync?.();
        } else if (key === 'z') {
            e.preventDefault();
            document.execCommand(e.shiftKey ? 'redo' : 'undo', false, null);
            onSync?.();
        } else if (key === 'y') {
            e.preventDefault();
            document.execCommand('redo', false, null);
            onSync?.();
        } else if (key === 's' && typeof onSave === 'function') {
            e.preventDefault();
            onSave();
        }
    }
}

/**
 * Convert Unicode Mathematical Alphanumeric characters (U+1D400–U+1D7FF, plus
 * Letterlike gaps used by Facebook/Messenger font generators) back to plain ASCII.
 */
const LETTERLIKE_ASCII_MAP = {
    '\u2102': 'C', '\u210A': 'g', '\u210B': 'H', '\u210C': 'H', '\u210D': 'H',
    '\u210E': 'h', '\u210F': 'h', '\u2110': 'I', '\u2111': 'I', '\u2112': 'L',
    '\u2113': 'l', '\u2115': 'N', '\u2119': 'P', '\u211A': 'Q', '\u211B': 'R',
    '\u211C': 'R', '\u211D': 'R', '\u2124': 'Z', '\u2128': 'Z', '\u212C': 'B',
    '\u212D': 'C', '\u212F': 'e', '\u2130': 'E', '\u2131': 'F', '\u2133': 'M',
    '\u2134': 'o',
};

// Popular Facebook / Messenger "Small Caps" generator characters
const SMALL_CAPS_ASCII_MAP = {
    '\u1D00': 'a', '\u0299': 'b', '\u1D04': 'c', '\u1D05': 'd', '\u1D07': 'e',
    '\uA730': 'f', '\u0262': 'g', '\u029C': 'h', '\u026A': 'i', '\u1D0A': 'j',
    '\u1D0B': 'k', '\u029F': 'l', '\u1D0D': 'm', '\u0274': 'n', '\u1D0F': 'o',
    '\u1D18': 'p', '\uA7AF': 'q', '\u0280': 'r', '\uA731': 's', '\u1D1B': 't',
    '\u1D1C': 'u', '\u1D20': 'v', '\u1D21': 'w', '\u028F': 'y', '\u1D22': 'z',
};

export function normalizeMathematicalUnicode(str) {
    if (!str) return '';
    let out = '';
    for (const ch of String(str)) {
        if (LETTERLIKE_ASCII_MAP[ch]) {
            out += LETTERLIKE_ASCII_MAP[ch];
            continue;
        }
        if (SMALL_CAPS_ASCII_MAP[ch]) {
            out += SMALL_CAPS_ASCII_MAP[ch];
            continue;
        }
        const cp = ch.codePointAt(0);
        if (cp >= 0x1D400 && cp <= 0x1D6A3) {
            // 13 alphabets of 52 letters (A-Z, a-z): Bold, Italic, Bold Italic, Script, etc.
            const offset = (cp - 0x1D400) % 52;
            out += String.fromCharCode(offset < 26 ? 65 + offset : 97 + (offset - 26));
        } else if (cp >= 0x1D6A8 && cp <= 0x1D7CB) {
            // Bold/Italic Greek & Math symbols — keep NFKC fallback if ASCII-mappable
            out += ch.normalize('NFKC');
        } else if (cp >= 0x1D7CE && cp <= 0x1D7FF) {
            // 5 sets of 10 digits (0-9): Bold, Double-struck, Sans, Sans Bold, Monospace
            const digit = (cp - 0x1D7CE) % 10;
            out += String.fromCharCode(48 + digit);
        } else if (cp >= 0xFF01 && cp <= 0xFF5E) {
            // Fullwidth ASCII variants (e.g. ＡＢＣ１２３)
            out += String.fromCharCode(cp - 0xFEE0);
        } else if (cp === 0x3000) {
            // Ideographic / fullwidth space
            out += ' ';
        } else if (cp >= 0x24B6 && cp <= 0x24CF) {
            // Circled uppercase A-Z
            out += String.fromCharCode(65 + (cp - 0x24B6));
        } else if (cp >= 0x24D0 && cp <= 0x24E9) {
            // Circled lowercase a-z
            out += String.fromCharCode(97 + (cp - 0x24D0));
        } else if (cp >= 0x1F130 && cp <= 0x1F149) {
            // Squared Latin uppercase A-Z
            out += String.fromCharCode(65 + (cp - 0x1F130));
        } else if (cp >= 0x1F150 && cp <= 0x1F169) {
            // Negative circled Latin uppercase A-Z
            out += String.fromCharCode(65 + (cp - 0x1F150));
        } else if (cp >= 0x1F170 && cp <= 0x1F189) {
            // Negative squared Latin uppercase A-Z
            out += String.fromCharCode(65 + (cp - 0x1F170));
        } else {
            out += ch;
        }
    }
    return out;
}

/**
 * Clean pasted plain text for standard text inputs / textareas so external line breaks,
 * non-breaking spaces, tabs, and FB stylized Unicode characters conform to The Lens formatting.
 */
export function normalizePlainTextPaste(text, { singleLine = false } = {}) {
    const cleaned = normalizeMathematicalUnicode(String(text || ''))
        .replace(/[\u00A0\u200B\uFEFF]/g, ' ')
        .replace(/\t+/g, ' ');

    if (singleLine) {
        return cleaned.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    }

    return cleaned
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ ]{2,}/g, ' ');
}

/**
 * Drop-in @paste handler for plain-text <input> / <textarea> fields (Headline, Excerpt, etc.).
 * Normalizes FB/Messenger fancy Unicode characters, preserves caret position, and respects maxLength.
 */
export function handlePlainTextFieldPaste(
    e,
    currentValue,
    setValue,
    { singleLine = false, maxLength = 255, afterUpdate = null } = {}
) {
    const clipboardData = e?.clipboardData || (typeof window !== 'undefined' ? window.clipboardData : null);
    if (!clipboardData) return;
    const rawText = clipboardData.getData('text/plain');
    if (typeof rawText !== 'string' || !rawText.length) return;

    e.preventDefault();
    const cleanChunk = normalizePlainTextPaste(rawText, { singleLine });
    const target = e.target;
    const current = String(currentValue || '');
    const start = typeof target?.selectionStart === 'number' ? target.selectionStart : current.length;
    const end = typeof target?.selectionEnd === 'number' ? target.selectionEnd : current.length;

    let nextVal = current.slice(0, start) + cleanChunk + current.slice(end);
    if (singleLine) {
        nextVal = nextVal.replace(/[\r\n]+/g, ' ');
    }
    if (maxLength && nextVal.length > maxLength) {
        nextVal = nextVal.slice(0, maxLength);
    }

    setValue(nextVal);

    const nextCaret = Math.min(start + cleanChunk.length, nextVal.length);
    const restoreCaret = () => {
        if (target && typeof target.setSelectionRange === 'function') {
            try {
                target.setSelectionRange(nextCaret, nextCaret);
            } catch {
                // Ignore if element lost focus
            }
        }
        afterUpdate?.();
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(restoreCaret);
    } else {
        setTimeout(restoreCaret, 0);
    }
}

function escapePlainHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function buildParagraphHtmlFromPlainText(text) {
    const normalized = normalizeMathematicalUnicode(String(text || ''))
        .replace(/[\u00A0\u200B\uFEFF]/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n');
    const rawLines = normalized.split('\n');
    if (rawLines.length === 1) {
        return escapePlainHtml(rawLines[0]);
    }

    // Collapse multiple consecutive blank lines to a single paragraph spacer and trim edge blanks
    const compact = [];
    let lastWasBlank = true;
    for (const line of rawLines) {
        const isBlank = !line.trim();
        if (isBlank) {
            if (!lastWasBlank) {
                compact.push('<p><br></p>');
                lastWasBlank = true;
            }
        } else {
            compact.push(`<p>${escapePlainHtml(line)}</p>`);
            lastWasBlank = false;
        }
    }
    if (compact.length > 0 && compact[compact.length - 1] === '<p><br></p>') {
        compact.pop();
    }

    return compact.join('');
}

const ALLOWED_PASTE_TAGS = new Set([
    'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'STRIKE',
    'SUB', 'SUP', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'HR',
]);

function stripDisallowedAttributesAndCss(el) {
    const href = el.tagName === 'A' ? (el.getAttribute('href') || '').trim() : '';
    const startAttr = el.tagName === 'OL' ? (el.getAttribute('start') || '').trim() : '';
    const typeAttr = (el.tagName === 'OL' || el.tagName === 'UL') ? (el.getAttribute('type') || '').trim() : '';
    const rawListStyle = ['UL', 'OL', 'LI'].includes(el.tagName)
        ? (el.style?.listStyleType || '').toLowerCase().trim()
        : '';

    // Remove external attributes (style, class, dir, id, data-*, face, size, color, bgcolor, etc.)
    Array.from(el.attributes).forEach((attr) => {
        el.removeAttribute(attr.name);
    });

    if (el.tagName === 'OL' && /^\d+$/.test(startAttr) && startAttr !== '1') {
        el.setAttribute('start', startAttr);
    }
    if (
        (el.tagName === 'OL' && /^(1|a|A|i|I)$/.test(typeAttr)) ||
        (el.tagName === 'UL' && /^(disc|circle|square)$/i.test(typeAttr))
    ) {
        el.setAttribute('type', typeAttr);
    }
    if (/^(disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman)$/.test(rawListStyle)) {
        el.setAttribute('style', `list-style-type: ${rawListStyle};`);
    }

    if (el.tagName === 'A' && href) {
        const safeHref = /^(https?:|mailto:|tel:|\/|#)/i.test(href) ? href : '#';
        el.setAttribute('href', safeHref);
        if (/^https?:/i.test(safeHref)) {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
        }
    }
}

function normalizeTextNodesInElement(rootEl) {
    if (!rootEl) return;
    const doc = rootEl.ownerDocument || document;
    const walker = doc.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
        textNodes.push(node);
    }
    for (const tn of textNodes) {
        const normalized = normalizeMathematicalUnicode(tn.nodeValue || '');
        if (normalized !== tn.nodeValue) {
            tn.nodeValue = normalized;
        }
    }
}

function isFacebookOrMessengerMarkup(rawHtml, doc) {
    const htmlStr = String(rawHtml || '');
    if (
        /dir\s*=\s*["']auto["']/i.test(htmlStr) ||
        /data-ad-(?:preview|comet-preview)/i.test(htmlStr) ||
        /\b(?:x1lliihq|x193iq5w|x1n2onr6|xzsf02u|x1iorvi4|xjkvuk6|x11i5rnm)\b/.test(htmlStr) ||
        doc.body.querySelector('[dir="auto"], [data-ad-preview], [data-ad-comet-preview]')
    ) {
        return true;
    }

    const hasNestedDivs = Boolean(doc.body.querySelector('div div'));
    const hasEditorialSemantics = Boolean(doc.body.querySelector('h1, h2, h3, h4, ul, ol, blockquote'));
    return hasNestedDivs && !hasEditorialSemantics;
}

function unwrapElement(el) {
    const parent = el.parentNode;
    if (!parent) {
        el.remove();
        return;
    }
    while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
}

/**
 * Clean pasted HTML string into pure semantic article HTML stripped of all foreign fonts,
 * sizes, line-heights, colors, backgrounds, letter-spacing, mso-* styles, <font>/<span> wrappers,
 * Facebook/Messenger nested div/dir="auto" markup, and Google Docs/Word guid or class attributes.
 */
export function sanitizePastedHtml(html, plainTextFallback = '') {
    if (!html || !String(html).trim()) {
        return plainTextFallback ? buildParagraphHtmlFromPlainText(plainTextFallback) : '';
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html), 'text/html');

    // Remove MS Word conditional comments and metadata nodes
    doc.body
        .querySelectorAll('script, style, meta, link, object, embed, iframe, xml, title, noscript, applet')
        .forEach((el) => el.remove());

    // Facebook & Messenger copy-paste produces nested <div>/<span dir="auto"> wrappers and CSS variables;
    // normalize cleanly from plain text into <p> paragraphs with ASCII characters.
    if (plainTextFallback && plainTextFallback.trim() && isFacebookOrMessengerMarkup(html, doc)) {
        return buildParagraphHtmlFromPlainText(plainTextFallback);
    }

    normalizeTextNodesInElement(doc.body);

    // Google Docs wraps selections inside <b style="font-weight:normal;"> or <b id="docs-internal-guid-*">
    doc.body.querySelectorAll('b').forEach((b) => {
        const weight = (b.style?.fontWeight || '').toLowerCase().trim();
        const idAttr = (b.getAttribute('id') || '').toLowerCase();
        if (weight === 'normal' || weight === '400' || idAttr.startsWith('docs-internal-guid')) {
            unwrapElement(b);
        }
    });

    // Preserve bold / italic / underline semantics encoded only in inline span/font styles before unwrapping
    doc.body.querySelectorAll('span, font').forEach((el) => {
        const style = (el.getAttribute('style') || '').toLowerCase();
        if (!style) return;

        const isBold = /font-weight\s*:\s*(bold|[6-9]00)/.test(style);
        const isItalic = /font-style\s*:\s*italic/.test(style);
        const isUnderline = /text-decoration[^;]*underline/.test(style);

        if (!isBold && !isItalic && !isUnderline) return;

        let inner = el.innerHTML;
        if (isBold) inner = `<strong>${inner}</strong>`;
        if (isItalic) inner = `<em>${inner}</em>`;
        if (isUnderline) inner = `<u>${inner}</u>`;
        el.innerHTML = inner;
    });

    // Convert h1 -> h2 and h5/h6 -> h3
    doc.body.querySelectorAll('h1, h5, h6').forEach((heading) => {
        const replacement = doc.createElement(heading.tagName === 'H1' ? 'h2' : 'h3');
        while (heading.firstChild) replacement.appendChild(heading.firstChild);
        heading.parentNode?.replaceChild(replacement, heading);
    });

    // Convert <div> wrappers into semantic <p> paragraphs
    let div;
    while ((div = doc.body.querySelector('div'))) {
        const p = doc.createElement('p');
        if (div.style?.textAlign) {
            p.style.textAlign = div.style.textAlign;
        }
        while (div.firstChild) p.appendChild(div.firstChild);
        div.parentNode?.replaceChild(p, div);
    }

    // Unwrap <font>, <span>, and any non-whitelisted block/inline wrapper tags
    let dirty = true;
    while (dirty) {
        dirty = false;
        const nodes = Array.from(doc.body.querySelectorAll('*'));
        for (const el of nodes) {
            if (!ALLOWED_PASTE_TAGS.has(el.tagName)) {
                unwrapElement(el);
                dirty = true;
                break;
            }
        }
    }

    // Strip all external inline typography/theme attributes from remaining whitelisted elements
    doc.body.querySelectorAll('*').forEach((el) => {
        stripDisallowedAttributesAndCss(el);
    });

    doc.body.querySelectorAll('p').forEach((p) => {
        if (!p.textContent.trim() && !p.querySelector('br')) {
            p.innerHTML = '<br>';
        }
    });

    const cleaned = doc.body.innerHTML.trim();
    if (cleaned) return cleaned;
    return plainTextFallback ? buildParagraphHtmlFromPlainText(plainTextFallback) : '';
}

function wrapChildrenWithTag(el, tagName) {
    const doc = el.ownerDocument || document;
    const wrapper = doc.createElement(tagName);
    while (el.firstChild) {
        wrapper.appendChild(el.firstChild);
    }
    el.appendChild(wrapper);
}

function promoteInlineTextStyles(rootEl) {
    if (!rootEl) return;

    const styledNodes = Array.from(rootEl.querySelectorAll('[style]'));
    for (const el of styledNodes) {
        const tag = el.tagName;
        if (['H1', 'H2', 'H3', 'H4', 'BR', 'HR'].includes(tag)) continue;

        const styleAttr = (el.getAttribute('style') || '').toLowerCase();
        const computedWeight = (el.style?.fontWeight || '').toLowerCase().trim();
        const computedStyle = (el.style?.fontStyle || '').toLowerCase().trim();
        const computedDeco = (el.style?.textDecoration || el.style?.textDecorationLine || '').toLowerCase().trim();

        const isBold =
            computedWeight === 'bold' ||
            /^[6-9]00$/.test(computedWeight) ||
            /font-weight\s*:\s*(bold|[6-9]00)/.test(styleAttr);
        const isItalic =
            computedStyle === 'italic' ||
            /font-style\s*:\s*italic/.test(styleAttr);
        const isUnderline =
            computedDeco.includes('underline') ||
            /text-decoration[^;]*underline/.test(styleAttr);

        if (isUnderline && !el.closest('u') && tag !== 'U') {
            wrapChildrenWithTag(el, 'u');
        }
        if (isItalic && !el.closest('em, i') && tag !== 'EM' && tag !== 'I') {
            wrapChildrenWithTag(el, 'em');
        }
        if (isBold && !el.closest('strong, b, h1, h2, h3, h4') && tag !== 'STRONG' && tag !== 'B') {
            wrapChildrenWithTag(el, 'strong');
        }
    }
}

/**
 * Synchronously strip any foreign <span style>, <font>, inline font/color/layout attributes,
 * or non-semantic wrapper tags inside a live contenteditable element.
 * Promotes inline bold/italic/underline styles to semantic tags first, then strips
 * style, class, face, size, color, bgcolor, id, and unwraps <font>/<span> wrappers.
 */
export function stripForeignStylesInEditor(editorEl) {
    if (!editorEl) return false;

    const hasStylizedUnicode = /[\uD835][\uDC00-\uDFFF]|[\uD83C][\uDD30-\uDD89]|[\u2102-\u2134\u24B6-\u24E9\uFF01-\uFF5E\u3000\u1D00-\u1D22\u0262\u026A\u0274\u0280\u028F\u0299\u029C\u029F\uA730\uA731\uA7AF]/.test(editorEl.textContent || '');
    if (hasStylizedUnicode) {
        normalizeTextNodesInElement(editorEl);
    }

    const needsCleanup = editorEl.querySelector(
        'span, font, mark, code, pre, kbd, samp, tt, small, big, [style], [class], [face], [size], [color], [bgcolor], [id], [align], [dir]'
    );
    if (!needsCleanup) return hasStylizedUnicode;

    // 1. Promote inline bold / italic / underline styles to <strong> / <em> / <u> first
    promoteInlineTextStyles(editorEl);

    // 2. Unwrap Google Docs fake bold wrappers (<b style="font-weight:normal"> / docs-internal-guid)
    editorEl.querySelectorAll('b').forEach((b) => {
        const weight = (b.style?.fontWeight || '').toLowerCase().trim();
        const idAttr = (b.getAttribute('id') || '').toLowerCase();
        if (weight === 'normal' || weight === '400' || idAttr.startsWith('docs-internal-guid')) {
            unwrapElement(b);
        }
    });

    // 3. Remove style, class, face, size, color, bgcolor, id, and other external attributes from all descendants
    // Preserve ONLY safe editorial block alignment (text-align), indentation (margin-left), and list-style-type for toolbar/list controls.
    const FOREIGN_ATTRS = ['style', 'class', 'face', 'size', 'color', 'bgcolor', 'id', 'lang', 'dir', 'align'];
    editorEl.querySelectorAll('*').forEach((el) => {
        if (el.tagName === 'BR' || el.tagName === 'HR') {
            Array.from(el.attributes).forEach((attr) => el.removeAttribute(attr.name));
            return;
        }

        const rawAlign = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase().trim();
        const rawIndent = (el.style?.marginLeft || '').trim();
        const rawListStyle = ['UL', 'OL', 'LI'].includes(el.tagName)
            ? (el.style?.listStyleType || '').toLowerCase().trim()
            : '';
        const isBlock = ['P', 'DIV', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'UL', 'OL', 'LI'].includes(el.tagName);

        FOREIGN_ATTRS.forEach((attr) => {
            if (el.hasAttribute(attr)) {
                el.removeAttribute(attr);
            }
        });
        Array.from(el.attributes).forEach((attr) => {
            const name = attr.name.toLowerCase();
            if (name.startsWith('data-') || name.startsWith('aria-') || name.startsWith('mso-')) {
                el.removeAttribute(attr.name);
            }
        });

        if (isBlock) {
            const kept = [];
            if (['left', 'center', 'right', 'justify'].includes(rawAlign)) {
                kept.push(`text-align: ${rawAlign};`);
            }
            if (/^[0-9.]+(?:px|em|rem|%)$/i.test(rawIndent)) {
                kept.push(`margin-left: ${rawIndent};`);
            }
            if (/^(disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman)$/.test(rawListStyle)) {
                kept.push(`list-style-type: ${rawListStyle};`);
            }
            if (kept.length > 0) {
                el.setAttribute('style', kept.join(' '));
            }
        }
    });

    // 4. Unwrap any remaining <font>, attribute-less <span>, or non-semantic styling wrappers
    let wrapper;
    while ((wrapper = editorEl.querySelector('font, span, mark, code, pre, kbd, samp, tt, small, big'))) {
        unwrapElement(wrapper);
    }

    return true;
}

function insertHtmlFallback(targetEl, html) {
    if (!targetEl || !html) return;
    const doc = targetEl.ownerDocument || document;
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;

    if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (targetEl === range.commonAncestorContainer || targetEl.contains(range.commonAncestorContainer)) {
            range.deleteContents();
            const frag = range.createContextualFragment(html);
            const lastNode = frag.lastChild;
            range.insertNode(frag);
            if (lastNode) {
                range.setStartAfter(lastNode);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
            }
            return;
        }
    }

    const temp = doc.createElement('div');
    temp.innerHTML = html;
    while (temp.firstChild) {
        targetEl.appendChild(temp.firstChild);
    }
}

export function handleRichEditorPaste(e, onSync = null, editorEl = null) {
    e.preventDefault();
    ensureParagraphSeparator();
    const targetEl =
        editorEl ||
        e.currentTarget ||
        (typeof document !== 'undefined' ? document.activeElement?.closest?.('[contenteditable="true"]') : null);
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;

    const text = clipboardData.getData('text/plain') || '';
    const html = clipboardData.getData('text/html') || '';

    let htmlToInsert = '';
    if (e.shiftKey || !html.trim()) {
        htmlToInsert = text ? buildParagraphHtmlFromPlainText(text) : '';
    } else {
        try {
            htmlToInsert = sanitizePastedHtml(html, text);
        } catch (err) {
            htmlToInsert = text ? buildParagraphHtmlFromPlainText(text) : '';
        }
    }

    if (htmlToInsert) {
        let inserted = false;
        try {
            inserted = typeof document !== 'undefined' && typeof document.execCommand === 'function'
                ? document.execCommand('insertHTML', false, htmlToInsert)
                : false;
        } catch (err) {
            inserted = false;
        }
        if (!inserted && targetEl) {
            insertHtmlFallback(targetEl, htmlToInsert);
        }
    }

    // Synchronously normalize the live DOM BEFORE syncing editorEl.innerHTML to reactive state
    if (targetEl) {
        stripForeignStylesInEditor(targetEl);
    }
    onSync?.();
}
