import type { ReactNode } from 'react'
import { APP_NAME, APP_NAME_PRO } from '../brand'
import { legalDocHref, onLegalDocClick, type LegalDoc } from '../lib/legalDocs'
import { type ThemePreference } from '../lib/themes'
import type { AccountSettingsSection } from './accountSettings'

export type SettingsGroupId = 'cellar' | 'preferences' | 'account' | 'help'

type SectionId = Exclude<AccountSettingsSection, 'menu'>

interface NavRow {
  kind: 'nav'
  id: SectionId
  label: string
  detail?: string
  icon: ReactNode
  proMark?: boolean
}

interface LinkRow {
  kind: 'link'
  id: string
  label: string
  file: LegalDoc
  icon: ReactNode
}

interface ActionRow {
  kind: 'action'
  id:
    | 'sign-out'
    | 'sign-in'
    | 'tour'
    | 'export'
    | 'export-csv'
    | 'import'
    | 'import-history'
    | 'taste-quiz'
    | 'my-profile'
  label: string
  detail?: string
  icon: ReactNode
}

type MenuRow = NavRow | LinkRow | ActionRow

interface Props {
  signedIn: boolean
  pro: boolean
  cloudConfigured: boolean
  theme: ThemePreference
  onSelect: (section: SectionId) => void
  /** Free accounts: the Pro card opens the plans sheet directly. */
  onSeePlans?: () => void
  /** The offer to show on the Pro card: the store's trial, or the yearly price per month. */
  proOffer?: string | null
  onThemeChange: (theme: ThemePreference) => void
  onSignOut?: () => void
  onSignIn?: () => void
  /** A guest account: the sign-in row becomes "Save your account". */
  guest?: boolean
  onReplayGuide?: () => void
  onTakeTasteQuiz?: () => void
  /** Whether the quiz has been taken: "Take" until then, "Retake" after. */
  tasteQuizTaken?: boolean
  onExport?: () => void
  /** Spreadsheet export, free on every plan. */
  onExportCsv?: () => void
  onOpenProfile?: () => void
  onImport?: () => void
  onImportHistory?: () => void
}

