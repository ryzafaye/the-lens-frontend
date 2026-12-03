<script setup>
import ExecutiveLayout from '../../layouts/ExecutiveLayout.vue';
import EditorialMediaDesk from '../../components/EditorialMediaDesk.vue';
import {
    getExecutiveMediaDesk,
    approveExecutiveMedia,
    returnExecutiveMediaForRevision,
} from '../../services/api.js';
</script>

<template>
    <EditorialMediaDesk
        :layout-component="ExecutiveLayout"
        :fetch-media-desk-fn="getExecutiveMediaDesk"
        :approve-media-fn="approveExecutiveMedia"
        :return-media-fn="returnExecutiveMediaForRevision"
    />
</template>
