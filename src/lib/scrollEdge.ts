/** The scroll box's overflow, for edge cues such as a divider or a fade. */
export interface ScrollEdge {
  /** The content is taller than the box. */
  scrolls: boolean
  /** Some content is hidden below the bottom edge. */
  moreBelow: boolean
}

/** Sub-pixel rounding leaves up to a pixel either way, so ignore it. */
const SLACK_PX = 1

export function scrollEdgeOf(box: { scrollTop: number; clientHeight: number; scrollHeight: number }): ScrollEdge {
  const scrolls = box.scrollHeight > box.clientHeight + SLACK_PX
  const moreBelow = scrolls && box.scrollTop + box.clientHeight < box.scrollHeight - SLACK_PX
  return { scrolls, moreBelow }
}
