const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
).replace(/\/+$/, '');

const API_URL = `${API_BASE_URL}/meetings`;

function getAuthHeaders(includeJson = true) {
  const token = sessionStorage.getItem('accessToken');

  return {
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function request(url, options = {}) {
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;

  const response = await fetch(url, {
    ...options,
    headers: {
      ...getAuthHeaders(!isFormData),
      ...options.headers,
    },
    credentials: 'include',
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || 'Meeting request failed');
  }

  return data;
}

// Get all meetings for the logged-in user
export async function getMyMeetings() {
  const data = await request(API_URL);
  return data.meetings || [];
}

// Create a meeting
export async function createMeeting(meetingData) {
  const data = await request(API_URL, {
    method: 'POST',
    body: JSON.stringify({
      title: meetingData.title,
      description: meetingData.description || '',
      scheduledAt: meetingData.scheduledAt || undefined,
    }),
  });

  return data.meeting;
}

// Join a meeting using meeting code
export async function joinMeeting(meetingCode) {
  const data = await request(`${API_URL}/join`, {
    method: 'POST',
    body: JSON.stringify({
      meetingCode: meetingCode.trim(),
    }),
  });

  return data.meeting;
}

// Get previous messages for a meeting
export async function getMeetingMessages(meetingId) {
  const data = await request(
    `${API_URL}/${encodeURIComponent(meetingId)}/messages?limit=50`
  );

  return (data.messages || []).map((message) => ({
    id: message._id || message.id,
    meetingId,
    text: message.text,
    createdAt: message.createdAt,
    sender: {
      id: message.sender?._id || message.sender?.id || '',
      name: message.sender?.name || 'Participant',
      avatar: message.sender?.avatar || '',
    },
  }));
}

// Save a meeting transcript (Host only)
export async function updateMeetingTranscript(meetingId, transcript) {
  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/transcript`,
    {
      method: 'PUT',
      body: JSON.stringify({ transcript }),
    }
  );
}

// Upload a transcript text file (Host only)
export async function uploadMeetingTranscript(meetingId, file) {
  const formData = new FormData();
  formData.append('file', file);

  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/transcript/upload`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

// Retrieve a meeting transcript (Host only)
export async function getMeetingTranscript(meetingId) {
  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/transcript`
  );
}

// Generate AI meeting summary (Host only)
export async function generateMeetingSummary(meetingId) {
  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/summary`,
    {
      method: 'POST',
    }
  );
}

// Retrieve generated AI summary
export async function getMeetingSummary(meetingId) {
  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/summary`
  );
}

// Get post-meeting overview
export async function getMeetingOverview(meetingId) {
  return request(
    `${API_URL}/${encodeURIComponent(meetingId)}/overview`
  );
}

// Get WebRTC STUN/TURN configuration from backend
export async function getIceServers() {
  const data = await request(`${API_BASE_URL}/rtc/ice`);
  return data.iceServers || [];
}