<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';

const props = defineProps({
    target: {
        type: Object,
        default: null,
    },
    stickyTop: {
        type: String,
        default: '0px',
    },
});

const emit = defineEmits(['change']);

const toolbarRootRef = ref(null);
const openMobileMenu = ref(null); // 'heading' | 'list' | 'align' | null

const toolbarActive = ref({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    subscript: false,
    superscript: false,
    h2: false,
    h3: false,
    h4: false,
    h5: false,
    h6: false,
    blockquote: false,
    insertUnorderedList: false,
    insertOrderedList: false,
    justifyLeft: false,
    justifyCenter: false,
    justifyRight: false,
    justifyFull: false,
});

const activeHeadingLabel = computed(() => {
    if (toolbarActive.value.h2) return 'H2';
    if (toolbarActive.value.h3) return 'H3';
    if (toolbarActive.value.h4) return 'H4';
    if (toolbarActive.value.h5) return 'H5';
    if (toolbarActive.value.h6) return 'H6';
    return 'H';
});

const hasActiveHeading = computed(() =>
    toolbarActive.value.h2 ||
    toolbarActive.value.h3 ||
    toolbarActive.value.h4 ||
    toolbarActive.value.h5 ||
    toolbarActive.value.h6
);

const hasActiveList = computed(() =>
    toolbarActive.value.insertUnorderedList || toolbarActive.value.insertOrderedList
);

const activeAlignIcon = computed(() => {
    if (toolbarActive.value.justifyCenter) return 'fa-solid fa-align-center';
    if (toolbarActive.value.justifyRight) return 'fa-solid fa-align-right';
    if (toolbarActive.value.justifyFull) return 'fa-solid fa-align-justify';
    return 'fa-solid fa-align-left';
});

const hasActiveAlign = computed(() =>
    toolbarActive.value.justifyLeft ||
    toolbarActive.value.justifyCenter ||
    toolbarActive.value.justifyRight ||
    toolbarActive.value.justifyFull
);

function toggleMobileMenu(name) {
    openMobileMenu.value = openMobileMenu.value === name ? null : name;
}

function selectMobileCommand(command, value = null) {
    openMobileMenu.value = null;
    execFormat(command, value);
}

function handleOutsideClick(e) {
    if (!openMobileMenu.value) return;
    if (toolbarRootRef.value && !toolbarRootRef.value.contains(e.target)) {
        openMobileMenu.value = null;
    }
}

function isSelectionInsideTarget() {
    if (!props.target || typeof window === 'undefined') return false;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
        return document.activeElement === props.target;
    }
    const anchor = sel.anchorNode;
    return Boolean(anchor && (props.target === anchor || props.target.contains(anchor)));
}

function updateToolbarStates() {
    if (!isSelectionInsideTarget()) return;
    try {
        toolbarActive.value.bold = document.queryCommandState('bold');
        toolbarActive.value.italic = document.queryCommandState('italic');
        toolbarActive.value.underline = document.queryCommandState('underline');
        toolbarActive.value.strikeThrough = document.queryCommandState('strikeThrough');
        toolbarActive.value.subscript = document.queryCommandState('subscript');
        toolbarActive.value.superscript = document.queryCommandState('superscript');

        const sel = window.getSelection();
        const anchorNode = sel?.anchorNode || null;
        const anchorEl = anchorNode?.nodeType === 1 ? anchorNode : anchorNode?.parentElement;
        const closestList = anchorEl?.closest?.('ul, ol');

        toolbarActive.value.insertUnorderedList =
            document.queryCommandState('insertUnorderedList') || closestList?.tagName === 'UL';
        toolbarActive.value.insertOrderedList =
            document.queryCommandState('insertOrderedList') || closestList?.tagName === 'OL';
        toolbarActive.value.justifyLeft = document.queryCommandState('justifyLeft');
        toolbarActive.value.justifyCenter = document.queryCommandState('justifyCenter');
        toolbarActive.value.justifyRight = document.queryCommandState('justifyRight');
        toolbarActive.value.justifyFull = document.queryCommandState('justifyFull');

        const blockValue = (document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/<|>/g, '');
        toolbarActive.value.h2 = blockValue === 'h2';
        toolbarActive.value.h3 = blockValue === 'h3';
        toolbarActive.value.h4 = blockValue === 'h4';
        toolbarActive.value.h5 = blockValue === 'h5';
        toolbarActive.value.h6 = blockValue === 'h6';
        toolbarActive.value.blockquote = blockValue === 'blockquote';
    } catch (e) {
        // Ignore selection state errors when selection is outside
    }
}

function ensureSelectionInTarget(targetEl) {
    if (!targetEl || typeof window === 'undefined') return;
    if (document.activeElement !== targetEl) {
        targetEl.focus();
    }
    if (isSelectionInsideTarget()) return;

    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(targetEl);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
}

