import mongoose from 'mongoose';

export interface IInventory extends mongoose.Document {
  user_id: mongoose.Types.ObjectId;
  name: string;
  category: string;
  stock_status?: 'stable' | 'low' | 'out';
  quantity: number;
  originalQuantity: number;
  unit: string;
  purchaseDate?: Date;
  expiryDate?: Date;
  isGift: boolean;
  totalValue?: number;
  originalValue?: number;
  wallet_id?: mongoose.Types.ObjectId;
  walletName?: string;
  transaction_id?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const InventorySchema = new mongoose.Schema<IInventory>({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  category: { type: String, required: true },
  stock_status: { type: String, enum: ['stable', 'low', 'out'], default: 'stable' },
  quantity: { type: Number, required: true, min: 0 },
  originalQuantity: { type: Number, required: true, min: 0 },
  unit: { type: String, required: true },
  purchaseDate: { type: Date },
  expiryDate: { type: Date },
  isGift: { type: Boolean, default: false },
  totalValue: { type: Number },
  originalValue: { type: Number },
  wallet_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet' },
  walletName: { type: String },
  transaction_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' }
}, { timestamps: true });

InventorySchema.index({ user_id: 1, createdAt: -1 });
InventorySchema.index({ user_id: 1, quantity: 1 });
InventorySchema.index({ user_id: 1, expiryDate: 1 });

if (process.env.NODE_ENV !== 'production' && mongoose.models.Inventory) {
  delete mongoose.models.Inventory;
}
export default mongoose.models.Inventory || mongoose.model<IInventory>('Inventory', InventorySchema);
