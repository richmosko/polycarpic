<script lang="ts">
  // An email address that wraps only after the @ and after a dot: a break inside a word would read as another, real-looking address.
  import { emailParts } from './offers';

  let { email }: { email: string } = $props();
</script>

<span class="break-words">{#each emailParts(email) as part}{part}<wbr />{/each}</span>
