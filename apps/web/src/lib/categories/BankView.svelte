<script lang="ts">
  // General Ledger › Bank categories (categories.html #bank, #bank-viewer, #bank-empty, #bank-map, #bank-saved). A choice saves on change.
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import { keyOf, MAP_CAP, putMapping, type BankItem, type BankList } from './bank';
  import { BANK_COPY as B, CAT_COPY as C } from './copy';
  import CategoryPicker, { type PickerItem } from './CategoryPicker.svelte';

  let { list, entity, accounts, providers = {} }: { list: BankList | null; entity: { id: string; name: string }; accounts: PickerItem[]; providers?: Record<string, string> } = $props();

  type Row = { saved?: boolean; stale?: boolean; failed?: boolean; noAnswer?: boolean; busy?: boolean; tried?: string };
  const was = (it: BankItem) => (it.map?.account ? `${it.map.account.number} ${accounts.find((a) => a.id === it.map?.account?.id)?.name ?? ''}`.trim() : 'nothing');
  let rowState = $state<Record<string, Row>>({});
  const items = $derived(list ? [...list.items].sort((a, b) => a.providerCategory.localeCompare(b.providerCategory) || a.provider.localeCompare(b.provider)) : []);
  const mapped = $derived(items.filter((i) => i.map).length);
  const atCap = $derived(mapped >= MAP_CAP);
  const canEdit = $derived(list?.canEdit ?? false);

  // The version a save answered with, kept until the re-read list arrives, so a second save of the same row never sends the one before it.
  let fresh = $state<Record<string, number | null>>({});
  $effect(() => {
    void list;
    fresh = {};
  });
  const versionOf = (it: BankItem, k: string): number | undefined => (k in fresh ? (fresh[k] ?? undefined) : it.map?.mapVersion);

  async function choose(it: BankItem, accountId: string | null) {
    const k = keyOf(it);
    rowState[k] = { busy: true };
    const v = versionOf(it, k);
    const a = await putMapping(entity.id, { provider: it.provider, providerCategory: it.providerCategory, accountId, ...(v !== undefined ? { mapVersion: v } : {}) });
    if (a.kind === 'sign-in') return location.assign('/sign-in');
    if (a.kind === 'saved') fresh[k] = a.mapVersion;
    else if (a.kind === 'cleared') fresh[k] = null;
    if (a.kind === 'saved' || a.kind === 'cleared') {
      await invalidateAll();
      rowState[k] = { saved: true };
    } else if (a.kind === 'stale') {
      await invalidateAll();
      rowState[k] = { stale: true };
    } else if (a.kind === 'bad_account') {
      // The list is re-read so the picker stops offering it; the row keeps what is saved.
      const t = accounts.find((x) => x.id === accountId);
      await invalidateAll();
      rowState[k] = { failed: true, tried: t ? `${t.number} ${t.name}` : '' };
    } else if (a.kind === 'cap') rowState[k] = {};
    else rowState[k] = { failed: true, noAnswer: a.kind === 'failed' && a.noAnswer };
  }
  const pickerFor = (it: BankItem) => it.map?.account?.id ?? null;
  const th = 'px-3 py-2 text-left font-medium';
</script>

