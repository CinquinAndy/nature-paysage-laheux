import { describe, expect, test } from 'bun:test'
import { secretsMatch } from '../src/lib/security/secret'

describe('secretsMatch', () => {
	test('vrai pour le même secret', () => {
		expect(secretsMatch('un-secret-de-test', 'un-secret-de-test')).toBe(true)
	})

	test('faux pour un secret différent, plus court ou plus long', () => {
		expect(secretsMatch('un-secret-de-tesT', 'un-secret-de-test')).toBe(false)
		expect(secretsMatch('un-secret', 'un-secret-de-test')).toBe(false)
		expect(secretsMatch('un-secret-de-test-et-plus', 'un-secret-de-test')).toBe(false)
	})

	test('faux quand le secret attendu manque, même si rien n’est fourni', () => {
		expect(secretsMatch(undefined, undefined)).toBe(false)
		expect(secretsMatch('', '')).toBe(false)
		expect(secretsMatch('quelque-chose', undefined)).toBe(false)
		expect(secretsMatch('quelque-chose', '')).toBe(false)
	})

	test('faux pour une valeur qui n’est pas une chaîne', () => {
		expect(secretsMatch(null, 'un-secret-de-test')).toBe(false)
		expect(secretsMatch(42, 'un-secret-de-test')).toBe(false)
		expect(secretsMatch(['un-secret-de-test'], 'un-secret-de-test')).toBe(false)
		expect(secretsMatch({}, 'un-secret-de-test')).toBe(false)
	})
})
