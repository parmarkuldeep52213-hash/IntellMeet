
require("dotenv").config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const connectDB = require("./config/db");

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

// Ollama local AI configuration
const OLLAMA_URL = "http://127.0.0.1:11434/api/generate";
const OLLAMA_MODEL = "llama3.2";

// CORS configuration
const isAllowedOrigin = (origin) => {
    if (!origin) return true;

    try {
        const url = new URL(origin);
        const isHttp = url.protocol === "http:";
        const isDevPort = ["5173", "5174"].includes(url.port);
        const host = url.hostname;

        const isLocalHost = [
            "localhost",
            "127.0.0.1"
        ].includes(host);

        const isPrivateIPv4 =
            /^10\.(\d{1,3}\.){2}\d{1,3}$/.test(host) ||
            /^192\.168\.(\d{1,3})\.\d{1,3}$/.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\.(\d{1,3})\.\d{1,3}$/.test(host);

        return isHttp && isDevPort &&
            (isLocalHost || isPrivateIPv4);

    } catch {
        return false;
    }
};

const corsOptions = {
    origin(origin, callback) {
        if (isAllowedOrigin(origin)) {
            return callback(null, true);
        }

        return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    methods: ["GET", "POST"],
    credentials: true
};

app.use(cors(corsOptions));
app.use(express.json({ limit: "1mb" }));

// Socket.IO setup
const io = new Server(server, {
    cors: corsOptions,
    transports: ["websocket", "polling"]
});

// Backend health check
app.get("/", (req, res) => {
    res.send("IntellMeet Backend is Running");
});

// ========================================
// OLLAMA AI MEETING SUMMARY API
// ========================================

app.post("/api/meeting-summary", async (req, res) => {
    try {
        const { transcript } = req.body;

        if (
            typeof transcript !== "string" ||
            !transcript.trim()
        ) {
            return res.status(400).json({
                success: false,
                error: "Meeting transcript is required"
            });
        }

        if (transcript.length > 20000) {
            return res.status(400).json({
                success: false,
                error: "Transcript is too long"
            });
        }

        const prompt = `
You are an AI meeting assistant.

Analyze the following meeting transcript.

Provide the following sections:

1. MEETING SUMMARY
Write a short and clear summary.

2. KEY DISCUSSION POINTS
List the important topics discussed.

3. ACTION ITEMS
Mention tasks, responsible persons and deadlines
only if they are explicitly mentioned.

4. IMPORTANT DECISIONS
List the decisions made during the meeting.

Do not invent information.
If information is missing, write "Not specified".
Keep the response professional and structured.

MEETING TRANSCRIPT:
${transcript}
`;

        console.log("Generating meeting summary using Ollama...");

        const ollamaResponse = await fetch(OLLAMA_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: OLLAMA_MODEL,
                prompt: prompt,
                stream: false,
                keep_alive: "5m",
                options: {
                    temperature: 0.2,
                    num_ctx: 2048
                }
            })
        });

        if (!ollamaResponse.ok) {
            const errorText = await ollamaResponse.text();

            throw new Error(
                `Ollama API Error (${ollamaResponse.status}): ${errorText}`
            );
        }

        const data = await ollamaResponse.json();

        const summary = data.response;

        if (!summary || !summary.trim()) {
            throw new Error("Ollama returned an empty summary");
        }

        console.log("Meeting summary generated successfully!");

        return res.json({
            success: true,
            summary: summary.trim()
        });

    } catch (error) {
        console.error("Ollama Summary Error:", error.message);

        if (
            error.cause?.code === "ECONNREFUSED" ||
            error.message.includes("ECONNREFUSED")
        ) {
            return res.status(503).json({
                success: false,
                error: "Ollama is not running. Please start Ollama and try again."
            });
        }

        return res.status(500).json({
            success: false,
            error: error.name === "TypeError"
                ? "Cannot connect to Ollama. Check whether Ollama is running."
                : error.message || "Failed to generate meeting summary"
        });
    }
});

// ========================================
// SOCKET.IO CONNECTION
// ========================================

