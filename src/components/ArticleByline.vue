<script setup>
import { computed } from 'vue';

const props = defineProps({
    article: {
        type: Object,
        required: true,
    },
    extraClass: {
        type: String,
        default: '',
    },
});

const authorsList = computed(() => {
    const art = props.article || {};
    if (Array.isArray(art.authors) && art.authors.length > 0) {
        return art.authors
            .filter((a) => a && (a.name || a.full_name))
            .map((a) => ({
                id: a.id ?? null,
                name: String(a.name || a.full_name).trim(),
            }));
    }
    if (art.author && typeof art.author === 'object' && art.author.name) {
        return [{ id: art.author.id ?? null, name: String(art.author.name).trim() }];
    }
    if (typeof art.author === 'string' && art.author.trim()) {
        return [{ id: art.authorId ?? null, name: art.author.trim() }];
    }
    return [];
});

const fullBylineTooltip = computed(() => {
    if (authorsList.value.length === 0) return 'By The Lens Staff';
    const names = authorsList.value.map((a) => a.name);
    if (names.length === 1) return `By ${names[0]}`;
    if (names.length === 2) return `By ${names[0]} & ${names[1]}`;
    return `By ${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`;
});
</script>

<template>
    <p class="article-byline" :class="extraClass" :title="fullBylineTooltip">
        <i class="fa-solid fa-pen-nib shrink-0" aria-hidden="true"></i>
        <span class="article-byline-text">
            <span>By </span>
            <template v-if="authorsList.length > 0">
                <template v-for="(author, idx) in authorsList" :key="author.id || author.name || idx">
                    <span v-if="idx > 0" class="byline-sep">{{ idx === authorsList.length - 1 ? (authorsList.length === 2 ? ' & ' : ', & ') : ', ' }}</span>
                    <router-link
                        v-if="author.id"
                        class="author-profile-link"
                        :to="'/author/' + author.id"
                        @click.stop
                    >{{ author.name }}</router-link>
                    <span v-else class="author-name-label">{{ author.name }}</span>
                </template>
            </template>
            <strong v-else class="author-name-label">The Lens Staff</strong>
        </span>
    </p>
</template>
