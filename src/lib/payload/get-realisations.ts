import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Realisation } from '@/payload-types'

export async function getRealisations(limit?: number): Promise<Realisation[]> {
	const payload = await getPayload({
		config: configPromise,
	})

	const realisations = await payload.find({
		collection: 'realisations',
		depth: 2, // Include related media
		sort: '-date', // Most recent first by project date
		limit: limit || 100,
	})

	return realisations.docs as Realisation[]
}

export async function getLatestRealisations(count: number = 6): Promise<Realisation[]> {
	return getRealisations(count)
}

/**
 * `null` quand aucune réalisation ne porte ce slug : la page répond alors 404 (`notFound()`).
 * Une réalisation trouvée mais incomplète reste une erreur.
 */
export async function getRealisationBySlug(slug: string): Promise<Realisation | null> {
	// PostgreSQL refuse le caractère nul dans un texte : la requête planterait (500). Aucun slug n'en contient.
	if (slug.includes('\0')) return null

	const payload = await getPayload({
		config: configPromise,
	})

	const result = await payload.find({
		collection: 'realisations',
		where: {
			slug: {
				equals: slug,
			},
		},
		depth: 2, // Include related media
		limit: 1,
	})

	if (result.docs.length === 0) {
		return null
	}

	const realisation = result.docs[0] as Realisation

	// Validate critical fields
	if (!realisation.title) {
		throw new Error(`Realisation ${slug}: Missing title in Payload CMS`)
	}
	if (!realisation.image) {
		throw new Error(`Realisation ${slug}: Missing image in Payload CMS`)
	}
	if (!realisation.ctaSection) {
		throw new Error(`Realisation ${slug}: Missing ctaSection in Payload CMS`)
	}

	return realisation
}
