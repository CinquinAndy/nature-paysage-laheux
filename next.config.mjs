import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { withPayload } from '@payloadcms/next/withPayload'

/**
 * Identifiant du déploiement (protection contre le décalage de version, voir la doc Next « deploymentId »).
 * Écrit dans `.deployment-id` par le Dockerfile avant le build, et relu ici au build comme au démarrage
 * (`next start` réévalue ce fichier) : build et serveur ont toujours la même valeur. Absent en local : pas d'id.
 */
function readDeploymentId() {
	const file = path.join(import.meta.dirname, '.deployment-id')
	if (!existsSync(file)) return undefined
	const id = readFileSync(file, 'utf8').trim()
	return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : undefined
}

/** @type {import('next').NextConfig} */
const nextConfig = {
	// Your Next.js config here
	// Pas d'en-tête « X-Powered-By: Next.js, Payload » (withPayload suit ce réglage).
	poweredByHeader: false,
	outputFileTracingRoot: import.meta.dirname,
	deploymentId: readDeploymentId(),
	webpack: webpackConfig => {
		webpackConfig.resolve.extensionAlias = {
			'.cjs': ['.cts', '.cjs'],
			'.js': ['.ts', '.tsx', '.js', '.jsx'],
			'.mjs': ['.mts', '.mjs'],
		}

		return webpackConfig
	},
	async headers() {
		// Phase 1: Basic security headers that shouldn't interfere with PayPal
		await Promise.resolve() // Satisfy async requirement
		return [
			{
				source: '/(.*)',
				headers: [
					{
						value: 'nosniff',
						key: 'X-Content-Type-Options',
					},
					{
						value: 'strict-origin-when-cross-origin',
						key: 'Referrer-Policy',
					},
					{
						// Le navigateur ne revient plus en http:// sur ce nom de domaine pendant un an.
						// Sans includeSubDomains : le joker DNS *.nature-paysage-laheux.fr resterait sinon lié à ce choix.
						value: 'max-age=31536000',
						key: 'Strict-Transport-Security',
					},
					{
						// Le site (admin compris) ne s'affiche dans un cadre que depuis lui-même.
						value: 'SAMEORIGIN',
						key: 'X-Frame-Options',
					},
					{
						value: "frame-ancestors 'self'",
						key: 'Content-Security-Policy',
					},
					{
						// Fonctions du navigateur que le site n'utilise pas.
						value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
						key: 'Permissions-Policy',
					},
				],
			},
		]
	},
	trailingSlash: false,
	images: {
		remotePatterns: [
			// localhost : médias servis par `pnpm dev` seulement, jamais par le serveur de production.
			...(process.env.NODE_ENV === 'production' ? [] : [{ protocol: 'http', hostname: 'localhost' }]),
			{ protocol: 'https', hostname: '*.nature-paysage-laheux.fr' },
			{ protocol: 'https', hostname: 'nature-paysage-laheux.fr' },
			{ protocol: 'https', hostname: '*.unsplash.com' },
			{ protocol: 'https', hostname: 'unsplash.com' },
		],
		qualities: [75, 90, 100], // Add quality configurations
	},
	experimental: {
		serverActions: {
			bodySizeLimit: '1mb',
		},
	},
	allowedDevOrigins: ['192.168.1.128', 'localhost'],
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
