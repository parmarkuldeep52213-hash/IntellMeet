
const API_URL = 'http://localhost:5000/api/meetings'

function getAuthHeaders() {
  const token = sessionStorage.getItem('accessToken')

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...getAuthHeaders(),
      ...options.headers,
    },
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data.message || 'Meeting request failed')
  }

  return data
}

export async function getMyMeetings() {
  const data = await request(API_URL)
  return data.meetings || []
}

export async function createMeeting(meetingData) {
  const data = await request(API_URL, {
    method: 'POST',
    body: JSON.stringify({
      title: meetingData.title,
      description: meetingData.description || '',
      scheduledAt: meetingData.scheduledAt || undefined,
    }),
  })

  return data.meeting
}
export async function joinMeeting(meetingCode) {
  const data = await request(`${API_URL}/join`, {
    method: 'POST',
    body: JSON.stringify({
      meetingCode: meetingCode.trim(),
    }),
  })

  return data.meeting
}