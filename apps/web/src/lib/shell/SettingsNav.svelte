<script lang="ts">
  import { page } from '$app/state';
  import { withEntity } from './shell-data';

  // The Settings section row (DESIGN § Settings landing): two plain links to fixed in-app paths; the current one is marked.
  // On the held set-up page (a pending reset) Sessions would only send the user back, so DESIGN draws Sign-in alone.
  const sections = $derived(
    [
      ['Sign-in', '/settings/second-step'],
      ...(page.data.held ? [] : [['Sessions', '/settings/sessions']])
    ] as [string, string][]
  );
  const link = 'border-b-2 border-transparent px-0.5 pt-2 pb-2.5 -mb-px text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground';
</script>

<nav aria-label="Settings" class="border-border mb-5 flex gap-5 overflow-x-auto border-b [scrollbar-width:none]">
  {#each sections as [label, path] (path)}
    <a href={withEntity(path, page.data.current ?? null)} aria-current={page.url.pathname === path ? 'page' : undefined} class={link}>{label}</a>
  {/each}
</nav>