function execFormat(command, value = null) {
    const targetEl = props.target;
    if (!targetEl) return;

    ensureSelectionInTarget(targetEl);

    try {
        document.execCommand('defaultParagraphSeparator', false, 'p');
    } catch {}

    if (command === 'createLink') {
        const url = prompt('Enter link URL (e.g., https://thelens.example.com):', 'https://');
        if (url && url.trim().length > 0) {
            const trimmed = url.trim();
            const formattedUrl = trimmed.startsWith('http://') || trimmed.startsWith('https://')
                ? trimmed
                : `https://${trimmed}`;
            document.execCommand('createLink', false, formattedUrl);
        }
    } else if (command === 'formatBlock') {
        const currentTag = (document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/<|>/g, '');
        const targetTag = String(value || '').replace(/<|>/g, '').toLowerCase();

        if (targetTag === 'p' || currentTag === targetTag) {
            document.execCommand('formatBlock', false, '<p>');
        } else {
            document.execCommand('formatBlock', false, value);
        }
    } else {
        document.execCommand(command, false, value);
    }

    updateToolbarStates();
    emit('change');
}

function handleSelectionChange() {
    updateToolbarStates();
}

onMounted(() => {
    if (typeof document !== 'undefined') {
        document.addEventListener('selectionchange', handleSelectionChange);
        document.addEventListener('mousedown', handleOutsideClick);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('selectionchange', handleSelectionChange);
        document.removeEventListener('mousedown', handleOutsideClick);
    }
});

defineExpose({
    execFormat,
    updateToolbarStates,
});
</script>

