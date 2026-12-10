import type { Kit, Machine, Parts, Store } from '@botzcore/cli/kit';

// This plugin's part for the page: in its box among the plugins, how its stores stand; and on its own page,
// putting them in the person's account and letting them go. Drawn with nothing but the page's own elements. Its
// own page is its own to draw, and it wears Cloudflare's look and mark, not botzcore's (`look`, below): only the
// line in its box among the plugins is dressed as the rest.
//
// Putting them there is done by this plugin's own program on one of the person's machines (engine/), which is told
// the token and answers where each store is and what it is asked with: Cloudflare's API does not answer a page. They
// are then written down by botzcore (`kit.stores`), which is what makes each a place a part of their data can be
// moved to: the one of the bases (data.ts); and the one of a copy of the files (a bucket of R2), which live on a machine.

/** What the program is called in the account it is put in (engine/src/main.rs). */
const script = 'botzcore-data';
/** What the person calls it, among the places their data can be. */
const name = 'Tu Cloudflare';

type State = { at?: string; data: boolean; unsure?: string };

type Child = Node | string | false | undefined;
/** Makes an element, with what it is told of itself and what goes in it. */
function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, said: Omit<Partial<HTMLElementTagNameMap[Tag]>, 'style'> & { style?: string } = {} as never, ...children: Child[]): HTMLElementTagNameMap[Tag] {
	const { style, ...rest } = said as { style?: string };
	const made = Object.assign(document.createElement(tag), rest);
	if (style) made.setAttribute('style', style);
	for (const child of children) if (child !== false && child !== undefined) made.append(child);
	return made;
}

/** How its stores stand: where the one of the bases answers, and whether any part of their data is in either. */
const stood = (stores: Store[]): State => {
	const bases = stores.find(({ kind }) => kind === 'libsql');
	return { at: bases && new URL(bases.url).host, data: stores.some(({ used }) => used) };
};

const stands = (kit: Kit): Promise<State | undefined> => kit.stores.list().then(stood, () => undefined);

/** The machine of theirs that puts it there: the one the page is on, where it answers, or any other that does. */
const doer = (kit: Kit): Machine | undefined => {
	const answering = kit.machines();
	return answering.find(({ here }) => here) ?? answering[0];
};

const muted = 'color: var(--color-muted); font-size: 0.8125rem; line-height: 1.5;';

/** In its box among the plugins: how its stores stand, in a line. */
function tile(into: HTMLElement, kit: Kit) {
	const line = el('p', { style: muted }, 'Mirando…');
	into.append(line);
	let gone = false;
	void stands(kit).then((state) => {
		if (gone) return;
		line.textContent = !state ? 'No contesta ahora.' : !state.at ? 'Sin conectar' : state.data ? `Hay datos tuyos aquí · ${state.at}` : `Conectado · ${state.at}`;
	});
	return () => void (gone = true);
}

