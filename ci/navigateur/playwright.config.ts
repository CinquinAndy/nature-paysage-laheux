/**
 * Tests au navigateur de la CI (job « fumee » de .github/workflows/tests.yml) : ils ouvrent le site rendu par le
 * conteneur de production, sur la base préparée par ci/smoke-seed.ts.
 *
 * En local, avec un serveur et une base du même genre déjà démarrés :
 *   SMOKE_ADMIN_PASSWORD=... pnpm exec playwright test -c ci/navigateur
 */
import { defineConfig, devices } from '@playwright/test'

const baseURL = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')

export default defineConfig({
	testDir: '.',
	outputDir: '../../test-results',
	forbidOnly: Boolean(process.env.CI),
	fullyParallel: false,
	workers: 1,
	// Une seule reprise : elle absorbe un raté du réseau (Turnstile), pas un test instable.
	retries: 1,
	// Site cassé partout : inutile de tout rejouer deux fois.
	maxFailures: 8,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: process.env.CI ? [['list'], ['github']] : [['list']],
	use: { baseURL, locale: 'fr-FR', timezoneId: 'Europe/Paris', trace: 'retain-on-failure' },
	projects: [
		{ name: 'bureau', grepInvert: /@mobile/, use: { ...devices['Desktop Chrome'] } },
		{ name: 'mobile', grepInvert: /@bureau/, use: { ...devices['Pixel 7'] } },
	],
})
