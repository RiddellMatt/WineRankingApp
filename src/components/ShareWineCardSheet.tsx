import { useEffect, useState } from 'react'
import { saveWineCardToPhotos } from '../lib/saveWineCardToPhotos'
import {
  SHARE_DESTINATIONS,
  shareCardFormatById,
  type ShareCardFormatId,
  type ShareDestinationId,
} from '../lib/shareCardFormats'
import { presentWineCardShareSheet } from '../lib/shareWineCardPresent'
import { renderShareWineCard, type ShareWineCardInput } from '../lib/shareWineCard'
import { SCORE_MAX } from '../lib/scoreScale'
import { showError, showToast } from '../lib/feedback'
import { refuseWithoutConnection } from '../lib/accountAway'
import { isSupabaseConfigured } from '../lib/supabase'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import { IconChatBubble, IconPortraitFrame, IconShare, IconStoryFrame, IconVideoFrame } from './icons/UiIcons'

interface Props {
  open: boolean
  input: ShareWineCardInput | null
  onClose: () => void
}

/** Our own line icons: platform logos need permission we don't have (#483). */
const DESTINATION_ICONS: Record<ShareDestinationId, typeof IconShare> = {
  'ig-post': IconPortraitFrame,
  'ig-story': IconStoryFrame,
  tiktok: IconVideoFrame,
  messages: IconChatBubble,
  more: IconShare,
}

function DestinationIcon({ id }: { id: ShareDestinationId }) {
  const Icon = DESTINATION_ICONS[id]
  return (
    <span className="share-destination-icon" aria-hidden="true">
      <Icon size={24} />
    </span>
  )
}

/** Who can see a shared link, and whose tasting note it shows (#550). */
function linkVisibility({ wine, attribution, scoreMax = SCORE_MAX }: ShareWineCardInput): string {
  // A menu pick is scored out of 100, and its card text is our reasons, not a note.
  const hasNote = scoreMax === SCORE_MAX && wine.notes.trim() !== ''
  if (!hasNote) return 'Anyone with the link can see this card.'
  return `Anyone with the link can see this card, including ${attribution ? 'their' : 'your'} tasting note.`
}

export function ShareWineCardSheet({ open, input, onClose }: Props) {
  if (!open || !input) return null
  return <ShareWineCardPanel input={input} onClose={onClose} />
}

function ShareWineCardPanel({ input, onClose }: { input: ShareWineCardInput; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [saveFormat, setSaveFormat] = useState<ShareCardFormatId>('instagram-post')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const sheet = useSheetDismiss({ onClose, locked: busy })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true), busy: () => busy })

  // Show the card people are about to post, so the sheet explains itself.
  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    renderShareWineCard(input, 'instagram-post')
      .then((blob) => {
        if (cancelled) return
        url = URL.createObjectURL(blob)
        setPreviewUrl(url)
      })
      .catch(() => {
        // The preview is a nicety; sharing still works without it.
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
      setPreviewUrl(null)
    }
  }, [input])

  async function shareVia(formatId: ShareCardFormatId) {
    if (isSupabaseConfigured && refuseWithoutConnection()) return
    setBusy(true)
    setSaveFormat(formatId)
    try {
      const result = await presentWineCardShareSheet(input, formatId)
      if (result === 'downloaded') {
        showToast('Share card saved to your downloads.')
      }
      void sheet.close(true)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        showError("Couldn't share this wine card. Please try again.", e)
      }
    } finally {
      setBusy(false)
    }
  }

  async function saveCurrentSize() {
    setBusy(true)
    try {
      await saveWineCardToPhotos(input, saveFormat)
      showToast('Saved to your photo library.')
      void sheet.close(true)
    } catch (e) {
      showError("Couldn't save to Photos. Check that Decanti may add photos in Settings, then try again.", e)
    } finally {
      setBusy(false)
    }
  }

  const saveLabel = shareCardFormatById(saveFormat).label

  return (
    <div
      className={`share-sheet-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) void sheet.close()
      }}
    >
      <div
        ref={sheet.sheetRef}
        className="share-sheet-panel"
        role="dialog"
        aria-labelledby="share-sheet-title"
        aria-modal="true"
      >
        <div className="share-sheet-grab" aria-hidden="true" {...sheet.dragHandleProps} />
        <h2 id="share-sheet-title" className="share-sheet-title" {...sheet.dragHandleProps}>
          Share your {input.wine.name}
        </h2>
        <div className="share-sheet-body">
          <div className="share-sheet-preview-frame">
            {previewUrl ? (
              <img className="share-sheet-preview" src={previewUrl} alt={`Share card for ${input.wine.name}`} />
            ) : (
              <div className="share-sheet-preview is-loading" aria-hidden="true" />
            )}
          </div>
          <p className="share-sheet-lead">Pick where to post it. We size the card to fit.</p>
          <p className="share-sheet-lead">{linkVisibility(input)}</p>

          <div className="share-destination-row" role="list">
            {SHARE_DESTINATIONS.map((dest) => (
              <button
                key={dest.id}
                type="button"
                role="listitem"
                className="share-destination-btn"
                disabled={busy}
                title={`${dest.label} (${shareCardFormatById(dest.formatId).aspectLabel})`}
                onClick={() => void shareVia(dest.formatId)}
              >
                <DestinationIcon id={dest.id} />
                <span className="share-destination-label">{dest.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="share-sheet-secondary">
          <button
            type="button"
            className="link-btn share-sheet-save"
            disabled={busy}
            onClick={() => void saveCurrentSize()}
          >
            Save image ({saveLabel})
          </button>
          <button type="button" className="link-btn share-sheet-cancel" disabled={busy} onClick={() => void sheet.close()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
