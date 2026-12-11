<script setup>
import { ref, computed, onMounted } from 'vue';
import PortalLayout from '../../layouts/PortalLayout.vue';
import LensDropdown from '../../components/LensDropdown.vue';
import MobileFilterPopover from '../../components/MobileFilterPopover.vue';
import { getOfficerFeedback, markOfficerFeedbackRead } from '../../services/api.js';
import { setOfficerFeedbackUnreadCount } from '../../composables/useSidebarPendingCounts.js';
import { currentUser } from '../../stores/auth.js';
import { getRolePermissions } from '../../utils/permissions.js';

const user = currentUser;
const sortOptions = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
];

// RBAC: President, Executive Vice President, Editor-in-Chief, Associate Editor-in-Chief ONLY
const canViewFeedback = computed(() => {
    return getRolePermissions(user?.role, user?.permissions).canViewFeedback;
});

// State
const isLoading = ref(true);
const isRefreshing = ref(false);
const feedbackList = ref([]);
const currentTab = ref('all'); // 'all' | 'unread'
const currentSort = ref('newest'); // 'newest' | 'oldest'
const searchQuery = ref('');
const openedMessageId = ref(null);

// Badges
const countAll = computed(() => feedbackList.value.length);
const countUnread = computed(() => feedbackList.value.filter(f => !f.isRead).length);

function getInitials(name) {
    if (!name) return '';
    return name
        .trim()
        .split(/\s+/)
        .map(n => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
}

const filteredList = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();

    const list = feedbackList.value.filter(item => {
        if (currentTab.value === 'unread' && item.isRead) return false;

        if (q) {
            const nameStr = (item.name || 'Anonymous Reader').toLowerCase();
            const emailStr = (item.email || '').toLowerCase();
            const subjStr = (item.subject || '').toLowerCase();
            const msgStr = (item.message || '').toLowerCase();
            return nameStr.includes(q) || emailStr.includes(q) || subjStr.includes(q) || msgStr.includes(q);
        }

        return true;
    });

    return list.slice().sort((a, b) => {
        const timeA = a.timestamp || new Date(a.date || 0).getTime() || 0;
        const timeB = b.timestamp || new Date(b.date || 0).getTime() || 0;
        return currentSort.value === 'newest' ? timeB - timeA : timeA - timeB;
    });
});

const openedIndex = computed(() => {
    if (openedMessageId.value === null) return -1;
    return filteredList.value.findIndex(f => String(f.id) === String(openedMessageId.value));
});

const activeMessage = computed(() => {
    if (openedIndex.value < 0) return null;
    return filteredList.value[openedIndex.value] || null;
});

async function markAsRead(item) {
    if (!item || item.isRead) return;
    item.isRead = true;
    setOfficerFeedbackUnreadCount(countUnread.value);
    try {
        await markOfficerFeedbackRead(item.id);
    } catch (err) {
        console.warn('Failed to mark feedback as read:', err);
    }
}

async function openMessage(item) {
    if (!item) return;
    openedMessageId.value = item.id;
    await markAsRead(item);
}

function closeMessage() {
    openedMessageId.value = null;
}

function navigateThread(offset) {
    const nextIdx = openedIndex.value + offset;
    if (nextIdx >= 0 && nextIdx < filteredList.value.length) {
        openMessage(filteredList.value[nextIdx]);
    }
}

async function loadFeedbacks(forceFresh = false) {
    if (feedbackList.value.length === 0) {
        isLoading.value = true;
    } else {
        isRefreshing.value = true;
    }
    try {
        const res = await getOfficerFeedback(forceFresh);
        if (res && Array.isArray(res.feedbacks)) {
            feedbackList.value = res.feedbacks;
        } else if (Array.isArray(res)) {
            feedbackList.value = res;
        }
        setOfficerFeedbackUnreadCount(countUnread.value);
    } catch (err) {
        console.error('Failed to load feedback messages:', err);
    } finally {
        isLoading.value = false;
        isRefreshing.value = false;
    }
}

onMounted(() => {
    loadFeedbacks();
});
</script>

