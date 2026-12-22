import { useEffect, useState } from 'react'
import { saveWineCardToPhotos } from '../lib/saveWineCardToPhotos'
import {
  SHARE_DESTINATIONS,
  shareCardFormatById,
  type ShareCardFormatId,
} from '../lib/shareCardFormats'
import { presentWineCardShareSheet } from '../lib/shareWineCardPresent'
import { renderShareWineCard, type ShareWineCardInput } from '../lib/shareWineCard'
import { showError, showToast } from '../lib/feedback'
import { useSheetDismiss } from '../lib/useSheetDismiss'

interface Props {
  open: boolean
  input: ShareWineCardInput | null
  onClose: () => void
}

function DestinationIcon({ destId, variant }: { destId: string; variant: string }) {
  if (destId === 'ig-story') {
    return (
      <span className="share-destination-icon share-destination-icon-story" aria-hidden="true">
        <span className="share-destination-ig-glyph">IG</span>
        <span className="share-destination-story-plus">+</span>
      </span>
    )
  }
  if (variant === 'instagram') {
    return (
      <span className="share-destination-icon share-destination-icon-instagram" aria-hidden="true">
        IG
      </span>
    )
  }
  if (variant === 'tiktok') {
    return (
      <span className="share-destination-icon share-destination-icon-tiktok" aria-hidden="true">
        TT
      </span>
    )
  }
  if (variant === 'messages') {
    return (
      <span className="share-destination-icon share-destination-icon-messages" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 3c5.52 0 10 3.58 10 8s-4.48 8-10 8c-1.04 0-2.04-.14-2.98-.4L4 21l2.4-5.02A9.7 9.7 0 0 1 2 11c0-4.42 4.48-8 10-8z" />
        </svg>
      </span>
    )
  }
  return (
    <span className="share-destination-icon share-destination-icon-more" aria-hidden="true">
      ···
    </span>
  )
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
                <DestinationIcon destId={dest.id} variant={dest.variant} />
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
