<script lang="ts">
  import { onMount, tick } from 'svelte';
  import WifiOff from '@lucide/svelte/icons/wifi-off';
  import { app, exposeState, restoreUrl, startLive, startTicks, stopLive, toast } from './lib/state.svelte';
  import { DEFAULT_ORDER, enabledOrder, normalizeOrder } from './lib/pages';
  import { motion } from './lib/reduced-motion.svelte';
  import { pageLabel, t } from './lib/i18n.svelte';
  import type { PageKey } from './lib/types';
  import { refreshLive } from './lib/ws';
  import { tabAlert } from './lib/timer-alarm.svelte';
  import { releaseWakeLock } from './lib/wake-lock';
  import CustomPage from './lib/components/CustomPage.svelte';
  import HomePage from './lib/components/HomePage.svelte';
  import MusicPage from './lib/components/MusicPage.svelte';
  import PerformancePage from './lib/components/PerformancePage.svelte';
  import QuestionSheet from './lib/components/QuestionSheet.svelte';
  import QuickQaPage from './lib/components/QuickQaPage.svelte';
  import Rail from './lib/components/Rail.svelte';
  import SessionsPage from './lib/components/SessionsPage.svelte';
  import Toast from './lib/components/Toast.svelte';

  interface DisplayPage {
    key: PageKey;
    clone: 'first' | 'last' | null;
    uid: string;
  }

  const order = $derived(enabledOrder(normalizeOrder(app.pageOrder), app.pageEnabled));
  const questionCount = $derived(app.sessions.filter((session) => session.status === 'question').length);
  const errorCount = $derived(app.sessions.filter((session) => session.status === 'error').length);

  const displayPages = $derived.by<DisplayPage[]>(() => {
    const pages: DisplayPage[] = order.map((key) => ({ key, clone: null, uid: `real-${key}` }));
    if (order.length < 2) return pages;
    return [
      { key: order[order.length - 1], clone: 'last', uid: `clone-last-${order[order.length - 1]}` },
      ...pages,
      { key: order[0], clone: 'first', uid: `clone-first-${order[0]}` },
    ];
  });

  let pager: HTMLElement | undefined = $state();
  let jumpTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressScrollUntil = 0;
  let appliedOrderSignature = '';
  let pagerInitialized = false;
  let revisionSeen = 0;
  let scrollFrame = 0;

  const params = new URLSearchParams(location.search);
  const pageParam = params.get('page');
  if (pageParam && DEFAULT_ORDER.includes(pageParam as PageKey)) app.initialKey = pageParam as PageKey;

  function pageOffset(): number {
    return order.length > 1 ? 1 : 0;
  }

  function scrollToKey(key: PageKey, smooth = false): void {
    if (!pager) return;
    const index = order.indexOf(key);
    if (index < 0) return;
    const left = (index + pageOffset()) * pager.clientWidth;
    if (smooth) {
      pager.scrollTo({ left, behavior: 'smooth' });
      return;
    }
    pager.scrollLeft = left;
    requestAnimationFrame(() => {
      if (pager) pager.scrollLeft = left;
    });
  }

  /**
   * Rail taps switch instantly when the OS asks for reduced motion. Gesture
   * swiping never goes through here, so its snap behaviour is untouched.
   */
  function goTo(key: PageKey, smooth = !motion.reduced): void {
    if (!order.includes(key)) return;
    app.hasNavigated = true;
    app.activeKey = key;
    suppressScrollUntil = Date.now() + (smooth ? 620 : 120);
    if (jumpTimer) {
      clearTimeout(jumpTimer);
      jumpTimer = null;
    }
    scrollToKey(key, smooth);
  }

  /** First-frame placement: pick the page, remember the applied order, scroll. */
  function initPager(): void {
    const initial = app.initialKey && order.includes(app.initialKey) ? app.initialKey : order[0];
    app.activeKey = initial;
    appliedOrderSignature = order.join('|');
    pagerInitialized = true;
    void tick().then(() => scrollToKey(initial, false));
  }

  function applyPageOrder(): void {
    const signature = order.join('|');
    const same = signature === appliedOrderSignature;
    const previousKey = app.activeKey;
    const initialKey = app.initialKey && order.includes(app.initialKey) ? app.initialKey : null;
    const wanted: PageKey = initialKey ?? (!app.hasNavigated ? order[0] : order.includes(previousKey) ? previousKey : order[0]);
    app.initialKey = null;
    app.hasNavigated = true;
    app.activeKey = wanted;
    appliedOrderSignature = signature;
    if (initialKey || !same || wanted !== previousKey) {
      suppressScrollUntil = Date.now() + 220;
      scrollToKey(wanted, false);
    }
  }

  // `initPager()` owns first-frame placement; this effect only reconciles later
  // order changes. The two must stay in sync — running the effect before the
  // initial placement would leave `appliedOrderSignature` meaningless.
  $effect(() => {
    const revision = app.pageRevision;
    if (!pagerInitialized || revision === revisionSeen) return;
    revisionSeen = revision;
    applyPageOrder();
  });

  $effect(() => {
    document.body.dataset.theme = app.theme;
    document.body.dataset.page = app.activeKey;
    document.documentElement.classList.toggle('dark', app.theme === 'dark');
    document.documentElement.classList.toggle('light', app.theme === 'light');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', app.theme === 'light' ? '#eef2f8' : '#151a23');
  });

  // The page accent arrives as a plain hex color. Keep it in one shared CSS
  // variable and flag the body, so global.css can derive every accent token
  // from it; an empty setting removes both and restores the shipped palette.
  $effect(() => {
    const accent = app.pageThemeColor;
    const root = document.documentElement;
    if (accent) {
      root.style.setProperty('--page-accent', accent);
      document.body.dataset.pageAccent = 'custom';
    } else {
      root.style.removeProperty('--page-accent');
      delete document.body.dataset.pageAccent;
    }
  });

  function scheduleEdgeJump(jumpTo: number, count: number): void {
    if (jumpTimer) clearTimeout(jumpTimer);
    jumpTimer = setTimeout(() => {
      jumpTimer = null;
      if (!pager) return;
      const raw = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      const stillAtEdge = jumpTo === count ? raw <= 0 : raw >= count + 1;
      if (!stillAtEdge) return;
      pager.style.scrollSnapType = 'none';
      suppressScrollUntil = Date.now() + 220;
      pager.scrollLeft = jumpTo * pager.clientWidth;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (pager) pager.style.scrollSnapType = '';
        });
      });
    }, 150);
  }

  function handleScroll(): void {
    if (!pager) return;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => {
      if (!pager || Date.now() < suppressScrollUntil) return;
      const count = order.length;
      const raw = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      let key: PageKey | null = null;
      let jumpTo: number | null = null;
      if (count < 2) {
        key = order[0];
      } else if (raw <= 0) {
        key = order[count - 1];
        jumpTo = count;
      } else if (raw >= count + 1) {
        key = order[0];
        jumpTo = 1;
      } else {
        key = order[raw - 1] ?? null;
      }
      if (key && key !== app.activeKey) {
        app.activeKey = key;
        app.hasNavigated = true;
      }
      if (jumpTo !== null) scheduleEdgeJump(jumpTo, count);
      else if (jumpTimer) {
        clearTimeout(jumpTimer);
        jumpTimer = null;
      }
    });
  }

  function handleResize(): void {
    if (!pager) return;
    suppressScrollUntil = Date.now() + 160;
    pager.scrollLeft = (order.indexOf(app.activeKey) + pageOffset()) * pager.clientWidth;
  }

  type FullscreenDocument = Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  type FullscreenElement = HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };

  function isFullscreen(): boolean {
    return Boolean(document.fullscreenElement || (document as FullscreenDocument).webkitFullscreenElement);
  }

  function updateFullscreen(): void {
    app.fullscreen = isFullscreen();
  }

  async function toggleFullscreen(): Promise<void> {
    try {
      if (isFullscreen()) {
        const doc = document as FullscreenDocument;
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        const root = document.documentElement as FullscreenElement;
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
        else toast(t('fullscreenUnsupported'));
      }
    } catch {
      toast(t('fullscreenDenied'));
    }
    setTimeout(updateFullscreen, 120);
  }

  function handleVisibility(): void {
    if (!document.hidden) refreshLive();
  }

  function handleRefresh(): void {
    refreshLive();
    toast(t('refreshing'));
  }

  onMount(() => {
    const stopTicks = startTicks();
    initPager();
    startLive();
    exposeState();
    restoreUrl();
    updateFullscreen();

    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange' as 'fullscreenchange', updateFullscreen);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('resize', handleResize);

    return () => {
      stopTicks();
      stopLive();
      releaseWakeLock();
      if (jumpTimer) clearTimeout(jumpTimer);
      cancelAnimationFrame(scrollFrame);
      document.removeEventListener('fullscreenchange', updateFullscreen);
      document.removeEventListener('webkitfullscreenchange' as 'fullscreenchange', updateFullscreen);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
    };
  });
