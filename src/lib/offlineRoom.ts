/**
 * Keeps the room the welcome screen makes for the offline banner after the
 * banner has gone, so the ways in don't move when the connection returns
 * (#428). Does nothing until the banner shows. FeedbackHost sets `is-offline`
 * and the banner's height; index.css uses `holds-offline-room` beside them.
 * Returns the function that lets the room go.
 */
export function holdOfflineRoom(root: HTMLElement = document.documentElement): () => void {
  const hold = () => {
    const height = root.style.getPropertyValue('--offline-banner-height')
    if (!root.classList.contains('is-offline') || !height) return
    // Writing only what changed keeps the observer from calling itself.
    if (root.style.getPropertyValue('--held-banner-height') !== height) root.style.setProperty('--held-banner-height', height)
    if (!root.classList.contains('holds-offline-room')) root.classList.add('holds-offline-room')
  }
  hold()
  const observer = new MutationObserver(hold)
  observer.observe(root, { attributes: true, attributeFilter: ['class', 'style'] })
  return () => {
    observer.disconnect()
    root.classList.remove('holds-offline-room')
    root.style.removeProperty('--held-banner-height')
  }
}