// Cloudflare's own form for making a token, opened with everything in it: what it is to be called and what it is
// to be allowed, and no more than that: to put programs in the account, which is what keeps the bases, to make the
// bucket of R2 the files are kept in, to make the token of that bucket alone that the engines ask it with, and to say
// which account it is of.
const allowed = encodeURIComponent(
	JSON.stringify([
		{ key: 'workers_scripts', type: 'edit' },
		{ key: 'workers_r2', type: 'edit' },
		{ key: 'account_api_tokens', type: 'edit' },
		{ key: 'account_settings', type: 'read' }
	])
);
const making = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${allowed}&accountId=%2A&zoneId=all&name=${script}`;

// Cloudflare's look, for its own page: its colours, light and dark as botzcore is worn, and every rule under `.cf`,
// so that nothing of it reaches the rest of the page.
const dark = `--cf-bg: #1d1d1d; --cf-card: #262626; --cf-line: #404040; --cf-ink: #f2f2f2; --cf-muted: #b3b3b3; --cf-link: #6ea8ff; --cf-button: #2c7be5; --cf-button-over: #4a90ee; --cf-info: #1c2b40; --cf-warn: #3d2a17; --cf-red: #ff8a7a; --cf-field: #1d1d1d;`;
const look = `
.cf { --cf-orange: #f6821f; --cf-bg: #f7f7f8; --cf-card: #fff; --cf-line: #d9d9d9; --cf-ink: #1d1d1d; --cf-muted: #595959; --cf-link: #0051c3; --cf-button: #0051c3; --cf-button-over: #003681; --cf-info: #e9f1fb; --cf-warn: #fef1e6; --cf-green: #2db35e; --cf-red: #b0291a; --cf-field: #fff;
	flex: 1; display: flex; flex-direction: column; background: var(--cf-bg); color: var(--cf-ink); font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 0.875rem; line-height: 1.5; }
html[data-theme='dark'] .cf { ${dark} }
@media (prefers-color-scheme: dark) { html:not([data-theme='light']) .cf { ${dark} } }
.cf-top { display: flex; align-items: center; gap: 0.625rem; padding: 0.875rem 1.5rem; background: var(--cf-card); border-bottom: 1px solid var(--cf-line); box-shadow: inset 0 3px 0 var(--cf-orange); }
.cf-top svg { width: 2.25rem; height: 2.25rem; flex: none; }
.cf-word { font-weight: 800; font-size: 1.0625rem; letter-spacing: 0.06em; text-transform: uppercase; }
.cf-top .cf-link { margin-left: auto; }
.cf-main { width: 100%; max-width: 46rem; margin: 0 auto; padding: 1.75rem 1.5rem 3rem; display: flex; flex-direction: column; gap: 1rem; }
.cf-title { font-size: 1.5rem; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; }
.cf-muted { color: var(--cf-muted); }
.cf-small { color: var(--cf-muted); font-size: 0.8125rem; }
.cf-card { background: var(--cf-card); border: 1px solid var(--cf-line); border-radius: 0.5rem; padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; }
.cf-head { display: flex; align-items: center; gap: 0.625rem; font-size: 1rem; font-weight: 600; }
.cf-step { display: grid; place-items: center; flex: none; width: 1.5rem; height: 1.5rem; border-radius: 50%; background: var(--cf-orange); color: #fff; font-size: 0.8125rem; font-weight: 700; }
.cf-link { color: var(--cf-link); font-weight: 500; text-decoration: none; }
.cf-link:hover { text-decoration: underline; }
.cf-button { display: inline-flex; align-items: center; justify-content: center; gap: 0.375rem; padding: 0.5rem 1rem; border: 1px solid var(--cf-button); border-radius: 0.375rem; background: var(--cf-button); color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; transition: background-color 160ms, border-color 160ms, color 160ms, opacity 160ms; }
.cf-button:hover:not(:disabled) { background: var(--cf-button-over); border-color: var(--cf-button-over); }
.cf-button:focus-visible, .cf-input:focus-visible { outline: 2px solid var(--cf-link); outline-offset: 2px; }
.cf-button:disabled { opacity: 0.45; cursor: not-allowed; }
.cf-button.cf-plain { background: transparent; color: var(--cf-link); border-color: var(--cf-link); }
.cf-button.cf-plain:hover:not(:disabled) { background: var(--cf-info); border-color: var(--cf-link); }
.cf-button.cf-danger { background: transparent; color: var(--cf-red); border-color: var(--cf-red); }
.cf-button.cf-danger:hover:not(:disabled) { background: var(--cf-red); border-color: var(--cf-red); color: var(--cf-card); }
.cf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.625rem; }
.cf-input { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid var(--cf-line); border-radius: 0.375rem; background: var(--cf-field); color: var(--cf-ink); font: inherit; }
.cf-input::placeholder { color: var(--cf-muted); opacity: 0.8; }
.cf-form { display: flex; flex-direction: column; align-items: flex-start; gap: 0.625rem; }
.cf-table { border: 1px solid var(--cf-line); border-radius: 0.375rem; overflow: hidden; font-size: 0.8125rem; }
.cf-table > div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.4375rem 0.75rem; }
.cf-table > div + div { border-top: 1px solid var(--cf-line); }
.cf-table span:last-child { color: var(--cf-muted); }
.cf-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.8125rem; }
.cf-alert { padding: 0.75rem 1rem; border-radius: 0.375rem; border-left: 4px solid var(--cf-link); background: var(--cf-info); font-size: 0.8125rem; }
.cf-alert.cf-warns { border-left-color: var(--cf-orange); background: var(--cf-warn); }
.cf-alert.cf-wrong { border-left-color: var(--cf-red); background: var(--cf-warn); }
.cf-pill { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.125rem 0.625rem; border: 1px solid var(--cf-line); border-radius: 999px; background: var(--cf-card); font-size: 0.75rem; font-weight: 500; }
.cf-pill::before { content: ''; width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--cf-muted); }
.cf-pill.cf-on::before { background: var(--cf-green); }
`;
/** Cloudflare's cloud, as in icon.svg. */
const cloud = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#F38020" d="M16.5088 16.8447c.1475-.5068.0908-.9707-.1553-1.3154-.2246-.3164-.6045-.499-1.0615-.5205l-8.6592-.1123a.1559.1559 0 0 1-.1333-.0713c-.0283-.042-.0351-.0986-.021-.1553.0278-.084.1123-.1484.2036-.1562l8.7359-.1123c1.0351-.0489 2.1601-.8868 2.5537-1.9136l.499-1.3013c.0215-.0561.0293-.1128.0147-.168-.5625-2.5463-2.835-4.4453-5.5499-4.4453-2.5039 0-4.6284 1.6177-5.3876 3.8614-.4927-.3658-1.1187-.5625-1.794-.499-1.2026.119-2.1665 1.083-2.2861 2.2856-.0283.31-.0069.6128.0635.894C1.5683 13.171 0 14.7754 0 16.752c0 .1748.0142.3515.0352.5273.0141.083.0844.1475.1689.1475h15.9814c.0909 0 .1758-.0645.2032-.1553l.12-.4268zm2.7568-5.5634c-.0771 0-.1611 0-.2383.0112-.0566 0-.1054.0415-.127.0976l-.3378 1.1744c-.1475.5068-.0918.9707.1543 1.3164.2256.3164.6055.498 1.0625.5195l1.8437.1133c.0557 0 .1055.0263.1329.0703.0283.043.0351.1074.0214.1562-.0283.084-.1132.1485-.204.1553l-1.921.1123c-1.041.0488-2.1582.8867-2.5527 1.914l-.1406.3585c-.0283.0713.0215.1416.0986.1416h6.5977c.0771 0 .1474-.0489.169-.126.1122-.4082.1757-.837.1757-1.2803 0-2.6025-2.125-4.727-4.7344-4.727"/></svg>`;

