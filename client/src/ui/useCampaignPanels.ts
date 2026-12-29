import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// A stacked list can be several screens tall. Move focus only on explicit
// navigation, never on a comment refresh or while the user is typing.
export function useCampaignPanels() {
  const list = useRef<HTMLElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState(0)
  const showDetail = useCallback(() => setOpened((n) => n + 1), [])

  // Wait for React to commit the new panel height before trying to scroll.
  useLayoutEffect(() => {
    const panel = detail.current
    if (!opened || !panel) return
    panel.focus({ preventScroll: true })
    const bounds = panel.getBoundingClientRect()
    const stacked = list.current && list.current.getBoundingClientRect().bottom <= bounds.top
    if (stacked || bounds.top < 0 || bounds.top > 0.3 * window.innerHeight) {
      panel.scrollIntoView({ block: 'start' })
    }
  }, [opened])

  const showList = () => {
    const panel = list.current
    if (!panel) return
    const active = panel.querySelector<HTMLElement>('button[aria-current="true"]')
    const destination = active ?? panel
    destination.focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
    active?.scrollIntoView({ block: 'nearest' })
  }
  return { list, detail, showDetail, showList }
}
