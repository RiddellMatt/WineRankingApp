import { AccountPanel } from './AccountPanel'
import { NeedsConnection } from './NeedsConnection'
import { ProfilePanel, type ProfileTab } from './ProfilePanel'
import { WinePassport } from './WinePassport'
import { ownDisplayName } from '../lib/displayName'
import type { AccountSettingsSection } from './accountSettings'
import type { RankingPreference, Wine } from '../types'
import { useState, type ComponentProps, type ReactNode } from 'react'
import type { TastePrior } from '../lib/tasteQuiz'

type AccountPanelProps = ComponentProps<typeof AccountPanel>

export type ProfileSurface = 'profile' | 'more'

interface Props extends AccountPanelProps {
  rankingPreference: RankingPreference
  onRankingPreferenceSaved: (preference: RankingPreference) => Promise<void>
  surface: ProfileSurface
  /** The passport page is showing, pushed from Profile. */
  passportOpen: boolean
  onOpenPassport: () => void
  onLogWine: () => void
  profileLoaded: boolean
  /** False while what the level counts hasn't been read. */
  levelKnown: boolean
  settingsSection: AccountSettingsSection
  onSettingsSectionChange: (section: AccountSettingsSection) => void
  wines: Wine[]
  /** The account's cellar isn't on this phone, so what follows from it isn't known. */
  noCopy?: boolean
  completedJourneys?: Set<string>
  onViewFriendCellar: (friendId: string, friendName: string, avatarUrl?: string) => void
  tastePrior?: TastePrior | null
  onTakeTasteQuiz?: () => void
  yearRecap?: { year: number; soFar: boolean } | null
  onOpenYearRecap?: () => void
  /** The card that asks for a name, while it is due. */
  namePrompt?: ReactNode
}

export function ProfileScreen({
  surface,
  passportOpen,
  onOpenPassport,
  onLogWine,
  profileLoaded,
  levelKnown,
  settingsSection,
  onSettingsSectionChange,
  profile,
  signedIn,
  wines,
  noCopy = false,
  completedJourneys = new Set(),
  onViewFriendCellar,
  rankingPreference,
  onRankingPreferenceSaved,
  offlineMode,
  away = false,
  cloudConfigured,
  onSignIn,
  tastePrior,
  onTakeTasteQuiz,
  yearRecap,
  onOpenYearRecap,
  namePrompt,
  ...accountProps
}: Props) {
  // Kept here so Back from the Passport finds the tab it left; More starts Profile over.
  const [tab, setTab] = useState<ProfileTab>('activity')
  if (surface !== 'profile' && tab !== 'activity') setTab('activity')

  if (surface === 'profile') {
    if (signedIn && !profileLoaded) {
      return <p className="auth-info">Loading profile…</p>
    }

    if (signedIn && profile && !noCopy && passportOpen) {
      return (
        <WinePassport
          userId={profile.id}
          wines={wines}
          completedJourneys={completedJourneys}
          rankingPreference={rankingPreference}
          viewerName={ownDisplayName(profile.displayName)}
          viewerEmail={profile.email ?? accountProps.email}
          viewerAvatarUrl={profile.avatarUrl}
          inviteCode={profile.referralCode}
          onViewCellar={onViewFriendCellar}
          onLogWine={onLogWine}
        />
      )
    }

    if (signedIn && profile && !noCopy) {
      return (
        <ProfilePanel
          profile={profile}
          email={accountProps.email}
          pro={accountProps.pro}
          levelKnown={levelKnown}
          wines={wines}
          completedJourneys={completedJourneys}
          rankingPreference={rankingPreference}
          onOpenPassport={onOpenPassport}
          tab={tab}
          onTabChange={setTab}
          tastePrior={tastePrior}
          onTakeTasteQuiz={onTakeTasteQuiz}
          yearRecap={yearRecap}
          onOpenYearRecap={onOpenYearRecap}
          namePrompt={namePrompt}
        />
      )
    }

    if (signedIn && (away || noCopy)) {
      return <NeedsConnection title="Your profile" message="Connect to the internet to see your activity, badges, and passport." />
    }

    return (
      <section className="empty">
        <h2>Your profile</h2>
        <p>Sign in to see your activity, badges, and passport.</p>
        {offlineMode && cloudConfigured && (
          <div className="empty-actions">
            <button type="button" className="btn primary" onClick={onSignIn}>
              Sign in or create account
            </button>
          </div>
        )}
      </section>
    )
  }

  return (
    <AccountPanel
      profile={profile}
      signedIn={signedIn}
      offlineMode={offlineMode}
      away={away}
      cloudConfigured={cloudConfigured}
      onSignIn={onSignIn}
      rankingPreference={rankingPreference}
      onRankingPreferenceSaved={onRankingPreferenceSaved}
      {...accountProps}
      settingsSection={settingsSection}
      onSettingsSectionChange={onSettingsSectionChange}
      onTakeTasteQuiz={onTakeTasteQuiz}
    />
  )
}