<template>
    <PortalLayout>
        <main class="content-container">
            <div v-if="!canViewFeedback" class="card-panel text-center py-12">
                <i class="fa-solid fa-lock text-4xl text-[#700f2b] mb-4"></i>
                <h2 class="text-xl font-bold text-stone-800">Access Restricted</h2>
                <p class="text-stone-500 mt-2 max-w-md mx-auto text-sm">
                    This section is restricted to the President, Executive Vice President, Editor-in-Chief, and Associate Editor-in-Chief.
                </p>
                <router-link to="/officer/dashboard" class="btn-primary mt-6 inline-block">
                    Return to Dashboard
                </router-link>
            </div>

            <div v-else class="gmail-inbox-shell">
                <!-- Page Title -->
                <div class="gmail-page-head">
                    <h1 class="page-title">Feedback Inbox</h1>
                </div>

                <!-- Standard Portal Search & Sort Bar (Matches Manage Articles & Portal Pages) -->
                <div class="manage-controls-bar">
                    <div class="manage-search-box">
                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                        <input
                            v-model="searchQuery"
                            type="text"
                            placeholder="Search by sender name, subject, or message content..."
                            aria-label="Search feedback messages"
                        >
                        <button
                            v-if="searchQuery"
                            type="button"
                            class="gmail-clear-btn"
                            aria-label="Clear search"
                            @click="searchQuery = ''"
                        >
                            <i class="fa-solid fa-xmark"></i>
                        </button>

                        <MobileFilterPopover
                            title="Sort Messages"
                            aria-label="Sort feedback messages"
                            :active="currentSort !== 'newest'"
                            @reset="currentSort = 'newest'"
                        >
                            <div class="mfilter-field">
                                <label>Sort by</label>
                                <LensDropdown
                                    v-model="currentSort"
                                    :options="sortOptions"
                                    placeholder="Sort"
                                    :searchable="false"
                                    aria-label="Sort feedback messages"
                                />
                            </div>
                        </MobileFilterPopover>
                    </div>

                    <div class="feedback-sort-dropdown-wrap">
                        <LensDropdown
                            v-model="currentSort"
                            :options="sortOptions"
                            placeholder="Sort"
                            :searchable="false"
                            aria-label="Sort feedback messages"
                        />
                    </div>
                </div>

                <!-- Main Gmail Card Surface -->
                <div class="gmail-surface-card">
                    <!-- Gmail Category Tabs (Inbox / Unread) + Toolbar -->
                    <div v-if="!activeMessage" class="gmail-top-bar">
                        <div class="gmail-tabs" role="tablist">
                            <button
                                type="button"
                                class="gmail-tab"
                                :class="{ active: currentTab === 'all' }"
                                role="tab"
                                :aria-selected="currentTab === 'all'"
                                @click="currentTab = 'all'"
                            >
                                <i class="fa-solid fa-inbox"></i>
                                <span>Primary</span>
                                <span class="gmail-tab-badge">{{ countAll }}</span>
                            </button>
                            <button
                                type="button"
                                class="gmail-tab"
                                :class="{ active: currentTab === 'unread' }"
                                role="tab"
                                :aria-selected="currentTab === 'unread'"
                                @click="currentTab = 'unread'"
                            >
                                <i class="fa-regular fa-envelope"></i>
                                <span>Unread</span>
                                <span v-if="countUnread > 0" class="gmail-tab-badge unread-pill">{{ countUnread }} new</span>
                            </button>
                        </div>

                        <div class="gmail-toolbar-right">
                            <span class="gmail-counter-text" v-if="filteredList.length > 0">
                                1–{{ filteredList.length }} of {{ filteredList.length }}
                            </span>
                            <button
                                type="button"
                                class="gmail-icon-btn"
                                title="Refresh inbox"
                                aria-label="Refresh inbox"
                                :disabled="isRefreshing"
                                @click="loadFeedbacks(true)"
                            >
                                <i class="fa-solid fa-rotate-right" :class="{ 'fa-spin': isRefreshing }"></i>
                            </button>
                        </div>
                    </div>

                    <!-- Loading State -->
                    <div v-if="isLoading" class="gmail-state-box">
                        <i class="fa-solid fa-spinner fa-spin fa-2x" style="color: #5c0a18;"></i>
                        <p>Loading messages…</p>
                    </div>

                    <!-- Empty State -->
                    <div v-else-if="filteredList.length === 0" class="gmail-state-box">
                        <div class="gmail-empty-ico">
                            <i class="fa-regular fa-envelope-open"></i>
                        </div>
                        <h3>{{ feedbackList.length === 0 ? 'Your Feedback Inbox is empty' : 'No matching messages' }}</h3>
                        <p>{{ feedbackList.length === 0 ? 'Reader submissions will appear here when received.' : 'Try clearing your search or switching back to Primary.' }}</p>
                    </div>

                    <!-- Gmail Message List (Rows) -->
                    <div v-else-if="!activeMessage" class="gmail-rows-list" role="listbox" aria-label="Feedback inbox list">
                        <div
                            v-for="item in filteredList"
                            :key="item.id"
                            class="gmail-row"
                            :class="{ unread: !item.isRead, read: item.isRead }"
                            role="option"
                            tabindex="0"
                            @click="openMessage(item)"
                            @keydown.enter.prevent="openMessage(item)"
                        >
                            <div class="gmail-row-left">
                                <span class="gmail-unread-dot" :class="{ visible: !item.isRead }" aria-hidden="true"></span>
                                <div class="gmail-row-avatar" :class="{ anonymous: !item.name }">
                                    <i v-if="!item.name" class="fa-regular fa-user"></i>
                                    <span v-else>{{ getInitials(item.name) }}</span>
                                </div>
                                <span class="gmail-row-sender">
                                    {{ item.name || 'Anonymous Reader' }}
                                </span>
                            </div>

                            <div class="gmail-row-mid">
                                <span class="gmail-row-subject">{{ item.subject || 'Publication Feedback' }}</span>
                                <span class="gmail-row-dash"> — </span>
                                <span class="gmail-row-snippet">{{ item.message }}</span>
                            </div>

                            <div class="gmail-row-right">
                                <button
                                    v-if="!item.isRead"
                                    type="button"
                                    class="gmail-row-mark-btn"
                                    title="Mark as read"
                                    aria-label="Mark as read"
                                    @click.stop="markAsRead(item)"
                                >
                                    <i class="fa-regular fa-envelope-open"></i>
                                </button>
                                <span class="gmail-row-date">{{ item.date || 'Recent' }}</span>
                            </div>
                        </div>
                    </div>

                    <!-- Gmail Reading / Thread View -->
                    <div v-else class="gmail-thread-view">
                        <div class="gmail-thread-toolbar">
                            <div class="gmail-thread-toolbar-left">
                                <button type="button" class="gmail-back-btn" @click="closeMessage">
                                    <i class="fa-solid fa-arrow-left"></i>
                                    <span>Back to Inbox</span>
                                </button>
                                <span class="gmail-status-chip" :class="activeMessage.isRead ? 'is-read' : 'is-unread'">
                                    <i :class="activeMessage.isRead ? 'fa-regular fa-envelope-open' : 'fa-solid fa-envelope'"></i>
                                    {{ activeMessage.isRead ? 'Read' : 'Unread' }}
                                </span>
                            </div>

                            <div class="gmail-thread-nav">
                                <span class="gmail-counter-text">{{ openedIndex + 1 }} of {{ filteredList.length }}</span>
                                <button
                                    type="button"
                                    class="gmail-icon-btn"
                                    :disabled="openedIndex <= 0"
                                    title="Newer / Previous message"
                                    aria-label="Previous message"
                                    @click="navigateThread(-1)"
                                >
                                    <i class="fa-solid fa-chevron-left"></i>
                                </button>
                                <button
                                    type="button"
                                    class="gmail-icon-btn"
                                    :disabled="openedIndex >= filteredList.length - 1"
                                    title="Older / Next message"
                                    aria-label="Next message"
                                    @click="navigateThread(1)"
                                >
                                    <i class="fa-solid fa-chevron-right"></i>
                                </button>
                            </div>
                        </div>

                        <div class="gmail-thread-content">
                            <div class="gmail-thread-subject-row">
                                <h2 class="gmail-thread-subject">{{ activeMessage.subject || 'Publication Feedback' }}</h2>
                                <span class="gmail-label-pill">Inbox</span>
                            </div>

                            <div class="gmail-thread-sender-header">
                                <div class="gmail-sender-block">
                                    <div class="gmail-thread-avatar" :class="{ anonymous: !activeMessage.name }">
                                        <i v-if="!activeMessage.name" class="fa-regular fa-user"></i>
                                        <span v-else>{{ getInitials(activeMessage.name) }}</span>
                                    </div>
                                    <div class="gmail-sender-meta">
                                        <div class="gmail-sender-line">
                                            <strong>{{ activeMessage.name || 'Anonymous Reader' }}</strong>
                                            <span v-if="activeMessage.email" class="gmail-sender-email">&lt;{{ activeMessage.email }}&gt;</span>
                                        </div>
                                        <div class="gmail-recipient-line">to The Lens Editorial Board</div>
                                    </div>
                                </div>

                                <div class="gmail-thread-time-actions">
                                    <span class="gmail-thread-date">{{ activeMessage.fullDate || activeMessage.date || 'Recent' }}</span>
                                    <a
                                        v-if="activeMessage.email"
                                        :href="'mailto:' + activeMessage.email + '?subject=' + encodeURIComponent('Re: ' + (activeMessage.subject || 'Your Feedback to The Lens'))"
                                        class="gmail-reply-btn"
                                    >
                                        <i class="fa-solid fa-reply"></i>
                                        <span>Reply</span>
                                    </a>
                                </div>
                            </div>

                            <div class="gmail-thread-body">
                                <p>{{ activeMessage.message }}</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    </PortalLayout>
