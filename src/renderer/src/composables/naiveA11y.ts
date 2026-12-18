import type { Directive } from 'vue'

/**
 * D-034：Naive NSlider 的 `aria-label` 不会透传到内部 `role="slider"` 手柄
 * （2.45.x 手柄是硬编码 role 的 div，未暴露 label 入参），这里在挂载/更新后
 * 把可访问名写到手柄节点上，满足 axe `aria-input-field-name`。
 */
function applySliderAria(el: HTMLElement, label: string | undefined): void {
  el.querySelectorAll<HTMLElement>('[role="slider"]').forEach((handle) => {
    if (label) handle.setAttribute('aria-label', label)
    else handle.removeAttribute('aria-label')
  })
}

export const vSliderAria: Directive<HTMLElement, string | undefined> = {
  mounted(el, binding) {
    applySliderAria(el, binding.value)
  },
  updated(el, binding) {
    applySliderAria(el, binding.value)
  }
}
