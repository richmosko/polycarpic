<script lang="ts">
  // The Chart of accounts template field in New entity (DESIGN § Chart templates, "In New entity"; chart-templates.html #new-*, #chooser-*).
  // A combobox over a list with no search and no height cap: Built in (the four), then the entities the person owns or manages.
  // It opens upward when it would leave the dialog. Arrow keys move, Enter chooses, Esc closes; a muted source can't be chosen.
  import { tick } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import type { CreatableType } from './copy';
  import { TEMPLATE_NAMES, TPL_COPY as T, canCopy, copyCounts, ownTemplate, sourceLine, templateCounts, type Choice, type CopySource, type Template } from './templates';

  let {
    type,
    name,
    templates,
    sources,
    choice,
    onchoose,
    onpreview,
    disabled = false,
  }: {
    type: CreatableType;
    name: string;
    templates: readonly Template[];
    sources: readonly CopySource[];
    choice: Choice;
    onchoose: (c: Choice) => void;
    onpreview: (opener: HTMLElement) => void;
    disabled?: boolean;
  } = $props();

  type Opt = { choice: Choice; name: string; line: string; muted: boolean; own: boolean };
  const own = $derived(ownTemplate(type, templates));
  const builtIn = $derived<Opt[]>(templates.map((t) => ({ choice: { kind: 'template', key: t.key }, name: TEMPLATE_NAMES[t.key], line: templateCounts(t), muted: false, own: t.key === own && type !== 'holding' })));
  const copies = $derived<Opt[]>(sources.map((s) => ({ choice: { kind: 'copy', id: s.id }, name: s.name, line: sourceLine(s), muted: !canCopy(s), own: false })));
  const all = $derived([...builtIn, ...copies]);
  const same = (a: Choice, b: Choice) => (a.kind === 'template' ? b.kind === 'template' && a.key === b.key : b.kind === 'copy' && a.id === b.id);

  const template = $derived(choice.kind === 'template' ? (templates.find((t) => t.key === choice.key) ?? null) : null);
  const source = $derived(choice.kind === 'copy' ? (sources.find((s) => s.id === choice.id) ?? null) : null);
  const isOwn = $derived(choice.kind === 'template' && choice.key === own);
  const holdingBare = $derived(type === 'holding' && choice.kind === 'template' && choice.key === 'bare');
  const help = $derived(choice.kind === 'copy' ? T.helpCopy : holdingBare ? T.helpHolding : T.helpTemplate);

  let open = $state(false);
  /** Where the list opens: below the field, above it, or in the dialog's flow when neither side has room (the dialog then scrolls). */
  let where = $state<'below' | 'above' | 'flow'>('below');
  let active = $state(0);
  let button = $state<HTMLButtonElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);
  let root = $state<HTMLElement | null>(null);

  async function show() {
    if (disabled) return;
    open = true;
    where = 'below';
    active = Math.max(0, all.findIndex((o) => same(o.choice, choice)));
    await tick();
    const box = root?.closest('[role="dialog"]')?.getBoundingClientRect();
    const a = button?.getBoundingClientRect();
    if (box && a && list && a.bottom + list.offsetHeight > box.bottom) where = a.top - list.offsetHeight >= box.top ? 'above' : 'flow';
    await tick();
    list?.focus({ preventScroll: where !== 'flow' });
    if (where === 'flow') list?.scrollIntoView({ block: 'nearest' });
  }
  function close(refocus = true) {
    open = false;
    if (refocus) button?.focus();
  }
  function pick(i: number) {
    const o = all[i];
    if (!o || o.muted) return;
    onchoose(o.choice);
    close();
  }
  function key(e: KeyboardEvent) {
    const step = (d: number) => {
      for (let i = active + d; i >= 0 && i < all.length; i += d) if (!all[i]!.muted) return (active = i);
    };
    if (e.key === 'ArrowDown') (e.preventDefault(), step(1));
    else if (e.key === 'ArrowUp') (e.preventDefault(), step(-1));
    else if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), pick(active));
    else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close());
    else if (e.key === 'Tab') close(false);
  }
  $effect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  });
  const sect = 'text-muted-foreground px-3 pt-2 pb-1 text-xs font-medium';
</script>

