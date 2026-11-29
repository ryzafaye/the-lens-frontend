<script setup>
import { computed, ref } from 'vue';
import { useSavedArticles } from '../composables/useSavedArticles.js';

const props = defineProps({
    article: {
        type: Object,
        required: true,
    },
    compact: {
        type: Boolean,
        default: false,
    },
    showLabel: {
        type: Boolean,
        default: false,
    },
    customLabel: {
        type: String,
        default: '',
    },
});

const emit = defineEmits(['toggled']);

const { isFavorite, toggleFavorite } = useSavedArticles();
const isAnimating = ref(false);

const saved = computed(() => isFavorite(props.article));

function handleToggle(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const nextState = toggleFavorite(props.article);
    isAnimating.value = true;
    setTimeout(() => {
        isAnimating.value = false;
    }, 320);
    emit('toggled', nextState);
}
</script>

<template>
    <button
        type="button"
        class="favorite-toggle-btn inline-flex items-center gap-1.5 rounded-full transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#700f2b] cursor-pointer"
        :class="[
            compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
            saved
                ? 'bg-[#fbf0f4] text-[#700f2b] border border-[#dfc0cb] font-bold'
                : 'bg-white/95 text-[#7c6d73] border border-[#e6dae0] hover:border-[#c9a8b5] hover:text-[#700f2b] font-semibold',
            isAnimating ? 'scale-110' : 'scale-100',
        ]"
        :aria-pressed="saved"
        :aria-label="saved ? 'Remove from favorites' : 'Save to favorites'"
        :title="saved ? 'Saved in Favorites (click to remove)' : 'Save to Favorites'"
        @click="handleToggle"
    >
        <i :class="saved ? 'fa-solid fa-bookmark text-[#700f2b]' : 'fa-regular fa-bookmark'" aria-hidden="true"></i>
        <span v-if="showLabel">{{ saved ? 'Saved' : (customLabel || 'Favorites') }}</span>
    </button>
</template>
