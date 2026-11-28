<script lang="ts">
  // The Invitation code field (DESIGN 5.15; ruling R3, seceng limit C). It has no `name`, so a native form post can never carry it; no autofill.
  let { value = $bindable(''), invalid = false, input = $bindable(null) }: { value?: string; invalid?: boolean; input?: HTMLInputElement | null } = $props();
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
    placeholder="Paste the code or link"
    aria-invalid={invalid ? 'true' : undefined}
    aria-describedby={invalid ? 'invitation-code-error invitation-code-help' : 'invitation-code-help'}
    bind:this={input}
    bind:value
  />
  {#if invalid}
    <div class="cap-error" id="invitation-code-error" role="alert">That code isn’t valid. Check it against your invitation email, or ask the person who invited you for a new invitation.</div>
  {/if}
  <p class="field-help" id="invitation-code-help">Paste the code from your invitation email, or the whole link.</p>
</div>
