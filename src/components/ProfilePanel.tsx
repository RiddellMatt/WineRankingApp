import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Avatar } from './Avatar'
import { BadgeGrid } from './BadgeGrid'
import { BadgeTiersModal } from './BadgeTiersModal'
import { OwnActivityFeed } from './OwnActivityFeed'
import { WinePassport } from './WinePassport'
import { mergeOwnActivity } from '../lib/activityFeed'
import { fetchUserMilestoneEvents, type ActivityEventRow } from '../lib/activityEventsDb'
import { enrichActivityWithFriends } from '../lib/wineWithFriends'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  computeDisplayedBadgeProgress,
  isBadgeTestingEnabled,
  resetEarnedBadgeProgressForTesting,
} from '../lib/badgeUnlocks'
import { fetchFriendships, type FriendProfile } from '../lib/friendsDb'
import { ownDisplayName } from '../lib/displayName'
import { computePlayerLevel } from '../lib/playerLevel'
import { STORAGE_PREFIX } from '../brand'
import { ProfileLevelBar } from './ProfileLevelBar'
import { TastingRhythmRow } from './TastingRhythmRow'
import { TasteCard } from './TasteCard'
import { YearRecapEntry } from './YearRecapEntry'
import type { TastePrior } from '../lib/tasteQuiz'
import type { UserProfile } from '../lib/profileDb'
import type { RankingPreference, Wine } from '../types'
import { askConfirm } from '../lib/feedback'

type ProfileTab = 'activity' | 'badges' | 'passport'

interface Props {
  profile: UserProfile
  email?: string
  pro?: boolean
  /** False leaves the level bar out, rather than show a level lower than the person's. */
  levelKnown?: boolean
  wines: Wine[]
  completedJourneys: Set<string>
  rankingPreference: RankingPreference
  onViewFriendCellar: (friendId: string, friendName: string, avatarUrl?: string) => void
  tastePrior?: TastePrior | null
  onTakeTasteQuiz?: () => void
  /** Set when there's a year worth recapping. */
  yearRecap?: { year: number; soFar: boolean } | null
  onOpenYearRecap?: () => void
  /** Asks for a name, while it is due. */
  namePrompt?: ReactNode
}

