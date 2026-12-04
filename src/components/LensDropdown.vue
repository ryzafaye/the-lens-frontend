<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';

const props = defineProps({
    modelValue: {
        type: [String, Number],
        default: '',
    },
    options: {
        type: Array,
        default: () => [], // [{ value, label }]
    },
    placeholder: {
        type: String,
        default: 'Select option...',
    },
    searchable: {
        type: Boolean,
        default: false,
    },
    searchPlaceholder: {
        type: String,
        default: 'Search...',
    },
    disabled: {
        type: Boolean,
        default: false,
    },
    invalid: {
        type: Boolean,
        default: false,
    },
    ariaLabel: {
        type: String,
        default: 'Dropdown selector',
    },
    resetSearchOnSelect: {
        type: Boolean,
        default: true,
    },
});

const emit = defineEmits(['update:modelValue', 'change']);

const rootRef = ref(null);
const searchInputRef = ref(null);
const isOpen = ref(false);
const searchQuery = ref('');
const highlightedIndex = ref(-1);

const selectedOption = computed(() => {
    return props.options.find((opt) => String(opt.value) === String(props.modelValue)) || null;
});

const filteredOptions = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    if (!props.searchable || !q) {
        return props.options;
    }
    return props.options.filter((opt) => String(opt.label || '').toLowerCase().includes(q));
});

function openDropdown() {
    if (props.disabled) return;
    isOpen.value = true;
    const currentIdx = filteredOptions.value.findIndex(
        (opt) => String(opt.value) === String(props.modelValue)
    );
    highlightedIndex.value = currentIdx >= 0 ? currentIdx : (filteredOptions.value.length > 0 ? 0 : -1);

    if (props.searchable) {
        nextTick(() => {
            searchInputRef.value?.focus();
        });
    }
}

function closeDropdown() {
    isOpen.value = false;
    highlightedIndex.value = -1;
    if (props.resetSearchOnSelect) {
        searchQuery.value = '';
    }
}

function toggleDropdown() {
    if (isOpen.value) {
        closeDropdown();
    } else {
        openDropdown();
    }
}

function selectOption(option) {
    if (!option) return;
    emit('update:modelValue', option.value);
    emit('change', option.value);
    closeDropdown();
}

function onTriggerKeydown(e) {
    if (props.disabled) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen.value) {
            openDropdown();
        } else {
            moveHighlight(1);
        }
    } else if (e.key === 'ArrowUp' && isOpen.value) {
        e.preventDefault();
        moveHighlight(-1);
    } else if (e.key === 'Escape' && isOpen.value) {
        e.preventDefault();
        closeDropdown();
    }
}

function onSearchKeydown(e) {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveHighlight(-1);
    } else if (e.key === 'Enter') {
        e.preventDefault();
        const opt = filteredOptions.value[highlightedIndex.value];
        if (opt) selectOption(opt);
    } else if (e.key === 'Escape') {
        e.preventDefault();
        closeDropdown();
    }
}

function moveHighlight(delta) {
    const len = filteredOptions.value.length;
    if (len === 0) {
        highlightedIndex.value = -1;
        return;
    }
    const next = highlightedIndex.value + delta;
    if (next < 0) highlightedIndex.value = len - 1;
    else if (next >= len) highlightedIndex.value = 0;
    else highlightedIndex.value = next;
}

watch(searchQuery, () => {
    highlightedIndex.value = filteredOptions.value.length > 0 ? 0 : -1;
});

function handleOutsideClick(e) {
    if (!isOpen.value) return;
    if (rootRef.value && !rootRef.value.contains(e.target)) {
        closeDropdown();
    }
}

onMounted(() => {
    if (typeof document !== 'undefined') {
        document.addEventListener('mousedown', handleOutsideClick);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('mousedown', handleOutsideClick);
    }
});
</script>

<template>
    <div ref="rootRef" class="lens-dropdown-root" :class="{ 'is-open': isOpen }">
        <button
            type="button"
            class="lens-dropdown-trigger"
            :class="{ 'is-open': isOpen, 'is-invalid': invalid, 'is-placeholder': !selectedOption }"
            :disabled="disabled"
            :aria-expanded="isOpen"
            :aria-label="ariaLabel"
            aria-haspopup="listbox"
            @click="toggleDropdown"
            @keydown="onTriggerKeydown"
        >
            <span class="lens-dropdown-trigger-text">
                {{ selectedOption ? selectedOption.label : placeholder }}
            </span>
            <i class="fa-solid fa-chevron-down lens-dropdown-chevron" :class="{ rotated: isOpen }" aria-hidden="true"></i>
        </button>

        <div v-if="isOpen" class="lens-dropdown-menu" role="listbox" :aria-label="ariaLabel">
            <div v-if="searchable" class="lens-dropdown-search-wrap">
                <i class="fa-solid fa-magnifying-glass lens-dropdown-search-icon" aria-hidden="true"></i>
                <input
                    ref="searchInputRef"
                    v-model="searchQuery"
                    type="text"
                    class="lens-dropdown-search-input"
                    :placeholder="searchPlaceholder"
                    @keydown="onSearchKeydown"
                >
                <button
                    v-if="searchQuery"
                    type="button"
                    class="lens-dropdown-search-clear"
                    aria-label="Clear search"
                    @click="searchQuery = ''; searchInputRef?.focus()"
                >
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>

            <div class="lens-dropdown-options">
                <button
                    v-for="(option, idx) in filteredOptions"
                    :key="option.value"
                    type="button"
                    role="option"
                    class="lens-dropdown-option"
                    :class="{
                        'is-selected': String(option.value) === String(modelValue),
                        'is-highlighted': idx === highlightedIndex,
                    }"
                    :aria-selected="String(option.value) === String(modelValue)"
                    @mouseenter="highlightedIndex = idx"
                    @click="selectOption(option)"
                >
                    <span class="lens-dropdown-option-label">{{ option.label }}</span>
                    <i
                        v-if="String(option.value) === String(modelValue)"
                        class="fa-solid fa-check lens-dropdown-option-check"
                        aria-hidden="true"
                    ></i>
                </button>

                <div v-if="filteredOptions.length === 0" class="lens-dropdown-empty">
                    No matching results
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.lens-dropdown-root {
    position: relative;
    display: inline-block;
    min-width: min(220px, 100%);
    max-width: 100%;
}