</template>

<style scoped>
.gmail-inbox-shell {
    max-width: 1200px;
    width: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
}

.gmail-page-head {
    margin: 0 0 14px 0;
}

.page-title {
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.75rem;
    font-weight: 700;
    color: #101828;
    line-height: 1.2;
    letter-spacing: -0.01em;
    margin: 0;
}

/* Standard Portal Search & Sort Bar */
.manage-controls-bar {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 18px;
    align-items: center;
}

.manage-search-box {
    position: relative;
    flex: 1;
    min-width: 240px;
    display: flex;
    align-items: center;
    gap: 10px;
    background: #ffffff;
    border: 1.5px solid #d0d5dd;
    border-radius: 10px;
    padding: 0 14px;
    color: #667085;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.manage-search-box:focus-within {
    border-color: #5c0a18;
    box-shadow: 0 0 0 3px rgba(92, 10, 24, 0.12);
}

.manage-search-box input {
    width: 100%;
    border: none;
    outline: none;
    padding: 10px 0;
    font-family: var(--font-sans, 'DM Sans', sans-serif);
    font-size: 0.88rem;
    color: #101828;
    background: transparent;
}

.gmail-clear-btn {
    border: none;
    background: transparent;
    color: #5f6368;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.gmail-clear-btn:hover {
    background: #f2f4f7;
    color: #101828;
}

