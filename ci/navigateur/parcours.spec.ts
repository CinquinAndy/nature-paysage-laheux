/**
 * Les parcours dont le site dépend : la demande de contact, l'administration, et ce qui s'ouvre au clic.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, expectNoBrokenImage, expectOpaque, test } from './base'

test.describe('contact @bureau', () => {
	// Faux Resend : le conteneur testé lui parle par RESEND_BASE_URL.
	interface Email {
		subject: string
		reply_to: string | string[]
		html: string
	}
	let resend: Server
	let emails: Email[]

	test.beforeEach(async () => {
		emails = []
		const { port } = new URL(process.env.RESEND_BASE_URL || 'http://127.0.0.1:3025')
		resend = createServer((request, response) => {
			let body = ''
			request.on('data', chunk => {
				body += chunk
			})
			request.on('end', () => {
				if (request.method === 'POST' && request.url === '/emails') emails.push(JSON.parse(body))
				response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ id: 'email-de-test' }))
			})
		})
		await new Promise<void>((resolve, reject) => {
			resend.once('error', reject).listen(Number(port), '127.0.0.1', resolve)
		})
		expect((resend.address() as AddressInfo).port).toBe(Number(port))
	})
	test.afterEach(async () => {
		resend.closeAllConnections()
		await new Promise(resolve => resend.close(resolve))
	})

	// Le site accepte 3 envois par adresse et par 10 minutes : un seul envoi ici, deux avec la reprise.
	test('une demande de contact part et le visiteur en est informé', async ({ page }) => {
		await page.goto('/contact')
		const submit = page.getByRole('button', { name: 'Envoyer ma demande' })
		await submit.scrollIntoViewIfNeeded()
		// Le jeton Turnstile (clés de test publiques de Cloudflare) arrive après l'hydratation de la page.
		await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/\S/, { timeout: 30_000 })

		const message = "Bonjour, j'aimerais faire tailler une haie de vingt mètres et tondre la pelouse à Clisson."
		await page.getByLabel('Nom complet *').fill('Camille Durand')
		await page.getByLabel('Email *').fill('camille.durand@example.com')
		await page.getByLabel('Téléphone *').fill('06 12 34 56 78')
		await page.getByLabel('Votre message *').fill(message)
		await submit.click()

		await expect(page.getByText('Message envoyé !')).toBeVisible({ timeout: 20_000 })
		await expect(page.getByLabel('Nom complet *')).toHaveValue('')
		await expect(page.getByLabel('Votre message *')).toHaveValue('')

		expect(emails).toHaveLength(1)
		expect([emails[0].reply_to].flat()).toEqual(['camille.durand@example.com'])
		expect(emails[0].subject).toContain('Camille Durand')
		expect(emails[0].html).toContain('tailler une haie de vingt mètres')
	})
})

test("l'administration : connexion puis ouverture d'une prestation @bureau", async ({ page }) => {
	await page.goto('/admin/login')
	// L'administration a sa propre feuille de style, celle de Payload.
	await expect(page.locator('.template-minimal')).toHaveCSS('display', 'flex')
	await page.locator('input[name="email"]').fill(process.env.SMOKE_ADMIN_EMAIL || 'fumee@example.com')
	await page.locator('input[name="password"]').fill(process.env.SMOKE_ADMIN_PASSWORD || '')
	await page.locator('button[type="submit"]').click()
	await expect(page).toHaveURL(/\/admin\/?$/, { timeout: 20_000 })

	await page.goto('/admin/collections/services')
	await page.getByRole('link', { name: 'Prestation de test 1' }).click()
	await expect(page.locator('input[name="title"]')).toHaveValue('Prestation de test 1', { timeout: 20_000 })
	// Éditeur de texte riche (Lexical), avec le contenu semé.
	const editor = page.locator('[data-lexical-editor="true"]').filter({ hasText: 'Texte de test (fullDescription)' })
	await expect(editor).toBeVisible({ timeout: 20_000 })
	await expect(editor).toHaveAttribute('contenteditable', 'true')
})

test('le menu mobile s’ouvre et mène à une page @mobile', async ({ page }) => {
	await page.goto('/')
	// Nom exact : le pied de page et l'accueil ont des liens voisins (« Mes Réalisations », « Voir Toutes... »).
	const link = page.getByRole('link', { name: 'Mes réalisations', exact: true }).filter({ visible: true })
	// Le bouton est une icône sans nom accessible. Avant l'hydratation, un clic ne fait rien : on réessaie.
	await expect(async () => {
		if ((await link.count()) === 0) await page.locator('svg.tabler-icon-menu-2').click({ timeout: 2000 })
		await expect(link).toBeVisible({ timeout: 2000 })
	}).toPass({ timeout: 20_000 })
	await expectOpaque(link, 'lien du menu')
	await link.click()
	await expect(page).toHaveURL(/\/realisations$/)
	await expectOpaque(page.locator('h1'), 'titre h1')
	await expect(link).toBeHidden()
})

test('une question de la FAQ s’ouvre sur sa réponse', async ({ page }) => {
	await page.goto('/faq')
	const question = page.getByRole('button', { name: 'Question de test 1' })
	const answer = page.getByText('Texte de test (answer) pour faq-1')
	await question.scrollIntoViewIfNeeded()
	await expect(answer).toBeHidden()
	await expect(async () => {
		if ((await question.getAttribute('aria-expanded')) !== 'true') await question.click()
		await expect(question).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 })
	}).toPass({ timeout: 15_000 })
	await expectOpaque(answer, 'réponse')
})

test('la galerie photos s’ouvre, montre une image et se ferme', async ({ page }) => {
	await page.goto('/prestations/prestation-de-test-1')
	const dialog = page.getByRole('dialog')
	await expect(async () => {
		// Fenêtre ouverte : le bouton est masqué aux lecteurs d'écran, donc introuvable par son rôle.
		if ((await dialog.count()) === 0) {
			await page.getByRole('button', { name: 'Voir la galerie photos' }).click({ timeout: 2000 })
		}
		await expect(dialog).toBeVisible({ timeout: 2000 })
	}).toPass({ timeout: 20_000 })
	await expectOpaque(dialog.getByRole('img').first(), 'image de la galerie')
	await expectNoBrokenImage(page)
	await dialog.getByRole('button', { name: 'Fermer' }).first().click()
	await expect(dialog).toBeHidden()
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
	test(`les étincelles du curseur avant/après sont dessinées (mouvement : ${reducedMotion})`, async ({ page }) => {
		await page.emulateMedia({ reducedMotion })
		await page.goto('/')
		const canvas = page.locator('[class*="radial-gradient(100px_at_left"] canvas')
		await canvas.scrollIntoViewIfNeeded()
		await expectOpaque(canvas, 'étincelles')
		const drawing = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
		const painted = await canvas.evaluate((element: HTMLCanvasElement) => {
			const pixels = element.getContext('2d')?.getImageData(0, 0, element.width, element.height).data ?? []
			return pixels.filter((value, index) => index % 4 === 3 && value > 0).length
		})
		expect(painted).toBeGreaterThan(50)
		const first = await drawing()
		await page.waitForTimeout(500)
		// Immobiles si le visiteur demande moins d'animations.
		if (reducedMotion === 'reduce') expect(await drawing()).toBe(first)
		else expect(await drawing()).not.toBe(first)
	})
}
