<script lang="ts">
  // An account's register (account-register.html): breadcrumb, the balance, one row per live entry newest first with the balance after it, the
  // year lines of an income or expense account, and each row's entry opened in place. Paged by the URL, so Back returns to the same page.
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import '../../../../lib/transactions/transactions.css';
  import '../../../../lib/journal/journal.css';
  import '../../../../lib/gl/gl.css';
  import { LEDGER_PAGE_SIZES, type LedgerEntry } from '@poly/ledger/chart';
  import ContraBadge from '../../../../lib/accounts/ContraBadge.svelte';
  import { INACTIVE_COPY } from '../../../../lib/accounts/copy-manage';
  import EntryDetail from '../../../../lib/gl/EntryDetail.svelte';
  import { columnAmount } from '../../../../lib/gl/figures';
  import { headOf, isMutedStatus, registerLinkLine, registerFigure, rowDate, statusOf, yearLine } from '../../../../lib/gl/register';
  import Icon from '../../../../lib/shell/Icon.svelte';
  import { withEntity } from '../../../../lib/shell/shell-data';
  import { journalId } from '../../../../lib/transactions/requests';
  import { entryLink } from '../../../../lib/gl/journal';

  let { data } = $props();
  const reg = $derived(data.register);
  const a = $derived(reg.account);
  const head = $derived(headOf(reg));
  const pages = $derived(Math.max(1, Math.ceil(reg.total / reg.size)));
  let opened = $state<Set<string>>(new Set());
  $effect(() => {
    void reg;
    opened = new Set();
  });
  function toggle(id: string) {
    const next = new Set(opened);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    opened = next;
  }
  const glHref = $derived(withEntity('/general-ledger', data.entityId));
  const jeHref = (r: { entryId: string; journalNumber: string }) => entryLink(data.entityId, r.entryId, r.journalNumber);
  const correctHref = (e: LedgerEntry) => `/transactions?${new URLSearchParams({ entity: data.entityId, entry: e.entryId })}`;
  function pageHref(p: number, size: number = reg.size): string {
    const u = new URL(page.url.href);
    u.searchParams.set('page', String(p));
    u.searchParams.set('size', String(size));
    return `${u.pathname}${u.search}`;
  }
  const changeSize = (e: Event & { currentTarget: HTMLSelectElement }) => goto(pageHref(1, Number(e.currentTarget.value)));
</script>

<svelte:head><title>{a.name} · General Ledger · Polycarpic</title></svelte:head>

