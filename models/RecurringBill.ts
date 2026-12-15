import mongoose from 'mongoose';

export interface IRecurringBill extends mongoose.Document {
  user_id: mongoose.Types.ObjectId;
  name: string;
  type: 'expense' | 'income';
  amount: number;
  category: string;
  wallet_id?: mongoose.Types.ObjectId;
  day_of_month: number;
  last_paid_month?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const RecurringBillSchema = new mongoose.Schema<IRecurringBill>({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: ['expense', 'income'], required: true, default: 'expense' },
  amount: { type: Number, required: true, min: [1, 'Số tiền phải lớn hơn 0'] },
  category: { type: String, default: 'housing' },
  wallet_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet' },
  day_of_month: { type: Number, required: true, min: 1, max: 31, default: 1 },
  last_paid_month: { type: String },
  active: { type: Boolean, default: true },
}, { timestamps: true });

RecurringBillSchema.index({ user_id: 1, active: 1, day_of_month: 1 });

export default mongoose.models.RecurringBill || mongoose.model<IRecurringBill>('RecurringBill', RecurringBillSchema);
