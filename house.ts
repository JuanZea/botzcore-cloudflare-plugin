import { DurableObject } from 'cloudflare:workers';
import { published, put, refusal, told } from './installing.ts';

// A person's house in a Cloudflare account of their own: where their data are kept when they move them there, in
// the SQLite Cloudflare gives it. It is not part of botzcore: this plugin puts it in their account when they ask
// (engine/, on one of their machines), and from then on it is a program of theirs, which they can see and take away.
//
// It is a store and no more. It answers what any place that keeps a person's data answers (engine/src/data): the
// rows a question finds, a change, several changes at once, and how many steps of the layout it has had. What a bot
// is, it does not know: that is the engines', each of which asks it (engine/src/house) with what botzcore gave it
// with its pass.
//
// While the data are being moved, into it or out of it, the engine that moves them holds it (`hold`): nothing is
// changed by any other, which is told they are being moved. Moved out of it, it stays held for good, for what it
// has is no longer where the data are; moved into it, it is let go of (`free`). A hold that is not for good runs out
// by itself, so that an engine that fell halfway leaves nothing shut.
//
// Beside the database of the bots it keeps one for each app (`base`), as a machine keeps a file for each beside
// theirs: each is another of these objects, with a SQLite of its own, made the first time it is laid out and
// written down by the one of the bots (`bases`). Whoever holds the house holds every one of them.
//
// And the files that go with what is said (engine/src/attached), in a bucket of R2 of that same account (`FILES`):
// each once, under what its bytes come to, which R2 itself checks as it takes them. A house put there before files
// One nothing said names any longer is set aside there (`swept/`) and gone for good after a while. A house put there before files
// were kept has no bucket, and says so (`fileless`) until its person connects it anew, with a token that may make one.
//
// It also keeps the token it was put there with, which nobody else does: with it, it puts each newer one of itself
// in its own place, from where this plugin is published, once it has checked that it is the one its plugin.json
// says. Nothing of it is signed: it is trusted as the plugin is. It looks for a newer one by itself, now and then, as
// it is asked things: nobody has to tell it to.

type Own = {
	HOUSE: DurableObjectNamespace<House>;
	/** What it is asked with. */
	BOTZCORE_SECRET: string;
	/** A token of this account, for the house to put a newer one of itself in place. Never told to anyone. */
	CLOUDFLARE_API_TOKEN: string;
	ACCOUNT: string;
	/** The botzcore this house is for. */
	BOTZCORE: string;
	/** What tells apart the program that is running (its SHA-256). */
	PROGRAM: string;
	/** Where its files are kept. None, in a house put there before it kept any. */
	FILES?: R2Bucket;
};

/** One thing asked of the data, as an engine writes it (engine/src/data, `Statement`). */
type Statement = { sql: string; with?: unknown[] };

/** Who holds the house while the data are moved, and until when: for good, where it says no time. */
type Held = { by: string; until: number | null };

/** What an app is called, which names the database kept for it. */
const named = /^[a-z0-9-]{1,32}$/;

/** For how long a hold stands without being asked for again, in milliseconds. */
const holding = 15 * 60_000;

const isStatement = (value: unknown): value is Statement =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as Statement).sql === 'string' &&
	((value as Statement).with === undefined || Array.isArray((value as Statement).with));

/** That the data are being moved, and nothing of them is changed by anyone but who moves them. */
class Moving extends Error {}

