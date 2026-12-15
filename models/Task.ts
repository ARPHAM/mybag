import mongoose from 'mongoose';

export interface ITask extends mongoose.Document {
  user_id: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  quest_rank: 'S' | 'A' | 'B' | 'C' | 'D';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE';
  due_date: Date;
  completed_at?: Date;
  mp_penalty_applied: boolean;
  mp_rewarded?: number;
  exp_rewarded?: number;
  is_daily?: boolean;
  streak?: number;
  last_completed_date?: string;
  createdAt: Date;
  updatedAt: Date;
}

const TaskSchema = new mongoose.Schema<ITask>({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true },
  description: { type: String },
  quest_rank: { 
    type: String, 
    enum: ['S', 'A', 'B', 'C', 'D'], 
    required: true, 
    default: 'C' 
  },
  status: { 
    type: String, 
    enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE'], 
    required: true, 
    default: 'PENDING' 
  },
  due_date: { type: Date, required: true },
  completed_at: { type: Date },
  mp_penalty_applied: { type: Boolean, required: true, default: false },
  mp_rewarded: { type: Number, default: 0 },
  exp_rewarded: { type: Number, default: 0 },
  is_daily: { type: Boolean, default: false },
  streak: { type: Number, default: 0 },
  last_completed_date: { type: String },
}, { timestamps: true });

TaskSchema.index({ user_id: 1, status: 1, due_date: 1 });
TaskSchema.index({ user_id: 1, createdAt: -1 });

export default mongoose.models.Task || mongoose.model<ITask>('Task', TaskSchema);
