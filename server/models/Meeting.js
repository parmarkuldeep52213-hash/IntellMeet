
const mongoose = require("mongoose");

const meetingSchema = new mongoose.Schema(
    {
        roomId: {
            type: String,
            required: true,
            index: true,
            trim: true
        },

        participants: [
            {
                name: {
                    type: String,
                    trim: true
                }
            }
        ],

        transcript: [
            {
                sender: {
                    type: String,
                    default: "Participant"
                },
                message: {
                    type: String,
                    required: true
                },
                time: {
                    type: String
                }
            }
        ],

        summary: {
            type: String,
            default: ""
        },

        status: {
            type: String,
            enum: ["active", "completed"],
            default: "active"
        },

        startedAt: {
            type: Date,
            default: Date.now
        },

        endedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("Meeting", meetingSchema);
