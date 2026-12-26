import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Save } from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'

const PROFILE_KEY = 'sageweave.profile'

const FIELDS = [
  { key: 'name', label: 'Display name', type: 'text' },
  { key: 'handle', label: 'Handle', type: 'text' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'role', label: 'Role or title', type: 'text' },
  { key: 'location', label: 'Location', type: 'text' },
  { key: 'github', label: 'GitHub', type: 'text' },
  { key: 'website', label: 'Website', type: 'text' },
] as const

type Profile = Record<(typeof FIELDS)[number]['key'] | 'bio', string>
type Tab = 'Overview' | 'Activity' | 'Account'

function loadProfile(): Profile {
  const blank: Profile = {
    name: '', handle: '', email: '', role: '', location: '', github: '', website: '', bio: '',
  }
  try {
    const value = localStorage.getItem(PROFILE_KEY)
    if (!value) return blank
    const stored: Partial<Profile> = JSON.parse(value)
    for (const key of Object.keys(blank) as (keyof Profile)[]) {
      if (typeof stored?.[key] === 'string') blank[key] = stored[key]
    }
  } catch {
    /* A local profile is optional. */
  }
  return blank
}

export function ProfilePage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState(loadProfile)
  const [tab, setTab] = useState<Tab>('Overview')
  const [notice, setNotice] = useState('')
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()

  const update = (key: keyof Profile, value: string) => {
    setProfile(current => ({ ...current, [key]: value }))
    setNotice('')
  }

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      setNotice('Profile saved in this browser.')
    } catch {
      setNotice('This browser could not save your profile.')
    }
  }

  return (
    <AppShell topbarTitle="Profile">
      <div className="h-full overflow-y-auto bg-paper-bright">
        <header className="border-b border-outline bg-paper">
          <div className="mx-auto max-w-4xl px-6 pb-6 pt-5 sm:px-8">
            <button type="button" onClick={() => navigate(-1)} className="btn btn-outline mb-5">
              <ArrowLeft size={14} /> Back
            </button>
            <div className="flex items-center gap-4">
              <span aria-hidden className="grid h-14 w-14 shrink-0 place-items-center rounded bg-signal-soft font-heading text-xl font-bold text-accent-signal">
                {initials || 'SW'}
              </span>
              <div className="min-w-0">
                <h1 className="break-words font-heading text-3xl font-bold">{profile.name || 'Local profile'}</h1>
                {(profile.role || profile.handle) && <p className="mt-1 text-sm text-ink-muted">{[profile.role, profile.handle].filter(Boolean).join(' · ')}</p>}
              </div>
            </div>
          </div>
          <nav aria-label="Profile sections" className="mx-auto flex max-w-4xl gap-4 px-6 sm:px-8">
            {(['Overview', 'Activity', 'Account'] as const).map(section => (
              <button
                key={section}
                type="button"
                aria-pressed={tab === section}
                onClick={() => setTab(section)}
                className="border-b-2 border-transparent px-1 py-3 text-sm font-semibold text-ink-muted aria-pressed:border-accent-signal aria-pressed:text-ink"
              >
                {section}
              </button>
            ))}
          </nav>
        </header>
        <section className="mx-auto max-w-4xl px-6 py-6 sm:px-8">
          {tab === 'Overview' && (
            <div className="card max-w-xl space-y-3">
              <h2 className="font-heading text-xl font-bold">About</h2>
              {profile.bio && <p className="whitespace-pre-wrap text-sm text-ink">{profile.bio}</p>}
              {profile.location && <p className="text-sm text-ink-muted">{profile.location}</p>}
              <p className="text-sm text-ink-muted">Profile details are stored in this browser.</p>
              <button type="button" className="btn btn-outline" onClick={() => setTab('Account')}>Edit profile</button>
            </div>
          )}
          {tab === 'Activity' && (
            <div className="card max-w-xl space-y-3">
              <h2 className="font-heading text-xl font-bold">Activity</h2>
              <p className="text-sm text-ink-muted">See chats, analyses, and workspace events for the active project.</p>
              <Link to="/history" className="btn btn-outline">Open project history</Link>
            </div>
          )}
          {tab === 'Account' && (
            <form className="card max-w-xl space-y-4" onSubmit={save}>
              <h2 className="font-heading text-xl font-bold">Account</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {FIELDS.map(({ key, label, type }) => (
                  <label key={key} className="flex flex-col gap-1 text-sm font-medium">
                    {label}
                    <input className="search-input min-w-0" type={type} value={profile[key]} maxLength={240} onChange={event => update(key, event.target.value)} />
                  </label>
                ))}
              </div>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Bio
                <textarea className="search-input min-h-24 w-full" value={profile.bio} maxLength={1000} onChange={event => update('bio', event.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary"><Save size={14} /> Save Changes</button>
              {notice && <p role="status" className="text-sm text-ink-muted">{notice}</p>}
            </form>
          )}
        </section>
      </div>
    </AppShell>
  )
}
