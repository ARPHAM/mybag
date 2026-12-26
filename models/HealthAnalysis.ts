import mongoose from 'mongoose';

export interface IHealthShoppingRecommendation {
  item: string;
  reason: string;
  priority?: 'high' | 'medium';
}

export interface IHealthMetricsSnapshot {
  avg_calo: number;
  avg_protein: number;
  avg_fat: number;
  avg_carbs: number;
  avg_sugar: number;
  home_meal_ratio: number;
  late_night_meals: number;
  logged_days: number;
  prev_week_avg_calo?: number | null;
}

export interface IHealthAnalysis extends mongoose.Document {
  user_id: mongoose.Types.ObjectId;
  analysis_text: string;
  strengths?: string[];
  weaknesses?: string[];
  shopping_recommendations?: IHealthShoppingRecommendation[];
  metrics_snapshot?: IHealthMetricsSnapshot;
  analyzed_at: Date;
  start_date: Date;
  end_date: Date;
}

const HealthAnalysisSchema = new mongoose.Schema<IHealthAnalysis>({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  analysis_text: { type: String, required: true },
  strengths: [{ type: String }],
  weaknesses: [{ type: String }],
  shopping_recommendations: [{
    item: { type: String, required: true },
    reason: { type: String, required: true },
    priority: { type: String, enum: ['high', 'medium'], default: 'medium' }
  }],
  metrics_snapshot: {
    avg_calo: { type: Number },
    avg_protein: { type: Number },
    avg_fat: { type: Number },
    avg_carbs: { type: Number },
    avg_sugar: { type: Number },
    home_meal_ratio: { type: Number },
    late_night_meals: { type: Number },
    logged_days: { type: Number },
    prev_week_avg_calo: { type: Number, default: null }
  },
  analyzed_at: { type: Date, required: true, default: Date.now },
  start_date: { type: Date, required: true },
  end_date: { type: Date, required: true }
});

HealthAnalysisSchema.index({ user_id: 1, analyzed_at: -1 });

if (process.env.NODE_ENV !== 'production' && mongoose.models.HealthAnalysis) {
  delete mongoose.models.HealthAnalysis;
}

export default mongoose.models.HealthAnalysis || mongoose.model<IHealthAnalysis>('HealthAnalysis', HealthAnalysisSchema);
