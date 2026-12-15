export interface Task {
  _id: string;
  title: string;
  description?: string;
  quest_rank: string;
  status: string;
  due_date: string;
  is_daily?: boolean;
  streak?: number;
  last_completed_date?: string;
}