</script>

<div class="app-shell nav-{app.navPosition}">
  <Rail
    {order}
    activeKey={app.activeKey}
    {questionCount}
    {errorCount}
    timerAlert={tabAlert.active}
    onNavigate={goTo}
    onFullscreen={toggleFullscreen}
    onRefresh={handleRefresh}
  />

  <main class="pager" bind:this={pager} onscroll={handleScroll}>
    {#each displayPages as item (item.uid)}
      <section
        class="page page-{item.key}"
        data-page-key={item.clone ? (item.clone === 'first' ? '__first-clone' : '__last-clone') : item.key}
        data-source-key={item.clone ? item.key : undefined}
        aria-label={pageLabel(item.key)}
        aria-hidden={item.clone ? 'true' : undefined}
      >
        {#if item.key === 'home'}
          <HomePage />
        {:else if item.key === 'sessions'}
          <SessionsPage />
        {:else if item.key === 'quickqa'}
          <QuickQaPage />
        {:else if item.key === 'music'}
          <MusicPage />
        {:else if item.key === 'performance'}
          <PerformancePage />
        {:else if item.key === 'custom'}
          <CustomPage />
        {/if}
      </section>
    {/each}
  </main>
</div>

{#if app.online === false}
  <div class="offline" role="status">
    <WifiOff class="size-3.5" strokeWidth={1.8} />
    <span>{t('offline')}</span>
  </div>
{/if}

<Toast />
<QuestionSheet />

<style>
.app-shell {
  display: flex;
  width: 100%;
  height: 100%;
  gap: 14px;
  padding: 14px;
  background: transparent;
}

/* Navigation placement: the rail itself is styled from Rail.svelte. */
.app-shell.nav-right {
  flex-direction: row-reverse;
}

.app-shell.nav-top {
  flex-direction: column;
}

.app-shell.nav-bottom {
  flex-direction: column-reverse;
}

.app-shell.nav-top .pager,
.app-shell.nav-bottom .pager {
  height: auto;
  min-height: 0;
}

.pager {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x mandatory;
  scroll-behavior: auto;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
}

.pager::-webkit-scrollbar {
  display: none;
}

.page {
  position: relative;
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  overflow: hidden;
  scroll-snap-align: start;
  /* One gesture can advance at most one page, no matter how fast the fling. */
  scroll-snap-stop: always;
}

.page-music {
  isolation: isolate;
  /* The blurred sleeve is this page's surface; use the tone that keeps
     secondary copy readable over artwork instead of the canvas token. */
  --muted-foreground: var(--music-muted);
}

.offline {
  position: fixed;
  z-index: 50;
  top: 20px;
  left: 50%;
  display: inline-flex;
  transform: translateX(-50%);
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--danger) 28%, transparent);
  background: color-mix(in srgb, var(--card) 92%, transparent);
  color: var(--danger);
  font-size: 15px;
  font-weight: 600;
  box-shadow: 0 12px 28px rgb(0 0 0 / 18%);
  backdrop-filter: blur(16px);
}

@media (max-height: 760px) {
  .app-shell {
    gap: 10px;
    padding: 10px;
  }
}

@media (orientation: portrait) {
  .app-shell {
    gap: 10px;
    padding: 10px;
  }
  .page {
    /* Landscape locks the page to the viewport; portrait pages scroll so cards
       and their contents can take their natural height. */
    overflow-y: auto;
    scrollbar-width: none;
  }
}
</style>
