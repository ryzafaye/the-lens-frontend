<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore, currentUser } from '../stores/auth.js';
import { useSavedArticles } from '../composables/useSavedArticles.js';
import { resolveHomeRouteForRole } from '../utils/permissions.js';
import LensDropdown from '../components/LensDropdown.vue';
const logoImg = '/images/logo.jpg';

const searchSortOptions = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
    { value: 'popular', label: 'Most Viewed' },
    { value: 'az', label: 'A-Z' },
];

const searchCategoryOptions = [
    { value: 'All', label: 'All categories' },
    { value: 'News', label: 'News' },
    { value: 'Feature', label: 'Feature' },
    { value: 'Opinion', label: 'Opinion' },
    { value: 'Science & Technology', label: 'Sci-Tech' },
    { value: 'Literature', label: 'Literature' },
];

const searchDateOptions = [
    { value: 'any', label: 'Any date' },
    { value: 'today', label: 'Today' },
    { value: 'this_week', label: 'This week' },
    { value: 'choose', label: 'Choose date' },
];

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const { totalSavedCount } = useSavedArticles();

const isArchivesRoute = computed(() => ['/archive', '/archives'].includes(route?.path || ''));

// Compute member dashboard route if logged in
const dashboardRoute = computed(() => {
    if (!authStore.isAuthenticated) return '/login';
    return resolveHomeRouteForRole(authStore.currentRole || currentUser.role || '');
});

// Current formatted date
const currentDate = computed(() => {
    return new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
    }).format(new Date());
});

// Mobile Navigation & Search State
const isMobileNavOpen = ref(false);
const isMobileSearchOpen = ref(false);
const searchInputRef = ref(null);

function toggleMobileNav(open) {
    isMobileNavOpen.value = open !== undefined ? open : !isMobileNavOpen.value;
    if (isMobileNavOpen.value) {
        isMobileSearchOpen.value = false;
        isFilterOpen.value = false;
    }
    if (typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = isMobileNavOpen.value ? 'hidden' : '';
    }
}

function toggleMobileSearch(open) {
    if (isArchivesRoute.value) return;
    isMobileSearchOpen.value = open !== undefined ? open : !isMobileSearchOpen.value;
    if (isMobileSearchOpen.value) {
        if (isMobileNavOpen.value) toggleMobileNav(false);
        nextTick(() => {
            searchInputRef.value?.focus?.();
        });
    } else {
        isFilterOpen.value = false;
    }
}

// Search & Filter State
const searchQuery = ref(route?.query?.q || '');
const sortBy = ref(route?.query?.sort || 'newest');
const categoryFilter = ref(route?.query?.category || 'All');
const dateType = ref(route?.query?.dateType || 'any');
const dateValue = ref(route?.query?.dateValue || '');
const isFilterOpen = ref(false);

const hasActiveFilters = computed(() => {
    return (
        (sortBy.value && sortBy.value !== 'newest') ||
        (categoryFilter.value && categoryFilter.value !== 'All') ||
        (dateType.value && dateType.value !== 'any')
    );
});

function toggleFilterDropdown() {
    isFilterOpen.value = !isFilterOpen.value;
}

function closeFilterDropdown() {
    isFilterOpen.value = false;
}

function clearFilters() {
    sortBy.value = 'newest';
    categoryFilter.value = 'All';
    dateType.value = 'any';
    dateValue.value = '';
}

function submitSearch() {
    if (isArchivesRoute.value) return;
    const query = {};
    if (searchQuery.value && searchQuery.value.trim()) query.q = searchQuery.value.trim();
    if (sortBy.value && sortBy.value !== 'newest') query.sort = sortBy.value;
    if (categoryFilter.value && categoryFilter.value !== 'All') query.category = categoryFilter.value;
    if (dateType.value && dateType !== 'any') query.dateType = dateType.value;
    if (dateType.value === 'choose' && dateValue.value) query.dateValue = dateValue.value;

    closeFilterDropdown();
    isMobileSearchOpen.value = false;
    toggleMobileNav(false);
    router.push({ path: '/search', query });
}

// Click outside & Escape handler for filter dropdown, mobile search tray, and mobile drawer
function handleDocumentClick(e) {
    const filterShell = document.getElementById('global-search-shell');
    const searchBtn = document.getElementById('mobile-search-btn');
    if (filterShell && !filterShell.contains(e.target) && (!searchBtn || !searchBtn.contains(e.target))) {
        isFilterOpen.value = false;
        if (isMobileSearchOpen.value) {
            isMobileSearchOpen.value = false;
        }
    }
}