export function SettingsMenu({
  signedIn,
  pro,
  onSeePlans,
  proOffer = null,
  cloudConfigured,
  theme,
  onSelect,
  onThemeChange,
  onSignOut,
  onSignIn,
  guest = false,
  onReplayGuide,
  onTakeTasteQuiz,
  tasteQuizTaken = false,
  onExport,
  onExportCsv,
  onOpenProfile,
  onImport,
  onImportHistory,
}: Props) {
  const cellarRows: MenuRow[] = [
    ...(onOpenProfile
      ? [
          {
            kind: 'action' as const,
            id: 'my-profile' as const,
            label: 'Your profile',
            detail: 'Activity, badges, passport and your year in wine',
            icon: <IconUser />,
          },
        ]
      : []),
    ...(signedIn
      ? [
          {
            kind: 'nav' as const,
            id: 'notifications' as const,
            label: 'Notifications',
            detail: 'Friend requests, reactions, and milestones',
            icon: <IconBell />,
          },
        ]
      : []),
    {
      kind: 'nav',
      id: 'ranking',
      label: 'Ranking preference',
      detail: 'How wines are scored',
      icon: <IconRank />,
    },
    ...(onTakeTasteQuiz
      ? [
          {
            kind: 'action' as const,
            id: 'taste-quiz' as const,
            label: tasteQuizTaken ? 'Retake the taste quiz' : 'Take the taste quiz',
            detail: tasteQuizTaken
              ? 'Update your taste profile'
              : '60 seconds, so wine lists are ranked for you',
            icon: <IconTaste />,
          },
        ]
      : []),
    ...(onExportCsv
      ? [
          {
            kind: 'action' as const,
            id: 'export-csv' as const,
            label: 'Export to a spreadsheet',
            detail: 'Every wine and rating, as a CSV file',
            icon: <IconExport />,
          },
        ]
      : []),
    ...(onExport
      ? [
          {
            kind: 'action' as const,
            id: 'export' as const,
            label: 'Back up your cellar',
            detail: pro
              ? 'A full copy, with photos and notes, to restore later'
              : `A full copy to restore later · ${APP_NAME_PRO}`,
            icon: <IconBackup />,
          },
        ]
      : []),
    ...(onImportHistory
      ? [
          {
            kind: 'action' as const,
            id: 'import-history' as const,
            label: 'Import from Vivino or CellarTracker',
            detail: 'Bring the wines you have rated',
            icon: <IconImport />,
          },
        ]
      : []),
    ...(onImport
      ? [
          {
            kind: 'action' as const,
            id: 'import' as const,
            label: 'Restore a backup',
            detail: pro ? 'Restore from a backup file' : `Restore from a backup file · ${APP_NAME_PRO}`,
            icon: <IconRestore />,
          },
        ]
      : []),
  ]

  const accountRows: MenuRow[] = [
    ...(signedIn
      ? [
          {
            kind: 'nav' as const,
            id: 'profile' as const,
            label: 'Edit profile',
            detail: 'Name, photo, email, and account deletion',
            icon: <IconUser />,
          },
        ]
      : []),
    {
      kind: 'nav',
      id: 'subscription',
      label: 'Manage subscription',
      detail: pro ? APP_NAME_PRO : 'Free plan',
      icon: <IconCard />,
      proMark: pro,
    },
    ...((!signedIn || guest) && cloudConfigured && onSignIn
      ? [
          {
            kind: 'action' as const,
            id: 'sign-in' as const,
            label: guest ? 'Save your account' : 'Sign in',
            detail: guest ? 'Keep your cellar if you lose this phone' : 'Sync your cellar across devices',
            icon: <IconUser />,
          },
        ]
      : []),
    ...(signedIn && !guest && onSignOut
      ? [
          {
            kind: 'action' as const,
            id: 'sign-out' as const,
            label: 'Sign out',
            icon: <IconSignOut />,
          },
        ]
      : []),
  ]

  const helpRows: MenuRow[] = [
    ...(signedIn && onReplayGuide
      ? [
          {
            kind: 'action' as const,
            id: 'tour' as const,
            label: 'App tour',
            detail: 'A quick walk through the screens',
            icon: <IconRoute />,
          },
        ]
      : []),
    {
      kind: 'nav',
      id: 'rating-tips',
      label: 'Rating tips',
      detail: 'How to think about 1 through 10',
      icon: <IconScale />,
    },
    {
      kind: 'link',
      id: 'terms',
      label: 'Terms of use',
      file: 'terms.html',
      icon: <IconDoc />,
    },
    {
      kind: 'link',
      id: 'privacy',
      label: 'Privacy policy',
      file: 'privacy.html',
      icon: <IconShield />,
    },
  ]

  function runAction(id: ActionRow['id']) {
    if (id === 'sign-out') onSignOut?.()
    if (id === 'sign-in') onSignIn?.()
    if (id === 'tour') onReplayGuide?.()
    if (id === 'taste-quiz') onTakeTasteQuiz?.()
    if (id === 'export') onExport?.()
    if (id === 'export-csv') onExportCsv?.()
    if (id === 'my-profile') onOpenProfile?.()
    if (id === 'import') onImport?.()
    if (id === 'import-history') onImportHistory?.()
  }

  return (
    <nav className="settings-menu" aria-label="Settings">
      <button
        type="button"
        className={`settings-pro-card${pro ? ' is-pro' : ''}`}
        onClick={() => (!pro && onSeePlans ? onSeePlans() : onSelect('subscription'))}
      >
        <span className="settings-pro-card-icon" aria-hidden="true">
          <IconCrown />
        </span>
        <span className="settings-pro-card-copy">
          <span className="settings-pro-card-title">{APP_NAME_PRO}</span>
          <span className="settings-pro-card-detail">
            {pro ? 'Active. Manage your plan' : 'Unlimited wines, wine-list scans and your stats'}
          </span>
          {!pro && proOffer && <span className="settings-pro-card-offer">{proOffer}</span>}
        </span>
        <span className="settings-pro-card-cta">{pro ? 'Manage' : 'See plans'}</span>
      </button>

      <SettingsGroup id="cellar" label={`Your ${APP_NAME}`}>
        <RowList rows={cellarRows} onSelect={onSelect} onAction={runAction} />
      </SettingsGroup>

      <SettingsGroup id="preferences" label="Preferences">
        <ul className="settings-group-list">
          <li>
            <div className="settings-menu-row settings-menu-row-static">
              <span className="settings-menu-row-icon" aria-hidden="true">
                <IconTheme />
              </span>
              <span className="settings-menu-row-copy">
                <span className="settings-menu-row-label">Theme</span>
                <span className="settings-menu-row-detail">{THEME_CHOICE_NAMES[theme]}</span>
              </span>
              <div className="settings-theme-switch" role="group" aria-label="Theme">
                {THEME_CHOICES.map((choice) => {
                  const selected = theme === choice.id
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      className={`settings-theme-choice settings-theme-choice-${choice.id}${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      aria-label={choice.label}
                      title={choice.label}
                      onClick={() => onThemeChange(choice.id)}
                    >
                      <span className="settings-theme-disc" aria-hidden="true">
                        {choice.id === 'light' ? <IconSun /> : choice.id === 'classic' ? <IconMoon /> : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </li>
          <li>
            <NavButton
              label="Home screen icon"
              detail="White or red"
              icon={<IconGrid />}
              onClick={() => onSelect('appearance')}
            />
          </li>
        </ul>
      </SettingsGroup>

      <SettingsGroup id="account" label="Account">
        <RowList rows={accountRows} onSelect={onSelect} onAction={runAction} />
      </SettingsGroup>

      <SettingsGroup id="help" label="Help & about">
        <RowList rows={helpRows} onSelect={onSelect} onAction={runAction} />
      </SettingsGroup>
    </nav>
  )
}

/** A titled group of rows. Always open: the rows are short enough to scan. */
function SettingsGroup({
  id,
  label,
  children,
}: {
  id: SettingsGroupId
  label: string
  children: ReactNode
}) {
  const headingId = `settings-group-${id}`
  return (
    <section className="settings-group-wrap" aria-labelledby={headingId}>
      <h3 id={headingId} className="settings-group-heading">
        {label}
      </h3>
      <div className="settings-group">{children}</div>
    </section>
  )
}

function RowList({
  rows,
  onSelect,
  onAction,
}: {
  rows: MenuRow[]
  onSelect: (section: SectionId) => void
  onAction: (id: ActionRow['id']) => void
}) {
  return (
    <ul className="settings-group-list">
      {rows.map((row) => (
        <li key={row.id}>
          {row.kind === 'nav' && (
            <NavButton
              label={row.label}
              detail={row.detail}
              icon={row.icon}
              proMark={row.proMark}
              onClick={() => onSelect(row.id)}
            />
          )}
          {row.kind === 'link' && (
            <a
              className="settings-menu-row"
              href={legalDocHref(row.file)}
              onClick={(event) => onLegalDocClick(event, row.file)}
            >
              <RowBody icon={row.icon} label={row.label} />
              <IconChevron className="settings-menu-row-chevron" />
            </a>
          )}
          {row.kind === 'action' && (
            <button type="button" className="settings-menu-row" onClick={() => onAction(row.id)}>
              <RowBody icon={row.icon} label={row.label} detail={row.detail} />
              <IconChevron className="settings-menu-row-chevron" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function NavButton({
  label,
  detail,
  icon,
  proMark = false,
  onClick,
}: {
  label: string
  detail?: string
  icon: ReactNode
  proMark?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className="settings-menu-row" onClick={onClick}>
      <RowBody icon={icon} label={label} detail={detail} />
      <span className="settings-menu-row-aside">
        {proMark && (
          <span className="settings-menu-crown" aria-label="Pro">
            <IconCrown />
          </span>
        )}
        <IconChevron className="settings-menu-row-chevron" />
      </span>
    </button>
  )
}

function RowBody({ icon, label, detail }: { icon: ReactNode; label: string; detail?: string }) {
  return (
    <>
      <span className="settings-menu-row-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="settings-menu-row-copy">
        <span className="settings-menu-row-label">{label}</span>
        {detail && <span className="settings-menu-row-detail">{detail}</span>}
      </span>
    </>
  )
}

function IconChevron({ className }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconBell() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M10 20a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

function IconScale() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 15h16" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M4 15h6" stroke="#c4473a" strokeWidth="3" strokeLinecap="round" />
      <path d="M10 15h5" stroke="#e2b43a" strokeWidth="3" strokeLinecap="round" />
      <path d="M15 15h5" stroke="#2f8a45" strokeWidth="3" strokeLinecap="round" />
      <circle cx="16" cy="15" r="2.2" fill="currentColor" />
    </svg>
  )
}

function IconRank() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="m12 3 2.1 4.6 5 .6-3.7 3.4.9 5L12 14.8 7.7 16.6l.9-5L4.9 8.2l5-.6L12 3Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function IconTaste() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 3h10l-.6 6.2A4.4 4.4 0 0 1 12 13.2a4.4 4.4 0 0 1-4.4-4L7 3ZM12 13.2V20M8.5 20h7"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function IconTheme() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 4a8 8 0 0 0 0 16V4Z" fill="currentColor" />
    </svg>
  )
}

const THEME_CHOICES: { id: ThemePreference; label: string }[] = [
  { id: 'system', label: 'Automatic theme, follows your phone' },
  { id: 'light', label: 'White theme' },
  { id: 'classic', label: 'Red theme' },
]

const THEME_CHOICE_NAMES: Record<ThemePreference, string> = {
  system: 'Automatic',
  light: 'White',
  classic: 'Red',
}

function IconSun() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

function IconMoon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M16.5 14.5A6.5 6.5 0 0 1 9 6.2 7 7 0 1 0 16.5 14.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function IconGrid() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.4" stroke="currentColor" strokeWidth="1.75" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" stroke="currentColor" strokeWidth="1.75" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" stroke="currentColor" strokeWidth="1.75" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  )
}

function IconUser() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.75" />
      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

function IconCard() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="6" width="17" height="12" rx="2" stroke="currentColor" strokeWidth="1.75" />
      <path d="M3.5 10h17" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  )
}

function IconSignOut() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 7V5.5A1.5 1.5 0 0 1 11.5 4h7A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 10 18.5V17" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M13.5 12H4M6.5 9.5 4 12l2.5 2.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconDoc() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 3.5h7l4.5 4.5V20a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M14 3.5V8h4.5M8.5 12.5h7M8.5 16h5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

/** Arrow up out of a tray: a file leaving the app. */
function IconExport() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 13.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

/** Arrow down into a tray: wines coming in from another app. */
function IconImport() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 13.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

/** A stacked archive box: a full backup. */
function IconBackup() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="4.5" rx="1.25" stroke="currentColor" strokeWidth="1.75" />
      <path d="M5 9v9a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V9M10 13h4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

/** A counter-clockwise arrow: put a backup back. */
function IconRestore() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M4.5 4.5v4h4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 8.5V12l2.5 1.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconRoute() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="2.2" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="18" cy="18" r="2.2" stroke="currentColor" strokeWidth="1.75" />
      <path d="M8 7.2C12 7.2 12 16.8 16 16.8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

function IconShield() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5 19 6.2v5.3c0 4.2-2.8 7.2-7 8.9-4.2-1.7-7-4.7-7-8.9V6.2L12 3.5Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  )
}

function IconCrown() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3.5 17.5h17l-1.4-9-4.3 3.6L12 6.2 9.2 12.1 4.9 8.5l-1.4 9Z" />
    </svg>
  )
}
