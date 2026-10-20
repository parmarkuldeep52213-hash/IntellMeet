
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { logoutUser } from '../services/authService'
import './Auth.css'

function Dashboard() {
  const navigate = useNavigate()
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    if (!sessionStorage.getItem('accessToken')) {
      navigate('/login', { replace: true })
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

  if (!sessionStorage.getItem('accessToken')) {
    return null
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="auth-logo">
          {'✦'} Intell<span>Meet</span>
        </Link>

        <h1>Welcome to IntellMeet!</h1>
        <p className="auth-subtitle">
          You have successfully signed in.
        </p>

        <div className="dashboard-actions">
          <h3>Your workspace</h3>
          <p>Your meetings and team collaboration tools will appear here.</p>

          <button
            type="button"
            className="auth-submit"
            onClick={() => navigate('/')}
          >
            Back to home
          </button>

          <button
            type="button"
            className="auth-submit"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default Dashboard
