
const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const connectDB = require("./config/db");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Backend health-check route
app.get("/", (req, res) => {
    res.send("IntellMeet Backend is Running 🚀");
});

// Socket.io connection
io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);

    // Send welcome message
    socket.emit("connected", {
        message: "Welcome to IntellMeet!"
    });

    // Join a meeting room
    socket.on("join-room", (roomId) => {
        if (typeof roomId !== "string" || !roomId.trim()) {
            return;
        }

        socket.join(roomId);

        console.log(
            `Client ${socket.id} joined room: ${roomId}`
        );

        // Notify other members in this room
        socket.to(roomId).emit("user-joined", {
            socketId: socket.id
        });
    });

    // Real-time chat
    socket.on("chat-message", (data) => {
        if (!data || typeof data !== "object") {
            return;
        }

        const { roomId, message, sender } = data;

        if (
            typeof roomId !== "string" ||
            typeof message !== "string" ||
            !roomId.trim() ||
            !message.trim()
        ) {
            return;
        }

        // Only broadcast to users who joined this room
        if (!socket.rooms.has(roomId)) {
            console.log("Chat rejected: client has not joined room");
            return;
        }

        const chatData = {
            sender:
                typeof sender === "string" && sender.trim()
                    ? sender.trim()
                    : "Anonymous",
            message: message.trim(),
            time: new Date().toLocaleTimeString()
        };

        // Send message to all room members, including sender
        io.to(roomId).emit("chat-message", chatData);

        console.log(
            `Chat in ${roomId}: ${chatData.sender}: ${chatData.message}`
        );
    });

    // Disconnect
    socket.on("disconnect", () => {
        console.log("Client disconnected:", socket.id);
    });
});

// Start backend after MongoDB connects
connectDB()
    .then(() => {
        server.listen(PORT, () => {
            console.log(
                `Server running on http://localhost:${PORT}`
            );
        });
    })
    .catch((error) => {
        console.error("Startup failed:", error.message);
    });
