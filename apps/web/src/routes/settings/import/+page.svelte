<script lang="ts">
  // POLY-204: Settings › Imports, the Import schedule card (DESIGN flow 5.19, styled-screens/settings.html #import and #import-refs). One select for the entity, saved on
  // change with no Save button; a refused save puts the select back on the saved value. A viewer reads the value as text.
  import { writeSchedule } from '../../../lib/connections/api';
  import { SCHEDULE_FIELD, SCHEDULE_HELP, SCHEDULE_HELP_OFF, SCHEDULE_HELP_VIEWER, SCHEDULE_INFO_TAIL, SCHEDULE_LABEL, SCHEDULE_TITLE, scheduleSaveFailed } from '../../../lib/connections/copy';
  import InfoPop from '../../../lib/connections/InfoPop.svelte';
  import { SCHEDULES, isSchedule, type Schedule } from '../../../lib/connections/types';
  import Icon from '../../../lib/shell/Icon.svelte';
  import SettingsNav from '../../../lib/shell/SettingsNav.svelte';
  import { card, cardHead, cardTitle, sub } from '../../../lib/export/styles';

  let { data } = $props();

  // The saved value; the select shows it, and a failed save returns to it. A new load (another entity) resets everything.
  // svelte-ignore state_referenced_locally
  let saved = $state<Schedule>(data.importSchedule.schedule);
  // svelte-ignore state_referenced_locally
  let chosen = $state<Schedule>(data.importSchedule.schedule);
  // svelte-ignore state_referenced_locally
  let shown = $state(data.entity.id);
  let busy = $state(false);
  let savedNote = $state(false);
  let failed = $state(false);
  $effect(() => {
    if (shown !== data.entity.id) {
      saved = data.importSchedule.schedule;
      chosen = data.importSchedule.schedule;
      savedNote = false;
      failed = false;
      shown = data.entity.id;
    }
  });

  async function change(e: Event) {
    const value = (e.currentTarget as HTMLSelectElement).value;
    if (!isSchedule(value) || busy) return;
    chosen = value;
    busy = true;
    failed = false;
    savedNote = false;
    const r = await writeSchedule(data.entity.id, value);
    busy = false;
    if (r.status === 200 && r.body) {
      saved = r.body;
      chosen = r.body;
      savedNote = true;
      setTimeout(() => (savedNote = false), 3000);
    } else {
      chosen = saved;
      failed = true;
    }
  }
</script>

<svelte:head><title>Imports · Settings · Polycarpic</title></svelte:head>

<SettingsNav />

<section class={card} aria-labelledby="import">
  <div class={cardHead}><h2 class={cardTitle} id="import">{SCHEDULE_TITLE}</h2><span class={sub}>This entity only</span></div>
  <div class="flex items-center justify-between gap-4 max-[760px]:flex-col max-[760px]:items-stretch max-[760px]:gap-2" data-testid="import-schedule">
    {#if data.canSchedule}
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="flex items-center gap-1">
          <label for="import-schedule" class="text-sm font-medium">{SCHEDULE_FIELD}</label>
          <InfoPop label="About the import schedule" id="import-schedule-pop">
            <p class="m-0">Off stops scheduled imports only. Sync now on <a class="text-foreground underline underline-offset-2 hover:no-underline" href="/custodial-accounts/connections?entity={data.entity.id}">Connections</a>, and the first import of a newly chosen account, still run.</p>
            <p class="m-0">{SCHEDULE_INFO_TAIL}</p>
          </InfoPop>
        </span>
        <span id="import-schedule-help" class={sub}>{chosen === 'off' ? SCHEDULE_HELP_OFF : SCHEDULE_HELP}</span>
        {#if failed}<span role="alert" class="text-destructive text-[13px]" data-testid="schedule-save-failed">{scheduleSaveFailed(SCHEDULE_LABEL[saved])}</span>{/if}
      </span>
      <span class="flex flex-none items-center gap-2">
        {#if savedNote}<span role="status" class="text-muted-foreground inline-flex items-center gap-1 text-xs" data-testid="schedule-saved"><Icon name="circle-check" class="text-positive size-3.5" />Saved</span>{/if}
        <select
          id="import-schedule"
          class="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-2.5 text-sm focus-visible:ring-2 focus-visible:outline-none max-[760px]:w-full max-md:min-h-11"
          aria-describedby="import-schedule-help"
          aria-busy={busy ? 'true' : undefined}
          value={chosen}
          onchange={change}
        >
          {#each SCHEDULES as s (s)}<option value={s}>{SCHEDULE_LABEL[s]}</option>{/each}
        </select>
      </span>
    {:else}
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="text-sm font-medium">{SCHEDULE_FIELD}</span>
        <span class={sub}>{SCHEDULE_HELP_VIEWER}</span>
      </span>
      <strong class="text-sm font-semibold" data-testid="schedule-value">{SCHEDULE_LABEL[saved]}</strong>
    {/if}
  </div>
</section>
