<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import PublicLayout from '../../layouts/PublicLayout.vue';
import PublicGoBackBar from '../../components/PublicGoBackBar.vue';
import { getPublicTransparency } from '../../services/api.js';
import { resolveGoogleDocLinks } from '../../utils/googleDocs.js';

const records = ref([]);
const isLoading = ref(true);
const searchQuery = ref('');
const selectedSchoolYear = ref('all');
const previewDoc = ref(null);

function extractStartYear(sy) {
    const match = String(sy || '').match(/^(\d{4})/);
    return match ? Number(match[1]) : 0;
}

const schoolYearOptions = computed(() => {
    const unique = Array.from(new Set(records.value.map(r => r.school_year).filter(Boolean)));
    return unique.sort((a, b) => extractStartYear(b) - extractStartYear(a));
});

const filteredRecords = computed(() => {
    let list = [...(records.value || [])];

    if (selectedSchoolYear.value !== 'all') {
        list = list.filter(r => r.school_year === selectedSchoolYear.value);
    }

    const q = searchQuery.value.trim().toLowerCase();
    if (q) {
        list = list.filter(r =>
            String(r.title || '').toLowerCase().includes(q)
            || String(r.school_year || '').toLowerCase().includes(q)
        );
    }

    list.sort((a, b) => {
        const diff = extractStartYear(b.school_year) - extractStartYear(a.school_year);
        if (diff !== 0) return diff;
        return String(a.title || '').localeCompare(String(b.title || ''));
    });

    return list;
});

async function fetchReports() {
    isLoading.value = true;
    try {
        const res = await getPublicTransparency();
        records.value = Array.isArray(res?.records) ? res.records : [];
    } catch (err) {
        console.warn('Could not load financial reports:', err);
        records.value = [];
    } finally {
        isLoading.value = false;
    }
}

function getDocLinks(doc) {
    return resolveGoogleDocLinks(doc);
}

function openPreview(doc) {
    previewDoc.value = doc;
    if (typeof document !== 'undefined') {
        document.body.style.overflow = 'hidden';
    }
}

function closePreview() {
    previewDoc.value = null;
    if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
    }
}

onMounted(() => {
    fetchReports();
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
    }
});
</script>