<section class="flex flex-col gap-4" aria-labelledby="bank-h">
  <h2 id="bank-h" class="font-heading text-lg font-semibold">Bank categories</h2>
  {#if list}<p class="text-muted-foreground m-0 max-w-[70ch] text-sm">{B.line(entity.name)}</p>{/if}
  {#if list && !canEdit}<p class="border-border bg-card m-0 flex items-center gap-2 rounded-md border px-3 py-2 text-sm" data-testid="viewer-note"><Icon name="eye" class="size-4 shrink-0" />{B.viewer(entity.name)}</p>{/if}
  {#if canEdit && atCap}<p role="status" class="m-0 text-sm">{B.cap(entity.name)}</p>{/if}

  <div class="border-border bg-card overflow-visible rounded-xl border">
    {#if !list}
      <div role="status" aria-busy="true" class="flex flex-col gap-3 p-4" data-testid="loading">
        <span class="sr-only">{C.loading}</span>
        {#each [0, 1, 2, 3] as n (n)}<div class="bg-muted h-6 animate-pulse rounded"></div>{/each}
      </div>
    {:else if items.length === 0}
      <div class="p-8 text-center" data-testid="bank-empty">
        <h3 class="text-base font-semibold">{B.emptyTitle}</h3>
        <p class="text-muted-foreground mt-1 text-sm">{B.emptyBody}<a class="underline" href={withEntity('/custodial-accounts/connections', page.data.current ?? null)}>{B.emptyLink}</a>.</p>
      </div>
    {:else}
      <table class="w-full text-sm" data-testid="bank-table" aria-label="The bank’s categories and the category each suggests">
        <thead class="text-muted-foreground border-border border-b text-xs max-md:sr-only">
          <tr><th scope="col" class={th}>{B.colBank}</th><th scope="col" class={th}>{B.colWaiting}</th><th scope="col" class={th}>{canEdit ? B.colSuggest : 'Suggests'}</th></tr>
        </thead>
        <tbody>
          {#each items as it (keyOf(it))}
            {@const s = rowState[keyOf(it)]}
            <tr class="border-border border-b align-top last:border-b-0 max-md:block max-md:px-3 max-md:py-2">
              <th scope="row" class="px-3 py-2 text-left font-normal max-md:block max-md:p-0">
                <!-- Bank text is plain text, from the cleaned column; an unknown value is shown as stored. -->
                <span class="block [overflow-wrap:anywhere]">{it.providerCategory}</span>
                <span class="text-muted-foreground block text-xs">{B.from(providers[it.provider] ?? it.provider)}</span>
              </th>
              <td class="px-3 py-2 max-md:block max-md:p-0">
                {#if it.waiting > 0}<a class="underline" href={withEntity('/transactions', page.data.current ?? null)}>{B.waiting(it.waiting)}</a>{:else}<span class="text-muted-foreground">{B.waiting(0)}</span>{/if}
              </td>
              <td class="px-3 py-2 max-md:block max-md:p-0">
                {#if canEdit}
                  <div class="flex items-center gap-2">
                    <div class="min-w-0 flex-1">
                      <CategoryPicker
                        id="bank-{items.indexOf(it)}"
                        label="{B.colSuggest}: {it.providerCategory}"
                        placeholder={B.notMapped}
                        clearLabel={B.notMappedOption}
                        items={accounts}
                        value={pickerFor(it)}
                        disabled={s?.busy === true || (atCap && !it.map)}
                        onchoose={(id) => choose(it, id)}
                      />
                    </div>
                    {#if s?.saved}<span class="text-muted-foreground inline-flex items-center gap-1 text-xs" role="status"><Icon name="check" class="size-3.5" />{B.saved}</span>{/if}
                  </div>
                  {#if s?.stale}<p role="status" class="text-muted-foreground mt-1 flex items-center gap-1 text-xs"><Icon name="info" class="size-3.5 shrink-0" />{B.stale}</p>{/if}
                  {#if s?.failed}<p role="alert" class="text-destructive mt-1 text-xs">{s.tried !== undefined ? B.badAccount(s.tried, was(it)) : s.noAnswer ? B.failedNoAnswer(was(it)) : B.failedError(was(it))}</p>{/if}
                {:else if it.map?.account}
                  <span class="font-mono text-muted-foreground">{it.map.account.number}</span> {it.map.account.path.split(' › ').at(-1)}
                {:else}
                  <span class="text-muted-foreground">{B.notMapped}</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
  {#if list && items.length > 0}<p class="text-muted-foreground m-0 text-xs">{B.foot}</p>{/if}
</section>
