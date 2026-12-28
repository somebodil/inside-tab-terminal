import { setIcon } from 'obsidian';
import type { Finder } from './finder';
import type { Session } from './session';

/** The field to find words in a terminal, at the end of the row of its tabs: it covers no text, and the terminal keeps its size. */
export class FindBar {
	readonly el = createDiv({ cls: 'inside-tab-terminal-find is-hidden' });
	private readonly input: HTMLInputElement;
	private readonly count: HTMLElement;
	private session: Session | undefined;
	private finder: Finder | null = null;

	constructor() {
		this.input = this.el.createEl('input', { type: 'text', attr: { placeholder: 'Find in terminal', spellcheck: 'false' } });
		this.count = this.el.createSpan();
		this.input.addEventListener('input', () => this.finder?.look(this.input.value));
		this.input.addEventListener('keydown', (evt) => {
			// Enter ends a word of Korean that is still being typed.
			if (evt.isComposing || (evt.key !== 'Enter' && evt.key !== 'Escape')) return;
			evt.preventDefault();
			if (evt.key === 'Escape') this.close();
			else this.finder?.step(evt.shiftKey ? 1 : -1);
		});
		this.button('chevron-up', 'Older (Enter)', () => this.finder?.step(-1));
		this.button('chevron-down', 'Newer (Shift+Enter)', () => this.finder?.step(1));
		this.button('x', 'Close (Esc)', () => this.close());
	}

	/** Shows the field and goes to it, with the words that are selected in the terminal. */
	open(session: Session): void {
		const selected = session.selected();
		if (selected && !/[\r\n]/.test(selected)) this.input.value = selected;
		this.el.removeClass('is-hidden');
		this.use(session);
		this.input.focus();
		this.input.select();
	}

	/** Finds in another terminal from now on, if it is open. */
	use(session: Session): void {
		if (this.el.hasClass('is-hidden')) return;
		if (session !== this.session) {
			this.session?.endFind();
			this.session = session;
			this.finder = session.find((at, of) => {
				this.count.setText(this.input.value ? `${at} / ${of}` : '');
				this.el.toggleClass('is-without', this.input.value !== '' && of === 0);
			});
		}
		this.finder?.look(this.input.value);
	}

	private close(): void {
		const { session } = this;
		this.el.addClass('is-hidden');
		session?.endFind();
		this.session = undefined;
		this.finder = null;
		session?.focus();
	}

	private button(icon: string, label: string, click: () => void): void {
		const el = this.el.createDiv({ cls: 'clickable-icon', attr: { 'aria-label': label } });
		setIcon(el, icon);
		// The focus stays in the field.
		el.addEventListener('mousedown', (evt) => evt.preventDefault());
		el.addEventListener('click', click);
	}
}