function handleKeydown(e) {
    if (e.key === 'Escape') {
        if (isFilterOpen.value) isFilterOpen.value = false;
        if (isMobileSearchOpen.value) isMobileSearchOpen.value = false;
        if (isMobileNavOpen.value) toggleMobileNav(false);
    }
}

onMounted(() => {
    if (typeof document !== 'undefined') {
        document.addEventListener('click', handleDocumentClick);
        document.addEventListener('keydown', handleKeydown);
    }
});

onUnmounted(() => {
    if (typeof document !== 'undefined') {
        document.removeEventListener('click', handleDocumentClick);
        document.removeEventListener('keydown', handleKeydown);
        if (document.body) {
            document.body.style.overflow = '';
        }
    }
});

// Sync search & filter controls when route query changes
watch(() => route?.query, (q) => {
    if (!q) return;
    if ((route?.path || '') === '/search') {
        searchQuery.value = q.q || '';
        sortBy.value = q.sort || 'newest';
        categoryFilter.value = q.category || 'All';
        dateType.value = q.dateType || 'any';
        dateValue.value = q.dateValue || '';
    } else if (!q.q) {
        searchQuery.value = '';
    }
});

// Close mobile nav & search tray on route change
watch(() => route?.path, () => {
    toggleMobileNav(false);
    isMobileSearchOpen.value = false;
    isFilterOpen.value = false;
});
</script>

