
const { io } = require("socket.io-client");

const socket = io("http://localhost:5000", {
    reconnection: false,
    timeout: 5000
});

const roomId = "meeting-101";
const sender = process.argv[2] || "User";

socket.on("connect", () => {
    console.log(`${sender} connected:`, socket.id);

    // Join meeting room first
    socket.emit("join-room", roomId);

    // Send a test message after joining
    setTimeout(() => {
        if (!socket.connected) {
            return;
        }

        socket.emit("chat-message", {
            roomId,
            sender,
            message: `Hello from ${sender}!`
        });

        console.log(`${sender} sent a chat message.`);
    }, 1000);
});

socket.on("connected", (data) => {
    console.log(data.message);
});

socket.on("user-joined", (data) => {
    console.log("Another user joined:", data.socketId);
});

socket.on("chat-message", (data) => {
    console.log(
        `[${data.time}] ${data.sender}: ${data.message}`
    );
});

socket.on("connect_error", (error) => {
    console.log("Connection error:", error.message);
});

// Keep client alive for 30 seconds
setTimeout(() => {
    socket.disconnect();
    process.exit(0);
}, 30000);

