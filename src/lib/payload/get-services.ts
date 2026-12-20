import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Service } from '@/payload-types'

export async function getServices(limit?: number): Promise<Service[]> {
	const payload = await getPayload({
		config: configPromise,
	})

	const services = await payload.find({
		collection: 'services',
		depth: 2, // Include related media
		sort: 'order',
		limit: limit || 100,
	})

	return services.docs as Service[]
}

export async function getFeaturedServices(count: number = 6): Promise<Service[]> {
	return getServices(count)
}

/**
 * `null` quand aucune prestation ne porte ce slug : la page répond alors 404 (`notFound()`).
 * Une prestation trouvée mais incomplète reste une erreur.
 */
export async function getServiceBySlug(slug: string): Promise<Service | null> {
	// PostgreSQL refuse le caractère nul dans un texte : la requête planterait (500). Aucun slug n'en contient.
	if (slug.includes('\0')) return null

	const payload = await getPayload({
		config: configPromise,
	})

	const result = await payload.find({
		collection: 'services',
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

	const service = result.docs[0] as Service

	// Validate critical fields
	if (!service.title) {
		throw new Error(`Service ${slug}: Missing title in Payload CMS`)
	}
	if (!service.image) {
		throw new Error(`Service ${slug}: Missing image in Payload CMS`)
	}
	if (!service.ctaSection) {
		throw new Error(`Service ${slug}: Missing ctaSection in Payload CMS`)
	}

	return service
}
