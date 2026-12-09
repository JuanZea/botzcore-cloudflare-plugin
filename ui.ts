import type { Kit, Machine, Parts, Stands } from '@botzcore/cli/kit';

// This plugin's part for the page: in its box among the plugins, how the store stands; and on its own page,
// putting one in the person's account and letting it go. Drawn with nothing but the page's own elements, and
// dressed with what botzcore's page already has (its `settings-*` classes and its tokens), so it weighs next to
// nothing and looks like the rest.
//
// Putting it there is done by this plugin's own program on one of the person's machines (engine/), which is told
// the token and answers where the store is and what it is asked with: Cloudflare's API does not answer a page. That
// is then written down by botzcore (`kit.house`), which is what makes it a place their data can be moved to.

/** What the program is called in the account it is put in (engine/src/main.rs). */
const script = 'botzcore-data';
/** What the person calls it, among the places their data can be. */
const name = 'Tu Cloudflare';

type State = { at?: string; data: boolean; taken: boolean; unsure?: string };

type Child = Node | string | false | undefined;
/** Makes an element, with what it is told of itself and what goes in it. */
function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, said: Omit<Partial<HTMLElementTagNameMap[Tag]>, 'style'> & { style?: string } = {} as never, ...children: Child[]): HTMLElementTagNameMap[Tag] {
	const { style, ...rest } = said as { style?: string };
	const made = Object.assign(document.createElement(tag), rest);
	if (style) made.setAttribute('style', style);
	for (const child of children) if (child !== false && child !== undefined) made.append(child);
	return made;
}

const stood = ({ url, data, taken }: Stands): State => ({ at: url && new URL(url).host, data, taken });

const stands = (kit: Kit): Promise<State | undefined> => kit.house.stands().then(stood, () => undefined);

/** The machine of theirs that puts it there: the one the page is on, where it answers, or any other that does. */
const doer = (kit: Kit): Machine | undefined => {
	const answering = kit.machines();
	return answering.find(({ here }) => here) ?? answering[0];
};

const muted = 'color: var(--color-muted); font-size: 0.8125rem; line-height: 1.5;';

/** In its box among the plugins: how the house stands, in a line. */
function tile(into: HTMLElement, kit: Kit) {
	const line = el('p', { style: muted }, 'Mirando…');
	into.append(line);
	let gone = false;
	void stands(kit).then((state) => {
		if (gone) return;
		line.textContent = !state ? 'No contesta ahora.' : !state.at ? 'Sin conectar' : state.data ? `Tus datos están aquí · ${state.at}` : `Conectado · ${state.at}`;
	});
	return () => void (gone = true);
}

