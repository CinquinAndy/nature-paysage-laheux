/**
 * Ouvre toutes les pages publiques (liste lue dans le sitemap du serveur testé), en bureau et en mobile.
 */
import { expect, expectNoBrokenImage, expectOpaque, expectSiteStyles, scrollToBottom, test } from './base'

const server = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')

// Un test par page : la liste doit être connue au chargement du fichier.
const sitemap = await fetch(`${server}/sitemap.xml`).then(response => response.text())
const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]).pathname)

/**
 * Débordement horizontal déjà présent en mobile sur la plupart des pages, en production aussi (8 px, relevé le
 * 22/12/2026). Le test refuse qu'il grandisse ; à ramener à 0 une fois le site corrigé.
 */
const KNOWN_OVERFLOW = 8

/** Textes semés par ci/smoke-seed.ts, pris dans des blocs animés. */
function seededTexts(path: string): string[] {
	if (path.startsWith('/prestations/')) return ['Texte de test (fullDescription)']
	if (path.startsWith('/realisations/')) return ['Texte de test (description)']
	const texts: Record<string, string[]> = {
		'/': ['Prestation de test 1', 'Realisation de test 1', 'Question de test 1'],
		'/prestations': ['Prestation de test 1'],
		'/realisations': ['Realisation de test 2'],
		'/faq': ['Question de test 1'],
		'/contact': ['Test privacyText'],
		'/mentions-legales': ['Texte de test (content)'],
	}
	// Page fixe ajoutée au site : elle est visitée quand même, sur son seul titre.
	return texts[path] ?? []
}

test('le sitemap liste toutes les pages @bureau', () => {
	expect(paths).toEqual(
		expect.arrayContaining([
			'/',
			'/prestations',
			'/realisations',
			'/contact',
			'/faq',
			'/mentions-legales',
			'/prestations/prestation-de-test-1',
			'/prestations/prestation-de-test-2',
			'/realisations/realisation-de-test-1',
			'/realisations/realisation-de-test-2',
		])
	)
})

for (const path of paths) {
	test(`page ${path}`, async ({ page, request, isMobile }) => {
		const response = await page.goto(path)
		expect(response?.status()).toBe(200)
		await expect(page).toHaveTitle(/\S/)
		await expect(page.locator('h1')).toHaveCount(1)
		await expectOpaque(page.locator('h1'), 'titre h1')
		await expectSiteStyles(page)

		await scrollToBottom(page)
		for (const text of seededTexts(path)) {
			await expectOpaque(page.locator('main').getByText(text).filter({ visible: true }).first(), text)
		}
		await expectOpaque(page.locator('footer'), 'pied de page')
		await expectNoBrokenImage(page)

		if (path === '/') {
			const map = page.locator('.leaflet-container')
			await map.scrollIntoViewIfNeeded()
			await expect(map).toBeVisible()
			await expect.poll(() => map.locator('svg path').count(), { message: 'communes tracées' }).toBeGreaterThan(10)
		}

		if (isMobile) {
			const width = page.viewportSize()?.width ?? 0
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
			expect(overflow, 'débordement horizontal').toBeLessThanOrEqual(width + KNOWN_OVERFLOW)
		} else {
			// metadataBase est écrit en dur sur le vrai domaine : on vise le serveur testé, jamais la production.
			const og = new URL((await page.locator('meta[property="og:image"]').first().getAttribute('content')) ?? '')
			const image = await request.get(server + og.pathname + og.search)
			expect(image.status(), 'image Open Graph').toBe(200)
			expect(image.headers()['content-type']).toContain('image/png')
		}
	})
}

test('adresse inconnue : 404', async ({ page, surveillance }) => {
	const path = '/une-page-qui-n-existe-pas'
	surveillance.statutAttendu(path)
	const response = await page.goto(path)
	expect(response?.status()).toBe(404)
	await expect(page).toHaveTitle(/404/)
	await expectOpaque(page.locator('h1'), 'titre h1')
})
