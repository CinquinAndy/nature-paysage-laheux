import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
	slug: 'users',
	admin: {
		useAsTitle: 'email',
	},
	auth: {
		// Cookie de session réservé au HTTPS en production (le défaut de Payload est `secure: false`).
		cookies: {
			secure: process.env.NODE_ENV === 'production',
			sameSite: 'Lax',
		},
	},
	fields: [
		// Email added by default
		// Add more fields as needed
	],
}
