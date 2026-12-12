<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';

const props = defineProps({
    to: {
        type: String,
        default: '/',
    },
    preferHistory: {
        type: Boolean,
        default: false,
    },
    enableBackToTop: {
        type: Boolean,
        default: true,
    },
});

const router = useRouter();
const isSticky = ref(false);
const showBackToTop = ref(false);
const stickyTopPx = ref(148);

function handleClick(event) {
    if (props.preferHistory && typeof window !== 'undefined' && window.history.length > 1) {
        event.preventDefault();
        router.back();
    }
}

function handleScroll() {
    if (typeof window === 'undefined') return;
    const y = window.scrollY || 0;
    isSticky.value = y > 48;
    showBackToTop.value = props.enableBackToTop && y > 220;

    const headerEl = document.getElementById('header-container');
    if (headerEl) {
        stickyTopPx.value = Math.max(12, Math.round(headerEl.getBoundingClientRect().bottom) + 10);
    }
}

function scrollToTop() {
    if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

onMounted(() => {
    if (typeof window !== 'undefined') {
        window.addEventListener('scroll', handleScroll, { passive: true });
    }
});

onUnmounted(() => {
    if (typeof window !== 'undefined') {
        window.removeEventListener('scroll', handleScroll);
    }
});
</script>

<template>
    <!-- Far-left Go back slot at top of page (desktop/tablet only; hidden on mobile) -->
    <div class="hidden md:block w-full px-4 sm:px-6 pt-2.5 pb-0">
        <div class="h-8 flex items-center">
            <router-link
                v-if="!isSticky"
                :to="to"
                class="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[#e3cfd8] bg-white shadow-xs text-xs font-bold text-[#571525] hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-all duration-150"
                @click="handleClick"
            >
                <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
                <span>Go back</span>
            </router-link>
        </div>
    </div>

    <!-- Pinned far-left Go back when scrolling (desktop/tablet only; hidden on mobile) -->
    <div
        v-if="isSticky"
        class="hidden md:block fixed left-4 sm:left-6 z-[1150]"
        :style="{ top: `${stickyTopPx}px` }"
    >
        <router-link
            :to="to"
            class="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[#e3cfd8] bg-white/95 backdrop-blur-xs shadow-md text-xs font-bold text-[#571525] hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-all duration-150"
            @click="handleClick"
        >
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
            <span>Go back</span>
        </router-link>
    </div>

    <!-- Floating Back to top in lower right -->
    <button
        v-if="showBackToTop"
        type="button"
        aria-label="Back to top"
        class="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#571525] hover:bg-[#400817] text-white text-xs font-bold shadow-lg hover:-translate-y-0.5 transition-all duration-150 cursor-pointer"
        @click="scrollToTop"
    >
        <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
        <span>Back to top</span>
    </button>
</template>