/** Where the data are: one of these to an account, with the database Cloudflare gives it. */
export class House extends DurableObject<Own> {
	/** Puts a statement, and takes all it finds: it is not done being asked until it has been read to the end. */
	#rows({ sql, with: given = [] }: Statement): Record<string, unknown>[] {
		// A yes or no is kept as the number SQLite keeps it as.
		const values = given.map((value) => (typeof value === 'boolean' ? Number(value) : value)) as (string | number | null)[];
		return this.ctx.storage.sql.exec(sql, ...values).toArray();
	}

	/** Who holds it now, if anyone does still. */
	#held(now = Date.now()): Held | undefined {
		const held = this.ctx.storage.kv.get<Held>('held');
		return held && (held.until === null || held.until > now) ? held : undefined;
	}

	/** Lets a change through only where nobody holds the house, or it is who holds it that asks. */
	#changing(by: unknown) {
		const held = this.#held();
		if (held && held.by !== by) throw new Moving();
	}

	#answer(asked: Record<string, unknown>): unknown {
		const { storage } = this.ctx;
		const { by } = asked;
		switch (asked.ask) {
			case 'all':
				if (!isStatement(asked)) break;
				return { rows: this.#rows(asked) };
			case 'run': {
				if (!isStatement(asked)) break;
				this.#changing(by);
				this.#rows(asked);
				// How many rows that changed, asked right after it: nothing can come in between here.
				return { changed: Number(storage.sql.exec('select changes() as changed').one().changed) };
			}
			case 'batch': {
				const { changes } = asked;
				if (!Array.isArray(changes) || !changes.every(isStatement)) break;
				this.#changing(by);
				storage.transactionSync(() => changes.forEach((change) => this.#rows(change)));
				return {};
			}
			case 'laid':
				// Of which database, where it is that of an app: whoever asks tells by it that this house keeps them apart.
				return { laid: storage.kv.get<number>('laid') ?? 0, ...(typeof asked.base === 'string' && { base: asked.base }) };
			case 'bases':
				return { bases: storage.kv.get<string[]>('bases') ?? [] };
			case 'base': {
				// Asked of the one of the bots, before the database of an app is laid out: written down as one there
				// is. Who holds the house is said back, for that one to be held alike from its first moment.
				const { base } = asked;
				if (typeof base !== 'string' || !named.test(base)) break;
				this.#changing(by);
				const bases = storage.kv.get<string[]>('bases') ?? [];
				if (!bases.includes(base)) storage.kv.put('bases', [...bases, base].sort());
				return { held: this.#held() ?? null };
			}
			case 'lay': {
				// The changes of a step, and having had that many from then on: both, or neither. Cloudflare's SQLite
				// has no number of its own for whoever uses it to keep, as a file has: it is kept beside it.
				const { step, changes } = asked;
				if (typeof step !== 'number' || !Number.isInteger(step) || step < 1 || !Array.isArray(changes) || !changes.every(isStatement)) break;
				this.#changing(by);
				// Laid one after the other, and each once: a step it has had already is not done again.
				const based = typeof asked.base === 'string' && { base: asked.base };
				if (step !== (storage.kv.get<number>('laid') ?? 0) + 1) return { laid: storage.kv.get<number>('laid') ?? 0, ...based };
				storage.transactionSync(() => {
					changes.forEach((change) => this.#rows(change));
					storage.kv.put('laid', step);
				});
				return { laid: step, ...based };
			}
			case 'hold': {
				if (typeof asked.by !== 'string' || !asked.by) break;
				const held = this.#held();
				// One that is held for a while is another's until that runs out. Held for good, it is whoever comes to move the data in.
				if (held && held.by !== asked.by && held.until !== null) throw new Moving();
				// Until when, where the one of the bots says: the database of an app is held for as long as it is.
				const until = asked.sealed === true ? null : typeof asked.until === 'number' ? asked.until : Date.now() + holding;
				storage.kv.put('held', { by: asked.by, until } satisfies Held);
				return { until };
			}
			case 'free': {
				if (this.#held()?.by === asked.by) storage.kv.delete('held');
				return {};
			}
		}
		return undefined;
	}

	async fetch(request: Request): Promise<Response> {
		const asked: unknown = await request.json().catch(() => null);
		if (typeof asked !== 'object' || asked === null) return Response.json({ why: 'broken' }, { status: 400 });
		try {
			const answered = this.#answer(asked as Record<string, unknown>);
			return answered === undefined ? Response.json({ why: 'broken' }, { status: 400 }) : Response.json(answered);
		} catch (wrong) {
			if (wrong instanceof Moving) return Response.json({ why: 'moving' }, { status: 409 });
			// What the database would not take: said to who asked, which is an engine of whose house this is.
			return Response.json({ why: 'broken', message: wrong instanceof Error ? wrong.message : String(wrong) }, { status: 422 });
		}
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
 * Looks at the house published now and, when it is not this one, puts it in this one's place. Only the one its
 * plugin.json says: any other is left where it was, and this one goes on as it is.
 */
async function update(env: Own): Promise<void> {
	const latest: unknown = await (await fetch(`${published}/plugin.json`)).json();
	const sha256 = (latest as { files?: Record<string, unknown> } | null)?.files?.['house.mjs'];
	if (typeof sha256 !== 'string' || sha256 === env.PROGRAM) return;

	const program = new Uint8Array(await (await fetch(`${published}/house.mjs`)).arrayBuffer());
	if ((await told(program)) !== sha256) {
		console.error('The house published is not the one its plugin.json says, and was left alone.');
		return;
	}

	const done = await put(
		program,
		{ account: env.ACCOUNT, token: env.CLOUDFLARE_API_TOKEN, secret: env.BOTZCORE_SECRET, botzcore: env.BOTZCORE, program: sha256, files: !!env.FILES },
		false
	);
	if (!done.success) console.error(`The newer house could not be put in place: ${refusal(done)}`);
}

/**
 * Puts what an engine asks to the database it is asked of: that of the bots, or the one of an app (`base`). A hold
 * and its letting go are of the whole house: asked of the one of the bots, and then of every other there is.
 */
async function ask(request: Request, env: Own): Promise<Response> {
	const asked: unknown = await request.json().catch(() => null);
	if (typeof asked !== 'object' || asked === null) return Response.json({ why: 'broken' }, { status: 400 });
	const { ask, base, by } = asked as Record<string, unknown>;
	const of = (name: string) => env.HOUSE.get(env.HOUSE.idFromName(name));
	const put = (to: DurableObjectStub<House>, said: unknown) =>
		to.fetch(new Request(request.url, { method: 'POST', body: JSON.stringify(said), headers: { 'content-type': 'application/json' } }));
	const bots = of('house');

	if (base === undefined) {
		const answered = await put(bots, asked);
		if (!answered.ok || (ask !== 'hold' && ask !== 'free')) return answered;
		const held = (await answered.clone().json()) as { until?: number | null };
		const { bases } = (await (await put(bots, { ask: 'bases' })).json()) as { bases: string[] };
		const all = await Promise.all(bases.map((name) => put(of(`base:${name}`), ask === 'hold' ? { ...asked, until: held.until } : asked)));
		return all.find((one) => !one.ok) ?? answered;
	}

	if (typeof base !== 'string' || !named.test(base)) return Response.json({ why: 'broken' }, { status: 400 });
	// Nothing of the whole house is asked of the database of one app.
	if (ask === 'hold' || ask === 'free' || ask === 'bases' || ask === 'base') return Response.json({ why: 'broken' }, { status: 400 });
	const app = of(`base:${base}`);
	if (ask === 'lay') {
		const known = await put(bots, { ask: 'base', base, by });
		if (!known.ok) return known;
		const { held } = (await known.json()) as { held: Held | null };
		if (held) {
			const alike = await put(app, { ask: 'hold', by: held.by, sealed: held.until === null, until: held.until });
			if (!alike.ok) return alike;
		}
	}
	return put(app, asked);
}

/** What a kept file goes by: what its bytes come to, written out. */
const filed = /^[0-9a-f]{64}$/;

/** How large a file may be, and how much of one is read at once, in bytes (engine/src/attached). */
const largest = 50 * 1024 * 1024;
const part = 180 * 1024;

/** For how long a file that was set aside is kept before it is gone for good, in milliseconds (engine/src/attached). */
const swept = 30 * 24 * 60 * 60_000;

/** Said with there being no such file: a house from before files were kept answers the same number, without this. */
const gone = { 'x-why': 'missing' };

/**
 * Keeps a file, says how large one is, gives a part of one, or lists them all. A file is never changed: one of that
 * name is those bytes, so keeping it is in nobody's way even while the data are being moved.
 */
async function files(request: Request, kept: R2Bucket | undefined, url: URL): Promise<Response> {
	if (!kept) return Response.json({ why: 'fileless' }, { status: 501 });
	if (url.pathname === '/files') {
		if (request.method !== 'GET') return new Response(null, { status: 405 });
		const all: { id: string; size: number }[] = [];
		let cursor: string | undefined;
		do {
			const listed = await kept.list({ prefix: 'files/', cursor });
			for (const { key, size } of listed.objects) all.push({ id: key.slice(6), size });
			cursor = listed.truncated ? listed.cursor : undefined;
		} while (cursor);
		return Response.json({ files: all });
	}

	if (url.pathname === '/sweep') {
		if (request.method !== 'POST') return new Response(null, { status: 405 });
		const asked = (await request.json().catch(() => null)) as { files?: unknown } | null;
		const ids = Array.isArray(asked?.files) ? asked.files.filter((id): id is string => typeof id === 'string' && filed.test(id)) : [];
		// Set aside, not taken away: under another name, where nothing reads it, written anew so that when says since when.
		for (const id of ids) {
			const found = await kept.get(`files/${id}`);
			if (!found) continue;
			await kept.put(`swept/${id}`, found.body, { sha256: id });
			await kept.delete(`files/${id}`);
		}
		// And those set aside long ago are gone for good.
		const old: string[] = [];
		let cursor: string | undefined;
		do {
			const listed = await kept.list({ prefix: 'swept/', cursor });
			for (const { key, uploaded } of listed.objects) if (Date.now() - uploaded.getTime() > swept) old.push(key);
			cursor = listed.truncated ? listed.cursor : undefined;
		} while (cursor);
		for (let at = 0; at < old.length; at += 1000) await kept.delete(old.slice(at, at + 1000));
		return Response.json({});
	}

	// Every file it keeps, those set aside too, gone for good: once the data were moved out of it, nothing of them
	// is left here (engine/src/server/moving).
	if (url.pathname === '/empty') {
		if (request.method !== 'POST') return new Response(null, { status: 405 });
		for (const prefix of ['files/', 'swept/']) {
			for (;;) {
				const listed = await kept.list({ prefix });
				if (!listed.objects.length) break;
				await kept.delete(listed.objects.map(({ key }) => key));
			}
		}
		return Response.json({});
	}

	const id = url.pathname.slice(6);
	if (!filed.test(id)) return Response.json({ why: 'broken' }, { status: 400 });
	const key = `files/${id}`;
	switch (request.method) {
		case 'PUT': {
			const size = Number(request.headers.get('content-length') ?? NaN);
			if (!Number.isInteger(size) || size > largest || !request.body) return Response.json({ why: 'unfit' }, { status: 413 });
			// Kept only where what came is what it is named by: R2 turns away anything else.
			try {
				await kept.put(key, request.body, { sha256: id });
			} catch (wrong) {
				return Response.json({ why: 'broken', message: wrong instanceof Error ? wrong.message : String(wrong) }, { status: 422 });
			}
			return Response.json({ size });
		}
		case 'HEAD': {
			const found = await kept.head(key);
			return new Response(null, { status: found ? 200 : 404, headers: found ? { 'x-size': String(found.size) } : gone });
		}
		case 'GET': {
			const at = Number(url.searchParams.get('at') ?? 0);
			const found = await kept.head(key);
			if (!found) return Response.json({ why: 'missing' }, { status: 404, headers: gone });
			if (!Number.isInteger(at) || at < 0 || at > found.size) return Response.json({ why: 'unfit' }, { status: 416 });
			const length = Math.min(part, found.size - at);
			// R2 reads no part of nothing: the end of a file, and all of an empty one, is said without asking it.
			const read = length > 0 ? await kept.get(key, { range: { offset: at, length } }) : null;
			if (length > 0 && !read) return Response.json({ why: 'missing' }, { status: 404, headers: gone });
			return new Response(read?.body ?? null, { headers: { 'content-type': 'application/octet-stream', 'x-size': String(found.size) } });
		}
	}
	return new Response(null, { status: 405 });
}

/** How often it looks for a newer one of itself, in milliseconds, and when it last did: for as long as this copy of it lives. */
const looking = 6 * 60 * 60_000;
let looked = 0;

export default {
	async fetch(request, env, context) {
		if (!(await same(request.headers.get('authorization') ?? '', `Bearer ${env.BOTZCORE_SECRET}`))) {
			return new Response(null, { status: 401 });
		}

		const url = new URL(request.url);
		const { pathname } = url;
		if (pathname === '/files' || pathname === '/sweep' || pathname === '/empty' || pathname.startsWith('/file/')) return files(request, env.FILES, url);
		if (request.method === 'POST' && pathname === '/ask') {
			if (Date.now() - looked > looking) {
				looked = Date.now();
				context.waitUntil(update(env).catch((error: unknown) => console.error('The house could not look for a newer one:', error)));
			}
			return ask(request, env);
		}
		if (request.method === 'POST' && pathname === '/update') {
			context.waitUntil(update(env).catch((error: unknown) => console.error('The house could not look for a newer one:', error)));
			return new Response(null, { status: 202 });
		}
		if (pathname === '/about') return Response.json({ program: env.PROGRAM, files: !!env.FILES });
		return new Response(null, { status: 404 });
	}
} satisfies ExportedHandler<Own>;
