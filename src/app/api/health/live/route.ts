/**
 * Sonde de vie : répond 200 dès que le serveur Next sert des requêtes.
 *
 * C'est la route du HEALTHCHECK du Dockerfile, donc celle que Coolify attend avant de basculer sur un nouveau
 * conteneur. Elle ne touche ni à Payload ni à la base, exprès : une base lente ou coupée ne doit pas faire
 * déclarer le conteneur malade (le proxy cesserait de l'utiliser) ni bloquer un déploiement.
 * L'état de Payload et de la base se lit sur /api/health.
 */
export const dynamic = 'force-dynamic'

export function GET() {
	return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })
}
