import mongoose from 'mongoose';

const meetingSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Meeting title is required'],
      trim: true,
      maxlength: [100, 'Title cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
      default: '',
    },
    host: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Meeting host is required'],
    },
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    meetingCode: {
      type: String,
      required: [true, 'Meeting code is required'],
      unique: true,
      trim: true,
      lowercase: true,
    },
    scheduledAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: {
        values: ['scheduled', 'live', 'ended'],
        message: '{VALUE} is not a valid meeting status',
      },
      default: 'scheduled',
    },
    startedAt: {
      type: Date,
    },
    endedAt: {
      type: Date,
    },

    // Transcript data (select: false ensures raw transcripts are never loaded in standard queries)
    transcript: {
      type: String,
      maxlength: [100000, 'Transcript cannot exceed 100,000 characters'],
      select: false,
    },
    transcriptUpdatedAt: {
      type: Date,
    },
    transcriptSource: {
      type: String,
      enum: {
        values: ['paste', 'upload'],
        message: '{VALUE} is not a valid transcript source',
      },
    },

    // AI generated meeting summary and structured takeaways
    summary: {
      text: {
        type: String,
        default: '',
      },
      keyPoints: {
        type: [String],
        default: [],
      },
      decisions: {
        type: [String],
        default: [],
      },
      generatedAt: {
        type: Date,
      },
      provider: {
        type: String,
      },
      model: {
        type: String,
      },
    },

    // Extracted action items with user reference resolution
    actionItems: [
      {
        text: {
          type: String,
          required: [true, 'Action item text is required'],
          trim: true,
        },
        assigneeName: {
          type: String,
          default: null,
          trim: true,
        },
        assignee: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          default: null,
        },
        priority: {
          type: String,
          enum: {
            values: ['low', 'medium', 'high'],
            message: '{VALUE} is not a valid priority',
          },
          default: 'medium',
        },
        dueDate: {
          type: Date,
          default: null,
        },
        taskId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Task',
          default: null,
        },
      },
    ],

    // AI generation execution status and concurrency locks
    aiStatus: {
      type: String,
      enum: {
        values: ['idle', 'processing', 'done', 'failed'],
        message: '{VALUE} is not a valid AI status',
      },
      default: 'idle',
    },
    aiError: {
      type: String,
      default: null,
    },
    aiStartedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast lookup on user dashboard and participant queries
meetingSchema.index({ host: 1 });
meetingSchema.index({ participants: 1 });

const Meeting = mongoose.model('Meeting', meetingSchema);

export default Meeting;
