/**
 * Prépare une base PostgreSQL VIDE et JETABLE pour le test de fumée de la CI (voir .github/workflows/tests.yml).
 *
 * 1. Crée le schéma : il n'existe pas de migration initiale (la base de production vient d'un `pnpm dev`),
 *    alors on laisse Payload le pousser, comme en développement.
 * 2. Remplit TOUS les champs de chaque global et quelques documents par collection, en lisant la configuration
 *    Payload : un champ ajouté demain est rempli sans toucher à ce fichier.
 * 3. Crée un compte admin de test (mot de passe fourni par la CI, tiré au hasard à chaque exécution).
 *
 * Les médias sont de vraies images JPEG, envoyées par Payload dans le faux stockage S3 de la CI : le test au
 * navigateur (ci/navigateur) vérifie qu'elles s'affichent.
 *
 * Garde-fous : ne tourne que si SMOKE_SEED=1, sur une base locale (localhost, 127.0.0.1, ::1 ou « postgres »),
 * et s'arrête si la base contient déjà un compte ou du contenu. Ce dossier n'est pas copié dans l'image Docker.
 */
import '../src/scripts/load-env'
import config from '@payload-config'
import { type Field, getPayload } from 'payload'
import sharp from 'sharp'

function fail(message: string): never {
	console.error(`[smoke-seed] ${message}`)
	process.exit(1)
}

if (process.env.SMOKE_SEED !== '1') fail('SMOKE_SEED=1 est requis.')
if (process.env.NODE_ENV === 'production') fail('NODE_ENV=production : Payload ne pousserait pas le schéma.')

const password = process.env.SMOKE_ADMIN_PASSWORD
if (!password) fail('SMOKE_ADMIN_PASSWORD est requis.')

