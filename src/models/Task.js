import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: [true, 'Associated meeting is required'],
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      maxlength: [150, 'Task title cannot exceed 150 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Task description cannot exceed 1000 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: {
        values: ['todo', 'doing', 'done'],
        message: '{VALUE} is not a valid task status',
      },
      default: 'todo',
    },
    priority: {
      type: String,
      enum: {
        values: ['low', 'medium', 'high'],
        message: '{VALUE} is not a valid task priority',
      },
      default: 'medium',
    },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Task creator is required'],
    },
    dueDate: {
      type: Date,
      default: null,
    },
    order: {
      type: Number,
      default: 0,
    },
    source: {
      type: String,
      enum: {
        values: ['manual', 'ai'],
        message: '{VALUE} is not a valid task source',
      },
      default: 'manual',
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for column re-ordering and user dashboard filtering
taskSchema.index({ meeting: 1, status: 1, order: 1 });
taskSchema.index({ assignee: 1, createdAt: -1 });

const Task = mongoose.model('Task', taskSchema);

export default Task;
