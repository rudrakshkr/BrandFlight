import { useEffect } from 'react'

// Support the panels that still render custom modal overlays. Native dialogs handle their own focus.
export function useDialogFocus() {
  useEffect(() => {
    let dialog: HTMLElement | null = null
    let previous: HTMLElement | null = null
    const focusable =
      'button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled)'
    function sync() {
      const next = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')
      if (next === dialog) return
      if (dialog) previous?.focus()
      dialog = next
      if (dialog) {
        previous = document.activeElement as HTMLElement
        dialog.querySelector<HTMLElement>(focusable)?.focus()
      }
    }
    function trap(event: KeyboardEvent) {
      if (event.key !== 'Tab' || !dialog) return
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(focusable)).filter(
        (node) => node.getClientRects().length,
      )
      const first = controls.at(0),
        last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('keydown', trap)
    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', trap)
    }
  }, [])
}