// Cloudflare's own form for making a token, opened with everything in it: what it is to be called and what it is
// to be allowed, and no more than that: to put programs in the account, which is what a house is, to make and use
// the bucket of R2 it keeps files in, and to say which account it is of.
const allowed = encodeURIComponent(
	JSON.stringify([
		{ key: 'workers_scripts', type: 'edit' },
		{ key: 'workers_r2', type: 'edit' },
		{ key: 'account_settings', type: 'read' }
	])
);
const making = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${allowed}&accountId=%2A&zoneId=all&name=${script}`;

/** Its own page: the whole of it under botzcore's bar. */
function page(into: HTMLElement, kit: Kit) {
	const box = el('div', { style: 'max-width: 34rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; display: flex; flex-direction: column; gap: 0.75rem;' });
	into.append(box);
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

	const note = (...children: Child[]) => el('p', { style: muted }, ...children);

	function draw() {
		if (gone) return;
		const machine = doer(kit);
		doing = machine?.id;
		const parts: Child[] = [
			el('h3', { className: 'settings-heading' }, 'Tus datos en tu Cloudflare'),
			el(
				'p',
				{ className: 'settings-description' },
				`Este plugin monta en tu cuenta de Cloudflare un programa pequeño, «${script}», que guarda tus datos ahí. Es tuyo: lo ves en tu panel de Cloudflare y lo puedes quitar. Conectarlo no mueve nada: tus datos se mudan cuando tú lo digas, en Ajustes → Datos.`
			)
		];

		if (!state) parts.push(note(problem || 'Mirando cómo está…'));
		else if (state.at) {
			const forget = el('button', { type: 'button', className: 'settings-button', disabled: busy || state.data }, armed ? '¿Desconectar?' : 'Desconectar');
			forget.onclick = () => void disconnect();
			const data = el('button', { type: 'button', className: 'settings-button' }, state.data ? 'Ver dónde están tus datos' : 'Mudar mis datos aquí');
			data.onclick = () => kit.go('/settings/data');
			parts.push(
				el('p', { style: 'font-size: 0.875rem; font-weight: 500;' }, state.data ? 'Tus datos están aquí' : 'Conectado', el('span', { style: `${muted} font-weight: 400;` }, ` · ${state.at}`)),
				state.data ? note('Para desconectarlo, muda antes tus datos a una de tus máquinas.') : note('Tus datos siguen donde estaban. Para traerlos, pulsa «Mudar aquí» en Ajustes → Datos.'),
				el('div', { style: 'display: flex; flex-wrap: wrap; gap: 0.5rem;' }, data, forget)
			);
		} else if (state.taken) {
			parts.push(note('Ya tienes un almacén de otro plugin. Desconéctalo antes de conectar este.'));
		} else {
			const link = el('a', { className: 'settings-button', href: making, target: '_blank', rel: 'noreferrer' }, 'Crear el token en Cloudflare');
			const tokenBox = el('input', { className: 'settings-input', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Token de Cloudflare', value: token });
			tokenBox.setAttribute('aria-label', 'Token de Cloudflare');
			const accountBox = el('input', { className: 'settings-input', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'ID de tu cuenta (32 letras y números)', value: account });
			accountBox.setAttribute('aria-label', 'ID de tu cuenta de Cloudflare');
			const send = el('button', { type: 'submit', className: 'settings-button' }, busy ? 'Montando…' : 'Conectar');
			const fit = () => /^[\w-]{30,200}$/.test(token.trim()) && (account.trim() ? /^[0-9a-f]{32}$/.test(account.trim()) : !state?.unsure);
			send.disabled = busy || !machine || !fit();
			tokenBox.oninput = () => ((token = tokenBox.value), (send.disabled = busy || !machine || !fit()));
			accountBox.oninput = () => ((account = accountBox.value), (send.disabled = busy || !machine || !fit()));
			const form = el('form', { style: 'display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem;' }, tokenBox, state.unsure ? accountBox : false, send);
			tokenBox.style.alignSelf = accountBox.style.alignSelf = 'stretch';
			form.onsubmit = (event) => (event.preventDefault(), void connect());
			parts.push(
				note('Para montarlo hace falta un token de tu cuenta. Se usa una vez y no se guarda en botzcore: se lo queda solo tu programa, para actualizarse.'),
				el('p', {}, link),
				note('Se abre el formulario ya relleno, con los tres permisos que hacen falta («Workers Scripts · Edit», «Workers R2 Storage · Edit» y «Account Settings · Read»). Créalo, copia el token y pégalo aquí.'),
				note('Los archivos que adjuntas se guardan en R2, que hay que tener activado en tu cuenta: se activa una vez en el panel de Cloudflare, en «R2», y pide una tarjeta aunque no se pague.'),
				form,
				note(machine ? `Lo monta tu máquina ${machine.name}: Cloudflare no deja hacerlo desde una página.` : 'Para conectar hace falta una de tus máquinas encendida: es ella la que lo monta en tu cuenta.'),
				state.unsure ? note(state.unsure) : false
			);
		}
		if (state && problem) parts.push(el('p', { className: 'settings-problem', role: 'alert' }, problem));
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
			// Asked before anything is put anywhere: botzcore would not write it down after.
			if ((await kit.house.stands()).taken) throw new Error('Ya tienes un almacén de otro plugin. Desconéctalo antes.');
			const said = (await kit.tell(machine.id, { ask: 'connect', token: token.trim(), account: account.trim() || undefined })) as { url?: string; secret?: string; message?: string; unsure?: string } | null;
			// Not a failure so much as a question: what is still to be said.
			if (said?.unsure) state = { ...(state ?? { data: false, taken: false }), unsure: said.unsure };
			else if (!said?.url || !said.secret) throw new Error(said?.message ?? otherwise);
			else {
				state = stood(await kit.house.settle({ url: said.url, secret: said.secret, name }));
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
			state = stood(await kit.house.unsettle());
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