export function ProfilePanel({
  profile,
  email,
  pro = false,
  levelKnown = true,
  wines,
  completedJourneys,
  rankingPreference,
  onViewFriendCellar,
  tastePrior = null,
  onTakeTasteQuiz,
  yearRecap = null,
  onOpenYearRecap,
  namePrompt = null,
}: Props) {
  const [tab, setTab] = useState<ProfileTab>('activity')
  const [friendCount, setFriendCount] = useState(0)
  const [friendProfiles, setFriendProfiles] = useState<Map<string, FriendProfile>>(() => new Map())
  const [milestoneRows, setMilestoneRows] = useState<ActivityEventRow[]>([])
  const [tiersOpen, setTiersOpen] = useState(false)

  const displayName = ownDisplayName(profile.displayName)

  useEffect(() => {
    fetchFriendships(profile.id)
      .then((rows) => {
        const accepted = rows.filter((row) => row.status === 'accepted')
        setFriendCount(accepted.length)
        const profiles = new Map<string, FriendProfile>()
        for (const row of accepted) {
          if (row.friend) profiles.set(row.friend.id, row.friend)
        }
        setFriendProfiles(profiles)
      })
      .catch(() => {
        setFriendCount(0)
        setFriendProfiles(new Map())
      })
  }, [profile.id])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setMilestoneRows([])
      return
    }
    fetchUserMilestoneEvents(profile.id, 40)
      .then(setMilestoneRows)
      .catch(() => setMilestoneRows([]))
  }, [profile.id])

  const badges = useMemo(
    () =>
      computeDisplayedBadgeProgress({
        wines,
        friendCount,
        completedJourneys,
        referralCount: profile.qualifiedReferralCount ?? 0,
      }),
    [wines, friendCount, completedJourneys, profile.qualifiedReferralCount],
  )

  const playerLevel = useMemo(
    () => computePlayerLevel({ wines, friendCount, completedJourneys }),
    [wines, friendCount, completedJourneys],
  )

  const activity = useMemo(
    () =>
      enrichActivityWithFriends(
        mergeOwnActivity(
          profile.id,
          displayName,
          profile.avatarUrl,
          wines,
          milestoneRows,
          40,
        ),
        friendProfiles,
      ),
    [
      profile.id,
      displayName,
      profile.avatarUrl,
      wines,
      milestoneRows,
      friendProfiles,
    ],
  )

  const badgeTestingEnabled = isBadgeTestingEnabled()

  async function handleResetBadgeProgress() {
    const ok = await askConfirm({
      title: 'Reset all earned badge tiers?',
      message: 'The page will reload and unlock toasts may appear again for tiers you already qualify for.',
      confirmLabel: 'Reset',
      destructive: true,
    })
    if (!ok) return
    resetEarnedBadgeProgressForTesting()
    window.location.reload()
  }

  return (
    <div className="profile-panel">
      <header className="profile-panel-header">
        <Avatar
          displayName={displayName}
          email={profile.email ?? email}
          avatarUrl={profile.avatarUrl}
          seed={profile.id}
          size="md"
        />
        <div className="profile-panel-identity">
          <div className="profile-panel-name-row">
            <h2 className="profile-panel-name">{displayName}</h2>
            {pro && <span className="pro-badge">PRO</span>}
          </div>
          {levelKnown && <ProfileLevelBar level={playerLevel} seenKey={`${STORAGE_PREFIX}.level-seen.${profile.id}`} />}
          <TastingRhythmRow wines={wines} />
        </div>
      </header>

      {namePrompt}

      {yearRecap && onOpenYearRecap && (
        <YearRecapEntry year={yearRecap.year} soFar={yearRecap.soFar} onOpen={onOpenYearRecap} />
      )}

      {/* One offer at a time (DESIGN.md, Screen layout): the quiz waits for the name, and is in More meanwhile. */}
      {(tastePrior || !namePrompt) && <TasteCard prior={tastePrior} onTakeQuiz={onTakeTasteQuiz} />}

      <section className="profile-tabs friends-tabs" aria-label="Profile views">
        <button
          type="button"
          className={`friends-tab ${tab === 'activity' ? 'active' : ''}`}
          onClick={() => setTab('activity')}
        >
          Activity
        </button>
        <button
          type="button"
          className={`friends-tab ${tab === 'badges' ? 'active' : ''}`}
          onClick={() => setTab('badges')}
        >
          Badges
        </button>
        <button
          type="button"
          className={`friends-tab ${tab === 'passport' ? 'active' : ''}`}
          onClick={() => setTab('passport')}
        >
          Passport
        </button>
      </section>

      {tab === 'activity' && (
        <section className="profile-tab-panel">
          <OwnActivityFeed
            events={activity}
            viewerId={profile.id}
            emptyHint="Wines you log or save will show up here."
            rankingPreference={rankingPreference}
          />
        </section>
      )}

      {tab === 'badges' && (
        <section className="profile-tab-panel">
          <p className="friends-hint">
            Earn tiers as you log wines and explore.{' '}
            <button type="button" className="link-btn" onClick={() => setTiersOpen(true)}>
              How badge tiers work
            </button>
          </p>
          <BadgeGrid badges={badges} />
          {tiersOpen && <BadgeTiersModal onClose={() => setTiersOpen(false)} />}
          {badgeTestingEnabled && (
            <button
              type="button"
              className="btn ghost small account-badge-reset"
              onClick={handleResetBadgeProgress}
            >
              Reset badge progress (testing)
            </button>
          )}
        </section>
      )}

      {tab === 'passport' && (
        <section className="profile-tab-panel">
          <WinePassport
            userId={profile.id}
            wines={wines}
            completedJourneys={completedJourneys}
            rankingPreference={rankingPreference}
            viewerEmail={profile.email ?? email}
            viewerAvatarUrl={profile.avatarUrl}
            inviteCode={profile.referralCode}
            onViewCellar={onViewFriendCellar}
          />
        </section>
      )}
    </div>
  )
}