.feedback-sort-dropdown-wrap {
    min-width: 150px;
}

/* Main Surface Card */
.gmail-surface-card {
    background: #ffffff;
    border: 1px solid #e0e3e7;
    border-radius: 16px;
    overflow: hidden;
    min-height: 540px;
    display: flex;
    flex-direction: column;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.04);
}

/* Gmail Category Tabs + Top Bar */
.gmail-top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #eceff3;
    padding-right: 16px;
    flex-wrap: wrap;
    gap: 8px;
}

.gmail-tabs {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    overflow: visible;
    white-space: nowrap;
    max-width: 100%;
    min-width: 0;
}

.gmail-tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 14px 24px;
    min-width: 150px;
    flex-shrink: 0;
    white-space: nowrap;
    background: transparent;
    border: none;
    font-family: var(--font-sans, 'DM Sans', sans-serif);
    font-size: 0.88rem;
    font-weight: 600;
    color: #5f6368;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
}

.gmail-tab:hover {
    background: #f8f9fa;
    color: #1f2937;
}

.gmail-tab.active {
    color: #5c0a18;
}

.gmail-tab.active::after {
    content: '';
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 0;
    height: 3px;
    border-radius: 3px 3px 0 0;
    background: #5c0a18;
}

.gmail-tab-badge {
    font-size: 0.72rem;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: #f1f3f4;
    color: #475467;
}

.gmail-tab-badge.unread-pill {
    background: #5c0a18;
    color: #ffffff;
}

.gmail-toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
}

.gmail-counter-text {
    font-size: 0.78rem;
    color: #5f6368;
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
}