<div class="relative flex flex-col gap-1" bind:this={root}>
  <span id="ne-tpl-l" class="text-[13px] font-medium">{T.label}</span>
  <div class="relative">
  <button
    bind:this={button}
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls="ne-tpl-list"
    aria-labelledby="ne-tpl-l"
    aria-describedby="ne-tpl-help"
    {disabled}
    onclick={() => (open ? close(false) : show())}
    class="border-input bg-card focus-visible:ring-ring flex min-h-[52px] w-full items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-left text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
  >
    <span class="flex min-w-0 flex-col items-start gap-0.5">
      <span class="flex flex-wrap items-center gap-2">
        <span>{choice.kind === 'template' ? TEMPLATE_NAMES[choice.key] : T.copyOf(source?.name ?? '')}</span>
        {#if isOwn && type !== 'holding'}<span class="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs font-medium">{T.suggested(type)}</span>{/if}
      </span>
      <span class="text-muted-foreground text-xs">{template ? templateCounts(template) : source ? copyCounts(source) : ''}</span>
    </span>
    <Icon name="chevronDown" class="text-muted-foreground size-4 shrink-0" />
  </button>
  {#if open}
    <ul
      bind:this={list}
      id="ne-tpl-list"
      role="listbox"
      tabindex="-1"
      aria-label={T.label}
      aria-activedescendant="ne-tpl-opt-{active}"
      onkeydown={key}
      class="border-border bg-card z-30 rounded-md border py-1 shadow-lg focus-visible:outline-none {where === 'flow' ? 'relative mt-1' : 'absolute right-0 left-0'} {where === 'above' ? 'bottom-full mb-1' : where === 'below' ? 'top-full mt-1' : ''}"
    >
      <li role="presentation" class={sect}>{T.builtIn}</li>
      {#each all as o, i (o.choice.kind === 'template' ? o.choice.key : o.choice.id)}
        {#if i === builtIn.length && copies.length > 0}<li role="presentation" class={sect}>{T.copyHead}</li>{/if}
        <li
          id="ne-tpl-opt-{i}"
          role="option"
          aria-selected={same(o.choice, choice)}
          aria-disabled={o.muted ? 'true' : undefined}
          class="mx-1 flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm {o.muted ? 'text-muted-foreground cursor-default' : 'cursor-pointer'} {active === i && !o.muted ? 'bg-accent' : ''}"
          onclick={() => pick(i)}
          onkeydown={key}
          onmousemove={() => !o.muted && (active = i)}
        >
          <span class="w-4 shrink-0">{#if same(o.choice, choice)}<Icon name="check" class="size-4" />{/if}</span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span>{o.name}</span>
            <span class="text-muted-foreground text-xs">{o.line}</span>
          </span>
          {#if o.own}<span class="text-muted-foreground shrink-0 text-xs">{T.suggested(type)}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  </div>
  <p id="ne-tpl-help" class="text-muted-foreground mt-0.5 text-[13px]">{help}</p>
  {#if !holdingBare && !(choice.kind === 'template' && choice.key === 'bare')}
    <button type="button" aria-haspopup="dialog" class="text-foreground hover:bg-accent focus-visible:ring-ring inline-flex items-center gap-1.5 self-start rounded-md px-1 py-1 text-[13px] font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none" onclick={(e) => onpreview(e.currentTarget)}
      ><Icon name="eye" class="size-4" />{choice.kind === 'copy' ? T.previewCopy : T.previewTemplate(choice.key)}</button
    >
  {/if}
  {#if choice.kind === 'template' && !isOwn}
    <p role="status" class="border-border mt-2 flex items-start gap-2 rounded-md border bg-[color-mix(in_srgb,var(--warning)_10%,var(--card))] px-3 py-2 text-[13px]">
      <Icon name="info" class="mt-0.5 size-4 shrink-0" /><span>{T.caution(choice.key, type, name)}{#if choice.key === 'corporation'}{' '}{T.cautionCorp}{/if}</span>
    </p>
  {:else if choice.kind === 'copy' && source}
    <p role="status" class="border-border bg-card mt-2 flex items-start gap-2 rounded-md border px-3 py-2 text-[13px]"><Icon name="info" class="mt-0.5 size-4 shrink-0" /><span>{T.copyNote(source.name)}</span></p>
  {/if}
</div>