/** Its own page: the whole of it under botzcore's bar, in Cloudflare's look. */
function page(into: HTMLElement, kit: Kit) {
	const box = el('main', { className: 'cf-main' });
	const mark = el('span', { style: 'display: contents;' });
	mark.innerHTML = cloud;
	const top = el('header', { className: 'cf-top' }, mark, el('span', { className: 'cf-word' }, 'Cloudflare'), el('a', { className: 'cf-link', href: 'https://dash.cloudflare.com', target: '_blank', rel: 'noreferrer' }, 'Abrir tu panel ↗'));
	into.append(el('div', { className: 'cf' }, el('style', {}, look), top, box));
	let gone = false;
	let state: State | undefined;
	let problem = '';
	let busy = false;
	// Letting it go is asked for twice: the first press only arms its button, for a while.
	let armed = false;
	let disarm: ReturnType<typeof setTimeout> | undefined;
	// Which machine was to do it when the page was last drawn: drawn again once another is.
	let doing: string | undefined;
	// What the person typed, kept while the page is drawn again.
	let token = '';
	let account = '';

	const note = (...children: Child[]) => el('p', { className: 'cf-small' }, ...children);
	const card = (...children: Child[]) => el('section', { className: 'cf-card' }, ...children);
	const head = (step: string | false, text: string, ...more: Child[]) => el('h2', { className: 'cf-head' }, step && el('span', { className: 'cf-step' }, step), text, ...more);
	const row = (what: string, how: Child) => el('div', {}, el('span', {}, what), el('span', {}, how));

	function draw() {
		if (gone) return;
		const machine = doer(kit);
		doing = machine?.id;
		const pill = el('span', { className: `cf-pill${state?.at ? ' cf-on' : ''}` }, !state ? 'Mirando…' : !state.at ? 'Sin conectar' : state.data ? 'Con datos tuyos' : 'Conectado');
		const parts: Child[] = [
			el('div', { className: 'cf-row' }, el('h1', { className: 'cf-title' }, 'Tus datos en tu Cloudflare'), pill),
			el(
				'p',
				{ className: 'cf-muted' },
				`Este plugin monta en tu cuenta de Cloudflare un programa pequeño, «${script}», que guarda tus datos, y un depósito de R2 con el mismo nombre para una copia de tus archivos adjuntos, que siguen viviendo en tu equipo. Son tuyos: los ves en tu panel de Cloudflare y los puedes quitar. Conectarlo no mueve nada: cada parte de tus datos se muda cuando tú lo digas, en Ajustes → Datos.`
			)
		];

		if (!state) parts.push(card(note(problem || 'Mirando cómo está…')));
		else if (state.at) {
			const forget = el('button', { type: 'button', className: 'cf-button cf-danger', disabled: busy || state.data }, armed ? '¿Desconectar?' : 'Desconectar');
			forget.onclick = () => void disconnect();
			const data = el('button', { type: 'button', className: 'cf-button' }, state.data ? 'Ver dónde están tus datos' : 'Mudar mis datos aquí');
			data.onclick = () => kit.go('/settings/data');
			parts.push(
				card(
					head(false, state.data ? 'Hay datos tuyos aquí' : 'Conectado'),
					el('div', { className: 'cf-table' }, row('Worker', el('span', { className: 'cf-mono' }, state.at)), row('Depósito de R2', el('span', { className: 'cf-mono' }, script))),
					state.data ? note('Para desconectarlo, muda antes esas partes de tus datos a otro sitio.') : note('Tus datos siguen donde estaban. Para traer una parte, elígelo en Ajustes → Datos.'),
					el('div', { className: 'cf-row' }, data, forget)
				)
			);
		} else {
			const link = el('a', { className: 'cf-button cf-plain', href: making, target: '_blank', rel: 'noreferrer' }, 'Crear el token en Cloudflare ↗');
			const tokenBox = el('input', { className: 'cf-input cf-mono', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Token de Cloudflare', value: token });
			tokenBox.setAttribute('aria-label', 'Token de Cloudflare');
			const accountBox = el('input', { className: 'cf-input cf-mono', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'ID de tu cuenta (32 letras y números)', value: account });
			accountBox.setAttribute('aria-label', 'ID de tu cuenta de Cloudflare');
			const send = el('button', { type: 'submit', className: 'cf-button' }, busy ? 'Montando…' : 'Conectar');
			const fit = () => /^[\w-]{30,200}$/.test(token.trim()) && (account.trim() ? /^[0-9a-f]{32}$/.test(account.trim()) : !state?.unsure);
			send.disabled = busy || !machine || !fit();
			tokenBox.oninput = () => ((token = tokenBox.value), (send.disabled = busy || !machine || !fit()));
			accountBox.oninput = () => ((account = accountBox.value), (send.disabled = busy || !machine || !fit()));
			const form = el('form', { className: 'cf-form' }, tokenBox, state.unsure ? accountBox : false, state.unsure ? note(state.unsure) : false, send);
			form.onsubmit = (event) => (event.preventDefault(), void connect());
			parts.push(
				card(
					head('1', 'Crea un token de API'),
					note('Para montarlo hace falta un token de tu cuenta. Se usa una vez y no se guarda en botzcore: se lo queda solo tu programa, para actualizarse.'),
					el('div', { className: 'cf-table' }, row('Workers Scripts', 'Edit'), row('Workers R2 Storage', 'Edit'), row('Account API Tokens', 'Edit'), row('Account Settings', 'Read')),
					note('Se abre el formulario ya relleno, con esos cuatro permisos. Créalo y copia el token.'),
					el('div', { className: 'cf-row' }, link)
				),
				card(
					head('2', 'Pega el token y conecta'),
					form,
					note(machine ? `Lo monta tu máquina ${machine.name}: Cloudflare no deja hacerlo desde una página.` : 'Para conectar hace falta una de tus máquinas encendida: es ella la que lo monta en tu cuenta.')
				),
				el('p', { className: 'cf-alert' }, 'La copia de tus archivos se guarda en R2, que hay que tener activado en tu cuenta: se activa una vez en el panel de Cloudflare, en «R2», y pide una tarjeta aunque no se pague.'),
				el('p', { className: 'cf-alert cf-warns' }, 'Si ya tenías conectado un Cloudflare de antes, conectarlo de nuevo lo sustituye, y lo que guardaba se pierde.')
			);
		}
		if (state && problem) parts.push(el('p', { className: 'cf-alert cf-wrong', role: 'alert' }, problem));
		box.replaceChildren(...parts.filter((part): part is Node => part instanceof Node));
	}

	async function connect() {
		const otherwise = 'No se pudo montar el programa en tu Cloudflare.';
		busy = true;
		problem = '';
		draw();
		try {
			const machine = doer(kit);
			if (!machine) throw new Error('Ninguna de tus máquinas contesta ahora. Enciende una y vuelve a intentarlo.');
			type Put = { url?: string; secret?: string };
			const said = (await kit.tell(machine.id, { ask: 'connect', token: token.trim(), account: account.trim() || undefined })) as { bases?: Put; files?: Put; message?: string; unsure?: string } | null;
			// Not a failure so much as a question: what is still to be said.
			if (said?.unsure) state = { ...(state ?? { data: false }), unsure: said.unsure };
			else if (!said?.bases?.url || !said.bases.secret || !said.files?.url || !said.files.secret) throw new Error(said?.message ?? otherwise);
			else {
				await kit.stores.settle({ kind: 'libsql', url: said.bases.url, secret: said.bases.secret, name });
				state = stood(await kit.stores.settle({ kind: 's3', url: said.files.url, secret: said.files.secret, name }));
				// Not kept by the page a moment longer than it takes.
				token = account = '';
				kit.changed();
			}
		} catch (wrong) {
			problem = wrong instanceof Error ? wrong.message : otherwise;
		}
		busy = false;
		draw();
	}

	async function disconnect() {
		clearTimeout(disarm);
		if (!armed) {
			armed = true;
			disarm = setTimeout(() => ((armed = false), draw()), 4_000);
			return draw();
		}
		armed = false;
		busy = true;
		problem = '';
		draw();
		try {
			await kit.stores.unsettle('s3');
			state = stood(await kit.stores.unsettle('libsql'));
			kit.changed();
		} catch (wrong) {
			problem = wrong instanceof Error ? wrong.message : 'No se pudo desconectar tu Cloudflare.';
		}
		busy = false;
		draw();
	}

	draw();
	void stands(kit).then((found) => {
		state = found;
		if (!found) problem = 'botzcore no contesta ahora. Prueba en un momento.';
		draw();
	});
	// Their machines come onto the line by themselves: which one would do it is said as it is.
	const watching = setInterval(() => !busy && doer(kit)?.id !== doing && draw(), 1500);
	return () => {
		gone = true;
		clearInterval(watching);
		clearTimeout(disarm);
	};
}

export default { tile, page } satisfies Parts;
