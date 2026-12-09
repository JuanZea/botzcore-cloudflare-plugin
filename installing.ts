// Putting a person's house in a Cloudflare account of their own (house.ts): the small program that keeps their data
// there, with the database Cloudflare gives it and what it needs to know. Done through Cloudflare's own API, with a
// token of that account: by this plugin's program on one of their machines the first time (engine/), and from then on
// by the house itself, which keeps that token and puts each newer one of itself in its own place.

const api = 'https://api.cloudflare.com/client/v4';

/** What the program is called in the account it is put in. */
export const script = 'botzcore-data';

/** What the bucket of R2 its files are kept in is called, in that same account. */
export const bucket = 'botzcore-data';

/**
 * Where this plugin is published (its latest release), which is where a house finds the one handed out now: its
 * plugin.json says what tells it apart (`files`), and beside it is the house itself. Written the same in engine/.
 */
export const published = 'https://github.com/JuanZea/botzcore-cloudflare-plugin/releases/latest/download';

/** What a house is put in place with, and what it is told of itself. */
export type Placed = {
	/** The account, and a token of it that may put programs there. The house keeps it; nobody else does. */
	account: string;
	token: string;
	/** What the house is asked with: nobody else is answered. */
	secret: string;
	/** The botzcore it is for. */
	botzcore: string;
	/** What tells this program apart from any other (its SHA-256). */
	program: string;
	/**
	 * Whether it has a bucket to keep files in. One put there before files were kept has none, and its token may
	 * not make one: it is put again as it was, and says it keeps no files until its person connects it anew.
	 */
	files: boolean;
};

/** What Cloudflare's API answered, and how it went. */
export type Answer<Result> = { success: boolean; result?: Result; errors?: { code?: number; message?: string }[] };

/** Asks something of Cloudflare's API with a token, and gives what it answered whatever it was. */
export async function cloudflare<Result>(token: string, path: string, init: RequestInit = {}): Promise<Answer<Result>> {
	const response = await fetch(api + path, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
	const answer: unknown = await response.json().catch(() => null);
	if (typeof answer === 'object' && answer !== null && 'success' in answer) return answer as Answer<Result>;
	return { success: false, errors: [{ message: `Cloudflare answered ${response.status} with nothing that can be read.` }] };
}

/** Why Cloudflare said no, in its own words. */
export const refusal = (answer: Answer<unknown>) => answer.errors?.map(({ message }) => message).join(' ') || 'no reason given';

/**
 * Puts the program in the account, in place of whichever was there. The first time it is told to make the database
 * it keeps things in, which is theirs from then on and is not made again.
 */
export function put(bytes: Uint8Array<ArrayBuffer>, house: Placed, first: boolean): Promise<Answer<unknown>> {
	const metadata = {
		main_module: 'house.mjs',
		compatibility_date: '2026-10-01',
		bindings: [
			{ type: 'durable_object_namespace', name: 'HOUSE', class_name: 'House' },
			{ type: 'secret_text', name: 'BOTZCORE_SECRET', text: house.secret },
			{ type: 'secret_text', name: 'CLOUDFLARE_API_TOKEN', text: house.token },
			{ type: 'plain_text', name: 'ACCOUNT', text: house.account },
			{ type: 'plain_text', name: 'BOTZCORE', text: house.botzcore },
			{ type: 'plain_text', name: 'PROGRAM', text: house.program },
			...(house.files ? [{ type: 'r2_bucket', name: 'FILES', bucket_name: bucket }] : [])
		],
		...(first && { migrations: { new_tag: 'v1', new_sqlite_classes: ['House'] } })
	};

	const form = new FormData();
	form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
	form.set('house.mjs', new Blob([bytes], { type: 'application/javascript+module' }), 'house.mjs');
	return cloudflare(house.token, `/accounts/${house.account}/workers/scripts/${script}`, { method: 'PUT', body: form });
}

export const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** What tells a program apart: its SHA-256, in hex. */
export const told = async (program: BufferSource) => hex(await crypto.subtle.digest('SHA-256', program));
