
import './App.css'
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
} from 'react-router-dom'

import Login from './pages/Login'
import Signup from './pages/Signup'
import Dashboard from './pages/Dashboard'
import MeetingRoom from './pages/MeetingRoom'

function LandingPage() {
  const navigate = useNavigate()

  return (
    <div className="app">
      <nav className="navbar">
        <Link to="/" className="logo">
          <span className="logo-icon">✦</span>
          <span>
            Intell<span className="logo-accent">Meet</span>
          </span>
        </Link>

        <div className="nav-links">
          <a href="#features">Features</a>
          <a href="#about">About</a>

          <button
            className="nav-button"
            onClick={() => navigate('/login')}
          >
            Sign In
          </button>
        </div>
      </nav>

      <main className="hero" id="about">
        <div className="hero-content">
          <div className="eyebrow">
            AI-POWERED MEETINGS
          </div>

          <h1>
            Meetings that think.
            <br />
            <span>Teams that achieve.</span>
          </h1>

          <p>
            Bring your team together with intelligent meetings,
            real-time collaboration, and AI-powered summaries.
          </p>

          <div className="hero-actions">
            <button
              className="primary-button"
              onClick={() => navigate('/signup')}
            >
              Get Started <span>→</span>
            </button>

            <button
              className="secondary-button"
              onClick={() => {
                window.alert('Meeting joining will be available soon!')
              }}
            >
              Join a Meeting
            </button>
          </div>

          <div className="hero-note">
            <span className="status-dot"></span>
            One workspace. Smarter collaboration.
          </div>
        </div>

        <div className="meeting-card" id="features">
          <div className="card-header">
            <div>
              <span className="live-dot"></span>
              Team Sync
            </div>

            <span className="meeting-time">
              LIVE PREVIEW
            </span>
          </div>

          <div className="meeting-visual">
            <div className="visual-orbit orbit-one"></div>
            <div className="visual-orbit orbit-two"></div>

            <div className="star star-one">✦</div>
            <div className="star star-two">✧</div>
            <div className="star star-three">✦</div>
            <div className="star star-four">✧</div>
            <div className="star star-five">✦</div>

            <div className="particle particle-one"></div>
            <div className="particle particle-two"></div>
            <div className="particle particle-three"></div>
            <div className="particle particle-four"></div>
            <div className="particle particle-five"></div>
            <div className="particle particle-six"></div>
            <div className="particle particle-seven"></div>
            <div className="particle particle-eight"></div>

            <div className="visual-core">IM</div>

            <span className="floating-badge badge-one">
              ✦ AI Notes
            </span>

            <span className="floating-badge badge-two">
              ↗ Teamwork
            </span>
          </div>

          <div className="meeting-footer">
            <div>
              <strong>Everything in sync.</strong>
              <p>Focus on the conversation.</p>
            </div>

            <div className="participant-stack">
              <span>K</span>
              <span>T</span>
              <span>R</span>
              <span>+4</span>
            </div>
          </div>
        </div>
      </main>

      <section className="features">
        <div className="feature-item">
          <span>✦</span>
          <h3>AI Meeting Notes</h3>
          <p>Turn conversations into clear takeaways.</p>
        </div>

        <div className="feature-item">
          <span>◉</span>
          <h3>Real-Time Meetings</h3>
          <p>Stay connected with your team.</p>
        </div>

        <div className="feature-item">
          <span>↗</span>
          <h3>Team Collaboration</h3>
          <p>Keep work and decisions together.</p>
        </div>
      </section>
    </div>
  )
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/meeting/:meetingId" element={<MeetingRoom />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
