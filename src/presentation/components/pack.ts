// Packs containers into as few Components V2 messages as Discord allows
// (40 components and 4000 characters of text per message), cutting only
// between units — a player's block, the awards, the header — never
// through one, and never dropping any of them.
import { type AttachmentBuilder, ContainerBuilder } from 'discord.js';
import { type Measure, measure, V2_LIMITS } from './limits';
import { type Child, divider, type MessageView } from './v2';

// Children that stay together (a player's stats…) and the files they reference.
export interface Unit {
	children: Child[];
	files?: AttachmentBuilder[];
}

export interface ContainerPlan {
	accent: number;
	// Always first, in the first container only.
	header?: Unit;
	// Separated by a divider.
	units: Unit[];
	// Added at the top of every further container of this plan (e.g. "… (continued)").
	continuation?: Unit;
	footer?: Unit;
}

const ZERO: Measure = { components: 0, chars: 0 };
const sum = (a: Measure, b: Measure): Measure => ({ components: a.components + b.components, chars: a.chars + b.chars });
const measureUnit = (unit: Unit): Measure => unit.children.reduce((total, child) => sum(total, measure(child.toJSON())), ZERO);

const CONTAINER: Measure = { components: 1, chars: 0 };
const DIVIDER: Measure = { components: 1, chars: 0 };
class Packer {
	readonly views: MessageView[] = [];
	private containers: ContainerBuilder[] = [];
	private files: AttachmentBuilder[] = [];
	private used: Measure = ZERO;
	private open: ContainerBuilder | null = null;
	private openHasContent = false;

	private fits(extra: Measure, extraFiles: number): boolean {
		return this.used.components + extra.components <= V2_LIMITS.components
			&& this.used.chars + extra.chars <= V2_LIMITS.textChars
			&& this.files.length + extraFiles <= V2_LIMITS.attachments;
	}

	// The next unit starts a new container.
	closeContainer(): void {
		this.open = null;
		this.openHasContent = false;
	}

	flush(): void {
		this.closeContainer();
		if (this.containers.length > 0) {
			this.views.push({ components: this.containers, files: this.files });
		}
		this.containers = [];
		this.files = [];
		this.used = ZERO;
	}

	private push(unit: Unit): void {
		for (const child of unit.children) {
			this.open!.spliceComponents(this.open!.components.length, 0, child);
		}
		this.used = sum(this.used, measureUnit(unit));
		if (unit.children.length > 0) this.openHasContent = true;
		if (unit.files) this.files.push(...unit.files);
	}

	private addDivider(): void {
		this.open!.addSeparatorComponents(divider());
		this.used = sum(this.used, DIVIDER);
	}

	// Places `unit` in the open container when it fits, else in a new one
	// (same message if there is room, else the next one).
	place(plan: ContainerPlan, unit: Unit, startsPlan: boolean): void {
		const unitMeasure = measureUnit(unit);
		const unitFiles = unit.files?.length ?? 0;

		if (this.open && this.fits(sum(unitMeasure, this.openHasContent ? DIVIDER : ZERO), unitFiles)) {
			if (this.openHasContent) this.addDivider();
			this.push(unit);
			return;
		}
		this.closeContainer();

		const continuation = startsPlan ? undefined : plan.continuation;
		let needed = sum(unitMeasure, CONTAINER);
		if (continuation) needed = sum(sum(needed, measureUnit(continuation)), DIVIDER);
		if (!this.fits(needed, unitFiles)) this.flush();

		if (!this.fits(needed, unitFiles)) {
			// Does not even fit an empty message: break the unit into its children.
			if (unit.children.length > 1) {
				unit.children.forEach((child, index) => {
					this.place(plan, { children: [child], files: index === 0 ? unit.files : undefined }, startsPlan && index === 0);
				});
				return;
			}
			throw new Error(`A single component exceeds the Components V2 limits (${JSON.stringify(unitMeasure)}).`);
		}

		this.open = new ContainerBuilder().setAccentColor(plan.accent);
		this.containers.push(this.open);
		this.used = sum(this.used, CONTAINER);
		if (continuation) {
			this.push(continuation);
			this.addDivider();
		}
		this.push(unit);
	}
}

/**
 * Lays the plans out in order — one or more containers each — and returns
 * the messages to send. Containers of different plans may share a message.
 */
export const packPlans = (plans: ContainerPlan[]): MessageView[] => {
	const packer = new Packer();
	for (const plan of plans) {
		packer.closeContainer();
		const units = [plan.header, ...plan.units, plan.footer]
			.filter((unit): unit is Unit => unit !== undefined && unit.children.length > 0);
		units.forEach((unit, index) => packer.place(plan, unit, index === 0));
	}
	packer.flush();
	return packer.views;
};
