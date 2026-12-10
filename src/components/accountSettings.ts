export type AccountSettingsSection =
  | 'menu'
  | 'profile'
  | 'subscription'
  | 'appearance'
  | 'notifications'
  | 'ranking'
  | 'rating-tips'

export const SETTINGS_SECTION_TITLES: Record<AccountSettingsSection, string> = {
  menu: 'Settings',
  profile: 'Edit profile',
  subscription: 'Subscription',
  appearance: 'Appearance',
  notifications: 'Notifications',
  ranking: 'Ranking preference',
  'rating-tips': 'Rating tips',
}