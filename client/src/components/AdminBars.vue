<script setup lang="ts">
import { computed, ref } from "vue";

export interface BarSeries {
  name: string;
  color: string;
}
export interface Bar {
  /** Étiquette complète (survol et tableau). */
  label: string;
  /** Étiquette courte sous la barre, vide pour la masquer. */
  tick?: string;
  /** Une valeur par série, de bas en haut. */
  values: number[];
}

// Barres verticales empilées. Le survol (ou le clavier) affiche les valeurs de la barre dans la ligne
// du haut ; le tableau en dessous donne les mêmes chiffres sans la couleur.
const props = defineProps<{ title: string; bars: Bar[]; series: BarSeries[]; unit?: string; testid?: string }>();

const totals = computed(() => props.bars.map((b) => b.values.reduce((a, v) => a + v, 0)));
const max = computed(() => Math.max(1, ...totals.value));
const sum = computed(() => totals.value.reduce((a, v) => a + v, 0));
const active = ref<number | null>(null);
const unit = computed(() => props.unit ?? "parties");
const plural = (n: number) => `${n.toLocaleString("fr-FR")} ${n < 2 ? unit.value.replace(/s$/, "") : unit.value}`;

const readout = computed(() => {
  const i = active.value;
  if (i === null) return `${plural(sum.value)} au total`;
  const bar = props.bars[i]!;
  const detail = props.series.length > 1 ? " · " + props.series.map((s, k) => `${s.name} ${bar.values[k]}`).join(" · ") : "";
  return `${bar.label} : ${plural(totals.value[i]!)}${detail}`;
});
</script>

<template>
  <figure class="chart" :data-testid="testid">
    <figcaption class="head">
      <span class="title">{{ title }}</span>
      <span class="readout" aria-live="polite">{{ readout }}</span>
    </figcaption>
    <div class="plot">
      <div class="axis" aria-hidden="true"><span>{{ max }}</span><span>{{ Math.round(max / 2) }}</span><span>0</span></div>
      <div class="cols" role="img" :aria-label="`${title} : ${plural(sum)}`" @mouseleave="active = null">
        <div
          v-for="(bar, i) in bars"
          :key="bar.label"
          class="col"
          :class="{ on: active === i }"
          tabindex="0"
          @mouseenter="active = i"
          @focus="active = i"
          @blur="active = null"
        >
          <div class="stack" :style="{ height: `${(totals[i]! / max) * 100}%` }">
            <!-- De haut en bas : la dernière série en haut ; 2 px d'écart entre segments. -->
            <template v-for="(value, k) in bar.values" :key="k">
              <span v-if="value > 0" class="seg" :style="{ flexGrow: value, background: series[k]!.color }" />
            </template>
          </div>
          <span class="tick">{{ bar.tick ?? "" }}</span>
        </div>
      </div>
    </div>
    <ul v-if="series.length > 1" class="legend">
      <li v-for="s in series" :key="s.name"><i :style="{ background: s.color }" />{{ s.name }}</li>
    </ul>
    <details class="table">
      <summary>Voir le tableau</summary>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>Période</th>
              <th v-for="s in series" :key="s.name">{{ s.name }}</th>
              <th v-if="series.length > 1">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(bar, i) in bars" :key="bar.label">
              <th>{{ bar.label }}</th>
              <td v-for="(v, k) in bar.values" :key="k">{{ v }}</td>
              <td v-if="series.length > 1">{{ totals[i] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </figure>
</template>

<style scoped>
.chart {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  min-width: 0;
  --grid: rgba(255, 255, 255, 0.1);
}
.head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 14px;
}
.title {
  font-weight: 600;
}
.readout {
  color: var(--muted, rgba(255, 255, 255, 0.7));
  font-size: 0.9rem;
  font-variant-numeric: tabular-nums;
}
.plot {
  display: flex;
  gap: 8px;
}
.axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 140px;
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.55);
  text-align: right;
  min-width: 1.6em;
}
.cols {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 140px;
  padding-bottom: 0;
  border-bottom: 1px solid var(--grid);
  /* Une ligne de repère à mi-hauteur, discrète. */
  background: linear-gradient(to top, transparent calc(50% - 0.5px), var(--grid) calc(50% - 0.5px), var(--grid) calc(50% + 0.5px), transparent calc(50% + 0.5px));
}
.col {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: flex-end;
  outline: none;
  border-radius: 4px 4px 0 0;
}
/* Cible de survol plus large que la barre : toute la colonne. */
.col.on,
.col:focus-visible {
  background: rgba(255, 255, 255, 0.07);
}
.col:focus-visible {
  box-shadow: 0 0 0 2px var(--violet);
}
.stack {
  width: 100%;
  max-width: 28px;
  margin: 0 auto;
  display: flex;
  flex-direction: column-reverse;
  gap: 2px;
}
.seg {
  min-height: 2px;
  flex-basis: 0;
  border-radius: 3px 3px 0 0;
}
.tick {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  margin-top: 4px;
  font-size: 0.68rem;
  color: rgba(255, 255, 255, 0.6);
  white-space: nowrap;
}
.plot {
  padding-bottom: 20px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.85rem;
}
.legend li {
  display: flex;
  align-items: center;
  gap: 6px;
}
.legend i {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.table summary {
  cursor: pointer;
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.65);
}
.scroll {
  max-height: 260px;
  overflow: auto;
  margin-top: 8px;
}
table {
  border-collapse: collapse;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 3px 12px 3px 0;
  text-align: left;
  font-weight: 400;
}
thead th {
  position: sticky;
  top: 0;
  background: #1a1040;
  font-weight: 600;
}
</style>
