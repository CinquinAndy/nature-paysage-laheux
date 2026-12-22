/**
 * Test de fumée : interroge le serveur de production déjà démarré (voir .github/workflows/tests.yml) sur la base
 * préparée par ci/smoke-seed.ts, et sort en code 1 au premier écart.
 *
 * Usage : node ci/smoke-check.mjs http://127.0.0.1:3000
 * Variables : SMOKE_ADMIN_EMAIL (défaut fumee@example.com), SMOKE_ADMIN_PASSWORD (requis).
 *
 * Ce qu'il vérifie :
 * - les pages publiques répondent 200, en HTML, avec le contenu semé, sans page d'erreur de Next ;
 * - une adresse inconnue répond 404 ;
 * - les routes de santé, le sitemap et robots.txt ;
 * - l'admin : page de connexion, connexion par l'API, session, écran d'édition d'une prestation ;
 * - les médias : envoi d'une image (sharp, stockage S3), relecture du fichier, suppression ;
 * - les routes réservées (texte alternatif, SEO, nettoyage, revalidation) refusent un appel sans session ;
 * - la chaîne complète d'une modification : titre changé par l'API de l'admin, revalidation par le hook,
 *   nouvelle page rendue par le serveur (les pages du début sortent du build, celle-ci non).
 */
import { Buffer } from 'node:buffer'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!base) {
	console.error('Usage : node ci/smoke-check.mjs <adresse du serveur>')
	process.exit(1)
}
const email = process.env.SMOKE_ADMIN_EMAIL || 'fumee@example.com'
const password = process.env.SMOKE_ADMIN_PASSWORD
if (!password) {
	console.error('SMOKE_ADMIN_PASSWORD est requis.')
	process.exit(1)
}

// Marques d'une page d'erreur de Next rendue à la place du contenu.
const ERROR_MARKERS = ['__next_error__', 'Application error', 'Internal Server Error', "This page couldn't load"]

// Erreur d'un composant serveur, sérialisée dans le flux de la page avec une empreinte numérique
// (les redirections et les 404 portent une empreinte en toutes lettres).
const RENDER_ERROR = /\\?"digest\\?":\\?"\d+/

const failures = []
let passed = 0

function check(label, ok, detail = '') {
	if (ok) {
		passed++
		console.log(`ok      ${label}`)
	} else {
		failures.push(label)
		console.log(`ÉCHEC   ${label}${detail ? ` : ${detail}` : ''}`)
	}
}

async function get(path, init = {}) {
	const response = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(30_000), ...init })
	return { response, body: await response.text() }
}

/** Page HTML : statut attendu, type HTML, textes présents, aucune marque d'erreur. */
async function page(path, { status = 200, contains = [], headers } = {}) {
	try {
		const { response, body } = await get(path, { headers })
		const type = response.headers.get('content-type') || ''
		check(`${path} répond ${status}`, response.status === status, `reçu ${response.status}`)
		check(`${path} est du HTML`, type.includes('text/html'), `content-type « ${type} »`)
		for (const text of contains) check(`${path} contient « ${text} »`, body.includes(text))
		if (status === 200) {
			const marker = ERROR_MARKERS.find(m => body.includes(m))
			check(`${path} n'est pas une page d'erreur`, !marker, `trouvé « ${marker} »`)
			// Une erreur levée après l'envoi du début de la page laisse le statut à 200.
			check(`${path} : aucune erreur de rendu dans le flux`, !RENDER_ERROR.test(body))
		}
		return body
	} catch (error) {
		check(`${path} répond`, false, String(error))
		return ''
	}
}

async function json(path, init = {}) {
	const { response, body } = await get(path, init)
	let data = null
	try {
		data = JSON.parse(body)
	} catch {}
	return { response, data, body }
}

// --- Pages publiques ---------------------------------------------------------------------------------------
await page('/', { contains: ['lang="fr"', 'Prestation de test 1', 'Realisation de test 1', 'Question de test 1'] })
await page('/prestations', { contains: ['Prestation de test 1', 'Prestation de test 2'] })
await page('/prestations/prestation-de-test-1', {
	contains: ['Prestation de test 1', 'Texte de test (fullDescription)'],
})
await page('/realisations', { contains: ['Realisation de test 1', 'Realisation de test 2'] })
await page('/realisations/realisation-de-test-2', { contains: ['Realisation de test 2'] })
await page('/faq', { contains: ['Question de test 1', 'Question de test 3'] })
await page('/contact', { contains: ['<form'] })
await page('/mentions-legales', { contains: ['Texte de test (content)'] })
await page('/une-page-qui-n-existe-pas', { status: 404 })

// --- Santé, sitemap, robots --------------------------------------------------------------------------------
try {
	const live = await json('/api/health/live')
	check('/api/health/live répond 200 {"status":"ok"}', live.response.status === 200 && live.data?.status === 'ok')

	const health = await json('/api/health')
	check(
		'/api/health répond 200 « healthy » (Payload et base joignables)',
		health.response.status === 200 && health.data?.status === 'healthy',
		`reçu ${health.response.status} ${health.body.slice(0, 200)}`
	)

	const graphql = await json('/api/graphql', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ query: '{ __typename }' }),
	})
	check('/api/graphql est désactivée (404)', graphql.response.status === 404, `reçu ${graphql.response.status}`)

	const sitemap = await get('/sitemap.xml')
	check('/sitemap.xml répond 200', sitemap.response.status === 200, `reçu ${sitemap.response.status}`)
	check('/sitemap.xml liste la prestation semée', sitemap.body.includes('/prestations/prestation-de-test-1'))

	const robots = await get('/robots.txt')
	check('/robots.txt répond 200', robots.response.status === 200 && robots.body.includes('Sitemap:'))
} catch (error) {
	check('routes de santé, sitemap, robots', false, String(error))
}