.gmail-icon-btn {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: #444746;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
}

.gmail-icon-btn:hover:not(:disabled) {
    background: #f1f3f4;
    color: #5c0a18;
}

.gmail-icon-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
}

/* Loading & Empty States */
.gmail-state-box {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 64px 24px;
    text-align: center;
    color: #5f6368;
}

.gmail-empty-ico {
    width: 58px;
    height: 58px;
    border-radius: 50%;
    background: #fdf2f4;
    color: #5c0a18;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 1.5rem;
    margin-bottom: 14px;
}

.gmail-state-box h3 {
    margin: 0 0 6px;
    font-size: 1.05rem;
    font-weight: 700;
    color: #1f2937;
}

.gmail-state-box p {
    margin: 0;
    font-size: 0.86rem;
}

/* Gmail Rows */
.gmail-rows-list {
    display: flex;
    flex-direction: column;
}

.gmail-row {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr) auto;
    align-items: center;
    gap: 16px;
    padding: 12px 20px;
    border-bottom: 1px solid #eceff3;
    cursor: pointer;
    transition: background-color 0.12s ease, box-shadow 0.12s ease;
}

.gmail-row.unread {
    background: #ffffff;
}

.gmail-row.read {
    background: #f6f8fc;
}

.gmail-row:hover {
    position: relative;
    z-index: 2;
    box-shadow: inset 1px 0 0 #dadce0, inset -1px 0 0 #dadce0, 0 2px 6px rgba(60, 64, 67, 0.12);
}

.gmail-row-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.gmail-unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: transparent;
    flex-shrink: 0;
}

.gmail-unread-dot.visible {
    background: #5c0a18;
}

.gmail-row-avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: #f8eef2;
    color: #5c0a18;
    font-size: 0.72rem;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.gmail-row-avatar.anonymous {
    background: #eef1f6;
    color: #5f6368;
}

.gmail-row-sender {
    font-size: 0.88rem;
    color: #1f2937;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.gmail-row.unread .gmail-row-sender {
    font-weight: 700;
    color: #101828;
}

.gmail-row-mid {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.88rem;
    color: #5f6368;
}

.gmail-row-subject {
    color: #1f2937;
}

.gmail-row.unread .gmail-row-subject {
    font-weight: 700;
    color: #101828;
}

.gmail-row-dash,
.gmail-row-snippet {
    color: #5f6368;
    font-weight: 400;
}

.gmail-row-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    flex-shrink: 0;
}

.gmail-row-mark-btn {
    opacity: 0;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: #444746;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: opacity 0.12s ease, background-color 0.12s ease;
}

.gmail-row:hover .gmail-row-mark-btn {
    opacity: 1;
}

.gmail-row-mark-btn:hover {
    background: #e8eaed;
    color: #5c0a18;
}

.gmail-row-date {
    font-size: 0.78rem;
    color: #5f6368;
    white-space: nowrap;
}

.gmail-row.unread .gmail-row-date {
    font-weight: 700;
    color: #1f2937;
}

/* Gmail Thread View */
.gmail-thread-view {
    display: flex;
    flex-direction: column;
    flex: 1;
}

.gmail-thread-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 20px;
    border-bottom: 1px solid #eceff3;
    background: #ffffff;
}

.gmail-thread-toolbar-left {
    display: flex;
    align-items: center;
    gap: 12px;
}

.gmail-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    border-radius: 9999px;
    border: 1px solid #dadce0;
    background: #ffffff;
    font-size: 0.83rem;
    font-weight: 600;
    color: #3c4043;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gmail-back-btn:hover {
    background: #fdf2f4;
    border-color: #5c0a18;
    color: #5c0a18;
}

.gmail-status-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.74rem;
    font-weight: 700;
    padding: 3px 10px;
    border-radius: 9999px;
    white-space: nowrap;
    flex-shrink: 0;
}

.gmail-status-chip.is-read {
    background: #f1f3f4;
    color: #475467;
}

.gmail-status-chip.is-unread {
    background: #fdf2f4;
    color: #5c0a18;
}

