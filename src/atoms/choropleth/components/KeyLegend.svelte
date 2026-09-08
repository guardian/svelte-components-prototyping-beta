<!-- src/lib/components/KeyLegend.svelte -->
<script>
  import { database } from '$lib/stores/choro.svelte.js';
  import { colourScale } from '$lib/stores/colourScale.svelte.js';

  const itemHeight = 14;
  const padX = 18;
  const barY = 4;
  const tickLength = 5;

  // The legend reads the same resolved scale the map paints with, so the
  // numbers under the swatches always describe the colours above them.
  let scale = $derived(colourScale.current);
  let currentLabel = $derived(database.mapping?.[database.currentIndex]?.keyText || '');

  // Categories get a swatch each with its own label; banded scales get ticks
  // on the shared edges between swatches, which is where a threshold sits.
  let isCategorical = $derived(scale?.type === 'ordinal');

  let colours = $derived(scale?.colours ?? []);
  let labels = $derived(scale?.labels ?? []);

  // Category names need room; numeric ticks do not.
  let itemWidth = $derived(
    isCategorical ? Math.max(48, ...labels.map((l) => String(l).length * 7 + 12)) : 32
  );

  let colorRects = $derived(
    colours.map((color, i) => ({
      color,
      x: padX + i * itemWidth
    }))
  );

  let ticks = $derived(
    isCategorical
      ? labels.map((value, i) => ({
          value,
          // Centred under its own swatch.
          x: padX + i * itemWidth + itemWidth / 2
        }))
      : // n colours, n-1 breaks: a tick sits on each internal edge. Outer bands
        // are unbounded (< first, >= last), so they carry no tick.
        labels.slice(0, Math.max(0, colours.length - 1)).map((value, i) => ({
          value,
          x: padX + (i + 1) * itemWidth
        }))
  );

  let totalWidth = $derived(padX * 2 + colours.length * itemWidth);
  let svgHeight = $derived(isCategorical ? 48 : 42);
</script>

{#if database.showKey && colours.length > 1}
  <div class="keyBox">
    <div class="keyText">{currentLabel}</div>
    <div class="keyContainer">
      <svg width={totalWidth} height={svgHeight} id="keySvg">
        {#each colorRects as item}
          <rect
            x={item.x}
            y={barY}
            width={itemWidth}
            height={itemHeight}
            fill={item.color}
            stroke="#dcdcdc"
            stroke-width="0.5"
          />
        {/each}

        {#each ticks as tick}
          {#if !isCategorical}
            <line
              x1={tick.x}
              y1={barY + itemHeight}
              x2={tick.x}
              y2={barY + itemHeight + tickLength}
              stroke="#767676"
              stroke-width="1"
            />
          {/if}
          <text
            class="keyLabel"
            x={tick.x}
            y={barY + itemHeight + tickLength + 12}
            text-anchor="middle"
          >
            {tick.value}
          </text>
        {/each}
      </svg>
    </div>
  </div>
{/if}

<style>
  .keyBox {
    margin: 15px 0;
    width: 100%;
  }

  .keyText {
    font-family: 'Guardian Text Sans Web', Arial, sans-serif;
    font-weight: bold;
    font-size: 14px;
    margin-bottom: 5px;
    color: #333;
  }

  .keyContainer {
    width: 100%;
    overflow-x: auto;
  }

  .keyLabel {
    font-family: 'Guardian Text Sans Web', Arial, sans-serif;
    font-size: 11px;
    fill: #333;
  }

  @media (max-width: 480px) {
    .keyContainer {
      overflow-x: scroll;
    }
  }
</style>