.lens-dropdown-root.is-open {
    z-index: 60;
}

.lens-dropdown-trigger {
    width: 100%;
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 10px !important;
    padding: 8.5px 12px !important;
    background-color: #ffffff !important;
    border: 1.5px solid #d0d5dd !important;
    border-radius: 8px !important;
    font-family: var(--font-sans, 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif) !important;
    font-size: 0.85rem !important;
    font-weight: 600 !important;
    color: #101828 !important;
    cursor: pointer !important;
    text-align: left !important;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.05) !important;
    transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease !important;
}

.lens-dropdown-trigger.is-placeholder {
    color: #667085 !important;
    font-weight: 500 !important;
}

.lens-dropdown-trigger:hover:not(:disabled) {
    border-color: #98a2b3 !important;
    background-color: #fafbfc !important;
}

.lens-dropdown-trigger.is-open,
.lens-dropdown-trigger:focus-visible {
    outline: none !important;
    border-color: #5c0a18 !important;
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12) !important;
    background-color: #ffffff !important;
}

.lens-dropdown-trigger.is-invalid {
    border-color: #d92d20 !important;
    background-color: #fffbfa !important;
    box-shadow: 0 0 0 3px rgba(217, 45, 32, 0.15) !important;
}

.lens-dropdown-trigger-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.lens-dropdown-chevron {
    font-size: 0.7rem;
    color: #667085;
    flex-shrink: 0;
    transition: transform 0.16s ease, color 0.16s ease;
}

.lens-dropdown-trigger.is-open .lens-dropdown-chevron {
    color: #5c0a18;
}

.lens-dropdown-chevron.rotated {
    transform: rotate(180deg);
}

.lens-dropdown-menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 100%;
    width: max(100%, 260px);
    max-width: min(360px, 90vw);
    background-color: #ffffff;
    border: 1px solid #d0d5dd;
    border-radius: 10px;
    box-shadow: 0 10px 28px rgba(16, 24, 40, 0.14);
    overflow: hidden;
    z-index: 80;
}

.lens-dropdown-search-wrap {
    position: relative;
    display: flex;
    align-items: center;
    padding: 8px 10px;
    border-bottom: 1px solid #eaecf0;
    background-color: #fafbfc;
}

.lens-dropdown-search-icon {
    position: absolute;
    left: 19px;
    font-size: 0.78rem;
    color: #98a2b3;
    pointer-events: none;
}

.lens-dropdown-search-input {
    width: 100%;
    padding: 6.5px 28px 6.5px 28px;
    border: 1px solid #d0d5dd;
    border-radius: 7px;
    background-color: #ffffff;
    font-family: var(--font-sans, 'DM Sans', sans-serif);
    font-size: 0.82rem;
    color: #101828;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.lens-dropdown-search-input:focus {
    border-color: #5c0a18;
    box-shadow: 0 0 0 2px rgba(92, 10, 24, 0.12);
}

.lens-dropdown-search-clear {
    position: absolute;
    right: 16px;
    background: transparent !important;
    border: none !important;
    color: #98a2b3 !important;
    cursor: pointer;
    padding: 2px 4px !important;
    font-size: 0.76rem !important;
}

.lens-dropdown-search-clear:hover {
    color: #5c0a18 !important;
}

.lens-dropdown-options {
    max-height: 230px;
    overflow-y: auto;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    scrollbar-width: thin;
    scrollbar-color: #cbd5e1 transparent;
}

.lens-dropdown-option {
    width: 100%;
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 8px !important;
    padding: 8px 10px !important;
    border: none !important;
    border-radius: 7px !important;
    background: transparent !important;
    font-family: var(--font-sans, 'DM Sans', sans-serif) !important;
    font-size: 0.84rem !important;
    font-weight: 500 !important;
    color: #344054 !important;
    cursor: pointer !important;
    text-align: left !important;
    transition: background-color 0.12s ease, color 0.12s ease !important;
}

.lens-dropdown-option.is-highlighted {
    background-color: #f8fafc !important;
    color: #101828 !important;
}

.lens-dropdown-option.is-selected {
    background-color: #fdf2f4 !important;
    color: #5c0a18 !important;
    font-weight: 600 !important;
}

.lens-dropdown-option-label {
    flex: 1;
    min-width: 0;
    overflow-wrap: break-word;
}

.lens-dropdown-option-check {
    font-size: 0.76rem;
    color: #5c0a18;
    flex-shrink: 0;
}

.lens-dropdown-empty {
    padding: 16px 12px;
    text-align: center;
    font-size: 0.8rem;
    color: #667085;
}

@media (max-width: 768px) {
    .lens-dropdown-root {
        min-width: 0;
        width: 100%;
        max-width: 100%;
    }

    .lens-dropdown-menu {
        left: 0;
        right: 0;
        min-width: 100%;
        width: 100%;
        max-width: 100%;
    }
}
</style>
