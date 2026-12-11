import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_MIN } from './password';

export const emailField = z
	.string()
	.trim()
	.toLowerCase()
	.max(254)
	.pipe(z.email('Enter a valid email address'));

export const passwordField = z
	.string()
	.min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
	.max(PASSWORD_MAX, 'Password is too long');

export const displayNameField = z.string().trim().min(1, 'Enter a name').max(60, 'Keep it under 60 characters');

export const accountSchema = z.object({
	email: emailField,
	displayName: displayNameField,
	password: passwordField
});

/** First error message per field, for showing next to inputs. */
export function fieldErrors(err: z.ZodError): Record<string, string> {
	const out: Record<string, string> = {};
	for (const issue of err.issues) {
		const key = String(issue.path[0] ?? 'form');
		out[key] ??= issue.message;
	}
	return out;
}
