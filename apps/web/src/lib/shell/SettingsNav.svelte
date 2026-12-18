<script lang="ts">
  import { page } from '$app/state';
  import { withEntity } from './shell-data';

  // The Settings section row (DESIGN § Settings landing): plain links to fixed in-app paths; the current one is marked.
  // On the held set-up page (a pending reset) Sessions would only send the user back, so DESIGN draws Sign-in alone.
  const role = $derived(page.data.switcher?.find((e: { id: string }) => e.id === page.data.current)?.role as string | undefined);
  const owns = $derived(role === 'owner');
  const sections = $derived(
    [
      ['Sign-in', '/settings/second-step'],
      ...(page.data.held ? [] : [['Sessions', '/settings/sessions']]),
      // POLY-204: the entity's import schedule; every member reads it (a viewer as text), so the link shows to every member of the selected entity.
      ...(!page.data.held && role ? [['Imports', '/settings/import']] : []),
      // POLY-110: Export is for owners of the selected entity only (SECURITY §4.2); the page itself checks again and answers anyone else with Page not found.
      ...(!page.data.held && owns ? [['Export', '/settings/export']] : [])
    ] as [string, string][]
  );
  const link = 'border-b-2 border-transparent px-0.5 pt-2 pb-2.5 -mb-px text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground';
</script>

<nav aria-label="Settings" class="border-border mb-5 flex gap-5 overflow-x-auto border-b [scrollbar-width:none]">
  {#each sections as [label, path] (path)}
    <a href={withEntity(path, page.data.current ?? null)} aria-current={page.url.pathname === path ? 'page' : undefined} class={link}>{label}</a>
  {/each}
</nav>
