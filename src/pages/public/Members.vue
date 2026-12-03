<script setup>
import { ref, computed, onMounted } from 'vue';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import { getPublicMembers } from '../../services/api.js';

const groups = ref([]);
const isLoading = ref(true);
const loadError = ref('');

const nonEmptyGroups = computed(() => {
    return (groups.value || []).filter(g => Array.isArray(g.members) && g.members.length > 0);
});

function getInitials(name) {
    if (!name) return 'TL';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function handleImageError(member) {
    member._imgFailed = true;
}

async function fetchDirectory() {
    isLoading.value = true;
    loadError.value = '';
    try {
        const res = await getPublicMembers();
        groups.value = Array.isArray(res?.groups) ? res.groups : [];
    } catch (err) {
        console.error('Failed to load members directory:', err);
        loadError.value = 'Could not load publication members right now.';
    } finally {
        isLoading.value = false;
    }
}

onMounted(() => {
    fetchDirectory();
});
</script>

<template>
    <PublicLayout>
        <PublicGoBackBar to="/about#leadership" />

        <main class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-10">
            <!-- Compact Header -->
            <header class="pb-5 mb-8 border-b border-stone-200">
                <h1 id="members-page-title" class="font-display text-2xl sm:text-3xl font-extrabold text-stone-900">
                    The Lens Members
                </h1>
                <p class="text-xs sm:text-sm text-stone-600 mt-1 max-w-2xl">
                    Officers, section heads, writers, cartoonists, and media staff of The Lens Publication.
                </p>
            </header>

            <!-- Loading Skeleton -->
            <div v-if="isLoading" class="space-y-10">
                <div v-for="sectionIdx in 2" :key="sectionIdx">
                    <div class="h-6 w-40 bg-stone-200 rounded mb-4 animate-pulse"></div>
                    <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        <div v-for="n in 5" :key="n" class="border border-stone-100 rounded-2xl p-4 bg-white animate-pulse text-center">
                            <div class="w-20 h-20 mx-auto rounded-full bg-stone-100 mb-3"></div>
                            <div class="h-2.5 w-1/2 mx-auto bg-stone-100 rounded mb-2"></div>
                            <div class="h-3.5 w-3/4 mx-auto bg-stone-200 rounded"></div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Error State -->
            <div v-else-if="loadError" class="text-center py-12 px-6 border border-rose-200 rounded-2xl bg-rose-50/40">
                <p class="font-display font-bold text-stone-900 text-base mb-1">{{ loadError }}</p>
                <button
                    type="button"
                    class="mt-3 px-4 py-2 rounded-lg bg-[#571525] text-white text-xs font-bold hover:bg-[#400817] transition-colors cursor-pointer"
                    @click="fetchDirectory"
                >
                    Retry
                </button>
            </div>

            <!-- Empty State -->
            <div v-else-if="nonEmptyGroups.length === 0" class="text-center py-12 border border-dashed border-stone-300 rounded-2xl bg-stone-50/60 p-6">
                <p class="font-display font-bold text-stone-700 text-base mb-1">No Active Members Found</p>
                <p class="text-xs text-stone-500">Published member profiles will appear here once accounts are active.</p>
            </div>

            <!-- Grouped Sections: Executives | Section Heads | Writer | Cartoonist / Media -->
            <div v-else class="space-y-12">
                <section
                    v-for="group in nonEmptyGroups"
                    :key="group.key"
                    :aria-labelledby="`group-heading-${group.key}`"
                >
                    <div class="flex items-baseline justify-between gap-3 pb-3 mb-5 border-b border-stone-200/80">
                        <h2
                            :id="`group-heading-${group.key}`"
                            class="font-display text-lg sm:text-xl font-extrabold text-stone-900"
                        >
                            {{ group.label }}
                        </h2>
                        <span class="text-xs font-semibold text-stone-500 tabular-nums">
                            {{ group.members.length }} {{ group.members.length === 1 ? 'member' : 'members' }}
                        </span>
                    </div>

                    <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
                        <router-link
                            v-for="member in group.members"
                            :key="member.id"
                            :to="`/author/${member.id}`"
                            class="group border border-stone-200/80 hover:border-wine/45 rounded-2xl bg-white p-4 text-center transition-all duration-200 hover:-translate-y-1 hover:shadow-md flex flex-col items-center justify-between cursor-pointer"
                        >
                            <div class="w-full flex flex-col items-center">
                                <div class="w-20 h-20 rounded-full overflow-hidden mb-3 border-2 border-[#e9dde2] group-hover:border-wine/50 bg-[#f8edf1] flex items-center justify-center transition-colors">
                                    <img
                                        v-if="member.profile_picture_url && !member._imgFailed"
                                        class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                        :src="member.profile_picture_url"
                                        :alt="member.name + ' - ' + member.role"
                                        loading="lazy"
                                        @error="handleImageError(member)"
                                    >
                                    <span v-else class="font-serif font-bold text-lg tracking-wider text-wine">
                                        {{ getInitials(member.name) }}
                                    </span>
                                </div>

                                <p class="text-[10px] font-bold text-wine uppercase tracking-wider line-clamp-1 mb-1">
                                    {{ member.role }}
                                </p>
                                <h3 class="font-display font-bold text-stone-900 group-hover:text-wine text-xs sm:text-sm leading-snug line-clamp-2 transition-colors">
                                    {{ member.name }}
                                </h3>
                            </div>

                            <span class="mt-2.5 text-[11px] font-semibold text-stone-400 group-hover:text-wine transition-colors">
                                {{ member.articles_count > 0 ? `${member.articles_count} ${member.articles_count === 1 ? 'article' : 'articles'}` : 'View profile' }}
                            </span>
                        </router-link>
                    </div>
                </section>
            </div>
        </main>
    </PublicLayout>
</template>
