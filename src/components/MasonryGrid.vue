<script lang="ts">
  // Cards of different heights in columns without gaps (like Google Keep): each card goes into the
  // currently shortest column, in order. Re-arranges when the width or any card's height changes.
  import type { VNode } from 'vue'
  import { Comment, defineComponent, Fragment, h, onBeforeUnmount, onMounted, onUpdated, ref } from 'vue'

  /** v-for and v-if produce fragments and comments; the grid needs the actual cards */
  function flatten (nodes: VNode[]): VNode[] {
    return nodes.flatMap(n => {
      if (n.type === Fragment) {
        return flatten(n.children as VNode[])
      }
      return n.type === Comment ? [] : [n]
    })
  }

  export default defineComponent({
    name: 'MasonryGrid',
    props: {
      gap: { type: Number, default: 16 },
      /** a column is at least this wide; fewer columns otherwise */
      minColumnWidth: { type: Number, default: 340 },
      maxColumns: { type: Number, default: 3 },
    },
    setup (props, { slots }) {
      const root = ref<HTMLElement>()
      const ready = ref(false)
      let frame = 0
      const observer = new ResizeObserver(() => schedule())

      function schedule () {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(layout)
      }

      function layout () {
        const el = root.value
        if (!el) {
          return
        }
        const items = [...el.children] as HTMLElement[]
        const width = el.clientWidth
        const columns = Math.max(1, Math.min(props.maxColumns, Math.floor((width + props.gap) / (props.minColumnWidth + props.gap))))
        const columnWidth = (width - props.gap * (columns - 1)) / columns
        // widths first, then read the heights (one reflow instead of one per card)
        for (const item of items) {
          item.style.width = `${columnWidth}px`
        }
        const heights = Array.from({ length: columns }, () => 0)
        for (const item of items) {
          // components that render nothing (e.g. an empty list) take no room
          if (item.offsetHeight === 0) {
            continue
          }
          const column = heights.indexOf(Math.min(...heights))
          item.style.transform = `translate(${column * (columnWidth + props.gap)}px, ${heights[column]}px)`
          heights[column]! += item.offsetHeight + props.gap
        }
        el.style.height = `${Math.max(0, Math.max(...heights) - props.gap)}px`
        ready.value = true
      }

      function observeItems () {
        observer.disconnect()
        if (root.value) {
          observer.observe(root.value)
          for (const item of root.value.children) {
            observer.observe(item)
          }
        }
        schedule()
      }

      onMounted(observeItems)
      onUpdated(observeItems)
      onBeforeUnmount(() => {
        observer.disconnect()
        cancelAnimationFrame(frame)
      })

      return () => h('div', { ref: root, class: ['masonry', { 'masonry--ready': ready.value }] },
                     flatten(slots.default?.() ?? []).map((node, i) => h('div', { class: 'masonry__item', key: node.key ?? i }, [node])))
    },
  })
</script>

<style>
.masonry {
  position: relative;
}

.masonry__item {
  position: absolute;
  top: 0;
  left: 0;
}

.masonry:not(.masonry--ready) .masonry__item {
  visibility: hidden;
}

.masonry--ready .masonry__item {
  transition: transform 0.2s ease;
}

@media (prefers-reduced-motion: reduce) {
  .masonry--ready .masonry__item {
    transition: none;
  }
}
</style>