<template>
    <div
        ref="toolbarRootRef"
        class="article-rich-toolbar"
        :style="{ top: stickyTop }"
        role="toolbar"
        aria-label="Article formatting controls"
    >
        <!-- History (1, 2) -->
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('undo')"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
        >
            <i class="fa-solid fa-rotate-left"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('redo')"
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
        >
            <i class="fa-solid fa-rotate-right"></i>
        </button>

        <div class="toolbar-divider"></div>

        <!-- Typography & Styling (3, 4, 5, 6, 7, 8) -->
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.bold }"
            @mousedown.prevent
            @click="execFormat('bold')"
            title="Bold (Ctrl+B)"
            aria-label="Bold"
        >
            <i class="fa-solid fa-bold"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.italic }"
            @mousedown.prevent
            @click="execFormat('italic')"
            title="Italic (Ctrl+I)"
            aria-label="Italic"
        >
            <i class="fa-solid fa-italic"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.underline }"
            @mousedown.prevent
            @click="execFormat('underline')"
            title="Underline (Ctrl+U)"
            aria-label="Underline"
        >
            <i class="fa-solid fa-underline"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.strikeThrough }"
            @mousedown.prevent
            @click="execFormat('strikeThrough')"
            title="Strikethrough"
            aria-label="Strikethrough"
        >
            <i class="fa-solid fa-strikethrough"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.subscript }"
            @mousedown.prevent
            @click="execFormat('subscript')"
            title="Subscript"
            aria-label="Subscript"
        >
            <i class="fa-solid fa-subscript"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.superscript }"
            @mousedown.prevent
            @click="execFormat('superscript')"
            title="Superscript"
            aria-label="Superscript"
        >
            <i class="fa-solid fa-superscript"></i>
        </button>

        <div class="toolbar-divider"></div>

        <!-- Desktop Headings -->
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.h2 }"
            @mousedown.prevent
            @click="execFormat('formatBlock', '<h2>')"
            title="Heading 2"
            aria-label="Heading 2"
        >
            <span>H2</span>
        </button>
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.h3 }"
            @mousedown.prevent
            @click="execFormat('formatBlock', '<h3>')"
            title="Heading 3"
            aria-label="Heading 3"
        >
            <span>H3</span>
        </button>

        <!-- Mobile Headings Dropdown: H2 to H6 (Slot 9 on mobile) -->
        <div class="mobile-tool-dropdown mobile-only-tool">
            <button
                type="button"
                class="tool-btn tool-dropdown-trigger"
                :class="{ active: hasActiveHeading || openMobileMenu === 'heading' }"
                :aria-expanded="openMobileMenu === 'heading'"
                aria-label="Headings H2 to H6"
                title="Headings"
                @mousedown.prevent
                @click="toggleMobileMenu('heading')"
            >
                <span>{{ activeHeadingLabel }}</span>
                <i class="fa-solid fa-caret-down dropdown-caret"></i>
            </button>
            <div v-if="openMobileMenu === 'heading'" class="tool-dropdown-menu" @mousedown.prevent>
                <button type="button" class="tool-dropdown-item" :class="{ active: !hasActiveHeading }" @click="selectMobileCommand('formatBlock', '<p>')">
                    <span>Normal</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.h2 }" @click="selectMobileCommand('formatBlock', '<h2>')">
                    <strong>H2</strong><span>Heading 2</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.h3 }" @click="selectMobileCommand('formatBlock', '<h3>')">
                    <strong>H3</strong><span>Heading 3</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.h4 }" @click="selectMobileCommand('formatBlock', '<h4>')">
                    <strong>H4</strong><span>Heading 4</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.h5 }" @click="selectMobileCommand('formatBlock', '<h5>')">
                    <strong>H5</strong><span>Heading 5</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.h6 }" @click="selectMobileCommand('formatBlock', '<h6>')">
                    <strong>H6</strong><span>Heading 6</span>
                </button>
            </div>
        </div>

        <!-- Blockquote (Slot 10 on mobile) -->
        <button
            type="button"
            class="tool-btn"
            :class="{ active: toolbarActive.blockquote }"
            @mousedown.prevent
            @click="execFormat('formatBlock', '<blockquote>')"
            title="Blockquote / Pull Quote"
            aria-label="Blockquote"
        >
            <i class="fa-solid fa-quote-left"></i>
        </button>

        <div class="toolbar-divider"></div>

        <!-- Desktop Lists -->
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.insertUnorderedList }"
            @mousedown.prevent
            @click="execFormat('insertUnorderedList')"
            title="Bullet List"
            aria-label="Bullet List"
        >
            <i class="fa-solid fa-list-ul"></i>
        </button>
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.insertOrderedList }"
            @mousedown.prevent
            @click="execFormat('insertOrderedList')"
            title="Numbered List"
            aria-label="Numbered List"
        >
            <i class="fa-solid fa-list-ol"></i>
        </button>

        <!-- Mobile Lists Dropdown (Slot 11 on mobile) -->
        <div class="mobile-tool-dropdown mobile-only-tool">
            <button
                type="button"
                class="tool-btn tool-dropdown-trigger"
                :class="{ active: hasActiveList || openMobileMenu === 'list' }"
                :aria-expanded="openMobileMenu === 'list'"
                aria-label="Lists"
                title="Lists"
                @mousedown.prevent
                @click="toggleMobileMenu('list')"
            >
                <i :class="toolbarActive.insertOrderedList ? 'fa-solid fa-list-ol' : 'fa-solid fa-list-ul'"></i>
                <i class="fa-solid fa-caret-down dropdown-caret"></i>
            </button>
            <div v-if="openMobileMenu === 'list'" class="tool-dropdown-menu" @mousedown.prevent>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.insertUnorderedList }" @click="selectMobileCommand('insertUnorderedList')">
                    <i class="fa-solid fa-list-ul"></i><span>Bullets</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.insertOrderedList }" @click="selectMobileCommand('insertOrderedList')">
                    <i class="fa-solid fa-list-ol"></i><span>Numbered</span>
                </button>
            </div>
        </div>

        <div class="toolbar-divider"></div>

        <!-- Desktop Alignment -->
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.justifyLeft }"
            @mousedown.prevent
            @click="execFormat('justifyLeft')"
            title="Align Left"
            aria-label="Align Left"
        >
            <i class="fa-solid fa-align-left"></i>
        </button>
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.justifyCenter }"
            @mousedown.prevent
            @click="execFormat('justifyCenter')"
            title="Align Center"
            aria-label="Align Center"
        >
            <i class="fa-solid fa-align-center"></i>
        </button>
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.justifyRight }"
            @mousedown.prevent
            @click="execFormat('justifyRight')"
            title="Align Right"
            aria-label="Align Right"
        >
            <i class="fa-solid fa-align-right"></i>
        </button>
        <button
            type="button"
            class="tool-btn desktop-only-tool"
            :class="{ active: toolbarActive.justifyFull }"
            @mousedown.prevent
            @click="execFormat('justifyFull')"
            title="Justify"
            aria-label="Justify"
        >
            <i class="fa-solid fa-align-justify"></i>
        </button>

        <!-- Mobile Alignment Dropdown (Slot 12 on mobile) -->
        <div class="mobile-tool-dropdown mobile-only-tool">
            <button
                type="button"
                class="tool-btn tool-dropdown-trigger"
                :class="{ active: hasActiveAlign || openMobileMenu === 'align' }"
                :aria-expanded="openMobileMenu === 'align'"
                aria-label="Text alignment"
                title="Text Alignment"
                @mousedown.prevent
                @click="toggleMobileMenu('align')"
            >
                <i :class="activeAlignIcon"></i>
                <i class="fa-solid fa-caret-down dropdown-caret"></i>
            </button>
            <div v-if="openMobileMenu === 'align'" class="tool-dropdown-menu" @mousedown.prevent>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.justifyLeft }" @click="selectMobileCommand('justifyLeft')">
                    <i class="fa-solid fa-align-left"></i><span>Align Left</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.justifyCenter }" @click="selectMobileCommand('justifyCenter')">
                    <i class="fa-solid fa-align-center"></i><span>Align Center</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.justifyRight }" @click="selectMobileCommand('justifyRight')">
                    <i class="fa-solid fa-align-right"></i><span>Align Right</span>
                </button>
                <button type="button" class="tool-dropdown-item" :class="{ active: toolbarActive.justifyFull }" @click="selectMobileCommand('justifyFull')">
                    <i class="fa-solid fa-align-justify"></i><span>Justify</span>
                </button>
            </div>
        </div>

        <div class="toolbar-divider"></div>

        <!-- Links & Elements (Slots 13, 14, 15 on mobile) -->
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('createLink')"
            title="Insert Link"
            aria-label="Insert Link"
        >
            <i class="fa-solid fa-link"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('unlink')"
            title="Remove Link"
            aria-label="Remove Link"
        >
            <i class="fa-solid fa-link-slash"></i>
        </button>
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('insertHorizontalRule')"
            title="Horizontal Divider Line"
            aria-label="Horizontal Divider Line"
        >
            <i class="fa-solid fa-minus"></i>
        </button>

        <div class="toolbar-divider"></div>

        <!-- Clear Formatting (Slot 16 on mobile) -->
        <button
            type="button"
            class="tool-btn"
            @mousedown.prevent
            @click="execFormat('removeFormat')"
            title="Clear Formatting"
            aria-label="Clear Formatting"
        >
            <i class="fa-solid fa-eraser"></i>
        </button>
    </div>