<div class="txn gl">
  <nav class="crumb" aria-label="Breadcrumb">
    <ol>
      <li><a href={glHref}>General Ledger</a></li>
      <li aria-hidden="true"><Icon name="chevronRight" class="text-muted-foreground size-4" /></li>
      <li><h1 class="m-0 truncate text-[20px] font-semibold" aria-current="page">{a.name}</h1></li>
    </ol>
  </nav>

  <section class="card" style:padding="0" aria-labelledby="reg-figure">
    <div class="reg-head">
      <div>
        <span class="eyebrow" id="reg-figure">{head.eyebrow}</span>
        <div class="stat-value" data-testid="register-balance">{head.figure}{#if head.side}{' '}<abbr class="reg-side" title={a.normalSide}>{head.side}</abbr>{/if}</div>
        <p class="reg-sub">{head.sub}</p>
      </div>
      <span class="reg-badges">
        {#if a.custodial}<span class="badge badge-outline badge-sm" title="Custodial account: {a.custodial.name}"><Icon name="landmark" class="size-3" />{a.custodial.name}</span>{/if}
        {#if a.contra}<ContraBadge side={a.normalSide} cls={a.class} />{/if}
        {#if a.inactive}<span class="badge badge-outline badge-sm text-muted-foreground" title={INACTIVE_COPY.badgeTip}>{INACTIVE_COPY.badge}</span>{/if}
      </span>
    </div>
    <div class="reg-bar">
      <span>{head.count}</span>
      {#if reg.total > 1}
        <select class="show-n-select" aria-label="Entries per page" value={reg.size} onchange={changeSize}>
          {#each LEDGER_PAGE_SIZES as n (n)}<option value={n}>Show {n}</option>{/each}
        </select>
      {/if}
    </div>

    {#if reg.total === 0}
      <div class="gl-empty-card"><strong>No entries on this account yet.</strong>{' '}An entry that uses it is listed here, newest first, with the balance after it.</div>
    {:else}
      <div class="table-wrap">
        <table class="data-table reg-table" data-testid="register-table">
          <thead>
            <tr>
              <th><span class="sr-only">Open</span></th>
              <th>Journal ID</th>
              <th>Date</th>
              <th>Description</th>
              <th>Status</th>
              <th class="num">Debit</th>
              <th class="num">Credit</th>
              <th class="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {#each reg.rows as r (r.entryId)}
              {@const id = journalId(r.journalNumber)}
              {@const st = statusOf(r.status)}
              {@const yl = yearLine(r, a)}
              {@const open = opened.has(r.entryId)}
              {#if yl}
                <tr class="reg-year" data-testid="year-line"><td colspan="8"><strong>{yl.year}</strong>{' '}ended at {yl.amount}, now part of Retained earnings.{' '}<strong>{yl.next}</strong>{' '}starts again at $0.00 on Jan 1.</td></tr>
              {/if}
              <tr class="reg-row" class:is-muted={isMutedStatus(r.status)} data-testid="register-row">
                <td class="je-toggle-cell">
                  <button class="je-toggle" type="button" aria-expanded={open} aria-controls="rx-{r.entryId}" aria-label="Show the legs of {id}" onclick={() => toggle(r.entryId)}><Icon name="chevronRight" class="size-4" /></button>
                </td>
                <td class="reg-id mono"><a class="je-link" href={jeHref(r)} title="Open {id} in General Ledger">{id}</a></td>
                <td class="muted nowrap reg-date">{rowDate(r.postingDate, reg.asOf)}</td>
                <td class="reg-desc"><span class:is-struck={r.status === 'reversed'}>{r.description}</span>{#if registerLinkLine(r)}<span class="row-sub">{registerLinkLine(r)}</span>{/if}</td>
                <td class="reg-status" class:is-posted={r.status === 'posted'}>
                  {#if st.kind === 'corrected'}<span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>{st.label}</span>{:else if st.kind === 'reversed'}<span class="badge badge-reversed badge-sm">{st.label}</span>{:else}<span class="badge badge-outline badge-sm">{st.label}</span>{/if}
                </td>
                {#if r.debit !== '0.00'}
                  <td class="amount reg-dr">{columnAmount(r.debit)}<abbr class="reg-phone-side" title="debit">{' '}Dr</abbr></td>
                {:else}
                  <td class="amount muted reg-nil">—</td>
                {/if}
                {#if r.credit !== '0.00'}
                  <td class="amount reg-cr">{columnAmount(r.credit)}<abbr class="reg-phone-side" title="credit">{' '}Cr</abbr></td>
                {:else}
                  <td class="amount muted reg-nil">—</td>
                {/if}
                <td class="amount reg-bal">{registerFigure(r.balance, a)}</td>
              </tr>
              {#if open}
                <tr class="je-expand" id="rx-{r.entryId}">
                  <td colspan="8"><EntryDetail entityId={data.entityId} entryId={r.entryId} asOf={reg.asOf} {correctHref} /></td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
      {#if pages > 1}
        <nav class="gl-pager" aria-label="Pages">
          <span>Page {reg.page} of {pages}</span>
          <span class="gl-pager-btns">
            {#if reg.page > 1}<a class="gl-btn" href={pageHref(reg.page - 1)}>Previous</a>{:else}<span class="gl-btn opacity-50" aria-disabled="true">Previous</span>{/if}
            {#if reg.page < pages}<a class="gl-btn" href={pageHref(reg.page + 1)}>Next</a>{:else}<span class="gl-btn opacity-50" aria-disabled="true">Next</span>{/if}
          </span>
        </nav>
      {/if}
    {/if}
  </section>
</div>
