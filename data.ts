import { DurableObject } from 'cloudflare:workers';
import { published, put, refusal, told } from './installing.ts';

// The bases of a person's data in a Cloudflare account of their own (botzcore DESIGN, «Dónde está cada base»): each
// base a Durable Object with the SQLite Cloudflare gives it, made the first time it is asked anything. It is not part
// of botzcore: this plugin puts it in their account when they ask (engine/, on one of their machines), and from then
// on it is a program of theirs, which they can see and take away.
//
// It runs SQL and nothing else. It speaks what libSQL speaks over HTTP (Hrana 3, `POST /<base>/v3/pipeline`), the
// little of it botzcore's engines use (engine/src/libsql there): what a base is, how many steps it has had and who
// holds it are written in the base itself by the engines, and every change comes in one transaction behind their gate.
// So it keeps no state of its own, counts nothing and lists nothing: a base here is the same as one in a file.
//
// The files are not here: they are in a bucket of R2 of the same account, which the engines ask as S3 with a token of
// that bucket alone, and whose own rule takes away what was set aside (`swept/`) after a while.
//
// It also keeps the token it was put there with, which nobody else does: with it, it puts each newer one of itself
// in its own place, from where this plugin is published, once it has checked that it is the one its plugin.json says.
// Nothing of it is signed: it is trusted as the plugin is. It looks for a newer one by itself, now and then.

type Own = {
	DATA: DurableObjectNamespace<Base>;
	/** What it is asked with. */
	BOTZCORE_SECRET: string;
	/** A token of this account, to put a newer one of itself in place. Never told to anyone. */
	CLOUDFLARE_API_TOKEN: string;
	ACCOUNT: string;
	/** The botzcore it is for. */
	BOTZCORE: string;
	/** What tells apart the program that is running (its SHA-256). */
	PROGRAM: string;
};

/** A value as libSQL says it. */
type Said = { type: 'null' } | { type: 'integer'; value: string } | { type: 'float'; value: number } | { type: 'text'; value: string } | { type: 'blob'; base64: string };

type Stmt = { sql?: string; args?: Said[]; want_rows?: boolean };

type Condition = { type: 'ok' | 'error'; step: number } | { type: 'not'; cond: Condition } | { type: 'and' | 'or'; conds: Condition[] } | { type: 'is_autocommit' };

type Step = { stmt: Stmt; condition?: Condition | null };

/** What a statement came to, as libSQL says it. */
type Result = { cols: { name: string; decltype: null }[]; rows: Said[][]; affected_row_count: number; last_insert_rowid: string | null; rows_read: number; rows_written: number };

/** The question of how many pages a base has, which is answered here and not put to it. */
const pages = /^\s*PRAGMA\s+page_count\s*;?\s*$/i;

/** What a base is called: `<environment>.<part>`, as an engine names it. */
const named = /^[A-Za-z0-9_-]{1,64}\.[a-z0-9-]{1,32}$/;

/** How a statement that only marks a transaction is told apart: Cloudflare's SQLite has its own way, and takes none of these. */
const marking = /^\s*(begin|commit|end|rollback)\b/i;

/** That the transaction a batch began is not to be kept, though nothing went wrong in it. */
class Undone extends Error {}

const given = (said: Said): string | number | null | ArrayBuffer => {
	switch (said?.type) {
		case 'integer': {
			const whole = Number(said.value);
			return Number.isSafeInteger(whole) ? whole : said.value;
		}
		case 'float':
			return said.value;
		case 'text':
			return said.value;
		case 'blob':
			return Uint8Array.from(atob(said.base64), (letter) => letter.charCodeAt(0)).buffer;
		default:
			return null;
	}
};

const saidOf = (value: unknown): Said => {
	if (value === null || value === undefined) return { type: 'null' };
	if (typeof value === 'number') return Number.isInteger(value) ? { type: 'integer', value: String(value) } : { type: 'float', value };
	if (typeof value === 'bigint') return { type: 'integer', value: String(value) };
	if (typeof value === 'string') return { type: 'text', value };
	if (value instanceof ArrayBuffer) return { type: 'blob', base64: btoa(String.fromCharCode(...new Uint8Array(value))) };
	return { type: 'text', value: String(value) };
};