// --- Admin -------------------------------------------------------------------------------------------------
await page('/admin/login', { contains: ['Nature Paysage Laheux - Administration'] })

let token = null
try {
	const login = await json('/api/users/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password }),
	})
	token = login.data?.token || null
	check(
		'connexion admin par /api/users/login',
		login.response.status === 200 && Boolean(token),
		`reçu ${login.response.status}`
	)
	const cookie = login.response.headers.get('set-cookie') || ''
	check(
		'la connexion pose le cookie payload-token (HttpOnly)',
		/payload-token=/.test(cookie) && /httponly/i.test(cookie)
	)
} catch (error) {
	check('connexion admin', false, String(error))
}

if (token) {
	const auth = { Authorization: `JWT ${token}` }
	try {
		const me = await json('/api/users/me', { headers: auth })
		check('/api/users/me reconnaît la session', me.data?.user?.email === email, `reçu ${me.response.status}`)

		const services = await json('/api/services?limit=1&sort=order&depth=0', { headers: auth })
		const service = services.data?.docs?.[0]
		check('/api/services renvoie la prestation semée', Boolean(service?.id), `reçu ${services.response.status}`)
		if (service?.id) {
			// Comme un navigateur : cookie de session et en-tête Origin (Payload refuse le cookie sans origine connue).
			const path = `/admin/collections/services/${service.id}`
			const html = await page(path, {
				headers: { Cookie: `payload-token=${token}`, Origin: base },
				contains: [service.title],
			})
			check(`${path} n'est pas renvoyé vers la connexion`, !html.includes('NEXT_REDIRECT'))
		}
	} catch (error) {
		check('admin connecté', false, String(error))
	}

	// --- Médias : envoi (sharp + S3), relecture, suppression ---
	try {
		// PNG 1x1 valide.
		const png = Buffer.from(
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
			'base64'
		)
		const form = new FormData()
		form.append('file', new Blob([png], { type: 'image/png' }), 'fumee.png')
		form.append('_payload', JSON.stringify({ alt: 'Image du test de fumée' }))
		const upload = await json('/api/media', { method: 'POST', headers: auth, body: form })
		const doc = upload.data?.doc
		check(
			'envoi d’une image dans Media',
			upload.response.status === 201 && Boolean(doc?.filename),
			`reçu ${upload.response.status} ${upload.body.slice(0, 200)}`
		)
		check(
			'sharp a lu les dimensions de l’image',
			doc?.width === 1 && doc?.height === 1,
			`reçu ${doc?.width}x${doc?.height}`
		)

		if (doc?.filename) {
			const file = await fetch(`${base}/api/media/file/${doc.filename}`, { signal: AbortSignal.timeout(30_000) })
			const bytes = Buffer.from(await file.arrayBuffer())
			check(
				'le fichier envoyé est resservi à l’identique',
				file.status === 200 && bytes.equals(png),
				`reçu ${file.status}, ${bytes.length} octets`
			)

			const removed = await json(`/api/media/${doc.id}`, { method: 'DELETE', headers: auth })
			check('suppression du média', removed.response.status === 200, `reçu ${removed.response.status}`)
		}
	} catch (error) {
		check('médias', false, String(error))
	}
}

// --- Routes réservées : refus sans session, ou avec un mauvais secret ----------------------------------------
for (const [method, path, status, body] of [
	['GET', '/api/forvoyez/check-status?mediaId=1', 401],
	['POST', '/api/forvoyez/generate-alt', 401, { mediaId: 1 }],
	['POST', '/api/forvoyez/generate-all', 401, {}],
	['POST', '/api/gemini/generate-seo', 401, { globalSlug: 'homepage' }],
	['POST', '/api/clean-media', 403, {}],
	['POST', '/api/revalidate', 401, { secret: 'mauvais-secret', collection: 'services' }],
	['POST', '/api/revalidate', 401, { collection: 'services' }],
]) {
	try {
		const { response } = await get(path, {
			method,
			headers: { 'Content-Type': 'application/json' },
			body: body && JSON.stringify(body),
		})
		const label = body && 'secret' in body ? `${path} (mauvais secret)` : path
		check(`${method} ${label} est refusé en ${status}`, response.status === status, `reçu ${response.status}`)
	} catch (error) {
		check(`${method} ${path} est refusé`, false, String(error))
	}
}

// --- Modification dans l'admin -> revalidation -> page publique régénérée par le serveur --------------------
if (token) {
	try {
		const auth = { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' }
		const list = await json('/api/services?limit=1&sort=order&depth=0', { headers: auth })
		const service = list.data?.docs?.[0]
		const title = 'Prestation modifiee par le test'
		const update = await json(`/api/services/${service?.id}`, {
			method: 'PATCH',
			headers: auth,
			body: JSON.stringify({ title }),
		})
		check(
			'modification d’une prestation par l’API de l’admin',
			update.response.status === 200,
			`reçu ${update.response.status}`
		)

		// Le hook appelle /api/revalidate sans attendre : on laisse au serveur le temps de régénérer la page.
		let seen = false
		for (let i = 0; i < 20 && !seen; i++) {
			await new Promise(resolve => setTimeout(resolve, 1000))
			const { response, body } = await get(`/prestations/${service?.slug}`)
			seen = response.status === 200 && body.includes(title) && !ERROR_MARKERS.some(m => body.includes(m))
		}
		check('la page publique affiche le nouveau titre (revalidation puis rendu par le serveur)', seen)
	} catch (error) {
		check('modification puis revalidation', false, String(error))
	}
}

console.log(`\n${passed} vérifications réussies, ${failures.length} en échec.`)
if (failures.length > 0) {
	for (const failure of failures) console.log(`  - ${failure}`)
	process.exit(1)
}
