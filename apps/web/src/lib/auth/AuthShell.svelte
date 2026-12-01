<script lang="ts">
  // Login's split layout, shared with Sign up (DESIGN 5.15): the form pane with the logo, and the art pane, hidden on narrow screens. The root
  // layout's signed-out padding is taken back, so the shell fills the window.
  import type { Snippet } from 'svelte';
  import './auth.css';
  import Icon from '../shell/Icon.svelte';
  import forest from './assets/polycarpic-bg-forest.jpeg';
  import forest2048 from './assets/polycarpic-bg-forest-2048.jpeg';
  import forest3072 from './assets/polycarpic-bg-forest-3072.jpeg';
  import sunrise from './assets/polycarpic-bg-sunrise-tall.jpeg';
  import sunrise2048 from './assets/polycarpic-bg-sunrise-tall-2048.jpeg';
  import sunrise3072 from './assets/polycarpic-bg-sunrise-tall-3072.jpeg';

  let { art, wide = false, children }: { art: 'forest' | 'sunrise'; wide?: boolean; children: Snippet } = $props();

  const ART = {
    forest: { src: forest, srcset: `${forest} 1024w, ${forest2048} 2048w, ${forest3072} 3072w`, sizes: '(min-aspect-ratio: 2/1) calc(50vw - 24px), calc(100vh - 48px)' },
    sunrise: { src: sunrise, srcset: `${sunrise} 1024w, ${sunrise2048} 2048w, ${sunrise3072} 3072w`, sizes: '(min-aspect-ratio: 3/2) calc(50vw - 24px), calc((100vh - 48px) * 0.75)' },
  };
</script>

<div class="auth-shell -m-6">
  <div class="auth-form-pane">
    <div class="auth-logo"><Icon name="mark" class="size-6" stroke={1.5} /><span>Polycarpic</span></div>
    <div class={["auth-form-inner", wide && "auth-form-inner--wide"]}>
      {@render children()}
    </div>
  </div>
  <div class="auth-visual-pane">
    <img class="visual-art" class:visual-art--sunrise={art === 'sunrise'} src={ART[art].src} srcset={ART[art].srcset} sizes={ART[art].sizes} alt="" aria-hidden="true" />
  </div>
</div>
