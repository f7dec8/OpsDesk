import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import pkg from './package.json' with { type: 'json' }

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  ssr: false,
  telemetry: false,
  compatibilityDate: '2026-12-31',
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    public: { version: pkg.version },
  },
  // ssr: false의 기본 provider는 외부 API(iconify)이므로 세 값을 모두 지정한다.
  icon: {
    provider: 'server',
    serverBundle: 'local',
    fallbackToApi: false,
  },
  fonts: {
    families: [
      { name: 'Noto Sans KR', provider: 'google', weights: [400, 500, 600, 700], styles: ['normal'] },
    ],
  },
  typescript: {
    nodeTsConfig: {
      include: ['../tests/**/*.ts', '../scripts/**/*.ts', '../drizzle.config.ts'],
    },
  },
  nitro: {
    hooks: {
      // 배포본은 .output/server/migrations에서 SQL을 읽는다.
      async compiled(nitro) {
        await cp(
          join(nitro.options.rootDir, 'server/database/migrations'),
          join(nitro.options.output.serverDir, 'migrations'),
          { recursive: true },
        )
      },
    },
  },
})
