import mongoose from 'mongoose';

export interface IUser extends mongoose.Document {
  username: string;
  email: string;
  password_hash: string;
  avatar_url?: string;
  level: number;
  current_exp: number;
  max_hp: number;
  current_hp: number;
  max_mp: number;
  current_mp: number;
  height: number;
  last_active_at: Date;
  last_hp_mp_update: Date;
  ai_daily_buff?: string;
  refresh_tokens?: string[];
  today_task_exp?: number;
  last_task_exp_date?: string;
  custom_wallpapers?: {
    desktop?: string;
    mobile?: string;
    overlay_dim?: number;
  };
  theme_color?: string;
  font_scale?: 'normal' | 'large' | 'xlarge';
  yui_nickname?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new mongoose.Schema<IUser>({
  username: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password_hash: { type: String, required: true },
  avatar_url: { type: String, required: false },
  level: { type: Number, required: true, default: 1 },
  current_exp: { type: Number, required: true, default: 0 },
  max_hp: { type: Number, required: true, default: 1200 },
  current_hp: { type: Number, required: true, default: 1200 },
  max_mp: { type: Number, required: true, default: 500 },
  current_mp: { type: Number, required: true, default: 500 },
  height: { type: Number, required: true, default: 170 },
  last_active_at: { type: Date, required: true, default: Date.now },
  last_hp_mp_update: { type: Date, required: true, default: Date.now },
  ai_daily_buff: { type: String },
  refresh_tokens: { type: [String], default: [] },
  today_task_exp: { type: Number, default: 0 },
  last_task_exp_date: { type: String, default: '' },
  custom_wallpapers: {
    desktop: { type: String, default: '' },
    mobile: { type: String, default: '' },
    overlay_dim: { type: Number, default: 0.6 },
  },
  theme_color: { type: String, default: 'cyan' },
  font_scale: { type: String, enum: ['normal', 'large', 'xlarge'], default: 'normal' },
  yui_nickname: { type: String, default: 'Papa' },
}, { timestamps: true });

if (mongoose.models.User && (!mongoose.models.User.schema.path('theme_color') || !mongoose.models.User.schema.path('font_scale') || !mongoose.models.User.schema.path('yui_nickname'))) {
  delete mongoose.models.User;
}

export default mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