io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);

    socket.emit("connected", {
        message: "Welcome to IntellMeet!"
    });

    // JOIN ROOM
    socket.on("join-room", async (data, acknowledge) => {
        const reply = (result) => {
            if (typeof acknowledge === "function") {
                acknowledge(result);
            }
        };

        try {
            const roomId =
                typeof data === "string"
                    ? data.trim()
                    : typeof data?.roomId === "string"
                    ? data.roomId.trim()
                    : "";

            const name =
                typeof data?.name === "string" && data.name.trim()
                    ? data.name.trim()
                    : "Participant";

            if (!roomId) {
                reply({
                    ok: false,
                    error: "Meeting ID is required."
                });
                return;
            }

            if (
                socket.data.roomId === roomId &&
                socket.rooms.has(roomId)
            ) {
                reply({ ok: true, roomId });
                return;
            }

            const previousRoom = socket.data.roomId;

            if (previousRoom) {
                socket.to(previousRoom).emit("user-left", {
                    socketId: socket.id,
                    name: socket.data.name || "Participant"
                });

                await socket.leave(previousRoom);
            }

            socket.data.roomId = roomId;
            socket.data.name = name;

            await socket.join(roomId);

            const participant = {
                socketId: socket.id,
                name
            };

            socket.to(roomId).emit("user-joined", participant);

            const existingParticipants =
                [...io.sockets.sockets.values()]
                    .filter(member =>
                        member.id !== socket.id &&
                        member.rooms.has(roomId)
                    )
                    .map(member => ({
                        socketId: member.id,
                        name: member.data.name || "Participant"
                    }));

            socket.emit(
                "existing-participants",
                existingParticipants
            );

            console.log(`${name} joined room: ${roomId}`);

            reply({ ok: true, roomId });

        } catch (error) {
            console.error("Join room error:", error);

            reply({
                ok: false,
                error: "Could not join meeting room."
            });
        }
    });

    // CHAT MESSAGE
    socket.on("chat-message", (data, acknowledge) => {
        const reply = (result) => {
            if (typeof acknowledge === "function") {
                acknowledge(result);
            }
        };

        try {
            if (!data || typeof data !== "object") {
                reply({
                    ok: false,
                    error: "Invalid message data."
                });
                return;
            }

            const roomId =
                typeof data.roomId === "string"
                    ? data.roomId.trim()
                    : "";

            const message =
                typeof data.message === "string"
                    ? data.message.trim()
                    : "";

            if (!roomId || !message) {
                reply({
                    ok: false,
                    error: "Room ID and message are required."
                });
                return;
            }

            if (
                socket.data.roomId !== roomId ||
                !socket.rooms.has(roomId)
            ) {
                reply({
                    ok: false,
                    error: "You have not joined this meeting room."
                });
                return;
            }

            const chatData = {
                id: `${socket.id}-${Date.now()}`,
                sender: socket.data.name || "Participant",
                message,
                time: new Date().toLocaleTimeString()
            };

            io.to(roomId).emit("chat-message", chatData);

            console.log(
                `Chat in ${roomId}: ${chatData.sender}: ${message}`
            );

            reply({ ok: true });

        } catch (error) {
            console.error("Chat error:", error);

            reply({
                ok: false,
                error: "Could not send message."
            });
        }
    });

    // SPEECH-TO-TEXT TRANSCRIPT RELAY
    socket.on("transcript-segment", (data) => {
        try {
            const roomId = data?.roomId;
            const segment = data?.segment;

            if (
                !roomId ||
                socket.data.roomId !== roomId ||
                !socket.rooms.has(roomId) ||
                typeof segment?.message !== "string"
            ) {
                return;
            }

            const message = segment.message.trim();

            if (!message || message.length > 2000) {
                return;
            }

            const transcriptData = {
                segment: {
                    id: segment.id,
                    sender: socket.data.name || "Participant",
                    message,
                    time: new Date().toLocaleTimeString()
                }
            };

            io.to(roomId).emit(
                "transcript-segment",
                transcriptData
            );

            console.log(
                `Transcript in ${roomId}: ${transcriptData.segment.sender}: ${message}`
            );

        } catch (error) {
            console.error("Transcript relay error:", error);
        }
    });

    // WEBRTC SIGNALING
    [
        "webrtc-offer",
        "webrtc-answer",
        "webrtc-ice-candidate"
    ].forEach((eventName) => {

        socket.on(eventName, (data) => {
            try {
                const roomId = data?.roomId;
                const targetSocketId = data?.targetSocketId;

                if (
                    !roomId ||
                    !targetSocketId ||
                    socket.data.roomId !== roomId ||
                    !socket.rooms.has(roomId)
                ) {
                    console.warn(
                        "Rejected signaling event:",
                        eventName
                    );
                    return;
                }

                const targetSocket =
                    io.sockets.sockets.get(targetSocketId);

                if (
                    !targetSocket ||
                    !targetSocket.rooms.has(roomId)
                ) {
                    console.warn(
                        "Signaling target is not in the room:",
                        targetSocketId
                    );
                    return;
                }

                io.to(targetSocketId).emit(eventName, {
                    ...data,
                    from: socket.id
                });

                console.log(
                    `${eventName} relayed: ${socket.id} -> ${targetSocketId}`
                );

            } catch (error) {
                console.error(
                    "WebRTC signaling error:",
                    error
                );
            }
        });
    });

    // DISCONNECT
    socket.on("disconnect", (reason) => {
        const roomId = socket.data.roomId;
        const name = socket.data.name || "Participant";

        console.log(`${name} disconnected: ${reason}`);

        if (roomId) {
            socket.to(roomId).emit("user-left", {
                socketId: socket.id,
                name
            });
        }
    });
});

// ========================================
// DATABASE CONNECTION AND SERVER START
// ========================================

connectDB()
    .then(() => {

        server.on("error", (error) => {
            console.error("Server error:", error.message);
        });

        server.listen(PORT, "0.0.0.0", () => {
            console.log(
                `IntellMeet backend running on port ${PORT}`
            );

            console.log(
                "Listening on localhost and local network interfaces"
            );

            console.log(
                `AI Summary Model: Ollama (${OLLAMA_MODEL})`
            );
        });

    })
    .catch((error) => {
        console.error("Startup failed:", error);
    });

