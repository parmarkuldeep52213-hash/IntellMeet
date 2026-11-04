
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { logoutUser } from '../services/authService'
import {
  getMyMeetings,
  createMeeting as createMeetingAPI,
  joinMeeting as joinMeetingAPI,
} from '../services/meetingService'
import './Dashboard.css'

function Dashboard() {
  const navigate = useNavigate()

  const [loggingOut, setLoggingOut] = useState(false)

  // Create meeting state
  const [showMeetingForm, setShowMeetingForm] = useState(false)
  const [meetingTitle, setMeetingTitle] = useState('')
  const [meetingDescription, setMeetingDescription] = useState('')
  const [meetingDate, setMeetingDate] = useState('')
  const [savingMeeting, setSavingMeeting] = useState(false)

  // Join meeting state
  const [showJoinForm, setShowJoinForm] = useState(false)
  const [meetingCode, setMeetingCode] = useState('')
  const [joiningMeeting, setJoiningMeeting] = useState(false)

  // Dashboard state
  const [createdMeetings, setCreatedMeetings] = useState([])
  const [activePage, setActivePage] = useState('Overview')
  const [meetingsLoading, setMeetingsLoading] = useState(true)
  const [meetingError, setMeetingError] = useState('')
  const [meetingSuccess, setMeetingSuccess] = useState('')

  // Automatically dismiss success messages after 3 seconds
  useEffect(() => {
    if (!meetingSuccess) return

    const timer = setTimeout(() => {
      setMeetingSuccess('')
    }, 3000)

    return () => clearTimeout(timer)
  }, [meetingSuccess])

  // Check authentication and load meetings
  useEffect(() => {
    if (!sessionStorage.getItem('accessToken')) {
      navigate('/login', { replace: true })
      return
    }

    let cancelled = false

    async function loadMeetings() {
      try {
        setMeetingsLoading(true)
        setMeetingError('')

        const meetings = await getMyMeetings()

        if (!cancelled) {
          setCreatedMeetings(meetings)
        }
      } catch (error) {
        if (!cancelled) {
          setMeetingError(error.message || 'Could not load meetings.')
        }
      } finally {
        if (!cancelled) {
          setMeetingsLoading(false)
        }
      }
    }

    loadMeetings()

    return () => {
      cancelled = true
    }
  }, [navigate])

  async function handleLogout() {
    if (loggingOut) return

    setLoggingOut(true)

    try {
      await logoutUser()
    } catch (error) {
      console.error('Server logout failed:', error)
    } finally {
      sessionStorage.removeItem('accessToken')
      navigate('/login', { replace: true })
    }
  }

  async function handleCreateMeeting(event) {
    event.preventDefault()

    const title = meetingTitle.trim()

    if (!title || savingMeeting) return

    try {
      setSavingMeeting(true)
      setMeetingError('')
      setMeetingSuccess('')

      const meeting = await createMeetingAPI({
        title,
        description: meetingDescription.trim(),
        scheduledAt: meetingDate
          ? new Date(meetingDate).toISOString()
          : undefined,
      })

      setCreatedMeetings((previous) => [meeting, ...previous])
      setMeetingTitle('')
      setMeetingDescription('')
      setMeetingDate('')
      setShowMeetingForm(false)
      setMeetingSuccess('Meeting created successfully.')
      setActivePage('My Meetings')
    } catch (error) {
      setMeetingError(error.message || 'Could not create the meeting.')
    } finally {
      setSavingMeeting(false)
    }
  }

  async function handleJoinMeeting(event) {
    event.preventDefault()

    const code = meetingCode.trim()

    if (!code || joiningMeeting) return

    try {
      setJoiningMeeting(true)
      setMeetingError('')
      setMeetingSuccess('')

      const meeting = await joinMeetingAPI(code)
      const meetingId = meeting?._id || meeting?.id

      if (!meetingId) {
        throw new Error('Meeting joined, but its ID was not returned.')
      }

      setCreatedMeetings((previous) => {
        const alreadyExists = previous.some(
          (item) => (item._id || item.id) === meetingId
        )

        return alreadyExists ? previous : [meeting, ...previous]
      })

      setMeetingCode('')
      setShowJoinForm(false)
      setMeetingSuccess(`Successfully joined "${meeting.title}".`)

      navigate(`/meeting/${meetingId}`)
    } catch (error) {
      setMeetingError(error.message || 'Could not join the meeting.')
    } finally {
      setJoiningMeeting(false)
    }
  }

  function openMeeting(meeting) {
    const meetingId = meeting?._id || meeting?.id

    if (!meetingId) {
      setMeetingError('Meeting ID is missing. Cannot open this meeting.')
      return
    }

    navigate(`/meeting/${meetingId}`)
  }

  if (!sessionStorage.getItem('accessToken')) {
    return null
  }

  const menuItems = [
    { label: 'Overview', icon: '◉' },
    { label: 'My Meetings', icon: '▣' },
    { label: 'AI Notes', icon: '✧' },
    { label: 'Team Workspace', icon: '⌘' },
  ]

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <Link to="/" className="auth-logo">
          {'✦'} Intell<span>Meet</span>
        </Link>

        <p className="sidebar-label">WORKSPACE</p>

        <nav className="dashboard-nav">
          {menuItems.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`nav-item ${
                activePage === item.label ? 'active' : ''
              }`}
              onClick={() => setActivePage(item.label)}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-promo">
            <span>✧</span>
            <h3>Meet smarter</h3>
            <p>Your collaboration space, all in one place.</p>
          </div>

          <button
            type="button"
            className="nav-item"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            <span>↪</span>
            {loggingOut ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <div>
            <p className="topbar-eyebrow">
              WORKSPACE / {activePage.toUpperCase()}
            </p>
            <h2>{activePage}</h2>
          </div>

          <div className="profile-chip">
            <div className="profile-avatar">Y</div>
            <div>
              <strong>You</strong>
              <span>Workspace member</span>
            </div>
          </div>
        </header>

        {meetingError && (
          <div className="meeting-error" role="alert">
            {meetingError}
            <button
              type="button"
              onClick={() => setMeetingError('')}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        {meetingSuccess && (
          <div className="meeting-success" role="status">
            {meetingSuccess}
            <button
              type="button"
              onClick={() => setMeetingSuccess('')}
              aria-label="Dismiss success message"
            >
              ×
            </button>
          </div>
        )}

        {activePage === 'Overview' && (
          <>
            <section className="dashboard-hero">
              <div className="hero-content">
                <span className="hero-tag">
                  ✦ YOUR AI-POWERED WORKSPACE
                </span>

                <h1>Make every meeting more productive.</h1>

                <p>
                  Bring your team together, share ideas, and keep everything
                  organized in one place.
                </p>

                <div className="hero-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setMeetingError('')
                      setMeetingSuccess('')
                      setShowMeetingForm(true)
                    }}
                  >
                    + New meeting
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setActivePage('My Meetings')}
                  >
                    View meetings →
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      setMeetingError('')
                      setMeetingSuccess('')
                      setShowJoinForm(true)
                    }}
                  >
                    Join meeting
                  </button>
                </div>
              </div>

              <div className="hero-decoration">✦</div>
            </section>

            <section className="stats-grid">
              <div className="stat-card">
                <span>Total meetings</span>
                <strong>{createdMeetings.length}</strong>
                <small>Meetings you can access</small>
              </div>

              <div className="stat-card">
                <span>Meeting hours</span>
                <strong>—</strong>
                <small>Duration tracking not connected</small>
              </div>

              <div className="stat-card">
                <span>AI summaries</span>
                <strong>
                  {
                    createdMeetings.filter((meeting) => meeting.hasSummary)
                      .length
                  }
                </strong>
                <small>Available meeting summaries</small>
              </div>
            </section>

            <section className="dashboard-content-grid">
              <div className="content-panel meetings-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Recent meetings</h3>
                    <p>Your latest meeting activity</p>
                  </div>

                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setActivePage('My Meetings')}
                  >
                    View all →
                  </button>
                </div>

                {meetingsLoading ? (
                  <div className="empty-state">
                    <p>Loading your meetings...</p>
                  </div>
                ) : createdMeetings.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">▣</div>
                    <h3>No meetings yet</h3>
                    <p>Create your first meeting to get started.</p>

                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => setShowMeetingForm(true)}
                    >
                      + Create your first meeting
                    </button>
                  </div>
                ) : (
                  <div className="meeting-list">
                    {createdMeetings.slice(0, 3).map((meeting) => (
                      <div
                        className="meeting-row"
                        key={meeting._id || meeting.id}
                      >
                        <div className="meeting-icon">▣</div>

                        <div className="meeting-details">
                          <strong>{meeting.title}</strong>
                          <span>
                            {meeting.scheduledAt
                              ? new Date(
                                  meeting.scheduledAt
                                ).toLocaleString()
                              : 'Date not specified'}
                          </span>
                        </div>

                        <span className="meeting-status">
                          {meeting.status || 'Scheduled'}
                        </span>

                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => openMeeting(meeting)}
                          disabled={!meeting._id && !meeting.id}
                        >
                          Open Meeting
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="content-panel ai-panel">
                <div className="ai-panel-icon">✧</div>
                <span className="hero-tag">AI ASSISTANT</span>
                <h3>Your meetings, made smarter.</h3>

                <p>
                  AI summaries, key takeaways, and action items will help your
                  team stay aligned.
                </p>

                <ul>
                  <li>✦ Meeting summaries</li>
                  <li>✓ Key takeaways</li>
                  <li>↗ Action items</li>
                </ul>

                <button
                  type="button"
                  className="text-button"
                  onClick={() => setActivePage('AI Notes')}
                >
                  Explore AI notes →
                </button>
              </div>
            </section>
          </>
        )}

        {activePage === 'My Meetings' && (
          <section className="content-panel page-panel">
            <div className="panel-heading">
              <div>
                <h3>My meetings</h3>
                <p>Your saved meetings and joined meetings</p>
              </div>

              <div className="hero-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setMeetingError('')
                    setMeetingSuccess('')
                    setShowJoinForm(true)
                  }}
                >
                  Join meeting
                </button>

                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setShowMeetingForm(true)}
                >
                  + New meeting
                </button>
              </div>
            </div>

            {meetingsLoading ? (
              <div className="empty-state">
                <p>Loading your meetings...</p>
              </div>
            ) : createdMeetings.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">▣</div>
                <h3>No meetings yet</h3>
                <p>Create a meeting or join one using a meeting code.</p>
              </div>
            ) : (
              <div className="meeting-list">
                {createdMeetings.map((meeting) => (
                  <div
                    className="meeting-row"
                    key={meeting._id || meeting.id}
                  >
                    <div className="meeting-icon">▣</div>

                    <div className="meeting-details">
                      <strong>{meeting.title}</strong>

                      <span>
                        {meeting.scheduledAt
                          ? new Date(meeting.scheduledAt).toLocaleString()
                          : 'Date not specified'}
                      </span>

                      {meeting.meetingCode && (
                        <small>Meeting code: {meeting.meetingCode}</small>
                      )}
                    </div>

                    <span className="meeting-status">
                      {meeting.status || 'Scheduled'}
                    </span>

                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => openMeeting(meeting)}
                      disabled={!meeting._id && !meeting.id}
                    >
                      Open Meeting
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activePage === 'AI Notes' && (
          <section className="content-panel page-panel">
            <div className="ai-panel-icon">✧</div>
            <h3>AI Notes</h3>

            <p>
              Your meeting summaries will appear here once AI summaries have
              been generated for eligible meetings.
            </p>

            <p>
              Open a meeting transcript and summary workflow to use the
              existing backend AI features.
            </p>
          </section>
        )}

        {activePage === 'Team Workspace' && (
          <section className="content-panel page-panel">
            <h3>Team Workspace</h3>
            <p>
              Team members and shared workspaces will be added in a later
              development step.
            </p>
          </section>
        )}
      </main>

      {/* Create Meeting Modal */}
      {showMeetingForm && (
        <div
          className="meeting-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !savingMeeting) {
              setShowMeetingForm(false)
            }
          }}
        >
          <section
            className="meeting-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="meeting-form-title"
          >
            <button
              type="button"
              className="meeting-modal-close"
              aria-label="Close meeting form"
              disabled={savingMeeting}
              onClick={() => setShowMeetingForm(false)}
            >
              ×
            </button>

            <span className="hero-tag">NEW MEETING</span>
            <h2 id="meeting-form-title">Plan a meeting</h2>
            <p>Add a title and optional details for your meeting.</p>

            <form onSubmit={handleCreateMeeting}>
              <label htmlFor="meeting-title">Meeting title</label>
              <input
                id="meeting-title"
                type="text"
                placeholder="e.g. Project planning"
                value={meetingTitle}
                onChange={(event) => setMeetingTitle(event.target.value)}
                required
                maxLength={100}
              />

              <label htmlFor="meeting-description">
                Description (optional)
              </label>
              <textarea
                id="meeting-description"
                placeholder="What is this meeting about?"
                value={meetingDescription}
                onChange={(event) =>
                  setMeetingDescription(event.target.value)
                }
                rows={3}
                maxLength={1000}
              />

              <label htmlFor="meeting-date">
                Date and time (optional)
              </label>
              <input
                id="meeting-date"
                type="datetime-local"
                value={meetingDate}
                onChange={(event) => setMeetingDate(event.target.value)}
              />

              <button
                type="submit"
                className="primary-button"
                disabled={savingMeeting}
              >
                {savingMeeting ? 'Creating...' : 'Create meeting'}
              </button>

              <button
                type="button"
                className="secondary-button"
                disabled={savingMeeting}
                onClick={() => setShowMeetingForm(false)}
              >
                Cancel
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Join Meeting Modal */}
      {showJoinForm && (
        <div
          className="meeting-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !joiningMeeting) {
              setShowJoinForm(false)
            }
          }}
        >
          <section
            className="meeting-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-meeting-title"
          >
            <button
              type="button"
              className="meeting-modal-close"
              aria-label="Close join form"
              disabled={joiningMeeting}
              onClick={() => setShowJoinForm(false)}
            >
              ×
            </button>

            <span className="hero-tag">JOIN MEETING</span>
            <h2 id="join-meeting-title">Join your team</h2>
            <p>Enter the meeting code shared by the meeting host.</p>

            <form onSubmit={handleJoinMeeting}>
              <label htmlFor="meeting-code">Meeting code</label>
              <input
                id="meeting-code"
                type="text"
                placeholder="Enter meeting code"
                value={meetingCode}
                onChange={(event) => setMeetingCode(event.target.value)}
                required
                maxLength={100}
              />

              <button
                type="submit"
                className="primary-button"
                disabled={joiningMeeting}
              >
                {joiningMeeting ? 'Joining...' : 'Join meeting'}
              </button>

              <button
                type="button"
                className="secondary-button"
                disabled={joiningMeeting}
                onClick={() => setShowJoinForm(false)}
              >
                Cancel
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

export default Dashboard