let host: string
try {
	host = new URL(process.env.DATABASE_URI || '').hostname
} catch {
	fail('DATABASE_URI est absent ou illisible.')
}
if (!['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(host)) {
	fail(`Refus : la base « ${host} » n'est pas une base locale jetable.`)
}

// Pas de question posée sur stdin par le push du schéma, pas d'appel à /api/revalidate depuis les hooks.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'
delete process.env.REVALIDATE_SECRET

// En développement, Payload régénère src/payload-types.ts et la carte d'import de l'admin : pas ici, le build qui
// suit doit porter sur les fichiers du dépôt tels quels.
const resolvedConfig = await config
resolvedConfig.typescript.autoGenerate = false
resolvedConfig.admin.importMap.autoGenerate = false

const payload = await getPayload({ config: resolvedConfig })

const [users, services, medias] = await Promise.all([
	payload.count({ collection: 'users' }),
	payload.count({ collection: 'services' }),
	payload.count({ collection: 'media' }),
])
if (users.totalDocs + services.totalDocs + medias.totalDocs > 0) fail('Refus : la base contient déjà des données.')

// --- Médias : trois vraies images, envoyées dans le faux S3 ---------------------------------------------------
const mediaIds: number[] = []
for (const [index, background] of ['#2f6b3a', '#8a6d3b', '#3b6d8a'].entries()) {
	const name = `image-de-test-${index + 1}.jpg`
	const data = await sharp({ create: { width: 1200, height: 800, channels: 3, background } })
		.jpeg()
		.toBuffer()
	const media = await payload.create({
		collection: 'media',
		// `alt` rempli : sans lui, le hook de la collection demanderait un texte à ForVoyez.
		data: { alt: `Image de test ${index + 1}` },
		file: { data, name, mimetype: 'image/jpeg', size: data.length },
	})
	if (media.filename !== name) fail(`Le média ${name} a été enregistré sous « ${media.filename} ».`)
	mediaIds.push(media.id)
}

// --- Valeur de test pour chaque champ de la configuration -----------------------------------------------------
const richText = (text: string) => ({
	root: {
		type: 'root',
		format: '',
		indent: 0,
		version: 1,
		direction: 'ltr',
		children: [
			{
				type: 'paragraph',
				format: '',
				indent: 0,
				version: 1,
				direction: 'ltr',
				textFormat: 0,
				textStyle: '',
				children: [{ type: 'text', text, format: 0, style: '', mode: 'normal', detail: 0, version: 1 }],
			},
		],
	},
})

function textFor(name: string, label: string): string {
	const lower = name.toLowerCase()
	if (lower === 'slug') return label
	if (lower.includes('url') || lower.includes('link') || lower.includes('href')) return '/contact'
	if (lower.includes('phone') || lower.includes('tel')) return '06 00 00 00 00'
	if (lower === 'facebook' || lower === 'linkedin') return 'https://example.com/profil-de-test'
	return `Test ${name}`
}

function fill(fields: Field[], label: string, index = 0): Record<string, unknown> {
	const data: Record<string, unknown> = {}
	for (const field of fields) {
		// Champs de mise en page sans nom : leurs enfants sont au même niveau.
		if (field.type === 'collapsible' || field.type === 'row') {
			Object.assign(data, fill(field.fields, label, index))
			continue
		}
		if (field.type === 'tabs') {
			for (const tab of field.tabs) {
				if ('name' in tab && tab.name) data[tab.name] = fill(tab.fields, label, index)
				else Object.assign(data, fill(tab.fields, label, index))
			}
			continue
		}
		// `id` : ajouté par Payload à chaque ligne de tableau, il le génère lui-même.
		if (!('name' in field) || field.type === 'ui' || field.name === 'id') continue

		const preset =
			'defaultValue' in field && ['string', 'number', 'boolean'].includes(typeof field.defaultValue)
				? field.defaultValue
				: undefined

		switch (field.type) {
			case 'text':
			case 'textarea': {
				const value = String(preset ?? textFor(field.name, label))
				data[field.name] = field.maxLength ? value.slice(0, field.maxLength) : value
				break
			}
			case 'email':
				data[field.name] = 'contact@example.com'
				break
			case 'number':
				data[field.name] = preset ?? Math.max(field.min ?? 1, index + 1)
				break
			case 'checkbox':
				// Toujours coché : les sections facultatives (FAQ de l'accueil, crédit d'impôt) sont ainsi rendues.
				data[field.name] = true
				break
			case 'date':
				data[field.name] = '2026-01-15T12:00:00.000Z'
				break
			case 'select': {
				const first = field.options[0]
				const value = preset ?? (typeof first === 'string' ? first : first.value)
				data[field.name] = field.hasMany ? [value] : value
				break
			}
			case 'richText':
				data[field.name] = richText(`Texte de test (${field.name}) pour ${label}.`)
				break
			case 'upload':
				data[field.name] = field.hasMany ? mediaIds : mediaIds[index % mediaIds.length]
				break
			case 'group':
				data[field.name] = fill(field.fields, label, index)
				break
			case 'array': {
				const rows = Math.min(Math.max(field.minRows ?? 0, 2), field.maxRows ?? 2)
				data[field.name] = Array.from({ length: rows }, (_, row) => fill(field.fields, label, row))
				break
			}
			default:
				fail(`Type de champ non géré : « ${field.type} » (${label}.${field.name}). Complète ci/smoke-seed.ts.`)
		}
	}
	return data
}

// --- Globals : tous les champs remplis -------------------------------------------------------------------------
for (const global of payload.config.globals) {
	const data = fill(global.fields, global.slug)
	// biome-ignore lint/suspicious/noExplicitAny: données construites depuis la configuration, validées par Payload
	await payload.updateGlobal({ slug: global.slug as any, data: data as any })
	payload.logger.info(`[smoke-seed] global ${global.slug}`)
}

// --- Collections : des documents aux titres connus du test de fumée (ci/smoke-check.mjs) ------------------------
const collections = [
	{ slug: 'services', count: 2, title: 'Prestation de test', slugPrefix: 'prestation-de-test' },
	{ slug: 'realisations', count: 2, title: 'Realisation de test', slugPrefix: 'realisation-de-test' },
	{ slug: 'faq', count: 3, title: 'Question de test', slugPrefix: '' },
] as const

for (const { slug, count, title, slugPrefix } of collections) {
	const collection = payload.collections[slug].config
	for (let i = 1; i <= count; i++) {
		const data = fill(collection.fields, `${slugPrefix || slug}-${i}`, i - 1)
		if ('title' in data) data.title = `${title} ${i}`
		if ('question' in data) data.question = `${title} ${i} ?`
		// biome-ignore lint/suspicious/noExplicitAny: données construites depuis la configuration, validées par Payload
		await payload.create({ collection: slug, data: data as any })
	}
	payload.logger.info(`[smoke-seed] collection ${slug} : ${count} documents`)
}

// --- Compte admin de test -----------------------------------------------------------------------------------
await payload.create({
	collection: 'users',
	data: { email: process.env.SMOKE_ADMIN_EMAIL || 'fumee@example.com', password },
})

payload.logger.info('[smoke-seed] Base de test prête.')
await payload.destroy()
process.exit(0)
