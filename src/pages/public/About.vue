<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue';
import PublicLayout from '../../layouts/PublicLayout.vue';
import { getPublicOfficers, getPublicTransparency } from '../../services/api.js';
import { resolveGoogleDocLinks } from '../../utils/googleDocs.js';

// State for Live Publication Officers
const officers = ref([]);
const loadingOfficers = ref(true);
const officersError = ref(null);

// State for Live Financial Transparency Google Docs (1 document per School Year)
const transparencyRecords = ref([]);
const loadingTransparency = ref(true);
const selectedSchoolYear = ref('all');
const previewDoc = ref(null);

// Fallback officers data if database has not yet been seeded
const fallbackExecutives = [
    { name: 'Alexis Loise V. Tabaog', role: 'President', sort_order: 1 },
    { name: 'Nicole Joyce M. Andal', role: 'Executive Vice President', sort_order: 2 },
    { name: 'John Marvin C. Versoza', role: 'Secretary', sort_order: 3 },
    { name: 'Shiela Marie B. Canon', role: 'Associate Secretary', sort_order: 4 },
    { name: 'Alessandra Nicole Alecha', role: 'Associate Secretary', sort_order: 4 },
    { name: 'Kevin Chiz V. Guiang', role: 'Treasurer', sort_order: 5 },
    { name: 'Bea L. Bitara', role: 'Auditor', sort_order: 6 },
    { name: 'Rayven F. Mendoza', role: 'Public Relations Officer', sort_order: 7 },
];

function getInitials(name) {
    if (!name) return 'TL';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function handleImageError(officer) {
    officer._imgFailed = true;
}

async function fetchOfficersData() {
    loadingOfficers.value = true;
    officersError.value = null;
    try {
        const res = await getPublicOfficers();
        if (res && Array.isArray(res.officers) && res.officers.length > 0) {
            officers.value = res.officers;
        } else {
            officers.value = fallbackExecutives;
        }
    } catch (err) {
        console.warn('Could not fetch officers from API, using fallback roster:', err);
        officers.value = fallbackExecutives;
    } finally {
        loadingOfficers.value = false;
        await nextTick();
        observeRevealElements();
    }
}

// Smooth scroll to leadership section with offset for sticky header
function scrollToLeadership() {
    const el = document.getElementById('leadership');
    if (el) {
        const yOffset = -90;
        const y = el.getBoundingClientRect().top + window.pageYOffset + yOffset;
        window.scrollTo({ top: y, behavior: 'smooth' });
    }
}

// Editorial Pillars (01 / 02 / 03)
const pillars = [
    {
        num: '01',
        kicker: 'REPORTING',
        title: 'Campus reporting',
        desc: 'Timely, factual coverage and investigative reporting that keep the PUP Biñan studentry and community informed.',
    },
    {
        num: '02',
        kicker: 'ETHICS',
        title: 'Editorial responsibility',
        desc: 'Uncompromising commitment to journalistic truth, contextual depth, verification, and editorial independence.',
    },
    {
        num: '03',
        kicker: 'COMMUNITY',
        title: 'Student voices',
        desc: 'A dedicated platform spotlighting student inquiry, diverse viewpoints, creative expression, and vital discourse.',
    },
];

// Financial Transparency synced from Google Docs per School Year (max 4 in About preview)
function extractStartYear(sy) {
    const match = String(sy || '').match(/^(\d{4})/);
    return match ? Number(match[1]) : 0;
}

const sortedTransparencyRecords = computed(() => {
    return [...(transparencyRecords.value || [])].sort((a, b) => {
        const diff = extractStartYear(b.school_year) - extractStartYear(a.school_year);
        if (diff !== 0) return diff;
        return String(a.title || '').localeCompare(String(b.title || ''));
    });
});

const displayedTransparencyRecords = computed(() => {
    return sortedTransparencyRecords.value.slice(0, 4);
});

const hasMoreTransparencyRecords = computed(() => {
    return sortedTransparencyRecords.value.length > 4;
});

async function fetchTransparencyData() {
    loadingTransparency.value = true;
    try {
        const res = await getPublicTransparency();
        transparencyRecords.value = Array.isArray(res?.records) ? res.records : [];
    } catch (err) {
        console.warn('Could not fetch public financial transparency records:', err);
        transparencyRecords.value = [];
    } finally {
        loadingTransparency.value = false;
        await nextTick();
        observeRevealElements();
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

// Intersection Observer for scroll-triggered staggered reveals
const aboutPageRef = ref(null);
let observer = null;
let isMounted = false;

function observeRevealElements() {
    if (!isMounted || typeof window === 'undefined') return;
    const root = aboutPageRef.value || document;
    const targets = root.querySelectorAll('.editorial-reveal:not(.is-revealed), .editorial-hairline:not(.is-revealed)');

    if (!('IntersectionObserver' in window)) {
        targets.forEach((el) => el.classList.add('is-revealed'));
        return;
    }

    if (!observer) {
        observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-revealed');
                    observer?.unobserve(entry.target);
                }
            });
        }, {
            threshold: 0.08,
            rootMargin: '0px 0px -20px 0px',
        });
    }

    targets.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.bottom < 0) {
            el.classList.add('is-revealed');
        } else {
            observer.observe(el);
        }
    });
}

