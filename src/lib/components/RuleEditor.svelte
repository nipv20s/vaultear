<script lang="ts">
	import { KNOWN_GENRES } from '#lib/genres.ts';
	import { OPS_BY_TYPE, RULE_FIELDS, SORTS, type Rule, type RuleField, type SmartRules } from '#lib/smart.ts';
	import Icon from './Icon.svelte';

	let { rules = $bindable() }: { rules: SmartRules } = $props();

	const fields = Object.entries(RULE_FIELDS) as [RuleField, (typeof RULE_FIELDS)[RuleField]][];

	/** A sensible starting rule for each field, so switching field never leaves an invalid rule. */
	function blank(field: RuleField): Rule {
		const type = RULE_FIELDS[field].type;
		if (type === 'text') return { field, op: field === 'genre' ? 'is' : 'contains', value: '' };
		if (type === 'days') return { field, op: 'within', value: 30 };
		if (field === 'year') return { field, op: 'between', value: [1990, 1999] };
		if (field === 'bpm') return { field, op: 'between', value: [120, 140] };
		return { field, op: 'gte', value: field === 'plays' ? 5 : 3 };
	}

	function setField(i: number, field: RuleField) {
		rules.rules[i] = blank(field);
	}

	function setOp(i: number, op: string) {
		const r = rules.rules[i];
		const wasRange = Array.isArray(r.value);
		const first = Array.isArray(r.value) ? r.value[0] : Number(r.value) || 0;
		const value = op === 'between' ? (wasRange ? r.value : [first, first]) : wasRange ? first : r.value;
		rules.rules[i] = { ...r, op: op as Rule['op'], value } as Rule;
	}

	function setNum(i: number, n: string, slot?: 0 | 1) {
		const r = rules.rules[i];
		// An empty box is "not finished yet", not zero: keep the last value; `required` blocks saving.
		if (n.trim() === '') return;
		const v = Number(n);
		if (!Number.isFinite(v)) return;
		if (slot === undefined) rules.rules[i] = { ...r, value: v };
		else {
			const pair: [number, number] = Array.isArray(r.value) ? [...r.value] : [v, v];
			pair[slot] = v;
			rules.rules[i] = { ...r, value: pair };
		}
	}

	const add = () => rules.rules.push(blank('genre'));
	const remove = (i: number) => rules.rules.splice(i, 1);
</script>

<div class="editor">
	<div class="match">
		<label>
			<span class="sr-only">Match</span>
			<select class="input" bind:value={rules.match}>
				<option value="all">Match all rules</option>
				<option value="any">Match any rule</option>
			</select>
		</label>
	</div>

	<ol class="rules">
		{#each rules.rules as r, i (i)}
			{@const type = RULE_FIELDS[r.field].type}
			<li>
				<select class="input" aria-label="Rule {i + 1} field" value={r.field} onchange={(e) => setField(i, e.currentTarget.value as RuleField)}>
					{#each fields as [key, f] (key)}<option value={key}>{f.label}</option>{/each}
				</select>
				<select class="input" aria-label="Rule {i + 1} condition" value={r.op} onchange={(e) => setOp(i, e.currentTarget.value)}>
					{#each Object.entries(OPS_BY_TYPE[type]) as [op, label] (op)}<option value={op}>{label}</option>{/each}
				</select>
				{#if type === 'text'}
					<input
						class="input value"
						aria-label="Rule {i + 1} value"
						maxlength="100"
						required
						list={r.field === 'genre' ? 'rule-genres' : undefined}
						bind:value={r.value as string}
					/>
				{:else if Array.isArray(r.value)}
					<span class="range value">
						<input class="input" type="number" required aria-label="Rule {i + 1} from" value={r.value[0]} oninput={(e) => setNum(i, e.currentTarget.value, 0)} />
						<span class="muted">to</span>
						<input class="input" type="number" required aria-label="Rule {i + 1} to" value={r.value[1]} oninput={(e) => setNum(i, e.currentTarget.value, 1)} />
					</span>
				{:else}
					<input
						class="input value"
						type="number"
						required
						min="0"
						aria-label="Rule {i + 1} value"
						value={r.value}
						oninput={(e) => setNum(i, e.currentTarget.value)}
					/>
				{/if}
				<button type="button" class="icon-btn" disabled={rules.rules.length === 1} onclick={() => remove(i)}>
					<Icon name="close" size={20} label="Remove rule {i + 1}" />
				</button>
			</li>
		{/each}
	</ol>
	<datalist id="rule-genres">{#each KNOWN_GENRES as g (g)}<option value={g}></option>{/each}</datalist>

	{#if rules.rules.length < 10}
		<button type="button" class="btn small" onclick={add}><Icon name="add" size={18} />Add rule</button>
	{/if}

	<div class="order">
		<label>
			Sort by
			<select class="input" bind:value={rules.sort}>
				{#each Object.entries(SORTS) as [k, label] (k)}<option value={k}>{label}</option>{/each}
			</select>
		</label>
		<label>
			Up to
			<input class="input" type="number" min="1" max="1000" bind:value={rules.limit} />
			tracks
		</label>
	</div>
</div>

<style>
	.editor {
		display: grid;
		gap: 0.75rem;
	}

	.rules {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}

	.rules li {
		display: grid;
		grid-template-columns: 1fr 1fr auto;
		gap: 0.4rem;
		align-items: center;
	}

	/* Value takes the full row on phones, beside the field and condition on wider screens. */
	.rules .value {
		grid-column: 1 / 3;
		grid-row: 2;
	}

	@media (min-width: 640px) {
		.rules li {
			grid-template-columns: 9rem 11rem 1fr auto;
		}

		.rules .value {
			grid-column: auto;
			grid-row: auto;
		}
	}

	.range {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.range input {
		min-width: 0;
	}

	.order {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}

	.order label {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.9rem;
	}

	.order input {
		width: 5.5rem;
	}

	.btn.small {
		justify-self: start;
	}
</style>
