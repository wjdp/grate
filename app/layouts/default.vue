<script setup lang="ts">
useLiveLibrary();
</script>

<template>
  <UDashboardGroup>
    <AppSidebar />
    <slot />
    <AppTabBar />
    <AppCommandPalette />
  </UDashboardGroup>
</template>
