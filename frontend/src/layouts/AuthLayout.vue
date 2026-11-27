<template>
  <v-app class="auth-app">
    <div class="auth-aurora" aria-hidden="true"><i /><i /><i /></div>
    <v-main class="d-flex align-center justify-center" style="min-height: 100vh;">
      <v-container style="max-width: 460px; position: relative; z-index: 2;">
        <slot />
      </v-container>
    </v-main>
  </v-app>
</template>