onMounted(async () => {
    isMounted = true;
    await nextTick();
    observeRevealElements();
    fetchOfficersData();
    fetchTransparencyData();
});

onUnmounted(() => {
    isMounted = false;
    if (observer) {
        observer.disconnect();
        observer = null;
    }
    if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
    }
});
</script>

<template>
    <PublicLayout>
        <main ref="aboutPageRef" class="about-page page-shell max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-10 pb-10">
            <!-- 1. Centered Editorial Masthead Seal (No outer banner, EST. 2024) -->
            <section class="about-masthead-stage editorial-reveal mt-1 mb-12" aria-labelledby="about-title">
                <div class="masthead-seal-card">
                    <span class="block text-[11px] font-bold tracking-[0.22em] text-rose-200 uppercase mb-3">
                        PUP BIÑAN • EST. 2024
                    </span>
                    <div class="editorial-seal-divider w-12 h-[1px] bg-rose-200/55 mx-auto mb-5"></div>

                    <div class="masthead-write-wrap">
                        <h1 id="about-title" class="masthead-motto-text font-serif italic text-3xl sm:text-5xl font-extrabold tracking-wide leading-tight">
                            "Basta Lente, <span class="text-rose-200">Abante!"</span>
                        </h1>
                        <i class="fa-solid fa-pen-nib masthead-pen-nib" aria-hidden="true"></i>
                    </div>

                    <span class="block text-xs sm:text-sm font-bold text-rose-100/85 tracking-[0.18em] uppercase mt-5">
                        The Lens Publication
                    </span>
                </div>
            </section>

            <!-- 2. Who We Are Section (Editorial 2-Column Split + 3-Column Typographic Pillar Strip) -->
            <section class="about-intro-section editorial-reveal mb-12 pt-8 editorial-hairline" aria-labelledby="about-intro-title">
                <div class="about-section-kicker text-xs font-bold tracking-widest text-wine uppercase mb-3">WHO WE ARE</div>
                
                <!-- Editorial 2-Column Split -->
                <div class="about-intro-split grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-start mb-12">
                    <div class="lg:col-span-5">
                        <h2 id="about-intro-title" class="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold text-stone-900 tracking-tight leading-snug">
                            Stories that serve the campus.
                        </h2>
                    </div>
                    <div class="about-intro-copy lg:col-span-7 text-stone-600 text-sm sm:text-base leading-relaxed space-y-4">
                        <p>
                            The Lens Publication is the official student journalism body of Polytechnic University of the Philippines – Biñan Campus. We document campus affairs, student life, administrative developments, and university milestones through news, investigative reporting, features, opinion, literature, and visual storytelling.
                        </p>
                        <p>
                            Our work is founded on editorial independence, factual rigor, and care for the university community. We strive to provide transparent information, meaningful discussion, and a responsible record of our campus history.
                        </p>
                    </div>
                </div>

                <!-- 3-Column Typographic Editorial Pillar Strip (Borderless, Hairline-Divided) -->
                <div class="editorial-pillars-strip grid grid-cols-1 md:grid-cols-3 gap-8 pt-4">
                    <article
                        v-for="(pillar, pIdx) in pillars"
                        :key="pillar.num"
                        class="editorial-pillar-item border-t border-stone-200 pt-5 editorial-reveal"
                        :class="'reveal-stagger-' + (pIdx + 1)"
                    >
                        <div class="flex items-baseline gap-3 mb-2">
                            <span class="pillar-number font-mono font-bold text-wine text-xs sm:text-sm tracking-wider">{{ pillar.num }}</span>
                            <span class="pillar-kicker text-[10px] font-bold tracking-widest text-stone-400 uppercase">{{ pillar.kicker }}</span>
                        </div>
                        <h3 class="font-display font-bold text-base sm:text-lg text-stone-900 mb-2">{{ pillar.title }}</h3>
                        <p class="text-xs sm:text-sm text-stone-600 leading-relaxed">{{ pillar.desc }}</p>
                    </article>
                </div>
            </section>

            <!-- 2B. Separate Line: Mission & Vision -->
            <section class="editorial-reveal mb-12 pt-8 editorial-hairline" aria-labelledby="mission-vision-title">
                <div class="mb-6">
                    <p class="about-section-kicker text-xs font-bold tracking-widest text-wine uppercase mb-1">PURPOSE &amp; DIRECTION</p>
                    <h2 id="mission-vision-title" class="font-display text-2xl sm:text-3xl font-extrabold text-stone-900">
                        Mission &amp; Vision
                    </h2>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <article class="rounded-2xl border border-[#eadce1] bg-gradient-to-b from-white to-[#fcf8f9] p-6 sm:p-7 shadow-xs">
                        <div class="flex items-center gap-3 mb-3">
                            <span class="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200/80 text-wine flex items-center justify-center text-sm">
                                <i class="fa-solid fa-compass" aria-hidden="true"></i>
                            </span>
                            <h3 class="font-display text-lg sm:text-xl font-extrabold text-stone-900">Our Mission</h3>
                        </div>
                        <p class="text-xs sm:text-sm text-stone-600 leading-relaxed">
                            Deliver accurate, ethical, and fearless campus journalism that upholds student rights, amplifies campus voices, and holds institutions accountable.
                        </p>
                    </article>

                    <article class="rounded-2xl border border-[#eadce1] bg-gradient-to-b from-white to-[#fcf8f9] p-6 sm:p-7 shadow-xs">
                        <div class="flex items-center gap-3 mb-3">
                            <span class="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200/80 text-wine flex items-center justify-center text-sm">
                                <i class="fa-solid fa-eye" aria-hidden="true"></i>
                            </span>
                            <h3 class="font-display text-lg sm:text-xl font-extrabold text-stone-900">Our Vision</h3>
                        </div>
                        <p class="text-xs sm:text-sm text-stone-600 leading-relaxed">
                            Build an informed, engaged, and truth-centered PUP Biñan studentry served by independent press standards.
                        </p>
                    </article>
                </div>
            </section>

            <!-- 2C. Separate Line: Coverage Desks & Reader Tips -->
            <section class="editorial-reveal mb-16 pt-8 editorial-hairline" aria-labelledby="coverage-desks-title">
                <div class="rounded-2xl border border-[#eadce1] bg-white p-6 sm:p-8 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                    <div class="max-w-3xl">
                        <p class="about-section-kicker text-xs font-bold tracking-widest text-wine uppercase mb-1">EDITORIAL SECTIONS</p>
                        <h2 id="coverage-desks-title" class="font-display text-xl sm:text-2xl font-extrabold text-stone-900 mb-2">
                            Coverage Desks &amp; Reader Tips
                        </h2>
                        <p class="text-xs sm:text-sm text-stone-600 leading-relaxed mb-4">
                            Explore stories across our campus beats or send story tips, corrections, and reader feedback directly to the newsroom.
                        </p>

                        <div class="flex flex-wrap items-center gap-2">
                            <router-link to="/category/news" class="px-3 py-1.5 rounded-full text-xs font-bold border border-[#eadce1] bg-[#fcf8f9] text-stone-800 hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-colors">News</router-link>
                            <router-link to="/category/feature" class="px-3 py-1.5 rounded-full text-xs font-bold border border-[#eadce1] bg-[#fcf8f9] text-stone-800 hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-colors">Features</router-link>
                            <router-link to="/category/opinion" class="px-3 py-1.5 rounded-full text-xs font-bold border border-[#eadce1] bg-[#fcf8f9] text-stone-800 hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-colors">Opinion</router-link>
                            <router-link to="/category/science-technology" class="px-3 py-1.5 rounded-full text-xs font-bold border border-[#eadce1] bg-[#fcf8f9] text-stone-800 hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-colors">Science &amp; Technology</router-link>
                            <router-link to="/category/literature" class="px-3 py-1.5 rounded-full text-xs font-bold border border-[#eadce1] bg-[#fcf8f9] text-stone-800 hover:bg-[#571525] hover:text-white hover:border-[#571525] transition-colors">Literature</router-link>
                        </div>
                    </div>

                    <router-link
                        to="/feedback"
                        class="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#571525] hover:bg-[#400817] text-white text-xs font-bold transition-all shadow-xs shrink-0"
                    >
                        <i class="fa-regular fa-envelope" aria-hidden="true"></i>
                        <span>Send feedback or story tip</span>
                        <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
                    </router-link>
                </div>
            </section>

            <!-- 3. Publication Officers Section (Live Backend API + Modern Profile Cards) -->
            <section class="about-team-section editorial-reveal mb-16 pt-8 editorial-hairline" id="leadership" aria-labelledby="leadership-title">
                <div class="about-section-heading flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 mb-8 border-b border-stone-200">
                    <div>
                        <p class="about-section-kicker text-xs font-bold tracking-widest text-wine uppercase">THE PEOPLE BEHIND THE STORIES</p>
                        <h2 id="leadership-title" class="font-display text-2xl sm:text-3xl font-extrabold text-stone-900 mt-1">Publication Officers</h2>
                        <p class="text-xs sm:text-sm text-stone-500 mt-1">The executive board responsible for the leadership, administration, and editorial direction of The Lens.</p>
                    </div>
                    <router-link class="about-outline-link group inline-flex items-center gap-2 text-xs font-bold text-wine border border-wine/40 px-3.5 py-2 rounded-lg hover:bg-rose-50 hover:border-wine transition-all self-start sm:self-auto" to="/members">
                        <span>See all members</span>
                        <i class="fa-solid fa-arrow-right text-[11px] transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true"></i>
                    </router-link>
                </div>

                <!-- Loading Skeleton -->
                <div v-if="loadingOfficers" class="people-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5" aria-label="Loading officers">
                    <div v-for="n in 8" :key="n" class="border border-stone-100 rounded-2xl p-5 bg-white animate-pulse text-center">
                        <div class="w-24 h-24 mx-auto rounded-full bg-stone-100 mb-3.5"></div>
                        <div class="h-3 w-1/2 mx-auto bg-stone-100 rounded mb-2"></div>
                        <div class="h-4 w-3/4 mx-auto bg-stone-200 rounded"></div>
                    </div>
                </div>

                <!-- Live Officers Grid (Circular Profile Cards -> /author/:id) -->
                <div v-else-if="officers.length > 0" id="executive-grid" class="people-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                    <component
                        :is="officer.id ? 'router-link' : 'article'"
                        v-for="(officer, idx) in officers"
                        :key="officer.id || idx"
                        :to="officer.id ? `/author/${officer.id}` : undefined"
                        class="group border border-stone-200/80 hover:border-wine/45 rounded-2xl bg-white p-5 text-center transition-all duration-200 hover:-translate-y-1 hover:shadow-md flex flex-col items-center justify-between"
                        :class="{ 'cursor-pointer': Boolean(officer.id) }"
                    >
                        <div class="w-full flex flex-col items-center">
                            <!-- Circular Avatar -->
                            <div class="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden mb-3.5 border-2 border-[#e9dde2] group-hover:border-wine/50 bg-[#f8edf1] flex items-center justify-center transition-colors shadow-xs">
                                <img
                                    v-if="officer.profile_picture_url && !officer._imgFailed"
                                    class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                    :src="officer.profile_picture_url"
                                    :alt="officer.name + ' - ' + officer.role"
                                    loading="lazy"
                                    @error="handleImageError(officer)"
                                >
                                <span v-else class="font-serif font-bold text-xl sm:text-2xl tracking-wider text-wine">
                                    {{ getInitials(officer.name) }}
                                </span>
                            </div>

                            <!-- Officer Role & Name -->
                            <p class="text-[10px] font-bold text-wine uppercase tracking-wider mb-1 line-clamp-1">
                                {{ officer.role }}
                            </p>
                            <h3 class="font-display font-bold text-stone-900 group-hover:text-wine text-sm sm:text-base leading-snug line-clamp-2 transition-colors">
                                {{ officer.name }}
                            </h3>
                        </div>

                        <span
                            v-if="officer.id"
                            class="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-stone-400 group-hover:text-wine transition-colors"
                        >
                            <span>View profile</span>
                            <i class="fa-solid fa-arrow-right text-[9px] transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true"></i>
                        </span>
                    </component>
                </div>

                <!-- Empty State -->
                <div v-else class="text-center py-12 border border-dashed border-stone-200 rounded-xl bg-stone-50/60 p-6">
                    <i class="fa-solid fa-user-group text-stone-300 text-3xl mb-3" aria-hidden="true"></i>
                    <p class="font-display font-bold text-stone-700 text-base mb-1">Officer Directory Updating</p>
                    <p class="text-xs text-stone-500 max-w-md mx-auto">Publication officers for the current academic term are being synchronized with the directory.</p>
                </div>
            </section>

            <!-- 4. Financial Records & Documents (Live Google Docs per School Year) -->
            <section id="transparency-section" class="about-documents-section editorial-reveal mb-16 pt-8 editorial-hairline" aria-labelledby="documents-title">
                <span id="documents" class="sr-only">Financial Records &amp; Documents</span>

                <!-- Clean Stacked Header -->
                <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                    <div class="about-section-heading">
                        <p class="about-section-kicker text-xs font-bold tracking-widest text-wine uppercase mb-1">FINANCIAL TRANSPARENCY</p>
                        <h2 id="documents-title" class="font-display text-2xl sm:text-3xl font-extrabold text-stone-900">Financial Records &amp; Documents</h2>
                        <p class="about-section-lead text-xs sm:text-sm text-stone-600 mt-1 max-w-2xl">
                            Official financial transparency reports of The Lens Publication, organized by school year.
                        </p>
                    </div>

                    <router-link
                        v-if="hasMoreTransparencyRecords"
                        to="/financial-reports"
                        class="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#571525]/35 bg-white hover:bg-[#571525] text-[#571525] hover:text-white text-xs font-bold transition-all duration-150 shrink-0"
                    >
                        <span>View all financial reports</span>
                        <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
                    </router-link>
                </div>

                <!-- Loading State -->
                <div v-if="loadingTransparency" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div v-for="n in 2" :key="n" class="rounded-2xl border border-stone-200 bg-white p-6 animate-pulse">
                        <div class="h-4 w-24 bg-stone-200 rounded mb-4"></div>
                        <div class="h-6 w-3/4 bg-stone-200 rounded mb-3"></div>
                        <div class="h-4 w-2/3 bg-stone-100 rounded mb-6"></div>
                        <div class="grid grid-cols-3 gap-2">
                            <div class="h-9 bg-stone-200 rounded-lg"></div>
                            <div class="h-9 bg-stone-100 rounded-lg"></div>
                            <div class="h-9 bg-stone-100 rounded-lg"></div>
                        </div>
                    </div>
                </div>

                <!-- Empty State -->
                <div
                    v-else-if="displayedTransparencyRecords.length === 0"
                    class="text-center py-12 px-6 border border-dashed border-stone-300 rounded-2xl bg-stone-50/70"
                >
                    <div class="w-12 h-12 mx-auto mb-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-wine text-lg">
                        <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                    </div>
                    <h3 class="font-display font-bold text-stone-900 text-base mb-1">
                        No Financial Transparency Reports Yet
                    </h3>
                    <p class="text-xs text-stone-600 max-w-md mx-auto">
                        Published school-year financial reports will appear here once uploaded.
                    </p>
                </div>

                <!-- Minimalist 2-per-line School Year Cards (Max 4 on About) -->
                <div v-else>
                    <div
                        id="document-library-grid"
                        class="grid grid-cols-1 md:grid-cols-2 gap-6"
                    >
                        <article
                            v-for="doc in displayedTransparencyRecords"
                            :key="doc.id"
                            class="document-card border border-stone-200/90 hover:border-wine/40 rounded-2xl bg-white overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg flex flex-col justify-between"
                            :data-document-id="doc.id"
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

                                    <h3 class="font-display font-bold text-lg text-stone-900 mb-2 leading-snug">
                                        {{ doc.title }}
                                    </h3>

                                    <p class="text-xs text-stone-600">
                                        Managed by the publication treasurer and editors
                                    </p>
                                </div>

                                <!-- Action Buttons: View | Open with Docs | Download -->
                                <div class="grid grid-cols-3 gap-2 pt-4 border-t border-stone-100">
                                    <button
                                        type="button"
                                        aria-label="View financial report"
                                        title="View"
                                        class="h-10 sm:h-auto sm:py-2.5 px-2.5 bg-[#571525] hover:bg-[#400817] text-white text-xs font-bold rounded-lg transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                        @click="openPreview(doc)"
                                    >
                                        <i class="fa-regular fa-eye text-sm sm:text-xs" aria-hidden="true"></i>
                                        <span class="hidden sm:inline">View</span>
                                    </button>

                                    <a
                                        :href="getDocLinks(doc).openUrl"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label="Open with Google Docs"
                                        title="Open with Docs"
                                        class="h-10 sm:h-auto sm:py-2.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-[#1967d2] border border-blue-200 hover:border-blue-300 text-xs font-bold rounded-lg transition-all duration-150 hover:-translate-y-0.5 inline-flex items-center justify-center gap-1.5 text-center"
                                    >
                                        <i class="fa-solid fa-arrow-up-right-from-square text-sm sm:text-[11px]" aria-hidden="true"></i>
                                        <span class="hidden sm:inline">Open with Docs</span>
                                    </a>

                                    <a
                                        v-if="getDocLinks(doc).downloadUrl"
                                        :href="getDocLinks(doc).downloadUrl"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label="Download PDF"
                                        title="Download"
                                        class="h-10 sm:h-auto sm:py-2.5 px-2.5 bg-white hover:bg-rose-50 text-[#571525] border border-[#571525]/35 hover:border-[#571525] text-xs font-bold rounded-lg transition-all duration-150 hover:-translate-y-0.5 inline-flex items-center justify-center gap-1.5"
                                    >
                                        <i class="fa-solid fa-download text-sm sm:text-xs" aria-hidden="true"></i>
                                        <span class="hidden sm:inline">Download</span>
                                    </a>
                                    <button
                                        v-else
                                        type="button"
                                        disabled
                                        aria-label="PDF export unavailable"
                                        title="PDF export unavailable for published-web links; use View or Open with Docs."
                                        class="h-10 sm:h-auto sm:py-2.5 px-2.5 bg-stone-100 text-stone-400 border border-stone-200 text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                                    >
                                        <i class="fa-solid fa-download text-sm sm:text-xs" aria-hidden="true"></i>
                                        <span class="hidden sm:inline">PDF N/A</span>
                                    </button>
                                </div>
                            </div>
                        </article>
                    </div>

                    <div v-if="hasMoreTransparencyRecords" class="mt-8 flex justify-center sm:hidden">
                        <router-link
                            to="/financial-reports"
                            class="px-5 py-2.5 rounded-full border border-[#571525]/35 bg-white hover:bg-[#571525] text-[#571525] hover:text-white text-xs font-bold transition-all duration-200 inline-flex items-center gap-2 shadow-xs"
                        >
                            <span>View all financial reports ({{ sortedTransparencyRecords.length }})</span>
                            <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true"></i>
                        </router-link>
                    </div>
                </div>
            </section>

            <!-- 5. Google Docs View Modal -->
            <div
                v-if="previewDoc"
                class="fixed inset-0 z-[1400] flex items-stretch justify-stretch bg-white transition-all"
                role="dialog"
                aria-modal="true"
                :aria-label="previewDoc.title + ' Preview'"
                @click.self="closePreview"
            >
                <div class="bg-white w-screen h-[100dvh] overflow-hidden flex flex-col">
                    <div class="relative px-4 sm:px-6 py-3.5 pr-14 sm:pr-6 border-b border-stone-200 flex flex-wrap items-start sm:items-center justify-between gap-3 sm:gap-4 bg-stone-50 shrink-0">
                        <div class="min-w-0 flex-1 basis-full sm:basis-auto">
                            <span class="inline-block px-2.5 py-0.5 rounded-full bg-[#571525] text-white text-[10px] font-bold uppercase tracking-wider mb-2.5">
                                S.Y. {{ previewDoc.school_year }}
                            </span>
                            <h3 class="font-display font-extrabold text-base sm:text-xl text-stone-900 leading-snug">{{ previewDoc.title }}</h3>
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
                        </div>

                        <button
                            type="button"
                            class="absolute top-3.5 right-4 sm:static w-8 h-8 sm:ml-1 rounded-lg border border-transparent text-stone-500 flex items-center justify-center hover:bg-rose-50 hover:border-rose-200 hover:text-[#571525] hover:rotate-90 transition-all duration-200 cursor-pointer shrink-0"
                            aria-label="Close dialog"
                            @click="closePreview"
                        >
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>

                    <div class="flex-1 min-h-0 bg-stone-100 p-2 sm:p-4 overflow-hidden">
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
