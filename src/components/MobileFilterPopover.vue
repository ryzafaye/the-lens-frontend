<script setup>
import { ref, onMounted, onUnmounted } from 'vue';

defineProps({
    title: {
        type: String,
        default: 'Sort & Filter',
    },
    active: {
        type: Boolean,
        default: false,
    },
    ariaLabel: {
        type: String,
        default: 'Sort and filter options',
    },
});

const emit = defineEmits(['reset']);

const isOpen = ref(false);
const rootRef = ref(null);

function toggle() {
    isOpen.value = !isOpen.value;
}

function close() {
    isOpen.value = false;
}

function onReset() {
    emit('reset');
}

function handleOutsideMousedown(e) {
    if (!isOpen.value) return;
    if (rootRef.value && !rootRef.value.contains(e.target)) {
        close();
    }
}

function handleKeydown(e) {
    if (e.key === 'Escape' && isOpen.value) {
        close();
    }
}

onMounted(() => {
    if (typeof document !== 'undefined') {
        document.addEventListener('mousedown', handleOutsideMousedown);
        document.addEventListener('keydown', handleKeydown);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('mousedown', handleOutsideMousedown);
        document.removeEventListener('keydown', handleKeydown);
    }
});

defineExpose({ close });
</script>

<template>
    <div ref="rootRef" class="portal-mfilter-anchor">
        <button
            type="button"
            class="portal-mfilter-btn"
            :class="{ 'is-open': isOpen, 'has-active': active }"
            :aria-expanded="isOpen"
            :aria-label="ariaLabel"
            :title="title"
            @click.stop="toggle"
        >
            <i class="fa-solid fa-sliders" aria-hidden="true"></i>
            <span v-if="active" class="portal-mfilter-dot" aria-hidden="true"></span>
            <i class="fa-solid fa-chevron-down portal-mfilter-chevron" :class="{ open: isOpen }" aria-hidden="true"></i>
        </button>

        <div
            v-if="isOpen"
            class="portal-mfilter-dropdown"
            role="dialog"
            :aria-label="title"
            @click.stop
        >
            <div class="portal-mfilter-head">
                <span>{{ title }}</span>
                <button type="button" class="portal-mfilter-close" aria-label="Close filter options" @click="close">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
            </div>

            <div class="portal-mfilter-body">
                <slot />
            </div>

            <div class="portal-mfilter-foot">
                <button
                    type="button"
                    class="portal-mfilter-reset"
                    :disabled="!active"
                    @click="onReset"
                >
                    Reset
                </button>
                <button type="button" class="portal-mfilter-done" @click="close">
                    Done
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.portal-mfilter-anchor {
    display: none;
}

@media (max-width: 768px) {
    .portal-mfilter-anchor {
        position: static;
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
    }

    .portal-mfilter-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        margin: 5px 0;
        padding: 6px 9px;
        border: 0;
        border-left: 1px solid #e5dce0;
        border-radius: 0 8px 8px 0;
        background: transparent;
        color: #571525;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 0.15s ease, color 0.15s ease;
    }

    .portal-mfilter-btn:hover,
    .portal-mfilter-btn:focus-visible,
    .portal-mfilter-btn.is-open {
        color: #4a091b;
        background: #fbf6f8;
        outline: none;
    }

    .portal-mfilter-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #700f2b;
        flex-shrink: 0;
    }

    .portal-mfilter-chevron {
        font-size: 0.60rem;
        transition: transform 0.16s ease;
    }

    .portal-mfilter-chevron.open {
        transform: rotate(180deg);
    }

    .portal-mfilter-dropdown {
        display: flex;
        flex-direction: column;
        gap: 12px;
        position: absolute;
        top: calc(100% + 8px);
        left: 0;
        right: 0;
        z-index: 80;
        padding: 14px;
        background: #ffffff;
        border: 1px solid #e5d9de;
        border-radius: 12px;
        box-shadow: 0 14px 32px rgba(35, 7, 18, 0.16);
        text-align: left;
    }

    .portal-mfilter-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 10px;
        border-bottom: 1px solid #eee6e9;
        color: #571525;
        font-size: 0.84rem;
        font-weight: 800;
    }

    .portal-mfilter-close {
        width: 28px;
        height: 28px;
        border: 0;
        border-radius: 50%;
        background: #f8f3f5;
        color: #57434b;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .portal-mfilter-body {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .portal-mfilter-body :deep(.mfilter-field) {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
    }

    .portal-mfilter-body :deep(.mfilter-field label) {
        color: #59464e;
        font-size: 0.66rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }

    .portal-mfilter-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 10px;
        border-top: 1px solid #eee6e9;
    }

    .portal-mfilter-reset {
        border: 0;
        background: transparent;
        color: #5f4e55;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        padding: 4px 2px;
    }

    .portal-mfilter-reset:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    .portal-mfilter-done {
        border: 1px solid #571525;
        background: #571525;
        color: #ffffff;
        border-radius: 8px;
        padding: 7px 14px;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
    }
}
</style>
