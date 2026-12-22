/**
 * Base commune des tests au navigateur : ce qui sort vers l'extérieur est simulé ou refusé, et tout test échoue si
 * la page a levé une erreur, même quand ce qu'il vérifie est affiché.
 */
import { Buffer } from 'node:buffer'
import { test as base, expect, type Locator, type Page } from '@playwright/test'

// PNG 1x1 valide : une réponse vide compterait comme une image cassée.
const PIXEL = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
	'base64'
)
const TURNSTILE = 'challenges.cloudflare.com'

interface Surveillance {
	/** Adresse (chemin) dont le statut 4xx est voulu par le test. */
	statutAttendu: (path: string) => void
}

export const test = base.extend<{ surveillance: Surveillance }>({
	surveillance: [
		async ({ context, page, baseURL }, use) => {
			const origin = new URL(baseURL ?? '').origin
			const problems: string[] = []
			const expected = new Set<string>()
			const isExpected = (url: string) =>
				url.startsWith(origin) && expected.has(new URL(url).pathname.replace(/\/$/, '') || '/')

			await context.route('**/*', async route => {
				const url = new URL(route.request().url())
				if (url.origin === origin) {
					// Médias : en CI leur adresse est en 127.0.0.1, que l'optimiseur de Next refuse (remotePatterns de
					// production). On sert le fichier lui-même. Les images de /public passent par le vrai optimiseur.
					const source = url.pathname === '/_next/image' ? new URL(url.searchParams.get('url') ?? '', origin) : null
					if (source?.origin === origin && source.pathname.startsWith('/api/media/')) {
						return route.continue({ url: source.href })
					}
					if (source && source.origin !== origin) {
						problems.push(`image distante demandée à l'optimiseur : ${source.host}`)
					}
					return route.continue()
				}
				if (url.hostname === 'umami.wadefade.fr') {
					return route.fulfill({ contentType: 'text/javascript', body: '' })
				}
				if (url.hostname === 'api-adresse.data.gouv.fr') return route.fulfill({ json: { features: [] } })
				// Fond de carte de l'accueil, et avatar du compte dans l'admin (réglage par défaut de Payload).
				if (url.hostname.endsWith('.basemaps.cartocdn.com') || url.hostname === 'www.gravatar.com') {
					return route.fulfill({ contentType: 'image/png', body: PIXEL })
				}
				if (url.hostname === TURNSTILE || !url.protocol.startsWith('http')) return route.continue()
				problems.push(`hôte externe non prévu : ${url.host} (à simuler dans ci/navigateur/base.ts s'il est voulu)`)
				return route.abort()
			})

			page.on('pageerror', error => problems.push(`erreur non capturée : ${error.message}`))
			page.on('console', message => {
				if (message.type() !== 'error') return
				const { url } = message.location()
				if (url.includes(TURNSTILE) || isExpected(url)) return
				problems.push(`console : ${message.text()} (${url})`)
			})
			page.on('response', response => {
				if (!response.url().startsWith(origin) || response.status() < 400 || isExpected(response.url())) return
				problems.push(`réponse ${response.status()} : ${response.url()}`)
			})

			await use({ statutAttendu: path => expected.add(path) })

			expect(problems, 'aucune erreur pendant la visite').toEqual([])
		},
		{ auto: true },
	],
})

/**
 * Attend qu'un élément soit réellement visible. `toBeVisible` accepte `opacity: 0` : une animation qui ne part pas
 * laisserait une page blanche sans erreur. On mesure donc l'opacité effective, ancêtres compris.
 */
export async function expectOpaque(locator: Locator, label: string) {
	await expect(locator, `${label} : présent`).toBeVisible()
	await expect
		.poll(
			() =>
				locator.evaluate(element => {
					let opacity = 1
					for (let node: Element | null = element; node; node = node.parentElement) {
						opacity *= Number(getComputedStyle(node).opacity)
					}
					return opacity
				}),
			{ message: `${label} : opacité effective, ancêtres compris` }
		)
		.toBeGreaterThan(0.95)
}

/** Descend jusqu'en bas par petits pas : les animations et les images différées se déclenchent à l'arrivée à l'écran. */
export async function scrollToBottom(page: Page) {
	await page.evaluate(async () => {
		const step = window.innerHeight * 0.6
		for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
			window.scrollTo({ top: y, behavior: 'instant' })
			await new Promise(resolve => setTimeout(resolve, 120))
		}
		window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
	})
}

/** Aucune image affichée n'est cassée ni encore en cours de chargement. */
export async function expectNoBrokenImage(page: Page) {
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					[...document.images]
						.filter(image => image.checkVisibility() && !(image.complete && image.naturalWidth > 0))
						.map(image => image.currentSrc || image.src)
				),
			{ message: 'images affichées mais cassées', timeout: 15_000 }
		)
		.toEqual([])
}

/**
 * Styles calculés que seule la feuille du site donne. Une feuille vide ou incomplète laisse les textes, les titres et
 * les statuts 200.
 */
export async function expectSiteStyles(page: Page) {
	const styles = await page.evaluate(() => {
		const { fontFamily, backgroundColor } = getComputedStyle(document.body)
		const columns = document.querySelector('footer > div > div')
		return { fontFamily, backgroundColor, footer: columns && getComputedStyle(columns).display }
	})
	expect(styles, 'styles venus de la feuille du site').toEqual({
		fontFamily: expect.stringMatching(/baskerville/i),
		backgroundColor: expect.not.stringContaining('rgba(0, 0, 0, 0)'),
		footer: 'grid',
	})
}

export { expect }