/** Whether a step is to be put, by what those before came to: done, failed, or not put (`undefined`). */
function holds(condition: Condition | null | undefined, done: (boolean | undefined)[], open: boolean): boolean {
	if (!condition) return true;
	switch (condition.type) {
		case 'ok':
			return done[condition.step] === true;
		case 'error':
			return done[condition.step] === false;
		case 'not':
			return !holds(condition.cond, done, open);
		case 'and':
			return condition.conds.every((one) => holds(one, done, open));
		case 'or':
			return condition.conds.some((one) => holds(one, done, open));
		case 'is_autocommit':
			return !open;
	}
	return false;
}

/** One base: a SQLite of its own, made the first time it is asked anything. */
export class Base extends DurableObject<Own> {
	#execute(stmt: Stmt): Result {
		if (typeof stmt?.sql !== 'string') throw new Error('A statement with no SQL.');
		const { sql } = this.ctx.storage;
		// How many pages it has is how an engine asks what a base weighs, as of a file; Cloudflare's SQLite does not let
		// it be read, but says what the base weighs, which is that many pages.
		if (pages.test(stmt.sql)) {
			const size = Number(sql.exec('PRAGMA page_size').one().page_size);
			const read = { cols: [{ name: 'page_count', decltype: null }], rows: [[saidOf(Math.ceil(sql.databaseSize / size))]] };
			return { ...read, affected_row_count: 0, last_insert_rowid: null, rows_read: 0, rows_written: 0 };
		}
		const cursor = sql.exec(stmt.sql, ...(stmt.args ?? []).map(given));
		const rows = [...cursor.raw()].map((row) => row.map(saidOf));
		const cols = cursor.columnNames.map((name) => ({ name, decltype: null }));
		// How many rows that changed, asked right after it: nothing can come in between here.
		const changed = Number(sql.exec('SELECT changes() AS changed').one().changed);
		return { cols, rows, affected_row_count: changed, last_insert_rowid: null, rows_read: cursor.rowsRead, rows_written: cursor.rowsWritten };
	}

	/**
	 * Puts the steps of a batch. One that begins a transaction (`BEGIN`) has the rest put inside one of Cloudflare's,
	 * which is kept only where it was committed and not rolled back after: its own `BEGIN`, `COMMIT` and `ROLLBACK`
	 * are not put, but said done as they would have been.
	 */
	#batch(steps: Step[]): { step_results: (Result | null)[]; step_errors: ({ message: string } | null)[] } {
		const results: (Result | null)[] = [];
		const errors: ({ message: string } | null)[] = [];
		const done: (boolean | undefined)[] = [];
		const empty = (): Result => ({ cols: [], rows: [], affected_row_count: 0, last_insert_rowid: null, rows_read: 0, rows_written: 0 });
		let open = false;
		let undone = false;
		const run = () => {
			for (const { stmt, condition } of steps) {
				if (!holds(condition, done, open)) {
					done.push(undefined);
					results.push(null);
					errors.push(null);
					continue;
				}
				const mark = typeof stmt?.sql === 'string' && marking.exec(stmt.sql)?.[1]?.toLowerCase();
				if (mark) {
					if (mark === 'begin') open = true;
					else if (mark === 'rollback') (undone = true), (open = false);
					else open = false;
					done.push(true);
					results.push(empty());
					errors.push(null);
					continue;
				}
				try {
					results.push(this.#execute(stmt));
					done.push(true);
					errors.push(null);
				} catch (wrong) {
					done.push(false);
					results.push(null);
					errors.push({ message: wrong instanceof Error ? wrong.message : String(wrong) });
				}
			}
			// Begun and never committed is not kept either.
			if (undone || open) throw new Undone();
		};
		const begins = steps.some(({ stmt }) => typeof stmt?.sql === 'string' && /^\s*begin\b/i.test(stmt.sql));
		if (!begins) run();
		else {
			try {
				this.ctx.storage.transactionSync(run);
			} catch (wrong) {
				if (!(wrong instanceof Undone)) throw wrong;
			}
		}
		return { step_results: results, step_errors: errors };
	}

	/** Answers a pipeline of requests, each in turn: nothing is left open between two, as a baton would. */
	pipeline(requests: { type?: string; stmt?: Stmt; batch?: { steps?: Step[] } }[]): unknown[] {
		return requests.map((request) => {
			try {
				switch (request.type) {
					case 'execute':
						return { type: 'ok', response: { type: 'execute', result: this.#execute(request.stmt ?? {}) } };
					case 'batch':
						return { type: 'ok', response: { type: 'batch', result: this.#batch(request.batch?.steps ?? []) } };
					case 'close':
						return { type: 'ok', response: { type: 'close' } };
					default:
						return { type: 'error', error: { message: `Not asked here: ${String(request.type)}.`, code: 'NOT_SUPPORTED' } };
				}
			} catch (wrong) {
				return { type: 'error', error: { message: wrong instanceof Error ? wrong.message : String(wrong) } };
			}
		});
	}
}

/** Whether two texts are the same, told from what each comes to rather than from the texts themselves: how long it takes says nothing of either. */
async function same(one: string, other: string): Promise<boolean> {
	const encoder = new TextEncoder();
	const [a, b] = await Promise.all([told(encoder.encode(one)), told(encoder.encode(other))]);
	let differ = 0;
	for (let at = 0; at < a.length; at++) differ |= a.charCodeAt(at) ^ b.charCodeAt(at);
	return differ === 0;
}

/**
 * Looks at the program published now and, when it is not this one, puts it in this one's place. Only the one its
 * plugin.json says: any other is left where it was, and this one goes on as it is.
 */
async function update(env: Own): Promise<void> {
	const latest: unknown = await (await fetch(`${published}/plugin.json`)).json();
	const sha256 = (latest as { files?: Record<string, unknown> } | null)?.files?.['data.mjs'];
	if (typeof sha256 !== 'string' || sha256 === env.PROGRAM) return;

	const program = new Uint8Array(await (await fetch(`${published}/data.mjs`)).arrayBuffer());
	if ((await told(program)) !== sha256) {
		console.error('The program published is not the one its plugin.json says, and was left alone.');
		return;
	}

	const done = await put(program, { account: env.ACCOUNT, token: env.CLOUDFLARE_API_TOKEN, secret: env.BOTZCORE_SECRET, botzcore: env.BOTZCORE, program: sha256 }, false);
	if (!done.success) console.error(`The newer program could not be put in place: ${refusal(done)}`);
}

/** How often it looks for a newer one of itself, in milliseconds, and when it last did: for as long as this copy of it lives. */
const looking = 6 * 60 * 60_000;
let looked = 0;

export default {
	async fetch(request, env, context) {
		if (!(await same(request.headers.get('authorization') ?? '', `Bearer ${env.BOTZCORE_SECRET}`))) {
			return new Response(null, { status: 401 });
		}

		const { pathname } = new URL(request.url);
		const piped = /^\/([^/]+)\/v3\/pipeline$/.exec(pathname);
		if (request.method === 'POST' && piped) {
			const base = decodeURIComponent(piped[1]);
			if (!named.test(base)) return Response.json({ message: 'No base goes by that name.' }, { status: 400 });
			const asked = (await request.json().catch(() => null)) as { requests?: unknown } | null;
			if (!Array.isArray(asked?.requests)) return Response.json({ message: 'Not a pipeline.' }, { status: 400 });
			if (Date.now() - looked > looking) {
				looked = Date.now();
				context.waitUntil(update(env).catch((error: unknown) => console.error('It could not look for a newer one of itself:', error)));
			}
			const results = await env.DATA.get(env.DATA.idFromName(base)).pipeline(asked.requests);
			return Response.json({ baton: null, base_url: null, results });
		}
		if (request.method === 'POST' && pathname === '/update') {
			context.waitUntil(update(env).catch((error: unknown) => console.error('It could not look for a newer one of itself:', error)));
			return new Response(null, { status: 202 });
		}
		if (pathname === '/about') return Response.json({ program: env.PROGRAM });
		return new Response(null, { status: 404 });
	}
} satisfies ExportedHandler<Own>;