</template>

<style scoped>
.article-rich-toolbar {
    background-color: #fafbfc;
    border: 1px solid #eaecf0;
    border-radius: 8px;
    padding: 6px 8px;
    display: flex;
    align-items: center;
    gap: 3px;
    margin-bottom: 12px;
    flex-wrap: wrap;
    position: sticky;
    z-index: 20;
    box-shadow: 0 2px 6px rgba(16, 24, 40, 0.04);
}

.mobile-only-tool {
    display: none;
}

.tool-btn {
    background: transparent;
    border: none;
    padding: 5px 7px;
    border-radius: 6px;
    color: #475467;
    font-size: 0.82rem;
    font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, sans-serif);
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 30px;
    height: 30px;
    transition: all 0.12s ease;
    user-select: none;
}

.tool-btn:hover {
    background-color: #eaecf0;
    color: #101828;
}

.tool-btn.active {
    background-color: #fbf2f4;
    color: var(--sidebar-maroon, #700f2b);
    font-weight: 700;
    box-shadow: inset 0 0 0 1px rgba(112, 15, 43, 0.25);
}

.tool-btn:focus-visible {
    outline: 2px solid var(--sidebar-maroon, #700f2b);
    outline-offset: 1px;
}

.toolbar-divider {
    width: 1px;
    height: 18px;
    background-color: #e4e7ec;
    margin: 0 3px;
    flex-shrink: 0;
}

.mobile-tool-dropdown {
    position: relative;
}

.dropdown-caret {
    font-size: 0.62rem;
    opacity: 0.75;
}

.tool-dropdown-menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 50%;
    transform: translateX(-50%);
    min-width: 136px;
    background: #ffffff;
    border: 1px solid #e4d5dc;
    border-radius: 10px;
    padding: 5px;
    box-shadow: 0 12px 28px rgba(43, 10, 22, 0.16);
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.tool-dropdown-item {
    border: none;
    background: transparent;
    border-radius: 7px;
    padding: 7px 10px;
    font-size: 0.78rem;
    font-weight: 600;
    color: #344054;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
    white-space: nowrap;
}

.tool-dropdown-item strong {
    font-size: 0.76rem;
    color: #5c0a18;
    min-width: 20px;
}

.tool-dropdown-item i {
    width: 16px;
    text-align: center;
    color: #5c0a18;
}

.tool-dropdown-item:hover,
.tool-dropdown-item.active {
    background: #fdf2f4;
    color: #5c0a18;
}

@media (max-width: 768px) {
    .article-rich-toolbar {
        display: grid;
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: 4px;
        padding: 6px;
    }

    .desktop-only-tool,
    .toolbar-divider {
        display: none !important;
    }

    .mobile-only-tool {
        display: block;
    }

    .article-rich-toolbar > .tool-btn,
    .mobile-tool-dropdown .tool-dropdown-trigger {
        width: 100%;
        min-width: 0;
        height: 32px;
        padding: 4px 2px;
        gap: 2px;
    }
}
</style>
