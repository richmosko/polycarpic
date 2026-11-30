<script lang="ts">
  // The Invitation code field (DESIGN 5.15; ruling R3, seceng limit C). It has no `name`, so a native form post can never carry it; no autofill.
  let {
    value = $bindable(''),
    invalid = false,
    input = $bindable(null),
    help = 'It’s in your invitation email. Opening the link in that email fills this in for you.',
  }: { value?: string; invalid?: boolean; input?: HTMLInputElement | null; help?: string } = $props();
</script>

<div class="auth-field">
  <label for="invitation-code">Invitation code</label>
  <input
    id="invitation-code"
    class="input mono"
    type="text"
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    placeholder="Paste the code or the whole link"
    aria-invalid={invalid ? 'true' : undefined}
    aria-describedby={invalid ? 'invitation-code-error' : 'invitation-code-help'}
    bind:this={input}
    bind:value
  />
  {#if invalid}
    <div class="cap-error" id="invitation-code-error" role="alert">That code isn’t valid. Check it against your invitation email, or ask the person who invited you for a new invitation.</div>
  {:else}
    <p class="field-help" id="invitation-code-help">{help}</p>
  {/if}
</div>
