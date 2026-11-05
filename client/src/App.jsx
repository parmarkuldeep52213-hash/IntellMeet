
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Video, VideoOff, Mic, MicOff, MonitorUp,
  PhoneOff, MessageCircle, Users, Send
} from "lucide-react";
import "./App.css";

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL || "http://localhost:5000";

const RTC_CONFIG = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

function RemoteVideo({ stream, name, cameraEnabled }) {
  const ref = useRef(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoActive, setVideoActive] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;

    setVideoReady(false);
    setVideoActive(false);
    video.srcObject = stream || null;

    if (!stream) {
      return () => {
        video.pause();
        video.srcObject = null;
      };
    }

    const boundTracks = new Set();

    const refreshVideoState = () => {
      const active = stream.getVideoTracks().some(
        track => track.readyState === "live" && !track.muted
      );
      setVideoActive(active);
    };

    const playVideo = () => {
      video.play().catch(error => {
        console.warn("Remote video playback was blocked:", error);
      });
    };

    const handleTrackMute = () => {
      refreshVideoState();
      setVideoReady(false);
    };

    const handleTrackUnmute = () => {
      refreshVideoState();
      setVideoReady(true);
      playVideo();
    };

    const bindTracks = () => {
      stream.getTracks().forEach(track => {
        if (boundTracks.has(track)) return;

        boundTracks.add(track);
        track.addEventListener("mute", handleTrackMute);
        track.addEventListener("unmute", handleTrackUnmute);
        track.addEventListener("ended", handleTrackMute);
      });

      refreshVideoState();
    };

    const handleLoaded = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoReady(true);
      }
      playVideo();
    };

    bindTracks();

    stream.addEventListener("addtrack", bindTracks);
    stream.addEventListener("removetrack", refreshVideoState);
    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("loadeddata", handleLoaded);

    playVideo();

    return () => {
      stream.removeEventListener("addtrack", bindTracks);
      stream.removeEventListener("removetrack", refreshVideoState);

      boundTracks.forEach(track => {
        track.removeEventListener("mute", handleTrackMute);
        track.removeEventListener("unmute", handleTrackUnmute);
        track.removeEventListener("ended", handleTrackMute);
      });

      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("loadeddata", handleLoaded);

      video.pause();
      video.srcObject = null;
    };
  }, [stream]);

  const showVideo = videoActive && videoReady;

  return (
    <article className="video-tile">
      <video
        ref={ref}
        autoPlay
        playsInline
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: showVideo ? "block" : "none"
        }}
      />

      {!showVideo && (
        <div className="avatar">
          {name.charAt(0).toUpperCase()}
        </div>
      )}

      <span className="participant-name">{name}</span>
    </article>
  );
}

