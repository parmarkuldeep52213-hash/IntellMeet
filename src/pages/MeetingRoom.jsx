import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { io } from 'socket.io-client'
import {
  getMeetingMessages,
  getIceServers,
} from '../services/meetingService'

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
).replace(/\/+$/, '')

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || API_BASE_URL.replace(/\/api$/, '')

const API_URL = `${API_BASE_URL}/meetings`

function MeetingRoom() {
  const { meetingId } = useParams()
  const navigate = useNavigate()

  // Socket and chat refs
  const socketRef = useRef(null)
  const messagesEndRef = useRef(null)
  const typingTimeoutRef = useRef(null)

  // WebRTC refs
  const localVideoRef = useRef(null)
  const localStreamRef = useRef(null)
  const screenStreamRef = useRef(null)
  const screenSharingRef = useRef(false)
  const peerConnectionsRef = useRef({})
  const pendingCandidatesRef = useRef({})
  const iceServersRef = useRef([])

  // Meeting and chat states
  const [connectionStatus, setConnectionStatus] = useState('Connecting...')
  const [error, setError] = useState('')
  const [messages, setMessages] = useState([])
  const [messageText, setMessageText] = useState('')
  const [sending, setSending] = useState(false)
  const [users, setUsers] = useState([])
  const [typingUsers, setTypingUsers] = useState([])

  // Media states
  const [remoteStreams, setRemoteStreams] = useState([])
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [screenSharing, setScreenSharing] = useState(false)
  const [rtcStatus, setRtcStatus] = useState('Not connected')

  // Meeting details and AI states
  const [meeting, setMeeting] = useState(null)
  const [meetingLoading, setMeetingLoading] = useState(true)
  const [meetingUpdating, setMeetingUpdating] = useState(false)

  const [transcript, setTranscript] = useState('')
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [transcriptSaving, setTranscriptSaving] = useState(false)
  const [transcriptUploading, setTranscriptUploading] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)

  const [summary, setSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryGenerating, setSummaryGenerating] = useState(false)
  const [summaryError, setSummaryError] = useState('')

  const token = sessionStorage.getItem('accessToken')
  const isHost = meeting?.isHost === true
  const meetingStatus = meeting?.status || 'scheduled'

  // Common authenticated API request
  async function apiRequest(path, options = {}) {
    const isFormData = options.body instanceof FormData

    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(data.message || 'Request failed.')
    }

    return data
  }

  // Load meeting details
  async function loadMeetingDetails() {
    try {
      setMeetingLoading(true)

      const data = await apiRequest(`/${meetingId}`)

      setMeeting(data.meeting || null)
    } catch (err) {
      console.error('Meeting details error:', err)
      setError(err.message || 'Could not load meeting details.')
    } finally {
      setMeetingLoading(false)
    }
  }

  // Start or end the meeting using the existing meeting update endpoint.
  async function updateMeetingStatus(nextStatus) {
    if (!isHost) {
      setSummaryError('Only the meeting host can change the meeting status.')
      return
    }

    if (!['live', 'ended'].includes(nextStatus)) {
      setSummaryError('Invalid meeting status.')
      return
    }

    if (nextStatus === 'ended') {
      const confirmed = window.confirm(
        'Are you sure you want to end this meeting?'
      )

      if (!confirmed) return
    }

    try {
      setMeetingUpdating(true)
      setSummaryError('')

      const data = await apiRequest(`/${meetingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })

      setMeeting((previous) => ({
        ...previous,
        ...(data.meeting || {}),
        status: nextStatus,
      }))

      setSummaryError('')
      alert(
        nextStatus === 'live'
          ? 'Meeting started successfully.'
          : 'Meeting ended successfully.'
      )
    } catch (err) {
      setSummaryError(
        err.message || `Could not ${nextStatus === 'live' ? 'start' : 'end'} meeting.`
      )
    } finally {
      setMeetingUpdating(false)
    }
  }

  // Load transcript (host only)
  async function loadTranscript() {
    try {
      setTranscriptLoading(true)

      const data = await apiRequest(`/${meetingId}/transcript`)

      const transcriptData = data.transcript

      if (typeof transcriptData === 'string') {
        setTranscript(transcriptData)
      } else {
        setTranscript(
          transcriptData?.text ||
          transcriptData?.content ||
          ''
        )
      }
    } catch (err) {
      console.error('Transcript loading error:', err)
      setSummaryError(err.message || 'Could not load transcript.')
    } finally {
      setTranscriptLoading(false)
    }
  }

  // Load existing summary
  async function loadSummary() {
    try {
      setSummaryLoading(true)

      const data = await apiRequest(`/${meetingId}/summary`)

      setSummary(data.summary || null)
      setSummaryError('')
    } catch (err) {
      // A meeting without a generated summary is normal.
      if (!/not found|no summary|does not exist/i.test(err.message)) {
        setSummaryError(err.message || 'Could not load summary.')
      }
    } finally {
      setSummaryLoading(false)
    }
  }

  // Save transcript
  async function saveTranscript() {
    if (!transcript.trim()) {
      setSummaryError('Please enter a transcript before saving.')
      return
    }

    try {
      setTranscriptSaving(true)
      setSummaryError('')

      await apiRequest(`/${meetingId}/transcript`, {
        method: 'PUT',
        body: JSON.stringify({
          text: transcript,
        }),
      })

      setSummaryError('')
      alert('Transcript saved successfully.')
    } catch (err) {
      setSummaryError(err.message || 'Could not save transcript.')
    } finally {
      setTranscriptSaving(false)
    }
  }

  // Upload transcript text file
  async function uploadTranscript() {
    if (!selectedFile) {
      setSummaryError('Please select a transcript file.')
      return
    }

    if (!selectedFile.name.toLowerCase().endsWith('.txt')) {
      setSummaryError('Please upload a .txt file.')
      return
    }

    try {
      setTranscriptUploading(true)
      setSummaryError('')

      const formData = new FormData()
      formData.append('file', selectedFile)

      const data = await apiRequest(
        `/${meetingId}/transcript/upload`,
        {
          method: 'POST',
          body: formData,
        }
      )

      const uploadedTranscript = data.transcript

      if (typeof uploadedTranscript === 'string') {
        setTranscript(uploadedTranscript)
      } else if (uploadedTranscript?.text) {
        setTranscript(uploadedTranscript.text)
      } else {
        // Reload the saved transcript if the upload response
        // does not include the transcript content.
        await loadTranscript()
      }

      setSelectedFile(null)
      alert('Transcript uploaded successfully.')
    } catch (err) {
      setSummaryError(err.message || 'Could not upload transcript.')
    } finally {
      setTranscriptUploading(false)
    }
  }

  // Generate AI summary
  async function generateSummary() {
    if (meetingStatus === 'scheduled') {
      setSummaryError(
        'Start or end the meeting before generating a summary.'
      )
      return
    }

    if (transcript.trim().length < 200) {
      setSummaryError(
        'Please provide a transcript containing at least 200 characters.'
      )
      return
    }

    try {
      setSummaryGenerating(true)
      setSummaryError('')

      const data = await apiRequest(`/${meetingId}/summary`, {
        method: 'POST',
      })

      if (data.summary) {
        setSummary(data.summary)
      }

      // Retrieve the saved summary to get complete data.
      await loadSummary()

      alert('Meeting summary generated successfully.')
    } catch (err) {
      setSummaryError(
        err.message || 'Could not generate meeting summary.'
      )
    } finally {
      setSummaryGenerating(false)
    }
  }

  // Initial meeting and AI data loading
  useEffect(() => {
    if (!token) {
      navigate('/login', { replace: true })
      return
    }

    loadMeetingDetails()
    loadSummary()
  }, [meetingId])

  // Load transcript after confirming host access
  useEffect(() => {
    if (isHost) {
      loadTranscript()
    }
  }, [isHost, meetingId])

  // Notify server about current media status
  function updateMediaState(overrides = {}) {
    const socket = socketRef.current

    if (!socket?.connected) return

    socket.emit('rtc:media-state', {
      meetingId,
      micOn,
      camOn,
      screenSharing: screenSharingRef.current,
      ...overrides,
    })
  }

  // Create a peer connection
  function createPeerConnection(peerId, peerUser = null) {
    if (peerConnectionsRef.current[peerId]) {
      return peerConnectionsRef.current[peerId]
    }

    const socket = socketRef.current
    if (!socket) return null

    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
    })

    const localStream = localStreamRef.current
    const screenStream = screenStreamRef.current

    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, localStream)
      })
    }

    const videoSource = screenStream || localStream

    if (videoSource) {
      videoSource.getVideoTracks().forEach((track) => {
        pc.addTrack(track, videoSource)
      })
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socket.connected) {
        socket.emit('rtc:signal', {
          meetingId,
          to: peerId,
          type: 'candidate',
          data: event.candidate.toJSON(),
        })
      }
    }

    pc.ontrack = (event) => {
      const stream = event.streams[0]
      if (!stream) return

      setRemoteStreams((previous) => {
        const existing = previous.find(
          (item) => item.socketId === peerId
        )

        if (existing) {
          return previous.map((item) =>
            item.socketId === peerId
              ? { ...item, stream }
              : item
          )
        }

        return [
          ...previous,
          {
            socketId: peerId,
            user: peerUser,
            stream,
          },
        ]
      })
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setRtcStatus('Video connected')
      } else if (pc.connectionState === 'failed') {
        setRtcStatus('Connection failed')
      } else if (pc.connectionState === 'disconnected') {
        setRtcStatus('Participant disconnected')
      }
    }

    peerConnectionsRef.current[peerId] = pc

    return pc
  }

  // Remove a participant's connection
  function removePeer(peerId) {
    const pc = peerConnectionsRef.current[peerId]

    if (pc) {
      pc.close()
      delete peerConnectionsRef.current[peerId]
    }

    delete pendingCandidatesRef.current[peerId]

    setRemoteStreams((previous) =>
      previous.filter((item) => item.socketId !== peerId)
    )
  }

  // Add messages without duplicates
  function addMessage(message) {
    if (!message?.id) return

    setMessages((previous) => {
      if (previous.some((item) => item.id === message.id)) {
        return previous
      }

      return [...previous, message].sort(
        (a, b) =>
          new Date(a.createdAt || 0) -
          new Date(b.createdAt || 0)
      )
    })
  }

  // Establish a connection and create an offer
  async function createOffer(peer) {
    try {
      const pc = createPeerConnection(
        peer.socketId,
        peer.user
      )

      if (!pc) return

      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)

      socketRef.current.emit('rtc:signal', {
        meetingId,
        to: peer.socketId,
        type: 'offer',
        data: pc.localDescription,
      })
    } catch (err) {
      console.error('Offer error:', err)
      setError('Could not establish a video connection.')
    }
  }

  // Start screen sharing
  async function startScreenSharing() {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setError('Screen sharing is not supported by this browser.')
        return
      }

      const screenStream =
        await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        })

      const screenTrack = screenStream.getVideoTracks()[0]

      if (!screenTrack) {
        screenStream.getTracks().forEach((track) => track.stop())
        return
      }

      screenStreamRef.current = screenStream
      screenSharingRef.current = true
      setScreenSharing(true)
      setError('')

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream
      }

      const replacePromises = Object.values(
        peerConnectionsRef.current
      ).map(async (pc) => {
        const videoSender = pc
          .getSenders()
          .find((sender) => sender.track?.kind === 'video')

        if (videoSender) {
          await videoSender.replaceTrack(screenTrack)
        }
      })

      await Promise.all(replacePromises)

      updateMediaState({ screenSharing: true })

      screenTrack.onended = () => {
        stopScreenSharing()
      }
    } catch (err) {
      console.error('Screen sharing error:', err)

      if (err.name !== 'NotAllowedError') {
        setError(err.message || 'Could not start screen sharing.')
      }
    }
  }

  // Stop screen sharing and restore camera
  async function stopScreenSharing() {
    if (!screenSharingRef.current) return

    screenSharingRef.current = false
    setScreenSharing(false)

    const screenStream = screenStreamRef.current
    screenStreamRef.current = null

    const cameraTrack =
      localStreamRef.current?.getVideoTracks()[0] || null

    try {
      const replacePromises = Object.values(
        peerConnectionsRef.current
      ).map(async (pc) => {
        const videoSender = pc
          .getSenders()
          .find((sender) => sender.track?.kind === 'video')

        if (videoSender) {
          await videoSender.replaceTrack(cameraTrack)
        }
      })

      await Promise.all(replacePromises)
    } catch (err) {
      console.error('Could not restore camera:', err)
      setError('Could not restore camera video.')
    }

    if (screenStream) {
      screenStream.getTracks().forEach((track) => {
        track.onended = null
        track.stop()
      })
    }

    if (localVideoRef.current) {
      localVideoRef.current.srcObject =
        localStreamRef.current
    }

    updateMediaState({ screenSharing: false })
  }

  // Connect to meeting
  useEffect(() => {
    const currentToken = sessionStorage.getItem('accessToken')

    if (!currentToken) {
      navigate('/login', { replace: true })
      return
    }

    let cancelled = false

    const socket = io(SOCKET_URL, {
      auth: { token: currentToken },
      withCredentials: true,
      autoConnect: false,
    })

    socketRef.current = socket

    socket.on('connect', () => {
      if (cancelled) return

      setConnectionStatus('Connected')
      setError('')

      socket.emit('meeting:join', { meetingId }, async (result) => {
        if (cancelled) return

        if (!result?.ok) {
          setConnectionStatus('Unable to join room')
          setError(result?.error || 'Could not join meeting.')
          return
        }

        setUsers(result.users || [])
        setConnectionStatus('In meeting')

        // Load chat history
        try {
          const history = await getMeetingMessages(meetingId)

          if (!cancelled) {
            setMessages((previous) => {
              const combined = [...previous, ...history]
              const unique = new Map(
                combined.map((message) => [message.id, message])
              )

              return Array.from(unique.values()).sort(
                (a, b) =>
                  new Date(a.createdAt || 0) -
                  new Date(b.createdAt || 0)
              )
            })
          }
        } catch (historyError) {
          if (!cancelled) {
            setError(
              historyError.message || 'Could not load chat history.'
            )
          }
        }

        // Start camera and microphone
        try {
          setRtcStatus('Starting camera...')

          const iceServers = await getIceServers()

          if (cancelled) return

          iceServersRef.current = iceServers

          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: true,
          })

          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop())
            return
          }

          localStreamRef.current = stream

          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream
          }

          socket.emit(
            'rtc:join',
            {
              meetingId,
              media: {
                micOn: true,
                camOn: true,
                screenSharing: false,
              },
            },
            async (rtcResult) => {
              if (cancelled) return

              if (!rtcResult?.ok) {
                setRtcStatus('RTC join failed')
                setError(
                  rtcResult?.error || 'Could not join video session.'
                )
                return
              }

              setRtcStatus('Camera and microphone ready')

              for (const peer of rtcResult.peers || []) {
                if (cancelled) return
                await createOffer(peer)
              }
            }
          )
        } catch (rtcError) {
          if (!cancelled) {
            setRtcStatus('Camera unavailable')
            setError(
              rtcError.message ||
                'Could not access camera or microphone.'
            )
          }
        }
      })
    })

    socket.on('connect_error', (err) => {
      if (cancelled) return

      setConnectionStatus('Connection failed')
      setError(err.message || 'Unable to connect to server.')
    })

    socket.on('disconnect', () => {
      if (!cancelled) {
        setConnectionStatus('Disconnected')
        setRtcStatus('Disconnected')
      }
    })

    // Participant presence
    socket.on('presence:update', (data) => {
      if (!cancelled && data?.meetingId === meetingId) {
        setUsers(data.users || [])
      }
    })

    // Chat events
    socket.on('chat:new', (message) => {
      if (!cancelled && message?.meetingId === meetingId) {
        addMessage(message)
      }
    })

    socket.on('chat:typing', (data) => {
      if (cancelled || data?.meetingId !== meetingId) return

      const user = data.user
      if (!user?.id) return

      setTypingUsers((previous) => {
        if (data.isTyping) {
          return previous.some((item) => item.id === user.id)
            ? previous
            : [...previous, user]
        }

        return previous.filter((item) => item.id !== user.id)
      })
    })

    // A new RTC participant joined
    socket.on('rtc:peer-joined', (data) => {
      if (cancelled || !data?.socketId) return

      createPeerConnection(data.socketId, data.user)
    })

    // WebRTC signaling
    socket.on('rtc:signal', async (data) => {
      if (cancelled || !data?.from) return

      try {
        const peerId = data.from

        const pc = createPeerConnection(
          peerId,
          data.user
        )

        if (!pc) return

        if (data.type === 'offer') {
          await pc.setRemoteDescription(
            new RTCSessionDescription(data.data)
          )

          const pending =
            pendingCandidatesRef.current[peerId] || []

          for (const candidate of pending) {
            await pc.addIceCandidate(
              new RTCIceCandidate(candidate)
            )
          }

          delete pendingCandidatesRef.current[peerId]

          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)

          socket.emit('rtc:signal', {
            meetingId,
            to: peerId,
            type: 'answer',
            data: pc.localDescription,
          })
        } else if (data.type === 'answer') {
          await pc.setRemoteDescription(
            new RTCSessionDescription(data.data)
          )

          const pending =
            pendingCandidatesRef.current[peerId] || []

          for (const candidate of pending) {
            await pc.addIceCandidate(
              new RTCIceCandidate(candidate)
            )
          }

          delete pendingCandidatesRef.current[peerId]
        } else if (data.type === 'candidate') {
          const candidate = new RTCIceCandidate(data.data)

          if (pc.remoteDescription) {
            await pc.addIceCandidate(candidate)
          } else {
            if (!pendingCandidatesRef.current[peerId]) {
              pendingCandidatesRef.current[peerId] = []
            }

            pendingCandidatesRef.current[peerId].push(data.data)
          }
        }
      } catch (signalError) {
        console.error('WebRTC signaling error:', signalError)
        setRtcStatus('Signaling error')
      }
    })

    // Participant left RTC
    socket.on('rtc:peer-left', (data) => {
      if (!cancelled && data?.socketId) {
        removePeer(data.socketId)
      }
    })

    socket.on('meeting:ended', (data) => {
      if (data?.meetingId === meetingId && !cancelled) {
        setError('This meeting has ended.')
        setConnectionStatus('Meeting ended')
        loadMeetingDetails()
      }
    })

    // Refresh AI summary when server announces it is ready
    socket.on('summary:ready', (data) => {
      if (data?.meetingId === meetingId && !cancelled) {
        loadSummary()
      }
    })

    socket.connect()

    // Cleanup
    return () => {
      cancelled = true

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current)
      }

      if (socket.connected) {
        socket.emit('rtc:leave', { meetingId })
        socket.emit('meeting:leave', { meetingId })
      }

      Object.values(peerConnectionsRef.current).forEach((pc) => {
        pc.close()
      })

      peerConnectionsRef.current = {}
      pendingCandidatesRef.current = {}

      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((track) => {
          track.stop()
        })

        screenStreamRef.current = null
      }

      screenSharingRef.current = false

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          track.stop()
        })

        localStreamRef.current = null
      }

      socket.disconnect()
      socketRef.current = null
    }
  }, [meetingId, navigate])

  // Keep latest message visible
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    })
  }, [messages])

  // Send chat message
  function sendMessage(event) {
    event.preventDefault()

    const text = messageText.trim()
    const socket = socketRef.current

    if (!text || sending) return

    if (!socket?.connected) {
      setError('You are disconnected. Please wait for reconnection.')
      return
    }

    setSending(true)
    setError('')

    socket.emit('chat:send', { meetingId, text }, (result) => {
      setSending(false)

      if (!result?.ok) {
        setError(result?.error || 'Could not send message.')
        return
      }

      setMessageText('')

      socket.emit('chat:typing', {
        meetingId,
        isTyping: false,
      })
    })
  }

  // Typing indicator
  function handleMessageChange(event) {
    const value = event.target.value
    setMessageText(value)

    const socket = socketRef.current
    if (!socket?.connected) return

    socket.emit('chat:typing', {
      meetingId,
      isTyping: Boolean(value.trim()),
    })

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current)
    }

    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('chat:typing', {
        meetingId,
        isTyping: false,
      })
    }, 1000)
  }

  // Microphone toggle
  function toggleMicrophone() {
    const stream = localStreamRef.current
    if (!stream) return

    const nextState = !micOn

    stream.getAudioTracks().forEach((track) => {
      track.enabled = nextState
    })

    setMicOn(nextState)
    updateMediaState({ micOn: nextState })
  }

  // Camera toggle
  function toggleCamera() {
    const stream = localStreamRef.current
    if (!stream) return

    const nextState = !camOn

    stream.getVideoTracks().forEach((track) => {
      track.enabled = nextState
    })

    setCamOn(nextState)
    updateMediaState({ camOn: nextState })
  }

  // Action item display helpers
  function getAssigneeName(item) {
    return (
      item.assigneeName ||
      item.assignee?.name ||
      'Unassigned'
    )
  }

  function getPriorityColor(priority) {
    if (priority === 'high') return '#fca5a5'
    if (priority === 'medium') return '#fcd34d'
    return '#86efac'
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        background: '#08090d',
        color: '#f5f5f7',
        padding: '24px',
        fontFamily: 'Arial, sans-serif',
      }}
    >
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '24px',
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>IntellMeet Room</h1>
          <p style={{ color: '#a1a1aa' }}>
            {meeting?.title || 'Meeting'} | Meeting ID: {meetingId}
          </p>
        </div>

        <Link to="/dashboard" style={{ color: '#c4b5fd' }}>
          Back to dashboard
        </Link>
      </header>

      <p role="status">
        Connection: {connectionStatus}
      </p>

      {error && (
        <p
          role="alert"
          style={{
            color: '#fca5a5',
            background: '#351b22',
            padding: '12px',
            borderRadius: '8px',
          }}
        >
          {error}
        </p>
      )}

      {/* Video conference and chat */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Video and participants */}
        <div
          style={{
            background: '#14151c',
            border: '1px solid #292a35',
            borderRadius: '12px',
            padding: '20px',
          }}
        >
          <h2>Participants ({users.length})</h2>

          {users.length === 0 ? (
            <p style={{ color: '#a1a1aa' }}>
              Waiting for participants...
            </p>
          ) : (
            <ul>
              {users.map((user) => (
                <li key={user.id}>
                  {user.name || 'Participant'}
                </li>
              ))}
            </ul>
          )}

          <h2>Video conference</h2>

          <p style={{ color: '#a1a1aa' }}>
            Video status: {rtcStatus}
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
            }}
          >
            <div>
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                style={{
                  width: '100%',
                  minHeight: '180px',
                  background: '#08090d',
                  borderRadius: '12px',
                  objectFit: 'cover',
                }}
              />

              <p style={{ color: '#c4b5fd' }}>
                You {screenSharing ? '(Sharing screen)' : ''}
              </p>
            </div>

            {remoteStreams.map((item) => (
              <div key={item.socketId}>
                <video
                  autoPlay
                  playsInline
                  ref={(element) => {
                    if (
                      element &&
                      element.srcObject !== item.stream
                    ) {
                      element.srcObject = item.stream
                    }
                  }}
                  style={{
                    width: '100%',
                    minHeight: '180px',
                    background: '#08090d',
                    borderRadius: '12px',
                    objectFit: 'cover',
                  }}
                />

                <p style={{ color: '#c4b5fd' }}>
                  {item.user?.name || 'Participant'}
                </p>
              </div>
            ))}
          </div>

          {/* Media controls */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              marginTop: '18px',
            }}
          >
            <button
              type="button"
              onClick={toggleMicrophone}
              disabled={!localStreamRef.current}
              style={{
                padding: '12px 16px',
                border: 'none',
                borderRadius: '8px',
                background: micOn ? '#292a35' : '#991b1b',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {micOn ? 'Mute microphone' : 'Unmute microphone'}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              disabled={!localStreamRef.current}
              style={{
                padding: '12px 16px',
                border: 'none',
                borderRadius: '8px',
                background: camOn ? '#292a35' : '#991b1b',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {camOn ? 'Turn camera off' : 'Turn camera on'}
            </button>

            <button
              type="button"
              onClick={
                screenSharing
                  ? stopScreenSharing
                  : startScreenSharing
              }
              disabled={!localStreamRef.current}
              style={{
                padding: '12px 16px',
                border: 'none',
                borderRadius: '8px',
                background: screenSharing ? '#991b1b' : '#6d28d9',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {screenSharing ? 'Stop sharing' : 'Share screen'}
            </button>
          </div>
        </div>

        {/* Chat */}
        <div
          style={{
            background: '#14151c',
            border: '1px solid #292a35',
            borderRadius: '12px',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            minHeight: '420px',
          }}
        >
          <h2>Meeting chat</h2>

          <div
            style={{
              flex: 1,
              minHeight: '180px',
              maxHeight: '360px',
              overflowY: 'auto',
              marginBottom: '16px',
              overflowWrap: 'anywhere',
            }}
          >
            {messages.length === 0 ? (
              <p style={{ color: '#a1a1aa' }}>
                No messages yet. Start the conversation!
              </p>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  style={{
                    background: '#20212b',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    marginBottom: '10px',
                  }}
                >
                  <strong style={{ color: '#c4b5fd' }}>
                    {message.sender?.name || 'Participant'}
                  </strong>

                  <p style={{ margin: '6px 0' }}>
                    {message.text}
                  </p>

                  <small style={{ color: '#9292a0' }}>
                    {message.createdAt
                      ? new Date(message.createdAt).toLocaleTimeString()
                      : ''}
                  </small>
                </div>
              ))
            )}

            <div ref={messagesEndRef} />
          </div>

          {typingUsers.length > 0 && (
            <p
              style={{
                color: '#a1a1aa',
                fontSize: '13px',
                marginBottom: '10px',
              }}
            >
              {typingUsers.map((user) => user.name).join(', ')}
              {typingUsers.length === 1 ? ' is' : ' are'} typing...
            </p>
          )}

          <form onSubmit={sendMessage}>
            <input
              value={messageText}
              onChange={handleMessageChange}
              placeholder="Type a message..."
              maxLength={2000}
              disabled={connectionStatus !== 'In meeting'}
              style={{
                boxSizing: 'border-box',
                width: '100%',
                padding: '12px',
                marginBottom: '10px',
                borderRadius: '8px',
                border: '1px solid #393948',
                background: '#20212b',
                color: '#fff',
              }}
            />

            <button
              type="submit"
              disabled={
                sending ||
                !messageText.trim() ||
                connectionStatus !== 'In meeting'
              }
              style={{
                padding: '10px 18px',
                borderRadius: '8px',
                border: 'none',
                background: '#7c3aed',
                color: '#fff',
                cursor: 'pointer',
                opacity:
                  sending ||
                  !messageText.trim() ||
                  connectionStatus !== 'In meeting'
                    ? 0.5
                    : 1,
              }}
            >
              {sending ? 'Sending...' : 'Send message'}
            </button>
          </form>
        </div>
      </section>

      {/* Transcript and AI meeting summary */}
      <section
        style={{
          marginTop: '24px',
          background: '#14151c',
          border: '1px solid #292a35',
          borderRadius: '12px',
          padding: '20px',
        }}
      >
        <h2>AI Meeting Assistant</h2>

        <p style={{ color: '#a1a1aa', lineHeight: 1.6 }}>
          Add your meeting transcript to generate a summary,
          important discussion points, decisions and action items.
        </p>

        {meetingLoading ? (
          <p>Loading meeting information...</p>
        ) : !meeting ? (
          <p style={{ color: '#fca5a5' }}>
            Meeting information could not be loaded.
          </p>
        ) : (
          <>
            <p style={{ color: '#a1a1aa' }}>
              Meeting status: {meetingStatus}
            </p>

            {isHost && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                  marginBottom: '18px',
                }}
              >
                {meetingStatus === 'scheduled' && (
                  <button
                    type="button"
                    onClick={() => updateMeetingStatus('live')}
                    disabled={meetingUpdating}
                    style={{
                      padding: '11px 16px',
                      border: 'none',
                      borderRadius: '8px',
                      background: '#15803d',
                      color: '#fff',
                      fontWeight: 'bold',
                      cursor: meetingUpdating ? 'not-allowed' : 'pointer',
                      opacity: meetingUpdating ? 0.6 : 1,
                    }}
                  >
                    {meetingUpdating ? 'Please wait...' : 'Start Meeting'}
                  </button>
                )}

                {meetingStatus === 'live' && (
                  <button
                    type="button"
                    onClick={() => updateMeetingStatus('ended')}
                    disabled={meetingUpdating}
                    style={{
                      padding: '11px 16px',
                      border: 'none',
                      borderRadius: '8px',
                      background: '#b91c1c',
                      color: '#fff',
                      fontWeight: 'bold',
                      cursor: meetingUpdating ? 'not-allowed' : 'pointer',
                      opacity: meetingUpdating ? 0.6 : 1,
                    }}
                  >
                    {meetingUpdating ? 'Please wait...' : 'End Meeting'}
                  </button>
                )}

                {meetingStatus === 'ended' && (
                  <p style={{ color: '#86efac', margin: 0 }}>
                    This meeting has ended.
                  </p>
                )}
              </div>
            )}

            {isHost ? (
              <div>
                <h3>Meeting transcript</h3>

                <p style={{ color: '#a1a1aa', fontSize: '14px' }}>
                  Only the meeting host can add, upload or save the transcript.
                </p>

                {transcriptLoading ? (
                  <p>Loading transcript...</p>
                ) : (
                  <>
                    <textarea
                      value={transcript}
                      onChange={(event) =>
                        setTranscript(event.target.value)
                      }
                      placeholder="Paste the meeting transcript here..."
                      rows={10}
                      style={{
                        boxSizing: 'border-box',
                        width: '100%',
                        padding: '14px',
                        borderRadius: '8px',
                        border: '1px solid #393948',
                        background: '#20212b',
                        color: '#fff',
                        resize: 'vertical',
                        fontFamily: 'Arial, sans-serif',
                        lineHeight: 1.6,
                      }}
                    />

                    <p style={{ color: '#a1a1aa', fontSize: '13px' }}>
                      Transcript length: {transcript.length} characters.
                      At least 200 characters are required to generate a summary.
                    </p>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '10px',
                        marginTop: '12px',
                        marginBottom: '20px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={saveTranscript}
                        disabled={
                          transcriptSaving ||
                          !transcript.trim()
                        }
                        style={{
                          padding: '11px 16px',
                          border: 'none',
                          borderRadius: '8px',
                          background: '#6d28d9',
                          color: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        {transcriptSaving
                          ? 'Saving...'
                          : 'Save transcript'}
                      </button>

                      <input
                        type="file"
                        accept=".txt,text/plain"
                        onChange={(event) => {
                          setSelectedFile(
                            event.target.files?.[0] || null
                          )
                        }}
                        style={{
                          maxWidth: '100%',
                          color: '#fff',
                        }}
                      />

                      <button
                        type="button"
                        onClick={uploadTranscript}
                        disabled={
                          transcriptUploading || !selectedFile
                        }
                        style={{
                          padding: '11px 16px',
                          border: 'none',
                          borderRadius: '8px',
                          background: '#374151',
                          color: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        {transcriptUploading
                          ? 'Uploading...'
                          : 'Upload transcript'}
                      </button>
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={generateSummary}
                  disabled={
                    summaryGenerating ||
                    transcript.length < 200 ||
                    meetingStatus === 'scheduled'
                  }
                  style={{
                    padding: '13px 20px',
                    border: 'none',
                    borderRadius: '8px',
                    background: '#7c3aed',
                    color: '#fff',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    opacity:
                      summaryGenerating ||
                      transcript.length < 200 ||
                      meetingStatus === 'scheduled'
                        ? 0.5
                        : 1,
                  }}
                >
                  {summaryGenerating
                    ? 'Generating summary...'
                    : 'Generate AI Summary'}
                </button>

                {meetingStatus === 'scheduled' && (
                  <p style={{ color: '#fcd34d', fontSize: '13px' }}>
                    Start or end the meeting before generating a summary.
                  </p>
                )}
              </div>
            ) : (
              <p style={{ color: '#a1a1aa' }}>
                The meeting host manages the transcript and summary generation.
                You can view the generated summary below.
              </p>
            )}
          </>
        )}

        {summaryError && (
          <p
            role="alert"
            style={{
              color: '#fca5a5',
              background: '#351b22',
              padding: '12px',
              borderRadius: '8px',
              marginTop: '14px',
            }}
          >
            {summaryError}
          </p>
        )}

        <div
          style={{
            borderTop: '1px solid #292a35',
            marginTop: '24px',
            paddingTop: '20px',
          }}
        >
          <h3>Generated meeting summary</h3>

          {summaryLoading ? (
            <p style={{ color: '#a1a1aa' }}>
              Loading summary...
            </p>
          ) : !summary ? (
            <p style={{ color: '#a1a1aa' }}>
              No summary has been generated for this meeting yet.
            </p>
          ) : (
            <div>
              <h4>Overview</h4>

              <p style={{ lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                {summary.text || 'No summary text available.'}
              </p>

              <h4>Key discussion points</h4>

              {summary.keyPoints?.length > 0 ? (
                <ul>
                  {summary.keyPoints.map((point, index) => (
                    <li key={index} style={{ marginBottom: '8px' }}>
                      {typeof point === 'string'
                        ? point
                        : point.text || JSON.stringify(point)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ color: '#a1a1aa' }}>
                  No key points available.
                </p>
              )}

              <h4>Decisions</h4>

              {summary.decisions?.length > 0 ? (
                <ul>
                  {summary.decisions.map((decision, index) => (
                    <li key={index} style={{ marginBottom: '8px' }}>
                      {typeof decision === 'string'
                        ? decision
                        : decision.text || JSON.stringify(decision)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ color: '#a1a1aa' }}>
                  No decisions recorded.
                </p>
              )}

              <h4>Action items</h4>

              {summary.actionItems?.length > 0 ? (
                <div
                  style={{
                    display: 'grid',
                    gap: '12px',
                  }}
                >
                  {summary.actionItems.map((item, index) => (
                    <div
                      key={item._id || index}
                      style={{
                        background: '#20212b',
                        padding: '14px',
                        borderRadius: '8px',
                        border: '1px solid #393948',
                      }}
                    >
                      <p style={{ marginTop: 0 }}>
                        **{index + 1}.** {item.text}
                      </p>

                      <p style={{ color: '#a1a1aa', fontSize: '13px' }}>
                        Assigned to: {getAssigneeName(item)}
                      </p>

                      <p
                        style={{
                          color: getPriorityColor(item.priority),
                          fontSize: '13px',
                        }}
                      >
                        Priority: {item.priority || 'medium'}
                      </p>

                      {item.dueDate && (
                        <p style={{ color: '#a1a1aa', fontSize: '13px' }}>
                          Due date: {String(item.dueDate).slice(0, 10)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ color: '#a1a1aa' }}>
                  No action items available.
                </p>
              )}

              {summary.generatedAt && (
                <p style={{ color: '#71717a', fontSize: '12px' }}>
                  Generated: {new Date(summary.generatedAt).toLocaleString()}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}

export default MeetingRoom