<template>
    <PublicLayout>
        <PublicGoBackBar to="/about#transparency-section" />

        <main class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-10">

            <!-- Title Row with Search Bar & School Year Dropdown on the Right -->
            <header class="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-8 pb-5 border-b border-stone-200">
                <div>
                    <h1 class="font-display text-2xl sm:text-3xl font-extrabold text-stone-900">
                        Financial Reports
                    </h1>
                    <p class="text-xs sm:text-sm text-stone-600 mt-1">
                        Official financial transparency reports of The Lens Publication, organized by school year.
                    </p>
                </div>

                <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                    <div class="relative w-full sm:w-64">
                        <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 text-xs pointer-events-none" aria-hidden="true"></i>
                        <input
                            v-model="searchQuery"
                            type="text"
                            placeholder="Search school year or title..."
                            aria-label="Search financial reports"
                            class="w-full h-10 pl-9 pr-8 text-xs sm:text-sm text-stone-900 bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#571525] transition-colors"
                        />
                        <button
                            v-if="searchQuery"
                            type="button"
                            aria-label="Clear search"
                            class="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                            @click="searchQuery = ''"
                        >
                            <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
                        </button>
                    </div>

                    <select
                        v-model="selectedSchoolYear"
                        aria-label="Filter by School Year"
                        class="h-10 px-3 text-xs font-bold text-stone-700 bg-white border border-stone-200 rounded-lg hover:border-[#571525]/50 focus:outline-none focus:border-[#571525] cursor-pointer"
                    >
                        <option value="all">All School Years</option>
                        <option v-for="sy in schoolYearOptions" :key="sy" :value="sy">
                            S.Y. {{ sy }}
                        </option>
                    </select>
                </div>
            </header>

            <!-- Loading -->
            <div v-if="isLoading" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div v-for="n in 4" :key="n" class="rounded-2xl border border-stone-200 bg-white p-6 animate-pulse">
                    <div class="h-4 w-24 bg-stone-200 rounded mb-4"></div>
                    <div class="h-6 w-3/4 bg-stone-200 rounded mb-3"></div>
                    <div class="h-4 w-2/3 bg-stone-100 rounded mb-6"></div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div class="h-9 bg-stone-200 rounded-lg"></div>
                        <div class="h-9 bg-stone-100 rounded-lg"></div>
                        <div class="h-9 bg-stone-100 rounded-lg"></div>
                    </div>
                </div>
            </div>

            <!-- Empty -->
            <div
                v-else-if="filteredRecords.length === 0"
                class="text-center py-12 px-6 border border-dashed border-stone-300 rounded-2xl bg-stone-50/70"
            >
                <div class="w-12 h-12 mx-auto mb-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-wine text-lg">
                    <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                </div>
                <h2 class="font-display font-bold text-stone-900 text-base mb-1">
                    No Financial Reports Found
                </h2>
                <p class="text-xs text-stone-600">
                    Try adjusting your search or school year filter.
                </p>
            </div>

            <!-- 2-per-line Grid -->
            <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-6">
                <article
                    v-for="doc in filteredRecords"
                    :key="doc.id"
                    class="border border-stone-200/90 hover:border-wine/40 rounded-2xl bg-white overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg flex flex-col justify-between"
                >
                    <div class="h-1.5 w-full bg-gradient-to-r from-[#571525] to-[#8e2f4c]"></div>

                    <div class="p-6 flex flex-col justify-between flex-1 gap-5">
                        <div>
                            <div class="flex items-center justify-between gap-2 mb-3">
                                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#571525] text-white text-[11px] font-extrabold tracking-wider uppercase">
                                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                    S.Y. {{ doc.school_year }}
                                </span>
                                <span v-if="doc.formatted_date" class="text-[11px] text-stone-500">
                                    {{ doc.formatted_date }}
                                </span>
                            </div>

                            <h2 class="font-display font-bold text-lg text-stone-900 mb-2 leading-snug">
                                {{ doc.title }}
                            </h2>

                            <p class="text-xs text-stone-600">
                                Managed by the publication treasurer and editors
                            </p>
                        </div>

                        <div class="flex flex-wrap items-center gap-1.5 pt-3 border-t border-stone-100">
                            <button
                                type="button"
                                class="py-1 px-2.5 bg-[#571525] hover:bg-[#400817] text-white text-[10px] font-bold rounded-md transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xs inline-flex items-center justify-center gap-1 cursor-pointer"
                                @click="openPreview(doc)"
                            >
                                <i class="fa-regular fa-eye text-[10px]" aria-hidden="true"></i>
                                <span>View</span>
                            </button>

                            <a
                                :href="getDocLinks(doc).openUrl"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="py-1 px-2.5 bg-blue-50 hover:bg-blue-100 text-[#1967d2] border border-blue-200 hover:border-blue-300 text-[10px] font-bold rounded-md transition-all duration-150 hover:-translate-y-0.5 inline-flex items-center justify-center gap-1 text-center"
                            >
                                <i class="fa-solid fa-arrow-up-right-from-square text-[9px]" aria-hidden="true"></i>
                                <span>Open with Docs</span>
                            </a>

                            <a
                                v-if="getDocLinks(doc).downloadUrl"
                                :href="getDocLinks(doc).downloadUrl"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="py-1 px-2.5 bg-white hover:bg-rose-50 text-[#571525] border border-[#571525]/35 hover:border-[#571525] text-[10px] font-bold rounded-md transition-all duration-150 hover:-translate-y-0.5 inline-flex items-center justify-center gap-1"
                            >
                                <i class="fa-solid fa-download text-[10px]" aria-hidden="true"></i>
                                <span>Download</span>
                            </a>
                            <button
                                v-else
                                type="button"
                                disabled
                                title="PDF export unavailable for published-web links; use View or Open with Docs."
                                class="py-1 px-2.5 bg-stone-100 text-stone-400 border border-stone-200 text-[10px] font-bold rounded-md inline-flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                                <i class="fa-solid fa-download text-[10px]" aria-hidden="true"></i>
                                <span>PDF N/A</span>
                            </button>
                        </div>
                    </div>
                </article>
            </div>

            <!-- View Modal -->
            <div
                v-if="previewDoc"
                class="fixed inset-0 z-[1400] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-5 transition-all"
                role="dialog"
                aria-modal="true"
                :aria-label="previewDoc.title + ' Preview'"
                @click.self="closePreview"
            >
                <div class="bg-white rounded-2xl max-w-5xl w-full h-[90vh] overflow-hidden shadow-2xl border border-stone-200 flex flex-col animate-scale-up">
                    <div class="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-4 bg-stone-50">
                        <div class="min-w-0 flex-1">
                            <span class="inline-block px-2.5 py-0.5 rounded-full bg-[#571525] text-white text-[10px] font-bold uppercase tracking-wider mb-1">
                                S.Y. {{ previewDoc.school_year }}
                            </span>
                            <h3 class="font-display font-extrabold text-base sm:text-xl text-stone-900 truncate">{{ previewDoc.title }}</h3>
                        </div>

                        <div class="flex items-center gap-2.5 flex-wrap shrink-0">
                            <a
                                :href="getDocLinks(previewDoc).openUrl"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-[#1967d2] border border-blue-200 hover:border-blue-300 text-xs font-bold rounded-lg transition-all duration-150 inline-flex items-center gap-1.5"
                            >
                                <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
                                <span>Open with Docs</span>
                            </a>
                            <a
                                v-if="getDocLinks(previewDoc).downloadUrl"
                                :href="getDocLinks(previewDoc).downloadUrl"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="px-3.5 py-2 bg-[#571525] hover:bg-[#400817] text-white text-xs font-bold rounded-lg transition-all duration-150 inline-flex items-center gap-1.5"
                            >
                                <i class="fa-solid fa-download" aria-hidden="true"></i>
                                <span>Download</span>
                            </a>
                            <button
                                type="button"
                                class="w-8 h-8 ml-1.5 rounded-lg border border-transparent text-stone-500 flex items-center justify-center hover:bg-rose-50 hover:border-rose-200 hover:text-[#571525] hover:rotate-90 transition-all duration-200 cursor-pointer"
                                aria-label="Close dialog"
                                @click="closePreview"
                            >
                                <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>

                    <div class="flex-1 bg-stone-100 p-2 sm:p-4 overflow-hidden">
                        <iframe
                            :src="getDocLinks(previewDoc).previewUrl"
                            class="w-full h-full rounded-xl border border-stone-200 bg-white"
                            title="Google Docs Read-Only Preview"
                        ></iframe>
                    </div>
                </div>
            </div>
        </main>
    </PublicLayout>
</template>