function App() {
  const [name, setName] = useState("Nitin");
  const [roomId, setRoomId] = useState("meeting-101");
  const [joined, setJoined] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState("Not connected");
  const [participants, setParticipants] = useState([]);
  const [chatError, setChatError] = useState("");
  const [remoteStreams, setRemoteStreams] = useState({});
  const [remoteCameraStates, setRemoteCameraStates] = useState({});

  // Speech-to-Text states
  const [transcripts, setTranscripts] = useState([]);
  const [isTranscribing, setIsTranscribing] = useState(false);

  // AI Meeting Summary states
  const [meetingSummary, setMeetingSummary] = useState("");
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState("");

  const recognitionRef = useRef(null);
  const transcriptionActiveRef = useRef(false);

  const socketRef = useRef(null);
  const roomReadyRef = useRef(false);
  const activeRoomRef = useRef("");
  const videoRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const micStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const peersRef = useRef(new Map());
  const pendingIceRef = useRef(new Map());

  function stopStream(ref) {
    ref.current?.getTracks().forEach(track => track.stop());
    ref.current = null;
  }

  function currentVideoTrack() {
    return (
      screenStreamRef.current?.getVideoTracks()[0] ||
      cameraStreamRef.current?.getVideoTracks()[0] ||
      null
    );
  }

  async function replaceAllTracks(kind, track) {
    await Promise.all(
      [...peersRef.current.values()].map(async peer => {
        const transceiver = peer.getTransceivers().find(
          item => item.receiver?.track?.kind === kind
        );

        const sender =
          peer.getSenders().find(item => item.track?.kind === kind) ||
          transceiver?.sender;

        if (sender) {
          try {
            await sender.replaceTrack(track);
            console.log(
              `Local ${kind} track ${track ? "attached" : "removed"} for peer`
            );
          } catch (error) {
            console.error(`replaceTrack (${kind}) error:`, error);
          }
        } else {
          console.warn(`No ${kind} sender found for peer`);
        }
      })
    );
  }

  function updateLocalPreview() {
    if (!videoRef.current) return;

    const activePreview =
      screenStreamRef.current || cameraStreamRef.current;

    videoRef.current.srcObject = activePreview || null;

    if (!activePreview) {
      videoRef.current.pause();
    } else {
      videoRef.current.play().catch(error => {
        console.warn("Local video preview playback was blocked:", error);
      });
    }
  }

  function removePeer(id) {
    const peer = peersRef.current.get(id);

    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.close();
      peersRef.current.delete(id);
    }

    pendingIceRef.current.delete(id);

    setRemoteStreams(old => {
      const next = { ...old };
      delete next[id];
      return next;
    });

    setRemoteCameraStates(old => {
      const next = { ...old };
      delete next[id];
      return next;
    });
  }

  function closeAllPeers() {
    for (const id of [...peersRef.current.keys()]) {
      removePeer(id);
    }
  }

  function createPeer(id) {
    if (peersRef.current.has(id)) {
      return peersRef.current.get(id);
    }

    const peer = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current.set(id, peer);

    const remoteStream = new MediaStream();

    peer.ontrack = event => {
      const incomingTrack = event.track;
      const streamFromEvent = event.streams?.[0];

      const tracksToAdd = streamFromEvent
        ? streamFromEvent.getTracks()
        : [incomingTrack];

      tracksToAdd.forEach(track => {
        if (
          !remoteStream.getTracks().some(
            existing => existing.id === track.id
          )
        ) {
          remoteStream.addTrack(track);
        }
      });

      if (
        !remoteStream.getTracks().some(
          track => track.id === incomingTrack.id
        )
      ) {
        remoteStream.addTrack(incomingTrack);
      }

      console.log(
        "Remote track received:",
        id,
        incomingTrack.kind,
        incomingTrack.readyState,
        "video tracks:",
        remoteStream.getVideoTracks().length
      );

      const publishRemoteStream = () => {
        const displayStream = new MediaStream(
          remoteStream.getTracks()
        );

        setRemoteStreams(old => ({
          ...old,
          [id]: displayStream
        }));
      };

      publishRemoteStream();

      incomingTrack.addEventListener("unmute", () => {
        console.log("Remote track unmuted:", id, incomingTrack.kind);
        publishRemoteStream();
      });

      incomingTrack.addEventListener("mute", () => {
        console.log("Remote track muted:", id, incomingTrack.kind);
        publishRemoteStream();
      });

      incomingTrack.addEventListener("ended", () => {
        console.log("Remote track ended:", id, incomingTrack.kind);
        publishRemoteStream();
      });
    };

    peer.onicecandidate = event => {
      if (
        event.candidate &&
        socketRef.current?.connected &&
        activeRoomRef.current
      ) {
        socketRef.current.emit("webrtc-ice-candidate", {
          roomId: activeRoomRef.current,
          targetSocketId: id,
          candidate: event.candidate.toJSON()
        });
      }
    };

    peer.onconnectionstatechange = () => {
      console.log("WebRTC", id, peer.connectionState);

      if (peer.connectionState === "failed") {
        console.warn("Peer connection failed:", id);
      }
    };

    return peer;
  }

  async function flushIce(id, peer) {
    const queued = pendingIceRef.current.get(id) || [];
    pendingIceRef.current.delete(id);

    for (const candidate of queued) {
      try {
        await peer.addIceCandidate(candidate);
      } catch (error) {
        console.error("ICE error:", error);
      }
    }
  }

  async function makeOffer(id) {
    const peer = createPeer(id);

    if (peer.signalingState !== "stable") return;

    try {
      const transceivers = peer.getTransceivers();

      let audioTransceiver = transceivers.find(
        item => item.receiver.track.kind === "audio"
      );

      let videoTransceiver = transceivers.find(
        item => item.receiver.track.kind === "video"
      );

      if (!audioTransceiver) {
        audioTransceiver = peer.addTransceiver("audio", {
          direction: "sendrecv"
        });
      }

      if (!videoTransceiver) {
        videoTransceiver = peer.addTransceiver("video", {
          direction: "sendrecv"
        });
      }

      audioTransceiver.direction = "sendrecv";
      videoTransceiver.direction = "sendrecv";

      const videoSender = videoTransceiver.sender;
      const audioSender = audioTransceiver.sender;

      const videoTrack = currentVideoTrack();
      const audioTrack =
        micStreamRef.current?.getAudioTracks()[0] || null;

      if (videoSender) await videoSender.replaceTrack(videoTrack);
      if (audioSender) await audioSender.replaceTrack(audioTrack);

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);

      socketRef.current?.emit("webrtc-offer", {
        roomId: activeRoomRef.current,
        targetSocketId: id,
        sdp: peer.localDescription
      });
    } catch (error) {
      console.error("Offer error:", error);
    }
  }

  // SPEECH-TO-TEXT
  function startTranscription() {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert(
        "Speech Recognition is not supported. Please use Google Chrome."
      );
      return;
    }

    if (recognitionRef.current) return;

    const recognition = new SpeechRecognition();

    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (!event.results[i].isFinal) continue;

        const text = event.results[i][0].transcript.trim();
        if (!text) continue;

        const segment = {
          id: `${socketRef.current?.id}-${Date.now()}-${i}`,
          sender: name,
          message: text,
          time: new Date().toLocaleTimeString()
        };

        setTranscripts(old => [...old, segment]);

        socketRef.current?.emit("transcript-segment", {
          roomId: activeRoomRef.current,
          segment
        });
      }
    };

    recognition.onerror = event => {
      console.error("Speech recognition error:", event.error);

      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      ) {
        transcriptionActiveRef.current = false;
        setIsTranscribing(false);
        recognitionRef.current = null;
        alert("Please allow microphone access.");
      }
    };

    recognition.onend = () => {
      if (transcriptionActiveRef.current) {
        try {
          recognition.start();
        } catch (error) {
          console.warn("Recognition restart:", error);
        }
      } else {
        recognitionRef.current = null;
      }
    };

    recognitionRef.current = recognition;
    transcriptionActiveRef.current = true;

    try {
      recognition.start();
      setIsTranscribing(true);
    } catch (error) {
      recognitionRef.current = null;
      transcriptionActiveRef.current = false;
      setIsTranscribing(false);
      console.error("Could not start transcription:", error);
    }
  }

  function stopTranscription() {
    transcriptionActiveRef.current = false;

    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    setIsTranscribing(false);
  }

  // AI MEETING SUMMARY USING LOCAL OLLAMA
  async function generateMeetingSummary() {
    if (transcripts.length === 0) {
      setSummaryError("No meeting transcript available!");
      return;
    }

    setIsGeneratingSummary(true);
    setSummaryError("");
    setMeetingSummary("");

    try {
      const transcriptText = transcripts
        .map(item =>
          `${item.sender}: ${item.message} (${item.time})`
        )
        .join("\n");

      const response = await fetch(
        `${SERVER_URL}/api/meeting-summary`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            transcript: transcriptText
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Summary generation failed"
        );
      }

      setMeetingSummary(data.summary);

    } catch (error) {
      console.error("Meeting Summary Error:", error);
      setSummaryError(error.message);
    } finally {
      setIsGeneratingSummary(false);
    }
  }

  async function toggleCamera() {
    if (cameraOn) {
      stopStream(cameraStreamRef);
      setCameraOn(false);

      await replaceAllTracks("video", currentVideoTrack());

      socketRef.current?.emit("camera-state", {
        roomId: activeRoomRef.current,
        cameraOn: Boolean(currentVideoTrack())
      });

      updateLocalPreview();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });

      cameraStreamRef.current = stream;
      setCameraOn(true);

      if (!screenStreamRef.current) {
        await replaceAllTracks(
          "video",
          stream.getVideoTracks()[0]
        );
      }

      socketRef.current?.emit("camera-state", {
        roomId: activeRoomRef.current,
        cameraOn: true
      });

      updateLocalPreview();
    } catch (error) {
      console.error("Camera error:", error);
      alert("Camera access denied. Please check browser permissions.");
    }
  }

  async function toggleMic() {
    if (micOn) {
      await replaceAllTracks("audio", null);
      stopStream(micStreamRef);
      setMicOn(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false
      });

      micStreamRef.current = stream;

      await replaceAllTracks(
        "audio",
        stream.getAudioTracks()[0]
      );

      setMicOn(true);
    } catch (error) {
      console.error("Microphone error:", error);
      alert("Microphone access denied. Please check browser permissions.");
    }
  }

  async function stopScreenSharing() {
    stopStream(screenStreamRef);
    setScreenOn(false);

    await replaceAllTracks("video", currentVideoTrack());

    socketRef.current?.emit("camera-state", {
      roomId: activeRoomRef.current,
      cameraOn: Boolean(currentVideoTrack())
    });

    updateLocalPreview();
  }

  async function shareScreen() {
    if (screenStreamRef.current) {
      await stopScreenSharing();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false
      });

      screenStreamRef.current = stream;
      setScreenOn(true);

      const track = stream.getVideoTracks()[0];

      track.onended = () => {
        if (screenStreamRef.current === stream) {
          stopScreenSharing();
        }
      };

      await replaceAllTracks("video", track);

      socketRef.current?.emit("camera-state", {
        roomId: activeRoomRef.current,
        cameraOn: true
      });

      updateLocalPreview();
    } catch (error) {
      console.error("Screen sharing cancelled/error:", error);
    }
  }

  function joinMeeting() {
    const cleanName = name.trim();
    const cleanRoomId = roomId.trim();

    if (!cleanName || !cleanRoomId) {
      alert("Please enter your name and Meeting ID.");
      return;
    }

    socketRef.current?.disconnect();
    closeAllPeers();

    roomReadyRef.current = false;
    activeRoomRef.current = cleanRoomId;

    setMessages([]);
    setTranscripts([]);
    setMeetingSummary("");
    setSummaryError("");
    setParticipants([]);
    setChatError("");
    setStatus("Connecting...");

    const socket = io(SERVER_URL, {
      reconnection: true,
      timeout: 10000
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      setStatus("Joining meeting...");

      socket.emit(
        "join-room",
        { roomId: cleanRoomId, name: cleanName },
        response => {
          if (!response?.ok) {
            roomReadyRef.current = false;
            setStatus("Could not join room");
            setChatError(
              response?.error || "Unable to join the meeting room."
            );
            return;
          }

          roomReadyRef.current = true;
          setStatus("Connected");
          setChatError("");

          setParticipants(current => [
            { id: socket.id, name: cleanName },
            ...current.filter(person => person.id !== socket.id)
          ]);
        }
      );
    });

    socket.on("connected", data => {
      setMessages(current => [
        ...current,
        {
          id: `welcome-${socket.id}`,
          sender: "IntellMeet",
          message: data.message,
          time: new Date().toLocaleTimeString()
        }
      ]);
    });

    socket.on("user-joined", data => {
      setParticipants(current =>
        current.some(person => person.id === data.socketId)
          ? current
          : [
              ...current,
              {
                id: data.socketId,
                name: data.name || "Participant"
              }
            ]
      );

      setRemoteCameraStates(old => ({
        ...old,
        [data.socketId]: Boolean(data.cameraOn)
      }));
    });

    socket.on("camera-state", data => {
      if (!data?.socketId) return;

      setRemoteCameraStates(old => ({
        ...old,
        [data.socketId]: Boolean(data.cameraOn)
      }));
    });

    socket.on("existing-participants", data => {
      const existing = Array.isArray(data) ? data : [];

      setRemoteCameraStates(old => {
        const next = { ...old };

        existing.forEach(person => {
          next[person.socketId] = Boolean(person.cameraOn);
        });

        return next;
      });

      setParticipants(current => {
        const self = {
          id: socket.id,
          name: cleanName
        };

        const others = existing.map(person => ({
          id: person.socketId,
          name: person.name || "Participant"
        }));

        return [
          self,
          ...others.filter(
            (person, index) =>
              person.id !== self.id &&
              others.findIndex(item => item.id === person.id) === index
          )
        ];
      });

      existing.forEach(person => makeOffer(person.socketId));
    });

    // RECEIVE TRANSCRIPTS FROM OTHER PARTICIPANTS
    socket.on("transcript-segment", data => {
      if (!data?.segment) return;

      setTranscripts(old =>
        old.some(item => item.id === data.segment.id)
          ? old
          : [...old, data.segment]
      );
    });

    socket.on("webrtc-offer", async data => {
      if (!data?.from || !data?.sdp) return;

      try {
        const peer = createPeer(data.from);

        await peer.setRemoteDescription(
          new RTCSessionDescription(data.sdp)
        );

        const remoteTransceivers = peer.getTransceivers();

        remoteTransceivers.forEach(transceiver => {
          transceiver.direction = "sendrecv";
        });

        const videoTransceiver = remoteTransceivers.find(
          item => item.receiver?.track?.kind === "video"
        );

        const audioTransceiver = remoteTransceivers.find(
          item => item.receiver?.track?.kind === "audio"
        );

        const localVideoTrack = currentVideoTrack();
        const localAudioTrack =
          micStreamRef.current?.getAudioTracks()[0] || null;

        if (videoTransceiver) {
          await videoTransceiver.sender.replaceTrack(localVideoTrack);
        }

        if (audioTransceiver) {
          await audioTransceiver.sender.replaceTrack(localAudioTrack);
        }

        await flushIce(data.from, peer);

        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);

        socket.emit("webrtc-answer", {
          roomId: cleanRoomId,
          targetSocketId: data.from,
          sdp: peer.localDescription
        });
      } catch (error) {
        console.error("Answer creation error:", error);
      }
    });

    socket.on("webrtc-answer", async data => {
      const peer = peersRef.current.get(data?.from);
      if (!peer || !data?.sdp) return;

      try {
        await peer.setRemoteDescription(
          new RTCSessionDescription(data.sdp)
        );

        await flushIce(data.from, peer);
      } catch (error) {
        console.error("Answer error:", error);
      }
    });

    socket.on("webrtc-ice-candidate", async data => {
      if (!data?.from || !data?.candidate) return;

      const peer = peersRef.current.get(data.from);

      if (!peer?.remoteDescription) {
        const queue = pendingIceRef.current.get(data.from) || [];
        queue.push(data.candidate);
        pendingIceRef.current.set(data.from, queue);
        return;
      }

      try {
        await peer.addIceCandidate(data.candidate);
      } catch (error) {
        console.error("ICE candidate error:", error);
      }
    });

    socket.on("user-left", data => {
      removePeer(data.socketId);

      setParticipants(current =>
        current.filter(person => person.id !== data.socketId)
      );
    });

    socket.on("chat-message", data => {
      setMessages(current =>
        data.id && current.some(item => item.id === data.id)
          ? current
          : [...current, data]
      );

      setChatError("");
    });

    socket.on("disconnect", reason => {
      roomReadyRef.current = false;
      closeAllPeers();
      setParticipants([]);
      setRemoteStreams({});
      setRemoteCameraStates({});
      setStatus("Disconnected");

      console.warn("Socket disconnected:", reason);
    });

    socket.on("connect_error", error => {
      roomReadyRef.current = false;
      setStatus("Connection failed");
      setChatError(
        "Unable to connect to the backend. Please try again."
      );

      console.error("Socket connection error:", error.message);
    });

    setJoined(true);
  }

  function sendMessage(event) {
    event.preventDefault();

    const cleanMessage = message.trim();
    const socket = socketRef.current;

    if (!cleanMessage) return;

    if (!socket?.connected) {
      setChatError("Socket is not connected. Please reconnect.");
      return;
    }

    if (!roomReadyRef.current) {
      setChatError("Joining the meeting room. Please wait a moment.");
      return;
    }

    setChatError("");

    socket.emit(
      "chat-message",
      {
        roomId: activeRoomRef.current,
        message: cleanMessage
      },
      response => {
        if (!response?.ok) {
          setChatError(
            response?.error ||
              "Unable to send the message. Please try again."
          );
          return;
        }

        setMessage("");
      }
    );
  }

  function leaveMeeting() {
    stopTranscription();

    roomReadyRef.current = false;
    activeRoomRef.current = "";

    socketRef.current?.disconnect();
    socketRef.current = null;

    closeAllPeers();

    stopStream(cameraStreamRef);
    stopStream(micStreamRef);
    stopStream(screenStreamRef);

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraOn(false);
    setMicOn(false);
    setScreenOn(false);
    setJoined(false);
    setStatus("Not connected");
    setParticipants([]);
    setRemoteStreams({});
    setRemoteCameraStates({});
    setMessages([]);
    setTranscripts([]);
    setMessage("");
    setChatError("");
    setMeetingSummary("");
    setSummaryError("");
  }

  useEffect(() => {
    return () => {
      transcriptionActiveRef.current = false;
      recognitionRef.current?.stop();

      socketRef.current?.disconnect();

      for (const peer of peersRef.current.values()) {
        peer.close();
      }

      [
        cameraStreamRef,
        micStreamRef,
        screenStreamRef
      ].forEach(ref =>
        ref.current?.getTracks().forEach(track => track.stop())
      );
    };
  }, []);

  if (!joined) {
    return (
      <main className="join-page">
        <section className="join-card">
          <div className="brand-icon">
            <Video size={30} />
          </div>

          <p className="eyebrow">AI-POWERED COLLABORATION</p>

          <h1>
            Welcome to <span>IntellMeet</span>
          </h1>

          <p className="muted">
            Meet, collaborate, and turn conversations into action.
          </p>

          <label htmlFor="participant-name">Your name</label>

          <input
            id="participant-name"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="Enter your name"
          />

          <label htmlFor="meeting-id">Meeting ID</label>

          <input
            id="meeting-id"
            value={roomId}
            onChange={event => setRoomId(event.target.value)}
            placeholder="e.g. meeting-101"
          />

          <button
            className="primary full"
            onClick={joinMeeting}
          >
            Join meeting <Video size={18} />
          </button>

          <p className="hint">
            Backend: {status} · localhost:5000
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="meeting-page">
      <header className="topbar">
        <div className="brand-icon small">
          <Video size={22} />
        </div>

        <strong>IntellMeet</strong>

        <span className="room-label">
          Room: {roomId}
        </span>

        <span
          className={`connection ${
            status === "Connected" ? "online" : ""
          }`}
        >
          ● {status}
        </span>
      </header>

      <div className="meeting-layout">
        <section className="stage">
          <div className="video-grid">
            <article className="video-tile">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  display:
                    cameraOn || screenOn ? "block" : "none"
                }}
              />

              {!cameraOn && !screenOn && (
                <div className="avatar">
                  {name.trim().charAt(0).toUpperCase() || "N"}
                </div>
              )}

              <span className="participant-name">
                {name} (You)
              </span>

              <span className="tile-status">
                {micOn ? <Mic size={14} /> : <MicOff size={14} />}
              </span>
            </article>

            {participants
              .filter(person => person.id !== socketRef.current?.id)
              .map(person => (
                <RemoteVideo
                  key={person.id}
                  name={person.name}
                  stream={remoteStreams[person.id]}
                  cameraEnabled={
                    remoteCameraStates[person.id] ?? false
                  }
                />
              ))}
          </div>

          {/* LIVE TRANSCRIPTION PANEL */}
          <section style={{
            background: "#172033",
            color: "white",
            padding: "15px",
            borderRadius: "10px",
            marginTop: "15px"
          }}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px"
            }}>
              <h3>Live Meeting Transcript</h3>

              <button
                className="primary"
                onClick={
                  isTranscribing
                    ? stopTranscription
                    : startTranscription
                }
              >
                {isTranscribing
                  ? "Stop Transcription"
                  : "Start Transcription"}
              </button>
            </div>

            <div style={{
              maxHeight: "180px",
              overflowY: "auto",
              marginTop: "10px"
            }}>
              {transcripts.length === 0 ? (
                <p>
                  Click Start Transcription and start speaking.
                </p>
              ) : (
                transcripts.map(item => (
                  <p key={item.id}>
                    <strong>{item.sender}:</strong>{" "}
                    {item.message}
                    <small style={{
                      marginLeft: "8px",
                      opacity: 0.7
                    }}>
                      {item.time}
                    </small>
                  </p>
                ))
              )}
            </div>
          </section>

          {/* AI MEETING SUMMARY PANEL */}
          <section style={{
            background: "#172033",
            color: "white",
            padding: "15px",
            borderRadius: "10px",
            marginTop: "15px"
          }}>
            <h3>AI Meeting Summary</h3>

            <button
              className="primary"
              onClick={generateMeetingSummary}
              disabled={
                isGeneratingSummary || transcripts.length === 0
              }
            >
              {isGeneratingSummary
                ? "Generating Summary..."
                : "Generate AI Summary"}
            </button>

            {summaryError && (
              <p style={{
                color: "#ff7777",
                marginTop: "10px"
              }}>
                {summaryError}
              </p>
            )}

            {meetingSummary && (
              <div style={{
                marginTop: "15px",
                padding: "12px",
                background: "#243149",
                borderRadius: "8px",
                whiteSpace: "pre-wrap",
                lineHeight: "1.6"
              }}>
                <h4>Meeting Results</h4>
                {meetingSummary}
              </div>
            )}
          </section>

          <div className="controls">
            <button
              className={`control ${micOn ? "active" : "off"}`}
              onClick={toggleMic}
              title="Microphone"
              aria-label="Toggle microphone"
            >
              {micOn ? <Mic /> : <MicOff />}
            </button>

            <button
              className={`control ${cameraOn ? "active" : "off"}`}
              onClick={toggleCamera}
              title="Camera"
              aria-label="Toggle camera"
            >
              {cameraOn ? <Video /> : <VideoOff />}
            </button>

            <button
              className={`control ${screenOn ? "off" : "active"}`}
              onClick={shareScreen}
              title={
                screenOn
                  ? "Stop screen sharing"
                  : "Share screen"
              }
              aria-label="Toggle screen sharing"
            >
              <MonitorUp />
            </button>

            <button
              className={`control ${chatOpen ? "active" : ""}`}
              onClick={() => setChatOpen(open => !open)}
              title="Chat"
              aria-label="Toggle chat"
            >
              <MessageCircle />
            </button>

            <button
              className="control active"
              title="Participants"
              aria-label={`Participants: ${participants.length}`}
            >
              <Users />
              <span>{participants.length}</span>
            </button>

            <button
              className="control leave"
              onClick={leaveMeeting}
              title="Leave meeting"
              aria-label="Leave meeting"
            >
              <PhoneOff />
            </button>
          </div>

          <p className="footnote">
            IntellMeet prototype · WebRTC video/audio,
            real-time chat and speech transcription
          </p>
        </section>

        {chatOpen && (
          <aside className="chat-panel">
            <h2>
              <MessageCircle size={19} /> Meeting chat
            </h2>

            <div className="chat-messages">
              {messages.map((item, index) => (
                <div
                  className="chat-message"
                  key={
                    item.id ||
                    `${index}-${item.time}-${item.sender}`
                  }
                >
                  <strong>{item.sender}</strong>
                  <p>{item.message}</p>
                  <small>{item.time}</small>
                </div>
              ))}
            </div>

            {chatError && (
              <p role="alert" className="chat-error">
                {chatError}
              </p>
            )}

            <form
              className="chat-form"
              onSubmit={sendMessage}
            >
              <input
                value={message}
                onChange={event => setMessage(event.target.value)}
                placeholder="Write a message..."
                aria-label="Write a chat message"
              />

              <button
                className="primary send"
                aria-label="Send message"
                type="submit"
                disabled={!message.trim()}
              >
                <Send size={17} />
              </button>
            </form>
          </aside>
        )}
      </div>
    </main>
  );
}

export default App;
