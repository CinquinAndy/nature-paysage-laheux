import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Compare un secret reçu au secret attendu, en temps constant.
 * Les deux valeurs sont d'abord réduites à une empreinte de même longueur : `timingSafeEqual` refuse des tailles
 * différentes, et la durée ne dépend ainsi ni de la longueur ni du contenu du secret attendu.
 * Toujours faux si l'un des deux manque : un secret non configuré ne doit jamais valoir « pas de contrôle ».
 */
export function secretsMatch(provided: unknown, expected: string | null | undefined): boolean {
	if (typeof provided !== 'string' || !provided || !expected) return false
	const a = createHash('sha256').update(provided).digest()
	const b = createHash('sha256').update(expected).digest()
	return timingSafeEqual(a, b)
}
