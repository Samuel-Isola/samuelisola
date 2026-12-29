export const GROUPS = [
  ['main', ''],
  ['content', 'Content'],
  ['customers', 'Customers'],
  ['look', 'Look'],
  ['settings', 'Settings'],
  ['advanced', 'Advanced', { folded: true }],
  ['you', 'You'],
];

export const PAGES = [
  { id: 'dashboard', title: 'Dashboard', icon: 'home', group: 'main', words: 'home start overview', load: () => import('../pages/dashboard.js') },
  { id: 'preview', title: 'Preview', icon: 'eye', group: 'main', words: 'see draft before publish phone computer try', load: () => import('../pages/preview.js') },
  { id: 'entries', title: 'Entries', icon: 'list', group: 'content', feature: 'entries', words: 'products items events news add list', load: () => import('../pages/entries.js') },
  { id: 'edit', title: 'Edit', hidden: true, parent: 'entries', feature: 'entries', load: () => import('../pages/editor.js') },
  { id: 'pages', title: 'Page text', icon: 'file', group: 'content', feature: 'pages', words: 'wording headings copy words', load: () => import('../pages/page-text.js') },
  { id: 'photo', title: 'Photo prep', icon: 'camera', group: 'content', feature: 'photoPrep', words: 'picture crop resize', load: () => import('../pages/photo-prep.js') },
  { id: 'media', title: 'Media', icon: 'image', group: 'content', feature: 'media', words: 'photos pictures library alt description', load: () => import('../pages/media.js') },
  { id: 'inbox', title: 'Inbox', icon: 'inbox', group: 'customers', feature: 'inbox', soft: true, words: 'messages orders enquiries sign-ups applications leads', load: () => import('../pages/inbox.js') },
  { id: 'forms', title: 'Forms', icon: 'check', group: 'customers', feature: 'forms', roles: ['owner'], words: 'application apply questions deadline limit close registration', load: () => import('../pages/forms.js') },
  { id: 'popups', title: 'Popups', icon: 'sparkle', group: 'customers', feature: 'popups', words: 'popup banner bar offer discount announcement countdown newsletter', load: () => import('../pages/popups.js') },
  { id: 'insights', title: 'Insights', icon: 'chart', group: 'customers', feature: 'insights', words: 'analytics funnel conversion visitors numbers drop off results test', load: () => import('../pages/insights.js') },
  { id: 'design', title: 'Colours and fonts', icon: 'palette', group: 'look', feature: 'design', words: 'color colour font theme style brand', load: () => import('../pages/design.js') },
  { id: 'seasons', title: 'Seasonal looks', icon: 'calendar', group: 'look', feature: 'seasons', words: 'christmas eid black friday holiday new year ramadan valentine', load: () => import('../pages/seasons.js') },
  { id: 'settings', title: 'Site settings', icon: 'settings', group: 'settings', roles: ['owner'], words: 'currency language time zone sign out security', load: () => import('../pages/site-settings.js') },
  { id: 'site', title: 'Site info', icon: 'info', group: 'settings', feature: 'site', roles: ['owner'], words: 'phone whatsapp email address hours contact', load: () => import('../pages/site-info.js') },
  { id: 'seo', title: 'Search and sharing', icon: 'globe', group: 'settings', feature: 'seo', roles: ['owner'], words: 'seo google title description share image health', load: () => import('../pages/seo.js') },
  { id: 'tracking', title: 'Tracking and ads', icon: 'target', group: 'settings', feature: 'tracking', roles: ['owner'], words: 'analytics pixel meta tiktok google tag cookie', load: () => import('../pages/tracking.js') },
  { id: 'crm', title: 'CRM', icon: 'plug', group: 'settings', feature: 'crm', roles: ['owner'], words: 'hubspot brevo mailchimp webhook leads', load: () => import('../pages/connections.js') },
  { id: 'project', title: 'Project settings', icon: 'briefcase', group: 'settings', roles: ['owner'], words: 'hosting firebase cloudinary domain', load: () => import('../pages/project-settings.js') },
  { id: 'team', title: 'Team', icon: 'users', group: 'settings', feature: 'team', roles: ['owner'], words: 'logins editor password access remove', load: () => import('../pages/team.js') },
  { id: 'history', title: 'History', icon: 'undo', group: 'settings', feature: 'history', roles: ['owner'], words: 'earlier version activity log who changed', load: () => import('../pages/history.js') },
  { id: 'restore', title: 'Restore points', icon: 'clock', group: 'settings', roles: ['owner'], words: 'rollback undo revert default original backup go back', load: () => import('../pages/restore.js') },
  { id: 'plan', title: 'Plan and help', icon: 'help', group: 'settings', words: 'upgrade tier support contact', load: () => import('../pages/plan.js') },
  { id: 'finder', title: 'Smart finder', icon: 'search', group: 'advanced', feature: 'advanced', roles: ['owner'], words: 'find change any text wording replace fixed', load: () => import('../pages/finder.js') },
  { id: 'schema', title: 'Schema and meta', icon: 'tag', group: 'advanced', feature: 'advanced', roles: ['owner'], words: 'json-ld structured data meta robots canonical noindex search engine', load: () => import('../pages/schema.js') },
  { id: 'appearance', title: 'Appearance', icon: 'sun', group: 'you', words: 'admin dark light colour wallpaper install app', load: () => import('../pages/appearance.js') },
  { id: 'super', title: 'Super admin', icon: 'shield', group: 'you', roles: ['super'], words: 'tier features version', load: () => import('../pages/super.js') },
  { id: 'menu', title: 'Menu', hidden: true, load: () => import('../pages/menu.js') },
];

export const TABS = [
  { id: 'dashboard', title: 'Dashboard', icon: 'home' },
  { id: 'entries', title: 'Entries', icon: 'list' },
  { id: 'inbox', title: 'Inbox', icon: 'inbox' },
  { id: 'menu', title: 'Menu', icon: 'menu' },
];

export const pageById = (id) => PAGES.find((p) => p.id === id);