.gmail-thread-nav {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.gmail-thread-content {
    padding: 28px 36px;
    display: flex;
    flex-direction: column;
    gap: 22px;
}

.gmail-thread-subject-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

.gmail-thread-subject {
    margin: 0;
    font-family: var(--font-heading, 'Merriweather', Georgia, serif);
    font-size: 1.45rem;
    font-weight: 700;
    color: #1f1f1f;
    line-height: 1.3;
}

.gmail-label-pill {
    font-size: 0.72rem;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 4px;
    background: #f1f3f4;
    color: #444746;
}

.gmail-thread-sender-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
}

.gmail-sender-block {
    display: flex;
    align-items: center;
    gap: 14px;
}

.gmail-thread-avatar {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: #5c0a18;
    color: #ffffff;
    font-size: 0.92rem;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.gmail-thread-avatar.anonymous {
    background: #eef1f6;
    color: #5f6368;
}

.gmail-sender-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.gmail-sender-line {
    font-size: 0.94rem;
    color: #1f1f1f;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}

.gmail-sender-email {
    font-size: 0.82rem;
    color: #5f6368;
    font-weight: 400;
}

.gmail-recipient-line {
    font-size: 0.78rem;
    color: #5f6368;
}

.gmail-thread-time-actions {
    display: flex;
    align-items: center;
    gap: 12px;
}

.gmail-thread-date {
    font-size: 0.80rem;
    color: #5f6368;
}

.gmail-reply-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 14px;
    border-radius: 9999px;
    background: #5c0a18;
    color: #ffffff;
    font-size: 0.82rem;
    font-weight: 600;
    text-decoration: none;
    transition: background-color 0.15s ease, transform 0.15s ease;
}

.gmail-reply-btn:hover {
    background: #780c1a;
    transform: translateY(-1px);
}

.gmail-thread-body {
    padding-left: 56px;
    max-width: 76ch;
    font-family: var(--font-sans, 'DM Sans', sans-serif);
    font-size: 0.98rem;
    line-height: 1.78;
    color: #1f2937;
}

.gmail-thread-body p {
    margin: 0;
    white-space: pre-wrap;
}

@media (max-width: 768px) {
    .manage-search-box {
        flex: 1 1 100%;
        min-width: 0;
        padding: 0 4px 0 12px;
        gap: 8px;
    }

    .feedback-sort-dropdown-wrap {
        display: none !important;
    }

    .gmail-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px 12px;
        padding: 12px 16px;
    }

    .gmail-row-left {
        grid-column: 1 / -1;
    }

    .gmail-row-mid {
        grid-column: 1 / -1;
        padding-left: 58px;
    }

    .gmail-row-right {
        grid-column: 1 / -1;
        padding-left: 58px;
        justify-content: flex-start;
    }

    .gmail-row-mark-btn {
        display: none;
    }

    .gmail-thread-content {
        padding: 20px 18px;
    }

    .gmail-thread-body {
        padding-left: 0;
    }

    .gmail-top-bar {
        padding-right: 0;
        gap: 0;
    }

    .gmail-tabs {
        width: 100%;
    }

    .gmail-tab {
        flex: 1 1 0;
        min-width: 0;
        justify-content: center;
        padding: 12px 8px;
        gap: 6px;
        font-size: 0.82rem;
    }

    .gmail-tab.active::after {
        left: 10px;
        right: 10px;
    }

    .gmail-tab-badge {
        padding: 2px 6px;
        font-size: 0.68rem;
    }

    .gmail-toolbar-right {
        width: 100%;
        justify-content: flex-end;
        padding: 8px 14px;
        border-top: 1px solid #eceff3;
    }

    .gmail-thread-view {
        position: fixed;
        inset: 0;
        z-index: 1200;
        background: #ffffff;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
    }

    .gmail-thread-toolbar {
        position: sticky;
        top: 0;
        z-index: 10;
        background: #ffffff;
        padding: 12px 14px;
        gap: 8px;
        flex-wrap: wrap;
    }

    .gmail-thread-toolbar-left {
        gap: 6px;
        min-width: 0;
    }

    .gmail-back-btn {
        padding: 6px 10px;
        font-size: 0.76rem;
        gap: 5px;
    }

    .gmail-status-chip {
        padding: 3px 8px;
        font-size: 0.70rem;
        gap: 4px;
    }

    .gmail-counter-text {
        font-size: 0.74rem;
    }

    .gmail-icon-btn {
        width: 28px;
        height: 28px;
    }
}
</style>