<template>
    <div class="public-site-shell bg-white text-stone-900 font-body antialiased min-h-screen flex flex-col overflow-x-clip">
        <!-- Site Header -->
        <header id="header-container" class="site-header w-full font-body border-b border-stone-200 shadow-sm bg-white" :class="{ 'is-archives-route': isArchivesRoute }">
            <!-- Top Bar -->
            <div class="top-bar">
                <div class="top-bar-inner">
                    <div class="top-bar-details">
                        <span class="top-bar-item date-item">
                            <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                            <time id="current-date">{{ currentDate }}</time>
                        </span>
                        <span class="top-bar-divider campus-divider" aria-hidden="true">|</span>
                        <span class="campus-name">
                            <i class="fa-solid fa-graduation-cap campus-icon" aria-hidden="true"></i>
                            <span>Polytechnic University of the Philippines – Biñan Campus</span>
                        </span>
                    </div>
                    <div class="top-bar-actions">
                        <a class="instagram-link" href="https://www.instagram.com/thelenspupbc?jplx=cm84cmxwMTlqaXNo" target="_blank" rel="noopener noreferrer" aria-label="The Lens Publication on Instagram" title="The Lens on Instagram">
                            <i class="fa-brands fa-instagram" aria-hidden="true"></i>
                        </a>
                        <a class="facebook-link" href="https://www.facebook.com/profile.php?id=61560889387183" target="_blank" rel="noopener noreferrer" aria-label="The Lens Publication on Facebook" title="The Lens on Facebook">
                            <i class="fa-brands fa-facebook-f" aria-hidden="true"></i>
                        </a>
                        <a class="email-link" href="mailto:thelenspublicationpupbc@gmail.com" aria-label="Email The Lens Publication" title="The Lens email">
                            <i class="fa-regular fa-envelope" aria-hidden="true"></i>
                        </a>
                        <span class="top-bar-divider login-divider" aria-hidden="true">|</span>
                        <router-link :to="authStore.isAuthenticated ? dashboardRoute : '/login'" id="member-login-btn" class="member-login-btn">
                            <i :class="authStore.isAuthenticated ? 'fa-solid fa-gauge' : 'fa-regular fa-user'" aria-hidden="true"></i>
                            <span>{{ authStore.isAuthenticated ? 'Back to Dashboard' : 'Login as a Member' }}</span>
                        </router-link>
                    </div>
                </div>
            </div>

            <!-- Brand & Search Row -->
            <div class="brand-search-row">
                <button id="menu-button" class="mobile-menu-button" type="button" aria-label="Open navigation" :aria-expanded="isMobileNavOpen" @click="toggleMobileNav()">
                    <i class="fa-solid fa-bars" aria-hidden="true"></i>
                </button>

                <router-link to="/" class="brand-lockup" aria-label="The Lens home">
                    <img :src="logoImg" alt="The Lens logo" class="site-logo">
                    <span class="brand-copy">
                        <span class="brand-name">THE LENS</span>
                        <span class="brand-tagline">Basta Lente, Abante!</span>
                    </span>
                </router-link>

                <!-- Mobile Search Toggle Button (aligned right with logo) -->
                <button
                    v-if="!isArchivesRoute"
                    id="mobile-search-btn"
                    type="button"
                    class="mobile-search-trigger"
                    :class="{ 'is-active': isMobileSearchOpen }"
                    :aria-label="isMobileSearchOpen ? 'Close search' : 'Search articles'"
                    :aria-expanded="isMobileSearchOpen"
                    aria-controls="global-search-shell"
                    @click.stop="toggleMobileSearch()"
                >
                    <i :class="isMobileSearchOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-magnifying-glass'" aria-hidden="true"></i>
                    <span v-if="hasActiveFilters && !isMobileSearchOpen" class="mobile-filter-dot" aria-hidden="true"></span>
                </button>

                <!-- Search Bar & Dropdown (always visible on desktop; expandable tray on mobile) -->
                <div v-if="!isArchivesRoute" class="search-shell" :class="{ 'is-mobile-open': isMobileSearchOpen }" id="global-search-shell">
                    <form id="search-form" class="search-form" role="search" @submit.prevent="submitSearch">
                        <i class="fa-solid fa-magnifying-glass search-leading-icon" aria-hidden="true"></i>
                        <input
                            ref="searchInputRef"
                            type="search"
                            id="search-input"
                            v-model="searchQuery"
                            class="search-input"
                            placeholder="Search articles, authors, or topics…"
                            aria-label="Search articles and authors"
                            autocomplete="off"
                        >
                        <button
                            type="button"
                            id="sort-filter-btn"
                            class="sort-filter-btn"
                            :class="{ 'has-active-filters': hasActiveFilters }"
                            :aria-expanded="isFilterOpen"
                            aria-controls="filter-dropdown"
                            @click.stop="toggleFilterDropdown"
                        >
                            <i class="fa-solid fa-sliders" aria-hidden="true"></i>
                            <span>Sort &amp; Filter</span>
                            <span v-if="hasActiveFilters" class="filter-active-dot" aria-hidden="true"></span>
                            <i class="fa-solid fa-chevron-down filter-chevron" aria-hidden="true"></i>
                        </button>

                        <!-- Filter Dropdown Panel -->
                        <div id="filter-dropdown" class="filter-dropdown" :class="{ hidden: !isFilterOpen }" @click.stop>
                            <div class="filter-panel-heading">
                                <span>Sort &amp; Filter</span>
                                <button type="button" id="close-filter-btn" class="icon-button" aria-label="Close filters" @click="closeFilterDropdown">
                                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                </button>
                            </div>
                            <div class="filter-grid">
                                <div class="filter-field">
                                    <label>Sort by</label>
                                    <LensDropdown
                                        v-model="sortBy"
                                        :options="searchSortOptions"
                                        placeholder="Newest"
                                        :searchable="false"
                                        aria-label="Sort search results"
                                    />
                                </div>
                                <div class="filter-field">
                                    <label>Category</label>
                                    <LensDropdown
                                        v-model="categoryFilter"
                                        :options="searchCategoryOptions"
                                        placeholder="All categories"
                                        :searchable="false"
                                        aria-label="Filter search by category"
                                    />
                                </div>
                                <div class="filter-field filter-date-field">
                                    <label>Published date</label>
                                    <div class="published-date-controls" :class="{ 'is-choose-mode': dateType === 'choose' }">
                                        <LensDropdown
                                            v-model="dateType"
                                            :options="searchDateOptions"
                                            placeholder="Any date"
                                            :searchable="false"
                                            aria-label="Filter by published date"
                                        />
                                        <input
                                            v-show="dateType === 'choose'"
                                            type="date"
                                            id="date-filter-value"
                                            v-model="dateValue"
                                            class="archive-select date-picker-input"
                                            aria-label="Choose published date"
                                        >
                                    </div>
                                </div>
                            </div>
                            <div class="filter-panel-footer">
                                <button type="button" id="clear-filters-btn" class="clear-filters-btn" @click="clearFilters">Clear filters</button>
                                <button type="submit" class="apply-filters-btn">
                                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> Apply
                                </button>
                            </div>
                        </div>
                    </form>
                </div>

                <!-- Utility links -->
                <div class="header-utility-links" aria-label="Publication links">
                    <router-link to="/saved" class="header-utility-link" :class="{ 'is-active': route?.path === '/saved' || route?.path === '/favorites' }" data-header-action="saved">
                        <i :class="totalSavedCount > 0 ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark'" aria-hidden="true"></i>
                        <span>Saved</span>
                    </router-link>
                    <router-link to="/about" class="header-utility-link" :class="{ 'is-active': route?.path === '/about' }" data-header-action="about-us">
                        <i class="fa-regular fa-circle-question" aria-hidden="true"></i>
                        <span>About Us</span>
                    </router-link>
                    <router-link to="/feedback" class="header-utility-link" :class="{ 'is-active': route?.path === '/feedback' }" data-header-action="send-feedback">
                        <i class="fa-regular fa-paper-plane" aria-hidden="true"></i>
                        <span>Send Feedback</span>
                    </router-link>
                </div>
            </div>

            <!-- Mobile Navigation Backdrop -->
            <div
                class="mobile-nav-backdrop"
                id="mobile-nav-backdrop"
                :class="{ 'is-visible': isMobileNavOpen }"
                aria-hidden="true"
                @click="toggleMobileNav(false)"
            ></div>

            <!-- Navigation Bar -->
            <nav class="navigation" id="navigation" :class="{ 'is-open': isMobileNavOpen }" aria-label="Main navigation">
                <div class="navigation-inner">
                    <div class="mobile-nav-top">
                        <span>Explore The Lens</span>
                        <button type="button" id="close-nav-btn" aria-label="Close navigation" @click="toggleMobileNav(false)">
                            <span class="close-glyph" aria-hidden="true">×</span>
                        </button>
                    </div>
                    <ul class="nav-list">
                        <li>
                            <router-link to="/" class="nav-link" :class="{ 'is-active': (route?.path || '') === '/' }">Home</router-link>
                        </li>
                        <li>
                            <router-link to="/category/latest" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/latest') || route?.path === '/latest' }">Latest</router-link>
                        </li>
                        <li>
                            <router-link to="/category/news" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/news') || route?.path === '/news' }">News</router-link>
                        </li>
                        <li>
                            <router-link to="/category/feature" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/feature') || route?.path === '/features' }">Feature</router-link>
                        </li>
                        <li>
                            <router-link to="/category/opinion" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/opinion') || route?.path === '/opinion' }">Opinion</router-link>
                        </li>
                        <li>
                            <router-link to="/category/science-technology" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/science') || route?.path === '/science' }">Sci-Tech</router-link>
                        </li>
                        <li>
                            <router-link to="/category/literature" class="nav-link" :class="{ 'is-active': (route?.path || '').includes('/category/literature') || route?.path === '/literature' }">Literature</router-link>
                        </li>
                        <li>
                            <router-link to="/archive" class="nav-link" :class="{ 'is-active': isArchivesRoute }">Archives</router-link>
                        </li>
                        <li class="mobile-only-nav-item">
                            <router-link to="/saved" class="nav-link" :class="{ 'is-active': route?.path === '/saved' || route?.path === '/favorites' }">
                                <span>Saved</span>
                            </router-link>
                        </li>
                        <li class="mobile-only-nav-item">
                            <router-link to="/about" class="nav-link" :class="{ 'is-active': route?.path === '/about' }">About Us</router-link>
                        </li>
                        <li class="mobile-only-nav-item">
                            <router-link to="/feedback" class="nav-link" :class="{ 'is-active': route?.path === '/feedback' }"><span>Send Feedback</span></router-link>
                        </li>
                    </ul>
                    <div class="mobile-nav-socials" aria-label="Publication contact links">
                        <span class="mobile-nav-visit-label">Visit:</span>
                        <div class="mobile-nav-social-icons">
                            <a href="https://www.instagram.com/thelenspupbc?jplx=cm84cmxwMTlqaXNo" target="_blank" rel="noopener noreferrer" aria-label="Visit Instagram" title="Instagram">
                                <i class="fa-brands fa-instagram" aria-hidden="true"></i>
                            </a>
                            <a href="https://www.facebook.com/profile.php?id=61560889387183" target="_blank" rel="noopener noreferrer" aria-label="Visit Facebook Page" title="Facebook">
                                <i class="fa-brands fa-facebook-f" aria-hidden="true"></i>
                            </a>
                            <a href="mailto:thelenspublicationpupbc@gmail.com" aria-label="Email The Lens" title="Email The Lens">
                                <i class="fa-regular fa-envelope" aria-hidden="true"></i>
                            </a>
                        </div>
                    </div>
                    <div class="mobile-nav-account">
                        <router-link :to="authStore.isAuthenticated ? dashboardRoute : '/login'" class="mobile-nav-login-btn">
                            <i :class="authStore.isAuthenticated ? 'fa-solid fa-gauge' : 'fa-regular fa-user'" aria-hidden="true"></i>
                            <span>{{ authStore.isAuthenticated ? 'Back to Dashboard' : 'Login as a Member' }}</span>
                        </router-link>
                    </div>
                </div>
            </nav>
        </header>

        <!-- Main Content Area -->
        <main class="flex-grow">
            <slot />
        </main>

        <!-- Footer Container -->
        <footer id="footer-container" class="site-footer bg-[#1a050b] text-stone-300">
            <div class="footer-content max-w-7xl mx-auto px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
                <div class="footer-brand-column">
                    <router-link to="/" class="footer-brand-lockup flex items-center gap-3 mb-3">
                        <img :src="logoImg" alt="The Lens logo" class="footer-brand-logo w-10 h-10 rounded-full border border-rose-900/40">
                        <span>
                            <strong class="footer-brand-name block text-white font-serif tracking-wider">THE LENS</strong>
                            <span class="footer-brand-tagline text-xs text-rose-300 italic">Basta Lente, Abante!</span>
                        </span>
                    </router-link>
                    <p class="footer-description text-xs text-white leading-relaxed">
                        The Official Student Journalism Body of Polytechnic University of the Philippines – Biñan Campus.
                    </p>
                </div>
                <div>
                    <h3 class="footer-heading text-sm font-semibold text-white uppercase tracking-wider mb-3">Explore</h3>
                    <div class="flex flex-col space-y-2 text-xs text-stone-400">
                        <router-link to="/category/news" class="footer-link hover:text-white transition-colors">News</router-link>
                        <router-link to="/category/feature" class="footer-link hover:text-white transition-colors">Feature</router-link>
                        <router-link to="/category/opinion" class="footer-link hover:text-white transition-colors">Opinion</router-link>
                        <router-link to="/category/science-technology" class="footer-link hover:text-white transition-colors">Sci-Tech</router-link>
                        <router-link to="/category/literature" class="footer-link hover:text-white transition-colors">Literature</router-link>
                    </div>
                </div>
                <div>
                    <h3 class="footer-heading text-sm font-semibold text-white uppercase tracking-wider mb-3">The Publication</h3>
                    <div class="flex flex-col space-y-2 text-xs text-stone-400">
                        <router-link to="/about" class="footer-link hover:text-white transition-colors">About The Lens</router-link>
                        <router-link to="/members" class="footer-link hover:text-white transition-colors">Our Members</router-link>
                        <router-link to="/about#documents" class="footer-link hover:text-white transition-colors">Financial Records &amp; Documents</router-link>
                        <router-link to="/archive" class="footer-link hover:text-white transition-colors">Article Archives</router-link>
                        <router-link to="/saved" class="footer-link hover:text-white transition-colors">Saved Articles</router-link>
                    </div>
                </div>
                <div id="footer-contact">
                    <h3 class="footer-heading text-sm font-semibold text-white uppercase tracking-wider mb-3">Contact &amp; Socials</h3>
                    <div class="flex flex-col space-y-2 text-xs text-stone-400">
                        <a href="https://www.instagram.com/thelenspupbc?jplx=cm84cmxwMTlqaXNo" target="_blank" rel="noopener noreferrer" class="footer-link hover:text-white transition-colors inline-flex items-center gap-2.5">
                            <i class="fa-brands fa-instagram text-rose-400 w-4 text-center shrink-0" aria-hidden="true"></i>
                            <span>Instagram</span>
                        </a>
                        <a href="https://www.facebook.com/profile.php?id=61560889387183" target="_blank" rel="noopener noreferrer" class="footer-link hover:text-white transition-colors inline-flex items-center gap-2.5">
                            <i class="fa-brands fa-facebook-f text-rose-400 w-4 text-center shrink-0" aria-hidden="true"></i>
                            <span>Facebook Page</span>
                        </a>
                        <a href="mailto:thelenspublicationpupbc@gmail.com" class="footer-link hover:text-white transition-colors inline-flex items-center gap-2.5">
                            <i class="fa-regular fa-envelope text-rose-400 w-4 text-center shrink-0" aria-hidden="true"></i>
                            <span>Email The Lens</span>
                        </a>
                    </div>
                </div>
            </div>
            <div class="footer-bottom border-t border-stone-800 text-center py-4 text-xs text-stone-500">
                <p>© <span id="copyright-year">{{ new Date().getFullYear() }}</span> The Lens. All rights reserved.</p>
            </div>
        </footer>
    </div>
</template>
