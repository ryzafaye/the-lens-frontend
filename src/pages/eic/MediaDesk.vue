<script setup>
import EicLayout from '../../layouts/EicLayout.vue';
import EditorialMediaDesk from '../../components/EditorialMediaDesk.vue';
import {
    getEicMediaDesk,
    approveEicMedia,
    returnEicMediaForRevision,
} from '../../services/api.js';
</script>

<template>
    <EditorialMediaDesk
        :layout-component="EicLayout"
        :fetch-media-desk-fn="getEicMediaDesk"
        :approve-media-fn="approveEicMedia"
        :return-media-fn="returnEicMediaForRevision"
    />
</template>
