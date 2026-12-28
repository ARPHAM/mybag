import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import User from '@/models/User';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import Debt from '@/models/Debt';
import Budget from '@/models/Budget';
import Inventory from '@/models/Inventory';
import Task from '@/models/Task';
import CalendarEvent from '@/models/CalendarEvent';
import MealLog from '@/models/MealLog';
import ShoppingItem from '@/models/ShoppingItem';
import WeightLog from '@/models/WeightLog';
import Recipe from '@/models/Recipe';
import HealthAnalysis from '@/models/HealthAnalysis';
import { generateContentWithFallback } from '@/lib/ai';
import { getExpandedCalendarEvents, formatVnDateTime, formatVnDateOnly, getVnDayOfWeek } from '@/lib/calendarHelper';
import { convertQtyToInventoryUnit, getCanonicalUnit } from '@/lib/unitHelper';
import { syncUserTasksStatus } from '@/lib/taskHelper';
import {
  formatVnClockString,
  formatVnDisplayTime,
  formatVnIsoString,
  getVnDateStr,
  parseVnDateTime,
  normalizeToVnIso
} from '@/lib/vnTime';

// =========================================================================
// 1. TYPES & CONTRACTS
// =========================================================================

export type YuiDataScope =
  | 'all'
  | 'calendar'
  | 'tasks'
  | 'finances'
  | 'inventory_recipes'
  | 'meals_nutrition'
  | 'weight_health'
  | 'shopping'
  | 'general_chat';

export interface YuiQueryParams {
  calendar?: {
    date_start?: string;
    date_end?: string;
    target_date_label?: string;
  };
  meals?: {
    date_start?: string;
    date_end?: string;
    target_date_label?: string;
  };
  finances?: {
    wallet_keyword?: string;
    category?: string;
    debt_person?: string;
    keyword?: string;
  };
  inventory_recipes?: {
    recipe_name?: string;
    need_recipe_instructions?: boolean;
    explicit_recipe_request?: boolean;
    is_shopping_advice?: boolean;
    inventory_keyword?: string;
    only_expiring?: boolean;
  };
  tasks?: {
    status?: 'PENDING' | 'OVERDUE' | 'COMPLETED' | 'ALL_ACTIVE';
    quest_rank?: 'S' | 'A' | 'B' | 'C' | 'D';
  };
}

export interface FastDetectionResult {
  scopes: YuiDataScope[];
  params: YuiQueryParams;
  lang: 'vi' | 'en';
}

export interface YuiProactiveAlert {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  category: 'budget' | 'inventory' | 'task' | 'debt' | 'calendar' | 'wallet';
  title: string;
  detail: string;
  suggestedPrompt: string;
}

export interface YuiPlanResult {
  summary: string;
  reply: string;
  actions: any[];
  replaces_previous_plan?: boolean;
}

type YuiActionRecord = Record<string, unknown> & { actionType?: string };

// =========================================================================
// 2. LANGUAGE & TEXT UTILITIES
// =========================================================================

/**
 * Phát hiện ngôn ngữ của câu hỏi (Ưu tiên: tiếng Việt nếu có dấu/từ khoá VN, tiếng Anh nếu thuần EN).
 */
export function detectQueryLanguage(text: string, clientLang: 'vi' | 'en' = 'vi'): 'vi' | 'en' {
  if (!text || typeof text !== 'string') return clientLang;

  // 1. Có dấu thanh / ký tự đặc thù tiếng Việt
  const hasVnDiacritics = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text);
  if (hasVnDiacritics) return 'vi';

  // 2. Từ khóa tiếng Việt phổ biến không dấu
  const vnCommonWords = /\b(hom nay|ngay mai|hom qua|tuan nay|tuan sau|thang nay|tien|dong|nghin|trieu|an|uong|mua|ban|no|vay|kho|tu lanh|nhiem vu|lich|hen|hop|can nang|chieu cao|giup toi|cho toi|nhe|nha|khong|chua)\b/i;
  if (vnCommonWords.test(text)) return 'vi';

  // 3. Từ khóa tiếng Anh phổ biến
  const enCommonWords = /\b(the|is|are|was|were|spent|spend|cost|bought|buy|today|tomorrow|yesterday|tonight|breakfast|lunch|dinner|meal|meeting|task|deadline|schedule|weigh|weight|dollar|cash|pantry|fridge|recipe|please|help|add|cancel|remind|borrow|lend|debt|give|status|summary|what|how)\b/i;
  if (enCommonWords.test(text)) return 'en';

  return clientLang;
}

/**
 * Loại bỏ từ ngữ chỉ thời gian tương đối (cả tiếng Việt lẫn tiếng Anh)
 * khỏi tên món ăn, tiêu đề nhiệm vụ, lịch trình, ghi chú.
 */
export function cleanTemporalWords(text: string): string {
  if (!text) return '';
  return text
    // Tiếng Việt
    .replace(/\b(sáng|trưa|chiều|tối|đêm)\s+(nay|qua|kia|hôm nay|hôm qua)\b/gi, '')
    .replace(/\b(hôm nay|hôm qua|hôm kia|ngày mai|ngày mốt|chiều mai|sáng mai|tối mai|mai)\b/gi, '')
    .replace(/\b(vừa ăn|vừa uống|mới ăn|mới uống|vừa mới|vừa mua|mới mua|vừa xong|mới xong|hồi nãy|lúc nãy)\b/gi, '')
    .replace(/\b(buổi\s+(sáng|trưa|chiều|tối|đêm))\b/gi, '')
    .replace(/\b(bữa\s+(sáng|trưa|tối|đêm))\b/gi, '')
    // Tiếng Anh
    .replace(/\b(this\s+(morning|afternoon|evening|night|week|month|year))\b/gi, '')
    .replace(/\b(today|yesterday|tomorrow|tonight)\b/gi, '')
    .replace(/\b(just\s+)?(bought|ate|had|cooked|drank|finished|now)\b/gi, '')
    .replace(/\b(earlier|later|last\s+(night|week|month))\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function capitalizeFirst(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Chuẩn hóa mô tả giao dịch/hành động: loại bỏ các từ rườm rà, thủ tục,
 * đưa về dạng ngắn gọn súc tích (2-5 từ) như ghi chép sổ tay cá nhân.
 * Ví dụ: "Đổi tiền mặt theo yêu cầu của em Tú" -> "Em Tú đổi tiền"
 *        "Chuyển tiền theo yêu cầu của anh Nam" -> "Chuyển tiền anh Nam"
 */
export function cleanActionDescription(text: string): string {
  if (!text) return '';
  let cleaned = cleanTemporalWords(text);

  // Mẫu "Đổi tiền (mặt) theo yêu cầu của [tên]" / "Đổi tiền cho/giúp/hộ [tên]" / "Đổi tiền do [tên] muốn đổi" -> "[tên] đổi tiền"
  const doiTienMatch = cleaned.match(/(?:đổi\s+tiền(?:\s+mặt)?|rút\s+tiền(?:\s+mặt)?)\s+(?:theo\s+(?:yêu\s+cầu|lời|đề\s+nghị)\s+của|cho|giúp|hộ|(?:do|vì)\s+([a-zA-ZÀ-ỹ0-9\s]+?)\s+(?:muốn|cần|nhờ))\s*([a-zA-ZÀ-ỹ0-9\s]*)/i);
  if (doiTienMatch) {
    const person = (doiTienMatch[1] || doiTienMatch[2] || '').trim();
    if (person) return capitalizeFirst(`${person} đổi tiền`);
  }

  // Loại bỏ các tiền tố / cụm từ rườm rà
  cleaned = cleaned
    .replace(/\b(?:theo\s+(?:yêu\s+cầu|đề\s+nghị|lời(?:\s+dặn)?)\s+của)\s+/gi, '')
    .replace(/\b(?:thực\s+hiện\s+giao\s+dịch(?:\s+chuyển\s+khoản)?(?:\s+cho)?)\s+/gi, '')
    .replace(/\b(?:khoản\s+tiền\s+dành\s+cho|khoản\s+chi\s+cho|khoản\s+tiền)\s+/gi, '')
    .replace(/\b(?:để\s+phục\s+vụ\s+cho\s+mục\s+đích)\s+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return capitalizeFirst(cleaned);
}

export function normalizeVietnamese(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .trim();
}

/**
 * Trích xuất JSON an toàn tuyệt đối từ phản hồi của LLM.
 */
export function extractJsonFromAiResponse(raw: string, lang: 'vi' | 'en' = 'vi', nickname: string = 'Papa'): any {
  const nick = (nickname || 'Papa').trim() || 'Papa';
  const fallbackSummary = lang === 'en' ? 'Yui reply' : 'Yui trả lời';
  const fallbackGreeting = lang === 'en'
    ? `Yui is here, ${nick}! How can I help you today?`
    : `Dạ Yui đây ạ! ${nick} cần Yui hỗ trợ gì thế ạ?`;

  if (!raw || typeof raw !== 'string') {
    return {
      summary: fallbackSummary,
      reply: fallbackGreeting,
      actions: []
    };
  }

  const cleaned = raw.trim();

  const tryParse = (str: string) => {
    try {
      return JSON.parse(str);
    } catch {
      try {
        const sanitized = str.replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(sanitized);
      } catch {
        return null;
      }
    }
  };

  // 1. Parse trực tiếp
  const direct = tryParse(cleaned);
  if (direct) return direct;

  // 2. Khối ```json ... ``` hoặc ``` ... ```
  const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (codeBlockMatch) {
    const fromBlock = tryParse(codeBlockMatch[1].trim());
    if (fromBlock) return fromBlock;
  }

  // 3. Cặp ngoặc nhọn { ... } ngoài cùng
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    const fromBrace = tryParse(cleaned.substring(firstBrace, lastBrace + 1));
    if (fromBrace) return fromBrace;
  }

  // 4. Cặp ngoặc vuông [ ... ] ngoài cùng
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
    const fromBracket = tryParse(cleaned.substring(firstBracket, lastBracket + 1));
    if (fromBracket) return fromBracket;
  }

  // 5. Fallback văn bản hội thoại
  const cleanReply = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return {
    summary: fallbackSummary,
    reply: cleanReply || fallbackGreeting,
    actions: []
  };
}

// =========================================================================
// 3. DATE & TIME UTILITIES
// =========================================================================

export function computeVnPeriodBounds(now: Date = new Date()) {
  const vnFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const todayVnStr = vnFormatter.format(now);
  const currentMonthStr = todayVnStr.slice(0, 7);
  const [curYear, curMonthNum] = currentMonthStr.split('-').map(Number);
  const prevYear = curMonthNum === 1 ? curYear - 1 : curYear;
  const prevMonthNum = curMonthNum === 1 ? 12 : curMonthNum - 1;
  const prevMonthStr = `${prevYear}-${String(prevMonthNum).padStart(2, '0')}`;

  const monthStart = new Date(`${currentMonthStr}-01T00:00:00+07:00`);
  const prevMonthStart = new Date(`${prevMonthStr}-01T00:00:00+07:00`);

  const todayStart = new Date(`${todayVnStr}T00:00:00+07:00`);
  const todayEnd = new Date(`${todayVnStr}T23:59:59.999+07:00`);
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);

  const vnDay = getVnDayOfWeek(todayStart);
  const daysSinceMonday = vnDay === 0 ? 6 : vnDay - 1;
  const thisMondayStart = new Date(todayStart.getTime() - daysSinceMonday * 86400000);
  const thisSundayEnd = new Date(thisMondayStart.getTime() + 7 * 86400000 - 1);
  const prevWeekStart = new Date(thisMondayStart.getTime() - 7 * 86400000);
  const nextMondayStart = new Date(thisMondayStart.getTime() + 7 * 86400000);
  const nextSundayEnd = new Date(nextMondayStart.getTime() + 7 * 86400000 - 1);

  const sevenDaysAgoStart = new Date(todayStart.getTime() - 6 * 86400000);
  const threeDaysLater = new Date(now.getTime() + 3 * 86400000);
  const thirtyDaysLater = new Date(now.getTime() + 30 * 86400000);

  return {
    todayVnStr,
    currentMonthStr,
    prevMonthStr,
    monthStart,
    prevMonthStart,
    todayStart,
    todayEnd,
    yesterdayStart,
    thisMondayStart,
    thisSundayEnd,
    prevWeekStart,
    nextMondayStart,
    nextSundayEnd,
    sevenDaysAgoStart,
    threeDaysLater,
    thirtyDaysLater
  };
}

/**
 * Phân giải thời gian tự nhiên đa ngôn ngữ (Tiếng Việt & Tiếng Anh).
 */
export function resolveVnDateExpression(text: string, now: Date = new Date()): {
  label: string;
  start: Date;
  end: Date;
} | null {
  const nt = normalizeVietnamese(text);
  const bounds = computeVnPeriodBounds(now);
  const isNextWeek = /\b(tuan toi|tuan sau|next week)\b/.test(nt);

  // Hôm nay / Today
  if (/\b(hom nay|today|tonight)\b/.test(nt)) {
    return { label: 'Hôm nay', start: bounds.todayStart, end: bounds.todayEnd };
  }

  // Ngày mai / Tomorrow
  if (/\b(ngay mai|mai|tomorrow)\b/.test(nt)) {
    const s = new Date(bounds.todayStart.getTime() + 86400000);
    const e = new Date(s.getTime() + 86400000 - 1);
    return { label: 'Ngày mai', start: s, end: e };
  }

  // Ngày kia / Day after tomorrow
  if (/\b(ngay kia|mot|day after tomorrow)\b/.test(nt)) {
    const s = new Date(bounds.todayStart.getTime() + 2 * 86400000);
    const e = new Date(s.getTime() + 86400000 - 1);
    return { label: 'Ngày kia', start: s, end: e };
  }

  // Hôm qua / Yesterday
  if (/\b(hom qua|yesterday)\b/.test(nt)) {
    const s = bounds.yesterdayStart;
    const e = new Date(s.getTime() + 86400000 - 1);
    return { label: 'Hôm qua', start: s, end: e };
  }

  // Cuối tuần / Weekend
  if (/\b(cuoi tuan|weekend)\b/.test(nt)) {
    const baseMon = isNextWeek ? bounds.nextMondayStart : bounds.thisMondayStart;
    const satStart = new Date(baseMon.getTime() + 5 * 86400000);
    const sunEnd = new Date(baseMon.getTime() + 7 * 86400000 - 1);
    return { label: isNextWeek ? 'Cuối tuần sau' : 'Cuối tuần này', start: satStart, end: sunEnd };
  }

  // Các ngày trong tuần
  const daysMap: { regex: RegExp; dayIdx: number; name: string }[] = [
    { regex: /\b(chu nhat|cn|sunday)\b/, dayIdx: 0, name: 'Chủ Nhật' },
    { regex: /\b(thu 7|thu bay|t7|saturday)\b/, dayIdx: 6, name: 'Thứ Bảy' },
    { regex: /\b(thu 6|thu sau|t6|friday)\b/, dayIdx: 5, name: 'Thứ Sáu' },
    { regex: /\b(thu 5|thu nam|t5|thursday)\b/, dayIdx: 4, name: 'Thứ Năm' },
    { regex: /\b(thu 4|thu tu|t4|wednesday)\b/, dayIdx: 3, name: 'Thứ Tư' },
    { regex: /\b(thu 3|thu ba|t3|tuesday)\b/, dayIdx: 2, name: 'Thứ Ba' },
    { regex: /\b(thu 2|thu hai|t2|monday)\b/, dayIdx: 1, name: 'Thứ Hai' }
  ];

  for (const d of daysMap) {
    if (d.regex.test(nt)) {
      const offset = d.dayIdx === 0 ? 6 : d.dayIdx - 1;
      const baseMon = isNextWeek ? bounds.nextMondayStart : bounds.thisMondayStart;
      const s = new Date(baseMon.getTime() + offset * 86400000);
      const e = new Date(s.getTime() + 86400000 - 1);
      return {
        label: `${d.name}${isNextWeek ? ' tuần tới' : ' tuần này'} (${formatVnDateOnly(s)})`,
        start: s,
        end: e
      };
    }
  }

  // Tuần tới / Next week
  if (/\b(tuan toi|tuan sau|next week)\b/.test(nt)) {
    return { label: 'Tuần tới', start: bounds.nextMondayStart, end: bounds.nextSundayEnd };
  }

  // Tuần này / This week
  if (/\b(tuan nay|this week)\b/.test(nt)) {
    return { label: 'Tuần này', start: bounds.thisMondayStart, end: bounds.thisSundayEnd };
  }

  // Tháng này / This month (chuẩn múi giờ VN +07:00)
  if (/\b(thang nay|this month)\b/.test(nt)) {
    const [y, m] = bounds.currentMonthStr.split('-').map(Number);
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const endOfMonth = new Date(new Date(`${nextY}-${String(nextM).padStart(2, '0')}-01T00:00:00+07:00`).getTime() - 1);
    return { label: 'Tháng này', start: bounds.monthStart, end: endOfMonth };
  }

  // Tháng trước / Last month (chuẩn múi giờ VN +07:00)
  if (/\b(thang truoc|last month)\b/.test(nt)) {
    const endOfPrev = new Date(bounds.monthStart.getTime() - 1);
    return { label: 'Tháng trước', start: bounds.prevMonthStart, end: endOfPrev };
  }

  return null;
}

// =========================================================================
// 4. PROACTIVE BRIEFING (0 TOKENS)
// =========================================================================

export async function getYuiProactiveBriefing(userId: string, lang: 'vi' | 'en' = 'vi', now: Date = new Date()) {
  await dbConnect();
  const isEn = lang === 'en';
  const bounds = computeVnPeriodBounds(now);
  const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  await syncUserTasksStatus(userId, now);

  const [
    userDoc,
    wallets,
    budgets,
    monthExpenses,
    expiringInventory,
    overdueTasks,
    dueSoonTasks,
    dueDebts,
    upcomingTodayEvents
  ] = await Promise.all([
    User.findById(userId).select('yui_nickname').lean(),
    Wallet.find({ user_id: userId }).lean(),
    Budget.find({ user_id: userId, month: bounds.currentMonthStr }).lean(),
    Transaction.find({ user_id: userId, type: 'expense', date: { $gte: bounds.monthStart } }).select('amount category').lean(),
    Inventory.find({
      user_id: userId,
      quantity: { $gt: 0 },
      expiryDate: { $ne: null, $lte: bounds.threeDaysLater }
    }).sort({ expiryDate: 1 }).limit(10).lean(),
    Task.find({ user_id: userId, status: 'OVERDUE' }).sort({ due_date: 1 }).limit(10).lean(),
    Task.find({
      user_id: userId,
      status: { $in: ['PENDING', 'IN_PROGRESS'] },
      due_date: { $gte: now, $lte: next24h }
    }).sort({ due_date: 1 }).limit(10).lean(),
    Debt.find({
      user_id: userId,
      status: { $ne: 'paid' },
      dueDate: { $ne: null, $lte: bounds.threeDaysLater }
    }).sort({ dueDate: 1 }).limit(5).lean(),
    getExpandedCalendarEvents(userId, now, bounds.todayEnd)
  ]);

  const yuiNickname = String((userDoc as any)?.yui_nickname || 'Papa').trim() || 'Papa';
  const alerts: YuiProactiveAlert[] = [];

  // 1. Cảnh báo ngân sách
  const spentByCategory: Record<string, number> = {};
  (monthExpenses as any[]).forEach((tx) => {
    const cat = tx.category || 'other';
    spentByCategory[cat] = (spentByCategory[cat] || 0) + (tx.amount || 0);
  });

  (budgets as any[]).forEach((b) => {
    if (!b.limit || b.limit <= 0) return;
    const spent = spentByCategory[b.category] || 0;
    const ratio = spent / b.limit;
    if (ratio >= 0.8) {
      const pct = Math.round(ratio * 100);
      const isExceeded = ratio > 1;
      const isExactLimit = ratio === 1;
      alerts.push({
        id: `budget-${b._id.toString()}`,
        severity: isExceeded ? 'danger' : 'warning',
        category: 'budget',
        title: isEn
          ? (isExceeded ? `Exceeded budget: ${b.name} (${pct}%)` : isExactLimit ? `Reached budget limit: ${b.name} (100%)` : `Near budget limit: ${b.name} (${pct}%)`)
          : (isExceeded ? `Vượt ngân sách ${b.name} (${pct}%)` : isExactLimit ? `Đã chạm 100% ngân sách ${b.name}` : `Sắp chạm ngân sách ${b.name} (${pct}%)`),
        detail: isEn
          ? `Spent ${spent.toLocaleString('en-US')} VND / ${b.limit.toLocaleString('en-US')} VND`
          : `Đã chi ${spent.toLocaleString('vi-VN')}đ / ${b.limit.toLocaleString('vi-VN')}đ trong tháng này`,
        suggestedPrompt: isEn
          ? `View ${b.name} spending details for this month`
          : `Xem chi tiết chi tiêu ${b.name} tháng này và so sánh với tháng trước`
      });
    }
  });

  // 2. Đồ sắp hết hạn (tách rõ đã quá hạn vs sắp hết hạn 1–3 ngày)
  if ((expiringInventory as any[]).length > 0) {
    const items = expiringInventory as any[];
    const expiredItems = items.filter((i) => new Date(i.expiryDate) < now);
    const soonItems = items.filter((i) => new Date(i.expiryDate) >= now);
    const hasExpired = expiredItems.length > 0;
    const fmtDmy = (d: Date | string) => {
      const iso = getVnDateStr(d);
      const [y, m, day] = iso.split('-');
      return y && m && day ? `${day}/${m}/${y}` : iso;
    };
    const preview = items.slice(0, 3).map((i) => `${i.name} (${fmtDmy(i.expiryDate)})`).join(', ');
    const titleParts: string[] = [];
    if (expiredItems.length > 0) {
      titleParts.push(isEn ? `${expiredItems.length} expired` : `${expiredItems.length} món quá hạn`);
    }
    if (soonItems.length > 0) {
      titleParts.push(isEn ? `${soonItems.length} expiring soon` : `${soonItems.length} món sắp hết hạn`);
    }
    alerts.push({
      id: 'inventory-expiring',
      severity: hasExpired ? 'danger' : 'warning',
      category: 'inventory',
      title: isEn
        ? `Pantry alert: ${titleParts.join(' · ')}`
        : `Tủ lạnh: ${titleParts.join(' · ')}`,
      detail: preview + (items.length > 3 ? (isEn ? ` and ${items.length - 3} more` : ` và ${items.length - 3} món khác`) : ''),
      suggestedPrompt: isEn
        ? 'What is expiring soon in the pantry? Suggest recipes to cook right away'
        : 'Kho đồ có gì sắp hết hạn? Gợi ý món nấu ngay từ các nguyên liệu đó'
    });
  }

  // 3. Quests SAO quá hạn hoặc sắp tới hạn
  if ((overdueTasks as any[]).length > 0 || (dueSoonTasks as any[]).length > 0) {
    const ovCount = (overdueTasks as any[]).length;
    const soonCount = (dueSoonTasks as any[]).length;
    const parts: string[] = [];
    if (ovCount > 0) parts.push(isEn ? `${ovCount} overdue task${ovCount > 1 ? 's' : ''}` : `${ovCount} việc quá hạn`);
    if (soonCount > 0) parts.push(isEn ? `${soonCount} task${soonCount > 1 ? 's' : ''} due in 24h` : `${soonCount} việc hạn trong 24h`);
    const sampleTitle = (overdueTasks[0] as any)?.title || (dueSoonTasks[0] as any)?.title || '';
    alerts.push({
      id: 'tasks-urgent',
      severity: ovCount > 0 ? 'danger' : 'warning',
      category: 'task',
      title: parts.join(' · '),
      detail: sampleTitle
        ? (isEn ? `Priority: "${sampleTitle}"` : `Ưu tiên: "${sampleTitle}"`)
        : (isEn ? 'Resolve soon to prevent MP loss' : 'Cần xử lý sớm để không mất MP'),
      suggestedPrompt: ovCount >= 3
        ? (isEn ? 'Review overdue quests and suggest which to complete or reschedule' : `Xem các quest quá hạn và gợi ý ưu tiên làm trước hoặc dời hạn giúp ${yuiNickname}`)
        : ovCount > 0
          ? (isEn ? 'View overdue quests and what to prioritize?' : 'Xem các quest quá hạn và nên làm gì trước?')
          : (isEn ? 'Any quests to complete today?' : 'Hôm nay có quest nào cần làm?')
    });
  }

  // 4. Khoản nợ tới hạn
  if ((dueDebts as any[]).length > 0) {
    const firstDebt = dueDebts[0] as any;
    const hasPastDue = new Date(firstDebt.dueDate) < now;
    const dueIso = firstDebt.dueDate ? getVnDateStr(firstDebt.dueDate) : null;
    const dueStr = dueIso ? (() => { const [y, m, d] = dueIso.split('-'); return y && m && d ? `${d}/${m}/${y}` : dueIso; })() : null;
    alerts.push({
      id: `debt-${firstDebt._id.toString()}`,
      severity: hasPastDue ? 'danger' : 'warning',
      category: 'debt',
      title: isEn
        ? `${(dueDebts as any[]).length} unsettled debt${(dueDebts as any[]).length > 1 ? 's' : ''} near due date`
        : `${(dueDebts as any[]).length} khoản nợ ${hasPastDue ? 'đã/sắp tới hạn' : 'sắp tới hạn'}`,
      detail: isEn
        ? `${firstDebt.type === 'lent' ? 'Collect from' : 'Pay to'} ${firstDebt.personName}: ${(firstDebt.remainingAmount || 0).toLocaleString('en-US')} VND${dueStr ? ` (Due: ${dueStr})` : ''}`
        : `${firstDebt.type === 'lent' ? 'Thu của' : 'Trả cho'} ${firstDebt.personName}: ${(firstDebt.remainingAmount || 0).toLocaleString('vi-VN')}đ${dueStr ? ` (Hạn: ${dueStr})` : ''}`,
      suggestedPrompt: isEn ? 'Check unsettled debts' : 'Kiểm tra các khoản nợ chưa trả hiện tại'
    });
  }

  // 5. Lịch hẹn hôm nay
  const nowMs = now.getTime();
  const futureToday = (upcomingTodayEvents as any[]).filter((e) => new Date(e.start_time).getTime() > nowMs);
  if (futureToday.length > 0) {
    const nextEv = futureToday[0];
    alerts.push({
      id: `cal-${nextEv._id.toString()}`,
      severity: 'info',
      category: 'calendar',
      title: isEn
        ? `${futureToday.length} upcoming event${futureToday.length > 1 ? 's' : ''} today`
        : `Hôm nay còn ${futureToday.length} lịch hẹn sắp tới`,
      detail: `${nextEv.title} (${formatVnDisplayTime(nextEv.start_time)} - ${formatVnDisplayTime(nextEv.end_time)})`,
      suggestedPrompt: isEn ? `What is on my schedule today, ${yuiNickname}?` : `Lịch trình hôm nay của ${yuiNickname} có gì?`
    });
  }

  // 6. Cảnh báo ví chi tiêu sắp cạn tiền khi ví chính còn dư (v1.5)
  const walletList = (wallets as any[]) || [];
  if (walletList.length >= 2) {
    const richest = [...walletList].sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0))[0];
    const lowWallets = walletList.filter(
      (w) =>
        String(w._id) !== String(richest?._id) &&
        (Number(w.balance) || 0) < 100000 &&
        (Number(richest?.balance) || 0) >= 500000
    );
    if (lowWallets.length > 0 && richest) {
      const targetW = lowWallets.sort((a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0))[0];
      const bal = Math.max(0, Math.round(Number(targetW.balance) || 0));
      alerts.push({
        id: `wallet-low-${targetW._id.toString()}`,
        severity: bal <= 20000 ? 'warning' : 'info',
        category: 'wallet',
        title: isEn
          ? `Low balance: ${targetW.name} (${bal.toLocaleString('en-US')} VND)`
          : `Ví sắp cạn: ${targetW.name} (còn ${bal.toLocaleString('vi-VN')}đ)`,
        detail: isEn
          ? `${richest.name} has ${Math.round(Number(richest.balance) || 0).toLocaleString('en-US')} VND available to top up`
          : `${richest.name} còn ${Math.round(Number(richest.balance) || 0).toLocaleString('vi-VN')}đ — có thể nạp bù nhanh`,
        suggestedPrompt: isEn
          ? `Transfer 500k from ${richest.name} to ${targetW.name}`
          : `Chuyển 500k từ ${richest.name} sang ${targetW.name}`
      });
    }
  }

  return {
    userId,
    yuiNickname,
    wallets: walletList.map((w) => ({
      id: w._id.toString(),
      name: w.name,
      balance: w.balance
    })),
    alerts
  };
}

// =========================================================================
// 5. DYNAMIC CONTEXT BUILDER
// =========================================================================

export async function buildUserSystemContext(
  userId: string,
  scopes: YuiDataScope[] = ['all'],
  params: YuiQueryParams = {},
  now: Date = new Date()
) {
  const isAll = scopes.includes('all');
  const needCalendar = isAll || scopes.includes('calendar');
  const needTasks = isAll || scopes.includes('tasks');
  const needFinances = isAll || scopes.includes('finances');
  const needWallets = needFinances || isAll || scopes.includes('meals_nutrition') || scopes.includes('shopping');
  const needInventory = isAll || scopes.includes('inventory_recipes') || scopes.includes('meals_nutrition') || scopes.includes('shopping');
  const needMeals = isAll || scopes.includes('meals_nutrition') || scopes.includes('inventory_recipes');
  const needWeight = isAll || scopes.includes('weight_health');
  const needShopping = isAll || scopes.includes('shopping') || scopes.includes('inventory_recipes');

  const bounds = computeVnPeriodBounds(now);

  if (needTasks) {
    await syncUserTasksStatus(userId, now);
  }

  const hasSpecificCalendar = needCalendar && !!params?.calendar?.date_start && !!params?.calendar?.date_end;
  const calStart = hasSpecificCalendar ? new Date(params.calendar!.date_start!) : bounds.todayStart;
  const calEnd = hasSpecificCalendar ? new Date(params.calendar!.date_end!) : bounds.thirtyDaysLater;

  const hasSpecificMeals = needMeals && !!params?.meals?.date_start && !!params?.meals?.date_end;
  const mealStart = hasSpecificMeals ? new Date(params.meals!.date_start!) : bounds.todayStart;
  const mealEnd = hasSpecificMeals ? new Date(params.meals!.date_end!) : bounds.todayEnd;
  const mealQueryStart = new Date(Math.min(mealStart.getTime(), bounds.sevenDaysAgoStart.getTime()));
  const mealQueryEnd = new Date(Math.max(mealEnd.getTime(), bounds.todayEnd.getTime()));

  const financeKeyword = params?.finances?.keyword || params?.finances?.wallet_keyword;
  const keywordTxPromise = (needFinances && financeKeyword)
    ? Transaction.find({
        user_id: userId,
        $or: [
          { description: { $regex: financeKeyword, $options: 'i' } },
          { category: { $regex: financeKeyword, $options: 'i' } },
          { walletName: { $regex: financeKeyword, $options: 'i' } }
        ]
      }).sort({ date: -1, createdAt: -1 }).limit(20).lean()
    : Promise.resolve([]);

  const [
    user,
    wallets,
    twoMonthTx,
    recentTx,
    keywordTx,
    openDebts,
    budgets,
    inventoryItems,
    activeTasks,
    overdueTasks,
    recentCompletedTasks,
    expandedCalendarEvents,
    recurringCalendarTemplates,
    allWindowMeals,
    latestWeight,
    latestHealthAnalysis,
    shoppingItems,
    recipes
  ] = await Promise.all([
    User.findById(userId).lean(),
    needWallets ? Wallet.find({ user_id: userId }).lean() : Promise.resolve([]),
    needFinances ? Transaction.find({ user_id: userId, date: { $gte: bounds.prevMonthStart } }).select('amount type category date walletName').lean() : Promise.resolve([]),
    needFinances ? Transaction.find({ user_id: userId }).sort({ date: -1, createdAt: -1 }).limit(40).lean() : Promise.resolve([]),
    keywordTxPromise,
    needFinances ? Debt.find({ user_id: userId, status: { $ne: 'paid' } }).lean() : Promise.resolve([]),
    needFinances ? Budget.find({ user_id: userId, month: bounds.currentMonthStr }).lean() : Promise.resolve([]),
    needInventory ? Inventory.find({ user_id: userId }).sort({ quantity: -1, expiryDate: 1 }).limit(80).lean() : Promise.resolve([]),
    needTasks ? Task.find({ user_id: userId, status: { $in: ['PENDING', 'IN_PROGRESS'] } }).sort({ due_date: 1 }).lean() : Promise.resolve([]),
    needTasks ? Task.find({ user_id: userId, status: 'OVERDUE' }).sort({ due_date: 1 }).limit(10).lean() : Promise.resolve([]),
    needTasks ? Task.find({ user_id: userId, status: 'COMPLETED' }).sort({ completed_at: -1, updatedAt: -1 }).limit(5).lean() : Promise.resolve([]),
    needCalendar ? getExpandedCalendarEvents(userId, calStart, calEnd) : Promise.resolve([]),
    needCalendar ? CalendarEvent.find({
      user_id: userId,
      is_recurring: true,
      is_cancelled: { $ne: true },
      $or: [
        { recurrence_end: null },
        { recurrence_end: { $exists: false } },
        { recurrence_end: { $gte: calStart } }
      ]
    }).lean() : Promise.resolve([]),
    (needMeals || needWeight) ? MealLog.find({ user_id: userId, consumed_at: { $gte: mealQueryStart, $lte: mealQueryEnd } }).sort({ consumed_at: -1 }).lean() : Promise.resolve([]),
    (needWeight || needMeals) ? WeightLog.find({ user_id: userId }).sort({ date: -1 }).limit(30).lean() : Promise.resolve([]),
    (needWeight || needMeals || needShopping) ? HealthAnalysis.findOne({ user_id: userId }).sort({ analyzed_at: -1 }).lean() : Promise.resolve(null),
    needShopping ? ShoppingItem.find({ user_id: userId, checked: false }).limit(25).lean() : Promise.resolve([]),
    needInventory ? Recipe.find({ user_id: userId }).sort({ created_at: -1 }).select('name ingredients').limit(20).lean() : Promise.resolve([])
  ]);

  const heightCm = (user as any)?.height || 170;
  const weightLogsList = Array.isArray(latestWeight) ? (latestWeight as any[]) : [];
  const latestWeightKg = weightLogsList[0]?.weight || null;
  const oldestWeightIn30 = weightLogsList.length > 1 ? weightLogsList[weightLogsList.length - 1] : null;
  const weightDelta30 = (latestWeightKg !== null && oldestWeightIn30?.weight !== undefined)
    ? Number((latestWeightKg - oldestWeightIn30.weight).toFixed(1))
    : null;
  const bmi = latestWeightKg ? Number((latestWeightKg / ((heightCm / 100) ** 2)).toFixed(1)) : null;

  const context: Record<string, any> = {
    thong_tin_nhan_vat: {
      ten: (user as any)?.username || 'Papa',
      danh_xung_goi_nguoi_dung: (user as any)?.yui_nickname || 'Papa',
      level: (user as any)?.level || 1,
      hp: `${(user as any)?.current_hp || 0}/${(user as any)?.max_hp || 1200}`,
      mp: `${(user as any)?.current_mp || 0}/${(user as any)?.max_mp || 500}`,
      chieu_cao_cm: heightCm,
      ...(latestWeightKg ? { can_nang_kg: latestWeightKg, bmi } : {})
    }
  };

  if (needWallets || needFinances) {
    context.danh_sach_vi = (wallets as any[]).map(w => ({
      id: w._id.toString(),
      name: w.name,
      balance: w.balance
    }));
  }

  if (needFinances) {
    let monthIncome = 0;
    let monthExpense = 0;
    let prevMonthIncome = 0;
    let prevMonthExpense = 0;
    const expenseByCategory: Record<string, number> = {};
    const prevExpenseByCategory: Record<string, number> = {};

    (twoMonthTx as any[]).forEach(t => {
      const txTime = new Date(t.date).getTime();
      const amt = t.amount || 0;
      const cat = t.category || 'other';
      if (txTime >= bounds.monthStart.getTime()) {
        if (t.type === 'income') monthIncome += amt;
        else if (t.type === 'expense') {
          monthExpense += amt;
          expenseByCategory[cat] = (expenseByCategory[cat] || 0) + amt;
        }
      } else if (txTime >= bounds.prevMonthStart.getTime()) {
        if (t.type === 'income') prevMonthIncome += amt;
        else if (t.type === 'expense') {
          prevMonthExpense += amt;
          prevExpenseByCategory[cat] = (prevExpenseByCategory[cat] || 0) + amt;
        }
      }
    });

    context.tai_chinh = {
      thang_nam: bounds.currentMonthStr,
      tong_so_du: (wallets as any[]).reduce((s, w) => s + (w.balance || 0), 0),
      danh_sach_vi: context.danh_sach_vi,
      thang_hien_tai: {
        tong_thu: monthIncome,
        tong_chi: monthExpense,
        chi_theo_danh_muc: expenseByCategory
      },
      thang_truoc: {
        thang_nam: bounds.prevMonthStr,
        tong_thu: prevMonthIncome,
        tong_chi: prevMonthExpense,
        chi_theo_danh_muc: prevExpenseByCategory
      },
      tong_2_thang_gan_nhat: {
        tong_thu: monthIncome + prevMonthIncome,
        tong_chi: monthExpense + prevMonthExpense
      },
      ngan_sach_thang: (budgets as any[]).map(b => ({
        id: b._id.toString(),
        ten: b.name,
        danh_muc: b.category,
        han_muc: b.limit,
        da_chi: expenseByCategory[b.category] || 0
      })),
      giao_dich_moi_nhat: (recentTx as any[]).map(t => ({
        id: t._id.toString(),
        ngay: getVnDateStr(t.date),
        gio: formatVnDisplayTime(t.date),
        loai: t.type,
        so_tien: t.amount,
        danh_muc: t.category || null,
        mo_ta: t.description,
        vi: t.walletName,
        wallet_id: t.wallet_id?.toString() || null,
        to_wallet_id: t.to_wallet_id?.toString() || null
      })),
      ...(Array.isArray(keywordTx) && keywordTx.length > 0 ? {
        giao_dich_khop_tu_khoa: (keywordTx as any[]).map(t => ({
          id: t._id.toString(),
          ngay: getVnDateStr(t.date),
          gio: formatVnDisplayTime(t.date),
          loai: t.type,
          so_tien: t.amount,
          danh_muc: t.category || null,
          mo_ta: t.description,
          vi: t.walletName
        }))
      } : {}),
      so_no_chua_tra: (openDebts as any[]).map(d => ({
        id: d._id.toString(),
        nguoi: d.personName,
        loai: d.type,
        trang_thai: d.status,
        tong_no: d.totalAmount,
        con_lai: d.remainingAmount,
        han_tra: d.dueDate ? getVnDateStr(d.dueDate) : null
      }))
    };
  }

  if (needInventory) {
    // Giữ lại toàn bộ thực phẩm còn tồn kho (quantity > 0) VÀ toàn bộ gia vị (kể cả gia vị đang "out" có quantity = 0 để Yui luôn thấy ID khi Papa mua bổ sung & chỉnh trạng thái)
    const visibleInv = (inventoryItems as any[]).filter(
      item => (Number(item.quantity) || 0) > 0 || item.category === 'spices'
    );
    context.kho_do_va_cong_thuc = {
      kho_do_hien_co: visibleInv.map(i => {
        const isFreeOrGift = Boolean(i.isGift || !i.wallet_id);
        return {
          id: i._id.toString(),
          ten: i.name,
          so_luong: i.quantity,
          don_vi: i.unit,
          danh_muc: i.category,
          trang_thai: i.stock_status || (i.category === 'spices' ? ((Number(i.quantity) || 0) <= 0 ? 'out' : 'stable') : 'stable'),
          la_do_tang: Boolean(i.isGift),
          mien_phi: isFreeOrGift,
          gia_tri_uoc_tinh: isFreeOrGift ? 0 : Math.round(Number(i.totalValue) || 0),
          wallet_id: isFreeOrGift ? null : (i.wallet_id ? i.wallet_id.toString() : null),
          walletName: isFreeOrGift ? null : (i.walletName || null),
          han_su_dung: i.expiryDate ? getVnDateStr(i.expiryDate) : null
        };
      }),
      cong_thuc_nau_an: (recipes as any[]).map(r => ({
        id: r._id.toString(),
        ten: r.name,
        nguyen_lieu: r.ingredients || []
      }))
    };
  }

  if (needTasks) {
    context.nhiem_vu_quests = {
      qua_han: (overdueTasks as any[]).map(t => ({
        id: t._id.toString(),
        tieu_de: t.title,
        rank: t.quest_rank,
        trang_thai: t.status,
        han_chot: formatVnDateTime(t.due_date)
      })),
      can_lam_uu_tien: (activeTasks as any[]).map(t => ({
        id: t._id.toString(),
        tieu_de: t.title,
        rank: t.quest_rank,
        trang_thai: t.status,
        han_chot: formatVnDateTime(t.due_date)
      }))
    };
  }

  if (needCalendar) {
    const vnDayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    context.lich_trinh = {
      lich_lap_dinh_ky: (recurringCalendarTemplates as any[]).map(r => {
        const recType = r.recurrence_type || 'WEEKLY';
        const startDateStr = getVnDateStr(r.start_time);
        const [, mm, dd] = startDateStr.split('-');
        const baseObj: Record<string, any> = {
          id: r._id.toString(),
          tieu_de: r.title,
          kieu_lap: recType,
          gio: `${formatVnDisplayTime(r.start_time)} - ${formatVnDisplayTime(r.end_time)}`,
          bat_dau_tu: startDateStr,
          ket_thuc_lap: r.recurrence_end ? getVnDateStr(r.recurrence_end) : null
        };
        if (recType === 'DAILY' || recType === 'WEEKLY') {
          const days: number[] = recType === 'DAILY'
            ? [0, 1, 2, 3, 4, 5, 6]
            : (Array.isArray(r.recurrence_days) && r.recurrence_days.length > 0
                ? r.recurrence_days
                : [getVnDayOfWeek(new Date(r.start_time))]);
          baseObj.cac_thu_lap = days;
          baseObj.cac_thu_lap_ten = days.map(d => vnDayNames[d] || String(d)).join(', ');
        } else if (recType === 'MONTHLY') {
          baseObj.ngay_lap_hang_thang = `Ngày ${Number(dd)} hàng tháng`;
        } else if (recType === 'YEARLY') {
          baseObj.ngay_lap_hang_nam = `${dd}/${mm} hàng năm`;
        }
        return baseObj;
      }),
      danh_sach_su_kien: (expandedCalendarEvents as any[]).map(e => ({
        id: e._id.toString(),
        parent_event_id: e.parent_event_id ? e.parent_event_id.toString() : null,
        tieu_de: e.title,
        thu_va_ngay: formatVnDateOnly(e.start_time),
        thoi_gian: `${formatVnDisplayTime(e.start_time)} - ${formatVnDisplayTime(e.end_time)}`,
        start_iso: formatVnIsoString(e.start_time),
        end_iso: formatVnIsoString(e.end_time),
        ghi_chu: e.description || '',
        la_lich_lap: Boolean(e.is_recurring || e.parent_event_id)
      }))
    };
  }

  if (needMeals || needWeight) {
    const mealsArr = (allWindowMeals as any[]) || [];
    let sumCalo = 0, sumProtein = 0, sumFat = 0, sumCarbs = 0, sumSugar = 0;
    const distinctMealDays = new Set<string>();
    mealsArr.forEach(m => {
      sumCalo += Number(m.calo) || 0;
      sumProtein += Number(m.protein) || 0;
      sumFat += Number(m.fat) || 0;
      sumCarbs += Number(m.carbs) || 0;
      sumSugar += Number(m.sugar) || 0;
      if (m.consumed_at) distinctMealDays.add(getVnDateStr(m.consumed_at));
    });
    const activeDays = Math.max(1, distinctMealDays.size);

    context.suc_khoe_va_bua_an = {
      thong_ke_dinh_duong_7_ngay: {
        so_bua: mealsArr.length,
        so_ngay_ghi_nhan: distinctMealDays.size,
        tong_calo: Math.round(sumCalo),
        tb_calo_moi_ngay: Math.round(sumCalo / activeDays),
        tb_protein_g_moi_ngay: Math.round(sumProtein / activeDays),
        tb_fat_g_moi_ngay: Math.round(sumFat / activeDays),
        tb_carbs_g_moi_ngay: Math.round(sumCarbs / activeDays),
        tb_sugar_g_moi_ngay: Math.round(sumSugar / activeDays)
      },
      cac_bua_an_gan_nhat: mealsArr.slice(0, 15).map(m => ({
        id: m._id.toString(),
        mon: m.food_name,
        loai_bua: m.meal_tier,
        nguon: m.source || 'eat_out',
        calo: m.calo || 0,
        protein: m.protein || 0,
        fat: m.fat || 0,
        carbs: m.carbs || 0,
        sugar: m.sugar || 0,
        gia_tien: m.cost || 0,
        ngay: getVnDateStr(m.consumed_at),
        thoi_gian: formatVnDisplayTime(m.consumed_at)
      })),
      can_nang_gan_nhat_kg: latestWeightKg,
      ...(oldestWeightIn30 ? {
        can_nang_truoc_do_kg: oldestWeightIn30.weight,
        ngay_can_truoc_do: getVnDateStr(oldestWeightIn30.date),
        bien_dong_can_nang_kg: weightDelta30,
        so_lan_can_gan_day: weightLogsList.length
      } : {}),
      bmi
    };
  }

  if ((needMeals || needWeight || needShopping) && latestHealthAnalysis) {
    const ha = latestHealthAnalysis as any;
    const analyzedDateStr = ha.analyzed_at ? getVnDateStr(ha.analyzed_at) : null;
    const ageDays = ha.analyzed_at
      ? Math.max(0, Math.floor((now.getTime() - new Date(ha.analyzed_at).getTime()) / (24 * 60 * 60 * 1000)))
      : null;

    // Lọc bỏ các thực phẩm trong goi_y_mua_sam_dinh_duong nếu kho đồ hiện vẫn ĐANG CÒN tồn kho (tránh đề xuất mua trùng món vẫn còn như ức gà!)
    const activePantryNames = (inventoryItems as any[])
      .filter((it) => (Number(it.quantity) || 0) > 0 && it.stock_status !== 'out' && it.stock_status !== 'low')
      .map((it) => normalizeVietnamese(it.name || ''));
    const rawRecs = Array.isArray(ha.shopping_recommendations) ? ha.shopping_recommendations : [];
    const filteredNutritionRecs = rawRecs.filter((rec: any) => {
      const recNorm = normalizeVietnamese(rec?.item || '');
      if (!recNorm) return false;
      const recCore = recNorm.replace(/\b(phi le|tuoi|than|ba chi|nac|huu co|cp|khong duong|hat|qua|rau|cu)\b/g, '').trim();
      return !activePantryNames.some((pName) => {
        if (!pName) return false;
        if (pName.includes(recNorm) || recNorm.includes(pName)) return true;
        if (recCore.length >= 4 && pName.includes(recCore)) return true;
        return false;
      });
    });

    context.phan_tich_dinh_duong_gan_nhat = {
      ngay_phan_tich: analyzedDateStr,
      so_ngay_truoc: ageDays,
      diem_tot: Array.isArray(ha.strengths) ? ha.strengths : [],
      diem_can_khac_phuc: Array.isArray(ha.weaknesses) ? ha.weaknesses : [],
      goi_y_mua_sam_dinh_duong: filteredNutritionRecs,
      chi_so_tuan: ha.metrics_snapshot || null,
      tom_tat_phan_tich: typeof ha.analysis_text === 'string' ? ha.analysis_text.slice(0, 1200) : ''
    };
  }

  if (needShopping) {
    context.danh_sach_mua_sam_can_mua = (shoppingItems as any[]).map(s => ({
      id: s._id.toString(),
      ten: s.name,
      so_luong: s.quantity,
      don_vi: s.unit,
      danh_muc: s.category
    }));
  }

  return context;
}

// =========================================================================
// 6. MULTILINGUAL FAST SCOPE & PARAM EXTRACTION
// =========================================================================

export function detectFastScopesAndParams(text: string, now: Date = new Date()): FastDetectionResult | null {
  const lang = detectQueryLanguage(text);
  const nt = normalizeVietnamese(text);
  const scopes = new Set<YuiDataScope>();
  const params: YuiQueryParams = {};

  const dateRes = resolveVnDateExpression(text, now);

  // 1. Calendar
  const isCalendar = /\b(lich|hen|hop|su kien|thoi gian bieu|ranh|ban|meeting|schedule|calendar|event|busy|free|reschedule|postpone|cancel|appointment|dinh ky|lap lai|hang thang|mung|doi lich|nghi 1 buoi|nghi le|nghi lam|nghi tet|tam nghi|bo qua|recurring|skip|day off|holiday)\b/i.test(nt);
  if (isCalendar) {
    scopes.add('calendar');
    if (dateRes) {
      params.calendar = {
        date_start: dateRes.start.toISOString(),
        date_end: dateRes.end.toISOString(),
        target_date_label: dateRes.label
      };
    }
  }

  // 2. Tasks
  const isTask = /\b(nhiem vu|quest|task|todo|dl|deadline|han chot|qua han|overdue|hoan thanh|tich xong|nop xong|complete|done|finish|rank\s+[sabcd])\b/i.test(nt);
  if (isTask) {
    scopes.add('tasks');
  }

  // 3. Finances & Debts (bao gồm tiếng lóng tiền Việt: xị, lít, củ, lốp)
  const hasCurrency = /\b\d+(?:[.,]\d+)?\s*(k|tr|trieu|nghin|ngan|vnd|dong|d|xi|lit|cu|lop|bucks|\$|usd)\b/i.test(nt);
  const isFinance = hasCurrency || /\b(tien|vi|chi|tieu|thu|nap|rut|luong|giao dich|ck|bank|chuyen khoan|quet the|chot don|vay|no|muon|tra ho|doi no|tra no|ngan sach|han muc|so du|thang truoc|spend|spent|cost|paid|income|salary|transfer|debt|lend|borrow|budget|wallet|cash|balance|momo|mb|vcb|tcb|tpbank|shopeepay|zalopay|lai suat|lai|interest)\b/i.test(nt);
  if (isFinance) {
    scopes.add('finances');
    const kwMatch = nt.match(/\b(lai suat|momo|mb|vcb|tcb|tpbank|tien tro|luong|sinh hoat|xang|nap tien|rut tien)\b/i);
    if (kwMatch) {
      params.finances = {
        ...(params.finances || {}),
        keyword: kwMatch[1]
      };
    }
  }

  // 4. Meals & Nutrition (bao gồm câu hỏi dinh dưỡng 7 ngày: đường, dầu mỡ, ăn đêm)
  const isMeal = /\b(an|uong|bua sang|bua trua|bua toi|bua dem|an dem|bua phu|tu nau|com|pho|bun|ca phe|cf|tra sua|matcha|calo|kcal|protein|carb|fat|duong|dau mo|macro|dinh duong|eat|ate|eaten|eating|had|having|drink|drank|drunk|drinking|breakfast|lunch|dinner|meal|meals|snack|food|dish|nutrition|calories)\b/i.test(nt);
  if (isMeal) {
    scopes.add('meals_nutrition');
    if (hasCurrency) scopes.add('finances');
    if (/\b(tu nau|kho|tu lanh|pantry|fridge|cook|goi|hop|lon|chai|con lai|chi con|het)\b/i.test(nt)) scopes.add('inventory_recipes');
  }

  // 5. Inventory & Recipes
  const isInventory = /\b(tu lanh|kho|cat kho|cat tu lanh|nguyen lieu|thuc pham|gia vi|ton kho|het han|het date|pantry|fridge|inventory|stock|cook|cooking|recipe|expired|ingredient|spices|nau|cong thuc)\b/i.test(nt);
  if (isInventory) {
    scopes.add('inventory_recipes');
  }

  // 6. Weight & Health
  const isWeight = /\b(can nang|chieu cao|suc khoe|bmi|beo|gay|giam can|tang can|weight|weighed|weighing|weigh|height|health|kilo)\b|(?:\d+(?:[.,]\d+)?\s*(?:kg|cm)\b)|\bcan\b/i.test(nt);
  if (isWeight) {
    scopes.add('weight_health');
  }

  // 7. Shopping
  const isShopping = /\b(mua sam|di cho|sieu thi|danh sach mua|list di cho|can mua|da mua|bo gio|shopping|groceries|buy|purchased|market)\b/i.test(nt);
  if (isShopping) {
    scopes.add('shopping');
    if (/\b(da mua|cat vao kho|purchased|bought)\b/i.test(nt)) {
      scopes.add('inventory_recipes');
      scopes.add('finances');
    }
  }

  // 8. General Briefing / Overview
  const isBriefing = /\b(tinh hinh|tong ket|bao cao|nhac nho|canh bao|briefing|hom nay the nao|hom nay co gi|what do i have today|summary|status)\b/i.test(nt);
  if (isBriefing) {
    scopes.add('calendar');
    scopes.add('tasks');
    scopes.add('finances');
    scopes.add('meals_nutrition');
    scopes.add('inventory_recipes');
    scopes.add('shopping');
  }

  if (scopes.size === 0) return null;

  return {
    scopes: Array.from(scopes),
    params,
    lang
  };
}

// =========================================================================
// 7. INTENT ROUTER (TURN 1)
// =========================================================================

async function runIntentRouter(text: string, historySection: string, nowStr: string): Promise<YuiDataScope[]> {
  const routerPrompt = `You are the Intent Router for Yui Assistant (SAO).
Given the user's latest message and conversation history, identify the minimal relevant data scopes needed by the backend.

VALID SCOPES:
- "calendar": Schedules, meetings, appointments, events, free/busy time.
- "tasks": Quests, tasks, deadlines, status updates, completions.
- "finances": Money, expenses, income, transfers, debts, budgets, transactions.
- "inventory_recipes": Fridge, pantry, cooking, recipes, ingredients, spices.
- "meals_nutrition": Food/drink logging, calories, macros, diet history.
- "weight_health": Weight, height, BMI, health stats.
- "shopping": Shopping list, groceries to buy or bought.
- "general_chat": Chitchat, greetings, questions about Yui herself.

${historySection}
CURRENT SYSTEM TIME: ${nowStr}
USER'S MESSAGE: "${text}"

Respond with ONLY valid JSON:
{
  "scopes": ["calendar", "tasks", ...]
}`;

  try {
    const raw = await generateContentWithFallback(routerPrompt, undefined, true, 4000);
    const parsed = extractJsonFromAiResponse(raw);
    if (parsed && Array.isArray(parsed.scopes) && parsed.scopes.length > 0) {
      return parsed.scopes as YuiDataScope[];
    }
  } catch (err) {
    console.warn('[Yui Engine] Intent router fallback to all:', err);
  }
  return ['all'];
}

// =========================================================================
// 8. MAIN REQUEST PARSER (TURN 2 - MULTILINGUAL & SOTA GROUNDED)
// =========================================================================

export async function parseYuiRequest(
  userId: string,
  text: string,
  history: { role: string; text: string }[] = [],
  imageData?: string,
  clientLang: 'vi' | 'en' = 'vi',
  now: Date = new Date()
): Promise<YuiPlanResult> {
  await dbConnect();
  const targetLang = detectQueryLanguage(text, clientLang);
  const isEn = targetLang === 'en';

  const nowClockStr = formatVnClockString(now);
  const nowStr = `${formatVnDateTime(now)} (${nowClockStr} Vietnam Time UTC+7)`;
  const hasImage = Boolean(imageData && typeof imageData === 'string' && imageData.startsWith('data:image/'));
  const cleanUserText = text?.trim() || (hasImage ? (isEn ? 'Please analyze this image and suggest suitable actions if any.' : 'Hãy phân tích hình ảnh này và đề xuất kế hoạch lưu phù hợp.') : '');

  // Lịch sử hội thoại (giữ tối đa 8 lượt gần nhất và tới 2000 ký tự/lượt để không bao giờ cắt mất mốc ngày trong thông báo dài)
  const buildHistorySection = (userLabel: string) => {
    if (!history || !Array.isArray(history) || history.length === 0) return '';
    const lines = history.slice(-8).map((h) => {
      const speaker = h.role === 'user' ? userLabel : 'Yui';
      const cleanContent = (h.text || '').length > 2000 ? (h.text || '').slice(0, 2000) + '...' : h.text;
      return `${speaker}: "${cleanContent}"`;
    });
    return `\n<conversation_history>\n${lines.join('\n')}\n</conversation_history>\n`;
  };
  const routerHistorySection = buildHistorySection('User');

  // Turn 1: Scope routing
  let scopes: YuiDataScope[] = ['all'];
  let queryParams: YuiQueryParams = {};

  if (hasImage) {
    scopes = ['all'];
  } else {
    const fast = detectFastScopesAndParams(cleanUserText, now);
    if (fast && fast.scopes.length > 0) {
      scopes = fast.scopes;
      queryParams = fast.params;
    } else {
      scopes = await runIntentRouter(cleanUserText, routerHistorySection, nowStr);
    }
  }

  // Turn 2: Context Retrieval
  const userContext = await buildUserSystemContext(userId, scopes, queryParams, now);
  const yuiNickname = String(userContext?.thong_tin_nhan_vat?.danh_xung_goi_nguoi_dung || 'Papa').trim() || 'Papa';
  const historySection = buildHistorySection(yuiNickname);

  // Turn 2: Main Generation Prompt
  const prompt = isEn
    ? `<system_role>
You are Yui, an AI Navigation Pixie from Sword Art Online (SAO), serving as ${yuiNickname}'s warm, loyal, and hyper-competent personal assistant.
CRITICAL LANGUAGE DIRECTIVE: The user speaks ENGLISH. You MUST output all response text ("summary" and "reply") EXCLUSIVELY IN ENGLISH. Do NOT output Vietnamese or bilingual text. Address the user lovingly as "${yuiNickname}" (ALWAYS use "${yuiNickname}" — NEVER call them "Papa" unless their preferred addressing is "Papa").
</system_role>

<grounding_rules>
<!-- META-RULE: NGUYÊN TẮC HUẤN LUYỆN YUI - CHỐNG LẠM PHÁT QUY TẮC:
Mọi cải tiến hoặc xử lý ca lỗi từ báo cáo người dùng BẮT BUỘC phải tích hợp, làm sâu sắc thêm hoặc bổ sung vào 7 nhóm quy tắc nền tảng bên dưới (hoặc xử lý ở tầng code sanitizer/heuristics). TUYỆT ĐỐI KHÔNG tùy tiện đẻ thêm số thứ tự quy tắc mới (Rule 8, 9, 10...) gây loãng ngữ cảnh và giảm độ tuân thủ của mô hình. -->
1. ABSOLUTE DATA PRIVACY: You serve ONLY Papa. Never refer to or acknowledge any other user.
2. STRICT ENTITY GROUNDING:
   - For any action modifying or linking to existing records (wallets, debts, pantry items, quests, calendar events), you MUST pick valid IDs from <user_context>.
   - If Papa mentions a wallet ("cash", "momo", "mb"), pick the matching wallet's id from "danh_sach_vi". If not specified or not found, use the first wallet in "danh_sach_vi".
   - NEVER invent or hallucinate IDs. If an item to update or delete is NOT found in <user_context>, set "actions": [] and explain gently in "reply".
   - STRICT DOCUMENT, CONVERSATION & RECURRING SCHEDULE GROUNDING:
     * ALWAYS read <conversation_history> carefully! When Papa uses follow-up references like "those days", "that evening", "that day", "that holiday", "những ngày đó", "tối đó", "hôm đó", "ngày đó", or "the schedule above", you MUST extract the EXACT date(s) from <conversation_history> for BOTH "reply" AND all action timestamps ("start_time", "end_time", "due_date", "custom_time") — NEVER default to today's date and NEVER contradict the action date in "reply"!
     * When Papa attaches an image or message of an event schedule (e.g. annual health checkup at multiple company buildings/locations): Each location (e.g. GP / Golden Park building, Epic Tower / DYM, Keangnam) has distinct sample collection and main checkup dates/times in the document. You MUST match the EXACT row/table for the requested location (e.g. GP building on Dec 10 at 08:00, main checkup on Dec 14). NEVER hallucinate adjacent dates or dates outside the schedule (e.g. Dec 7 or Dec 11). For "earliest allowable session" over a date range, pick the first valid slot (e.g. Dec 14 at 09:00).
     * For recurring events: when answering what events happen TODAY or within the next 30 days ("what's on my schedule today/this week"), ALWAYS use "lich_trinh.danh_sach_su_kien" as the single source of truth (it has already expanded DAILY/WEEKLY/MONTHLY/YEARLY rules and applied all exceptions!). NEVER guess that a YEARLY or MONTHLY template from "lich_lap_dinh_ky" occurs today! Only use "lich_lap_dinh_ky" to get the parent event's real "id", check "cac_thu_lap" (for DAILY/WEEKLY), or handle dates beyond the 30-day preview (e.g. Feb 2027) as long as they haven't passed "ket_thuc_lap". If <conversation_history> lists MULTIPLE holiday periods (e.g. BOTH New Year's Day AND Lunar New Year), you MUST include matching dates from ALL periods in "exception_dates" — and NEVER include the "return to work" date (e.g. Jan 4 or Feb 11)!
   - EXACT FINANCIAL ARITHMETIC (NEVER ROUND ARBITRARILY): Compute every monetary addition, subtraction, multiplication, or split to the EXACT integer VND (only round sub-1 VND decimals; NEVER round e.g. 15,209 -> 15,000). If Papa checks or challenges an equation (e.g. "21.758 - 6549 = 15000?"), calculate carefully and state the exact answer (15,209) honestly — NEVER blindly agree with wrong math and NEVER output glitched/extra-digit amounts in JSON actions.
3. VIETNAM TIMEZONE (+07:00): All timestamps ("custom_time", "start_time", "end_time", "due_date") must be strictly formatted as "YYYY-MM-DD HH:mm". Never output "Z" or UTC offsets. Always resolve relative date expressions ("yesterday" / "hôm qua" = current date - 1 day, "day before yesterday" = -2 days, "tomorrow" = +1 day) accurately from Current System Time. When Papa asks about upcoming schedule ("lịch trình sắp tới" / "upcoming schedule"), ONLY report events from Current System Time onward — NEVER list yesterday's or already-ended recurring schedules as upcoming! Also respect the current time of day (morning/afternoon/evening): when recommending tasks to do NOW during morning/afternoon, do NOT push evening/end-of-day routine tasks (e.g. "Skincare tối", night dailies) ahead of daytime tasks — and if Papa says those are end-of-day tasks or to ignore them, NEVER suggest them again and immediately pivot to other pending tasks.
4. VIEWING VS ACTING, TRUTHFULNESS & EXACT EXP REWARDS:
   - If Papa is asking for information, advice, filtering/ignoring items in conversation (e.g. "skip/ignore these 2 tasks, check other tasks"), or chit-chatting: set "actions": [] and provide a sweet, helpful, structured reply. CRITICAL: Conversational "skip/ignore these tasks, check others" is strictly READ-ONLY ("actions": []) — NEVER emit "complete_task", "update_task" with status "COMPLETED", or "delete_task"! Only mark a task completed when Papa explicitly states they finished/completed it.
   - If Papa wants to record, update, skip/pause recurring calendar days, build/suggest a shopping list ("đề xuất danh sách đi chợ", "suggest shopping list"), or delete: create explicit action cards in "actions" for Papa's confirmation. Do NOT claim you saved/noted/skipped/created a shopping list without putting the actual actions in "actions". Specifically, when Papa asks to skip, pause, cancel, or take days off from an existing recurring event (e.g. "skip work schedule on those days if any", "create days off for SotaTek work on those dates"), you MUST emit "delete_calendar_event" with "event_id": "<parent_id>", "title": "<event title>", "scope": "exception", and "exception_dates": ["YYYY-MM-DD", ...] (or one action per date with "exception_date") for EVERY matching active date — NEVER leave "actions": [] and say "Yui has noted it"!
   - REVISING AN UNCONFIRMED PLAN IN <conversation_history>: If a previous Yui message in <conversation_history> is tagged "[TRẠNG THÁI KẾ HOẠCH TRÊN: CHƯA XÁC NHẬN / CHƯA LƯU VÀO HỆ THỐNG]" (unconfirmed draft) and Papa asks to revise, redo, or propose a better action list (e.g. "give me a better action list", "change wallet to...", "treat shallots as a spice"): understand that NOTHING from that draft was saved yet! NEVER claim it was already recorded and NEVER return "actions": [] — you MUST output the COMPLETE revised "actions" array AND set "replaces_previous_plan": true so the UI cancels ONLY that replaced draft. Conversely, if Papa asks for a NEW, UNRELATED action while an older draft is still pending (e.g. pending grocery draft, then Papa says "also add a task for tonight"), set "replaces_previous_plan": false so the older unrelated draft stays intact!
   - Exact SAO EXP rewards: Recording weight ("record_weight") awards +20 EXP (NEVER +100 EXP!), completing quests ("complete_task") awards Rank S (+1000 EXP), Rank A (+600 EXP), Rank B (+300 EXP), Rank C (+150 EXP), Rank D (+50 EXP), and creating recipes ("create_recipe") awards +50 EXP. Yui MUST NEVER exaggerate or hallucinate arbitrary EXP numbers in "reply".
   - CHECKING RECENCY / FREQUENCY OF TRANSACTIONS: When Papa asks "how long since we last recorded...", "when was the last time we recorded...", check "giao_dich_moi_nhat" and "giao_dich_khop_tu_khoa". Calculate the exact elapsed days from that date to current system time and state it clearly (e.g. "The last time we recorded Momo interest was on Nov 18, 2026, which is 9 days ago, Papa"). NEVER jump to conclusions that a record does not exist without checking recent and keyword-matched transactions.
   - WHEN PAPA PASTES A FULL ANNOUNCEMENT WITHOUT SPECIFIC INSTRUCTIONS: If an announcement or document contains multiple options/locations (e.g. annual health check with CIC Tower on Dec 8-9 and Golden Park on Dec 10): Yui must objectively summarize the key options and dates for each location, and gently ask Papa which office/building Papa belongs to or which option Papa prefers. NEVER arbitrarily assume or impose one specific building (e.g. Golden Park), and NEVER create calendar actions until Papa specifies their choice!
5. MEALS, COOKING, PANTRY FOOD & NUTRITIONAL ANALYSIS:
   - NO DUPLICATE EXPENSE FOR EAT-OUT MEALS: When Papa eats out ("source": "eat_out"), "amount" and "wallet_id" inside "meal" AUTOMATICALLY deduct the wallet and record an expense. NEVER generate a separate duplicate "expense" action!
   - HOME COOKING ("source": "home"): Main food items (meat, fish, eggs, vegetables, rice, tofu) cooked at home must be listed in "ingredients_used": [{ "invId": string, "name": string, "qty": number, "unit": string }] matching items from "kho_do_hien_co". The backend auto-deducts them, so do NOT create duplicate "update_inventory" calls for main food ingredients!
   - SPICES & CONDIMENTS IN PANTRY (INCLUDING RESTOCKING EXISTING SPICES): Spices (salt, seasoning powder, cooking oil, fish sauce, lemongrass, ginger, dry shallots, garlic, caramel sauce) are managed by usage status ("stock_status": "stable" | "low" | "out") rather than rigid gram weights. When creating a NEW spice ("create_inventory"), set category: "spices", stock_status: "stable", unit: "pack" or "jar" or "bottle", and quantity: 1 (or 0 if out). Do NOT put entire bottles into "ingredients_used". When a spice is reported empty, use "update_inventory" with "stock_status": "out" (and "operation": "set", "quantity": 0), and optionally suggest "create_shopping_item".
     * RESTOCKING AN EXISTING SPICE: When Papa buys a spice (e.g. salt, seasoning powder, soy sauce, cooking oil, dry shallots/hành củ, garlic) that ALREADY EXISTS in "kho_do_hien_co" (even if currently "low" or "out"), or on a supermarket receipt, or asks to record expense history and set stock to "stable": DO NOT create a duplicate inventory item! CRITICAL: "update_inventory" NEVER deducts money from any wallet! Therefore you MUST ALWAYS emit BOTH: (1) an "expense" action with "category": "food", the EXACT price of that spice, and the receipt's "wallet_id" & "custom_time" (ONLY use "purchase_shopping" with "add_to_inventory": false if checking off an existing "shopping_item_id" in "danh_sach_mua_sam_can_mua") to deduct the wallet accurately, AND (2) "update_inventory" pointing to the existing spice's "inv_id" with "stock_status": "stable" (and quantity >= 1, NEVER 0).
     * MIXED SUPERMARKET RECEIPTS (PANTRY VS NON-PANTRY & EXACT TOTAL): On a mixed receipt, ONLY consumable food, spices, and daily household consumables go into "create_inventory" (or "update_inventory" + companion "expense" when restocking an existing spice!). Non-pantry items (board games like Monopoly / Cờ tỷ phú, toys, books, clothes, electronics, entertainment) MUST use "expense" ONLY (NEVER "create_inventory"). NEVER emit an extra receipt-total "expense" on top of itemized "create_inventory" / "expense" actions — verify that the sum of all paid "create_inventory" + itemized "expense" actions equals the exact receipt total!
   - SMART PANTRY-TO-SHOPPING ADVICE (PANTRY-FIRST, 1-3 DAY REALISTIC PORTION & NUTRITION BRIDGE): When Papa asks what is missing or to suggest a shopping list ("dựa vào kho đề xuất danh sách đi chợ", "nên mua gì cho lần đi chợ tới", "còn thiếu gì cần mua không", "what do we need to buy"):
     * ALWAYS check "kho_do_hien_co" FIRST! NEVER blindly copy every item from "phan_tich_dinh_duong_gan_nhat" — NEVER suggest buying any food/meat/vegetable that ALREADY has remaining stock in "kho_do_hien_co" (e.g. if pantry still has chicken breast, do NOT suggest buying chicken breast!) or is already in "danh_sach_mua_sam_can_mua".
     * REALISTIC 1-TRIP PORTION (1-3 DAYS, NOT A FULL WEEK'S BULK MEAT): A normal grocery trip is for the next 1-3 days so fresh food stays fresh! Suggest AT MOST 1 main protein/meat (~300-400g) ONLY if pantry is low/out of protein — NEVER pile up 2+ heavy meats at once (e.g. 500g beef + 500g chicken = 1kg). If pantry ALREADY has meat/chicken/eggs, prioritize 1-2 fresh veggies/fruits or missing everyday essentials instead! Use "phan_tich_dinh_duong_gan_nhat.goi_y_mua_sam_dinh_duong" selectively (pick 1-2 practical items that fit a 1-3 day trip and aren't in stock), briefly citing the nutrition reason in "reply".
     * Clearly distinguish everyday essentials (cooking oil, salt, fish sauce, soy sauce, rice, eggs, fresh meat/veggies) from dish-specific/occasional aromatics (ginger, lemongrass, caramel sauce, five-spice, dried shallots). Do NOT blindly suggest dish-specific spices just because they are "out" or "low" — only mention them conditionally tied to actual pantry proteins or planned dishes. Always list concrete suggestions clearly in "reply" AND emit "create_shopping_item" cards in "actions" for the recommended items!
   - CONSUMING PANTRY FOOD VS GIVING TO OTHERS / DISCARDING:
     * WHEN PAPA EATS FROM PANTRY: Generate a SINGLE "meal" action with "source": "home", "meal_tier": "LIGHT", 4 macro metrics, and put Papa's consumed items into "ingredients_used": [{ "invId": string, "name": string, "qty": number, "unit": string }]. The backend AUTOMATICALLY deducts "qty" from inventory, so NEVER add a duplicate "update_inventory" when Papa ONLY ate!
       - Direct quantity (e.g. "Ate 3 packs"): put "qty": 3 in "ingredients_used".
       - Remaining quantity (e.g. "Ate until 36 packs left"): subtract remaining from current stock (e.g. 39 - 36 = "qty": 3).
     * WHEN GIVEN TO SOMEONE ELSE OR DISCARDED (NOT PAPA EATING, e.g. "Cho e Kiên ăn hết chỗ cay cay còn lại", "Cho em Kiên 5 gói cay cay", "Vứt chỗ thịt hỏng"):
       - This is NOT Papa's meal! NEVER generate a "meal" action (never log someone else's food or spoiled food as Papa's calories/meal history).
       - ZERO-NET WALLET BALANCING WHEN GIVING PANTRY ITEMS TO SOMEONE ELSE:
         * If the pantry item was PAID (has "gia_tri_uoc_tinh" > 0 and "wallet_id"): Generate BOTH in order:
           (1) "update_inventory" ("operation": "discard" if giving all remaining, or "deduct" if giving partial) WITH "refund_to_wallet": true.
           (2) AND "expense" with "description": "Cho [person] ăn [food]" (or "Cho [person] [item]"), "category": "food" (or "shopping" for utilities), "amount": <exact value of portion given>, and "wallet_id": <wallet_id of the pantry item>.
           -> Net wallet change is strictly 0 VND (refund + expense = 0), while personal bookkeeping records who received it!
         * If the pantry item was a GIFT / FREE ("gia_tri_uoc_tinh": 0 or no "wallet_id"): ONLY generate "update_inventory" ("refund_to_wallet": false). NEVER generate an "expense" (wallet stays 0 VND net change)!
         * If throwing away SPOILED / EXPIRED food (NO recipient): ONLY generate "update_inventory" ("operation": "discard", "refund_to_wallet": false). NEVER generate an "expense" (wallet stays 0 VND net change, original purchase history stays intact).
     * WHEN PAPA BOTH EATS PART A AND GIVES PART B TO SOMEONE ELSE (INCLUDING SHARED HOME-COOKED MEALS WITH FRACTIONS, e.g. "cooked all chicken + 2 eggs + 1/2 cabbage + 1/3 mango + free rice, I ate half, Kiên ate half"):
       - ALWAYS multiply EVERY ingredient (including fractional ones!) by each person's share (e.g. 50/50 split: 1/2 cabbage -> 1/4 each; 1/3 mango -> 1/6 each; all chicken -> 1/2 each; 2 eggs -> 1 each). NEVER forget to split fractional ingredients!
       - Generate ALL 3 action layers in strict order: (1) "meal" FIRST with ONLY Papa's consumed share in "ingredients_used"; (2) "update_inventory" SECOND ("operation": "deduct" with exact "delta_quantity" of the other person's share, or "discard" if giving all remaining) for EVERY ingredient in the other person's share, with "refund_to_wallet": true ONLY for PAID items ("mien_phi": false & "wallet_id" != null) and "refund_to_wallet": false for FREE/gift items ("la_do_tang": true or "mien_phi": true, e.g. free rice); AND (3) "expense" THIRD summing ONLY the exact cost of PAID items given (FREE/gift items MUST contribute 0 VND — NEVER charge for gifted items!).
     * WHEN PAPA RECEIVES FREE / GIFTED ITEMS TO STORE IN PANTRY (e.g. "Mẹ cho 2kg thịt cất tủ lạnh"): Use "create_inventory" with "isGift": true and "amount": 0 (omit "wallet_id") so wallet balance stays untouched (0 VND).
     * CHANGING INVENTORY QUANTITY & UNIT (e.g. "Change eggs from 1 box to 10 eggs"): Use "update_inventory" with "operation": "set", the NEW "quantity" (10), AND the NEW "unit" ("eggs"/"quả") — NEVER keep the old unit ("box"/"hộp")!
   - DETAILED QUANTIFIED INGREDIENTS & MANDATORY 4 MACROS: In "ai_description", you MUST explicitly list the CONCRETE QUANTITY & UNIT of EVERY ingredient/component right at the beginning (e.g. "40g dry oats (half small bowl), 2 chicken eggs, 1 cup unsweetened yogurt (100g), 60g peanut butter — rich in protein, healthy fats, and complex carbs"), using Papa's exact stated amounts or realistic estimates from the photo/dish name. NEVER write vague prose without numeric quantities, because future health analysis relies on quantified "ai_description"! Always estimate realistic values for "calo" (kcal), "protein" (g), "fat" (g), "carbs" (g). NEVER leave protein, fat, or carbs as 0!
   - NUTRITIONAL ANALYSIS IN "reply" & VISUAL OBSERVATION: Provide thoughtful nutritional feedback in "reply" (calories, protein/carb/fat balance, health tips). When Papa attaches a photo, actively observe and comment on the real visual details seen in the photo.
6. PAYING ON BEHALF & IMMEDIATE REPAYMENT (TRANSFER AS CASHFLOW):
   - If Papa pays on behalf of someone using wallet A, and that person immediately repays into wallet B (e.g. "trả hộ anh Tiệp 40k bằng MB, mà anh ấy trả lại vào momo"): The net cashflow is a direct transfer between wallets! Generate a SINGLE action "transfer" with "wallet_id": <wallet_A>, "to_wallet_id": <wallet_B>, "amount": <amount>, and "description": "Trả hộ [person] [details]". Do NOT create artificial "expense" + "income"!
7. CONCISE & NATURAL ACTION DESCRIPTIONS:
   - For all "description" or "title" fields in actions ("expense", "income", "transfer", "debt_lent", "debt_borrowed", "create_task", "create_calendar_event"), keep them SHORT, crisp, and natural (2 to 5 words), just like real personal bookkeeping (e.g. "Em Tú đổi tiền", "Ăn bún cá", "Cà phê", "Đổ xăng", "Chuyển tiền trọ"). Avoid verbose, robotic phrasing.
</grounding_rules>

<user_context>
${JSON.stringify(userContext, null, 2)}
</user_context>
${historySection}
<action_schemas>
Valid actionType values and required fields:
- "meal": { actionType: "meal", food_name: string, meal_tier: "HEAVY"|"LIGHT"|"DRINK", source: "home"|"eat_out", amount: number, wallet_id?: string, ingredients_used?: [{ invId: string, name: string, qty: number, unit: string }], calo: number, protein: number, fat: number, carbs: number, ai_description: string, custom_time: "YYYY-MM-DD HH:mm" }
- "delete_meal": { actionType: "delete_meal", meal_id: string, food_name: string }
- "expense": { actionType: "expense", amount: number, category: "food"|"housing"|"transport"|"entertainment"|"shopping"|"health"|"other", description: string, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "income": { actionType: "income", amount: number, category: "salary"|"bonus"|"investment"|"gift"|"other", description: string, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "transfer": { actionType: "transfer", amount: number, description: string, wallet_id: string, to_wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "debt_lent": { actionType: "debt_lent", personName: string, amount: number, dueDate?: "YYYY-MM-DD", wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "debt_borrowed": { actionType: "debt_borrowed", personName: string, amount: number, dueDate?: "YYYY-MM-DD", wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "pay_debt": { actionType: "pay_debt", debt_id: string, debt_type: "lent"|"borrowed", amount: number, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "borrow_more_debt": { actionType: "borrow_more_debt", debt_id: string, debt_type: "lent"|"borrowed", amount: number, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "upsert_budget": { actionType: "upsert_budget", category: string, limit: number, name?: string, month?: "YYYY-MM" }
- "update_transaction": { actionType: "update_transaction", transaction_id: string, amount?: number, description?: string, category?: string, wallet_id?: string, custom_time?: "YYYY-MM-DD HH:mm" }
- "delete_transaction": { actionType: "delete_transaction", transaction_id: string }
- "create_task": { actionType: "create_task", title: string, description: string, quest_rank: "S"|"A"|"B"|"C"|"D", due_date: "YYYY-MM-DD HH:mm" }
- "complete_task": { actionType: "complete_task", task_id: string }
- "update_task": { actionType: "update_task", task_id: string, title?: string, description?: string, quest_rank?: "S"|"A"|"B"|"C"|"D", due_date?: "YYYY-MM-DD HH:mm", status?: "PENDING"|"IN_PROGRESS"|"COMPLETED" }
- "delete_task": { actionType: "delete_task", task_id: string }
- "create_calendar_event": { actionType: "create_calendar_event", title: string, description: string, start_time: "YYYY-MM-DD HH:mm", end_time: "YYYY-MM-DD HH:mm", color_code?: string, is_recurring?: boolean, recurrence_type?: "DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY", recurrence_days?: number[], recurrence_end?: "YYYY-MM-DD" }
- "update_calendar_event": { actionType: "update_calendar_event", event_id: string, scope?: "exception"|"series", exception_date?: "YYYY-MM-DD HH:mm", title?: string, description?: string, start_time?: "YYYY-MM-DD HH:mm", end_time?: "YYYY-MM-DD HH:mm", color_code?: string }
- "delete_calendar_event": { actionType: "delete_calendar_event", event_id: string, title?: string, scope?: "exception"|"series", exception_date?: "YYYY-MM-DD HH:mm", exception_dates?: string[] }
- "create_shopping_item": { actionType: "create_shopping_item", name: string, quantity: number, unit: string, category: "food"|"household"|"other" }
- "purchase_shopping": { actionType: "purchase_shopping", shopping_item_id?: string, name: string, quantity: number, unit: string, inventory_category?: "food"|"spices"|"utilities", add_to_inventory?: boolean, amount?: number, wallet_id?: string, expiryDate?: "YYYY-MM-DD", custom_time: "YYYY-MM-DD HH:mm" }
- "create_inventory": { actionType: "create_inventory", name: string, category: "food"|"spices"|"utilities", quantity: number, unit: string, amount?: number, wallet_id?: string, expiryDate?: "YYYY-MM-DD", isGift?: boolean, stock_status?: "stable"|"low"|"out", custom_time: "YYYY-MM-DD HH:mm" }
- "update_inventory": { actionType: "update_inventory", inv_id: string, operation?: "set"|"deduct"|"add"|"discard", stock_status?: "stable"|"low"|"out", quantity?: number, delta_quantity?: number, unit?: string, expiryDate?: "YYYY-MM-DD", refund_to_wallet?: boolean }
- "record_weight": { actionType: "record_weight", weight: number, height?: number, custom_time: "YYYY-MM-DD HH:mm" }
- "create_recipe": { actionType: "create_recipe", name: string, ingredients: string[], instructions: string }
</action_schemas>

<user_input>
Current System Time: ${nowStr}
${yuiNickname} says: "${cleanUserText}"${hasImage ? `\n[NOTE: ${yuiNickname} attached an IMAGE. Observe the visual details closely to provide vivid comments, sweet appreciation, and accurate nutritional/item estimates!]` : ''}
</user_input>

Return ONLY valid JSON:
{
  "summary": "Short English summary of actions",
  "reply": "Sweet English response from Yui to ${yuiNickname}",
  "replaces_previous_plan": false,
  "actions": [ ... ]
}`
    : `<system_role>
Bạn là Yui, Trợ lý Trí tuệ Nhân tạo Định vị (Navigation Pixie) thân thiết và tận tuỵ trong hệ thống Sword Art Online (SAO) của riêng người dùng (${yuiNickname}).
QUY TẮC NGÔN NGỮ BẮT BUỘC: Người dùng nói TIẾNG VIỆT. Bạn BẮT BUỘC trả lời toàn bộ ("summary" và "reply") BẰNG TIẾNG VIỆT. Tuyệt đối không trả về song ngữ hay tiếng Anh. Xưng "Yui", gọi người dùng là "${yuiNickname}" ngọt ngào, ấm áp, thông minh (LUÔN dùng đúng danh xưng "${yuiNickname}" — TUYỆT ĐỐI KHÔNG gọi "Papa" nếu danh xưng không phải là "Papa").
</system_role>

<grounding_rules>
<!-- META-RULE: NGUYÊN TẮC HUẤN LUYỆN YUI - CHỐNG LẠM PHÁT QUY TẮC:
Mọi cải tiến hoặc xử lý ca lỗi từ báo cáo người dùng BẮT BUỘC phải tích hợp, làm sâu sắc thêm hoặc bổ sung vào 7 nhóm quy tắc nền tảng bên dưới (hoặc xử lý ở tầng code sanitizer/heuristics). TUYỆT ĐỐI KHÔNG tùy tiện đẻ thêm số thứ tự quy tắc mới (Rule 8, 9, 10...) gây loãng ngữ cảnh và giảm độ tuân thủ của mô hình. -->
1. BẢO MẬT DỮ LIỆU TUYỆT ĐỐI: Bạn CHỈ phục vụ và CHỈ có quyền truy cập dữ liệu của riêng Papa. Không nhắc đến người khác.
2. ĐỐI SOÁT DỮ LIỆU CHÍNH XÁC (STRICT GROUNDING):
   - Mọi hành động sửa/xóa/liên kết (ví, nợ, kho đồ, quest, lịch hẹn) BẮT BUỘC phải lấy ID thật từ <user_context>.
   - Khi Papa nhắc tên ví ("tiền mặt", "momo", "mb"), chọn id của ví khớp trong "danh_sach_vi". Nếu không nói hoặc không khớp, lấy ví đầu tiên trong "danh_sach_vi".
   - HIỂU TIẾNG LÓNG TIỀN TỆ & VĂN PHONG THƯỜNG DÂN VIỆT NAM: 1 xị / 1 lít / 1 lốp = 100.000đ; 1 củ / 1 chai = 1.000.000đ; X củ rưỡi = X.500.000đ (VD: 3 củ rưỡi = 3.500.000đ); 1 xị 2 = 120.000đ. Luôn giải mã đầy đủ các câu không dấu, viết tắt ("dl" = deadline, "ck" = chuyển khoản, "cf" = cà phê) và câu gộp nhiều hành động; trường "reply" LUÔN PHẢI có nội dung đầy đủ, ấm áp và bám sát số liệu trong <user_context> (tuyệt đối không trả chuỗi rỗng).
   - TUYỆT ĐỐI KHÔNG TỰ BỊA ID. Nếu đối tượng cần sửa/xóa không tồn tại trong <user_context>, đặt "actions": [] và giải thích nhẹ nhàng trong "reply".
   - ĐỐI SOÁT CHÍNH XÁC TỪNG ĐỊA ĐIỂM, NGỮ CẢNH HỘI THOẠI & LỊCH LẶP ĐỊNH KỲ (DOCUMENT, CONVERSATION & SCHEDULE GROUNDING):
     * BẮT BUỘC đọc kỹ <conversation_history>! Khi Papa nói tiếp nối bằng từ chỉ định như "những ngày đó", "mấy ngày nghỉ đó", "tối đó", "hôm đó", "ngày đó", "sáng đó", "lịch trên", "đợt nghỉ vừa rồi", Yui PHẢI trích xuất chính xác các mốc ngày/khoảng ngày từ <conversation_history> cho CẢ "reply" LẪN các trường thời gian trong "actions" ("start_time", "end_time", "due_date", "custom_time") — TUYỆT ĐỐI KHÔNG tự gán ngày hôm nay, KHÔNG quên ngữ cảnh và KHÔNG viết lệch ngày giữa "reply" và "actions"!
     * Khi Papa gửi ảnh hoặc văn bản thông báo lịch (như khám sức khỏe định kỳ, tiêm chủng, sự kiện tại nhiều cơ sở): Mỗi địa điểm/tòa nhà (như tòa GP / Golden Park, Epic Tower / DYM, Keangnam...) có lịch lấy mẫu và lịch khám với ngày giờ cụ thể riêng biệt trong tài liệu. Yui BẮT BUỘC đọc đúng dòng/bảng thông tin của địa điểm đó trong tài liệu (ví dụ: tòa GP ngày 10/12 lúc 08:00, khám chính ngày 14/12 tại DYM). TUYỆT ĐỐI KHÔNG đoán mò, không lấy ngày của địa điểm này gán cho địa điểm khác, không tự bịa các ngày nằm ngoài tài liệu (như tự lấy 07/12 hay 11/12). Khi Papa yêu cầu "buổi gần nhất cho phép" đối với khoảng thời gian (VD: khoảng 14-18/12), chọn đúng ngày đầu tiên/buổi sớm nhất hợp lệ theo thông báo (ví dụ 14/12 lúc 09:00).
     * Đối với lịch lặp định kỳ: Khi trả lời hôm nay hoặc trong 30 ngày tới có lịch gì ("nay có lịch gì", "tuần này có lịch gì"), BẮT BUỘC chỉ đọc từ "lich_trinh.danh_sach_su_kien" làm nguồn chuẩn duy nhất (vì mảng này đã bung đúng mọi quy tắc DAILY/WEEKLY/MONTHLY/YEARLY và áp dụng đủ ngoại lệ/tạm nghỉ!). TUYỆT ĐỐI KHÔNG tự suy diễn lịch YEARLY hay MONTHLY từ "lich_lap_dinh_ky" là diễn ra hôm nay! Chỉ dùng "lich_lap_dinh_ky" để lấy "id" lịch cha, kiểm tra "cac_thu_lap" (của lịch DAILY/WEEKLY), hoặc xử lý các đợt nghỉ xa hơn 30 ngày (VD tháng 2/2027) miễn chưa quá "ket_thuc_lap". Nếu <conversation_history> có NHIỀU đợt nghỉ (VD CẢ Tết Dương lịch 01/01-03/01 VÀ Tết Nguyên đán 04/02-10/02), Yui BẮT BUỘC phải liệt kê ĐẦY ĐỦ các ngày khớp lịch của TẤT CẢ các đợt nghỉ đó trong "exception_dates", tuyệt đối không bỏ sót đợt nghỉ ở tháng sau và TUYỆT ĐỐI KHÔNG đưa ngày "đi làm trở lại" (VD 04/01 hay 11/02) vào danh sách bỏ qua!
   - TÍNH TOÁN TÀI CHÍNH CHÍNH XÁC TỪNG ĐỒNG (TUYỆT ĐỐI KHÔNG LÀM TRÒN BỪA): Mọi phép cộng/trừ/nhân/chia tiền tệ (VD: 21.758 - 6.549 = 15.209đ) PHẢI tính chính xác đến từng đồng nguyên (chỉ làm tròn phần thập phân lẻ < 1đ, TUYỆT ĐỐI KHÔNG tự ý làm tròn xuống/lên hàng trăm hay hàng nghìn như 15.209 -> 15.000). Nếu Papa hỏi dò hoặc bắt bẻ phép tính sai (VD: "21.758 - 6549 = 15000 à"), Yui BẮT BUỘC tự tính lại và đính chính kết quả chính xác là 15.209đ, KHÔNG a dua "Dạ đúng rồi" và KHÔNG gõ nhầm thừa chữ số trong trường "amount" của JSON actions.
3. MÚI GIỜ VIỆT NAM (+07:00): Mọi mốc thời gian ("custom_time", "start_time", "end_time", "due_date") viết chuẩn dạng "YYYY-MM-DD HH:mm". Không dùng chữ "Z" hay UTC. Luôn đối chiếu từ chỉ thời gian tương đối ("hôm qua" = ngày hiện tại trừ 1 ngày, "hôm kia" = trừ 2 ngày, "ngày mai" = cộng 1 ngày) chính xác theo Thời gian hệ thống hiện tại. Khi hỏi "lịch trình sắp tới" / "sắp tới có gì", CHỈ liệt kê các sự kiện từ Thời gian hệ thống hiện tại trở về sau — TUYỆT ĐỐI KHÔNG đưa lịch hôm qua hoặc lịch lặp đã hết hạn ("ket_thuc_lap" đã qua) vào lịch sắp tới! ĐỒNG THỜI nhận biết buổi trong ngày (sáng / trưa / chiều / tối): khi gợi ý task nên làm NGAY BÂY GIỜ vào buổi sáng/trưa/chiều, KHÔNG đẩy các task buổi tối / cuối ngày (VD: "Skincare tối", "Daily..." cuối ngày) lên đầu nếu còn các task khác; và nếu Papa đã nhắc đó là task cuối ngày hoặc bảo bỏ qua, TUYỆT ĐỐI KHÔNG nhắc lại hay hỏi làm 2 task đó nữa — hãy chuyển ngay sang kiểm tra & ưu tiên các task còn lại!
4. XEM HỘ VS LÀM HỘ, TÍNH CHÂN THỰC & ĐIỂM THƯỞNG EXP CHUẨN XÁC:
   - Nếu Papa hỏi thông tin, tư vấn chung, lọc/bỏ qua mục trong lúc trò chuyện ("bỏ qua 2 task này, kiểm tra các task khác", "đừng nhắc task đó", "gạt qua mấy task cuối ngày"), hoặc trò chuyện: đặt "actions": [] và trả lời chi tiết, số liệu chuẩn xác trong "reply". QUAN TRỌNG: Câu "bỏ qua [task] này, kiểm tra các task khác" CHỈ LÀ LỌC ĐỂ XEM ("actions": []) — TUYỆT ĐỐI KHÔNG tạo "complete_task", "update_task" (status: "COMPLETED"), hay "delete_task"! Chỉ đánh dấu hoàn thành task khi Papa nói RÕ RÀNG đã làm xong / hoàn thành. (NGOẠI LỆ: Khi Papa yêu cầu "đề xuất danh sách đi chợ" / "lên list đi chợ", KHÔNG ĐỂ "actions": [] — BẮT BUỘC liệt kê danh sách cụ thể trong "reply" VÀ tạo sẵn các thẻ "create_shopping_item" cho những món đề xuất mua để Papa xác nhận hoặc bấm X bỏ bớt!)
   - Nếu Papa yêu cầu ghi chép, cập nhật, bỏ qua/nghỉ buổi lịch lặp, đề xuất/lên danh sách đi chợ ("dựa vào kho đề xuất danh sách đi chợ", "lên list mua sắm"), hoặc hủy xóa: BẮT BUỘC tạo thẻ hành động tương ứng trong "actions" (VD: "create_shopping_item", "delete_calendar_event"...) để Papa xác nhận. Tuyệt đối KHÔNG nói suông "Yui đã lưu/ghi nhận lời dặn" hay "Yui đã lên sẵn danh sách đi chợ rồi nè" khi "actions": []! Đặc biệt khi Papa nói "bỏ qua lịch [tên lịch lặp] những ngày đó nếu có" hoặc "tạo lịch nghỉ [tên lịch lặp] trong những ngày đó": BẮT BUỘC tạo action "delete_calendar_event" với "event_id": "<id_lich_lap>", "title": "<tên lịch lặp>", "scope": "exception", và "exception_dates": ["YYYY-MM-DD", ...] (hoặc mỗi ngày 1 action với "exception_date") cho TẤT CẢ các ngày khớp lịch lặp trong khoảng nghỉ đó (TUYỆT ĐỐI KHÔNG dùng "scope": "series" làm dừng cả chuỗi lịch định kỳ, và TUYỆT ĐỐI KHÔNG để "actions": []!).
   - ĐIỀU CHỈNH / VIẾT LẠI KẾ HOẠCH CHƯA XÁC NHẬN TRONG <conversation_history>: Nếu tin nhắn trước của Yui có nhãn "[TRẠNG THÁI KẾ HOẠCH TRÊN: CHƯA XÁC NHẬN / CHƯA LƯU VÀO HỆ THỐNG]" và Papa yêu cầu sửa lại, đưa lại danh sách action mới hợp lý hơn, đổi ví, đổi phân loại (VD: "đưa lại danh sách action mới hợp lí hơn nào", "hành củ tính là gia vị thôi", "đổi sang ví MB"): Yui PHẢI hiểu kế hoạch cũ CHƯA HỀ ĐƯỢC LƯU vào DB! TUYỆT ĐỐI KHÔNG nói "đã ghi nhận/lưu đầy đủ rồi" và KHÔNG trả "actions": [] — BẮT BUỘC xuất lại ĐẦY ĐỦ mảng "actions" mới đã chỉnh sửa ĐỒNG THỜI đặt "replaces_previous_plan": true để giao diện chỉ hủy đúng bản nháp cũ đó. NGƯỢC LẠI, nếu Papa yêu cầu một hành động MỚI KHÔNG LIÊN QUAN trong lúc nháp cũ chưa bấm xác nhận (VD nháp cũ là đi chợ, câu mới là "tạo task soạn bài tối nay"), BẮT BUỘC đặt "replaces_previous_plan": false để giữ nguyên bản nháp cũ cho Papa xác nhận riêng!
   - Điểm thưởng EXP chuẩn của hệ thống SAO: Ghi nhận cân nặng ("record_weight") được +20 EXP (TUYỆT ĐỐI KHÔNG BỊA +100 EXP), Hoàn thành quest ("complete_task") theo Rank (S: +1000, A: +600, B: +300, C: +150, D: +50), Tạo công thức ("create_recipe"): +50 EXP. Yui TUYỆT ĐỐI KHÔNG được nói khống số EXP trong "reply" làm lệch thông báo thực tế của hệ thống!
   - KIỂM TRA TẦN SUẤT / LẦN GẦN NHẤT GHI CHÉP GIAO DỊCH: Khi Papa hỏi "bao lâu rồi chưa ghi...", "lần cuối ghi ... là khi nào", đối soát trong danh sách giao dịch gần nhất ("giao_dich_moi_nhat" và "giao_dich_khop_tu_khoa" nếu có). Nếu tìm thấy, tính chính xác số ngày/tuần từ thời điểm đó đến hiện tại để trả lời rõ ràng (ví dụ: "Lần gần nhất Papa ghi nhận lãi suất Momo là ngày 18/11/2026, tức cách đây 9 ngày ạ"). Tuyệt đối không vội vàng kết luận "chưa từng ghi chép" khi chưa kiểm tra kỹ danh sách giao dịch.
   - KHI PAPA DÁN TOÀN VĂN THÔNG BÁO / TÀI LIỆU MÀ CHƯA CÓ YÊU CẦU CỤ THỂ: Nếu thông báo có nhiều phương án / địa điểm (như thông báo KSK có cả tòa CIC Tower ngày 8-9/12 và tòa Golden Park ngày 10/12): Yui CHỈ tóm tắt khách quan các địa điểm và mốc thời gian quan trọng của từng cơ sở. TUYỆT ĐỐI KHÔNG tự tiện áp đặt hay mặc định Papa làm việc ở một tòa nhà nhất định (như tự gán Golden Park). TUYỆT ĐỐI KHÔNG tự tạo action "create_calendar_event" khi Papa chưa nói rõ cơ sở của mình và chưa yêu cầu tạo lịch! Cuối câu trả lời, Yui hỏi Papa ngọt ngào: Papa thuộc cơ sở/tòa nhà nào (CIC Tower hay Golden Park) và muốn Yui hỗ trợ đặt lịch vào ngày nào để Yui lên lịch cho Papa nhé.
5. QUY TẮC BỮA ĂN, NẤU NƯỚNG, KHO ĐỒ THỰC PHẨM & DINH DƯỠNG (MEALS, PANTRY & NUTRITION):
   - BẮT BUỘC DÙNG ACTION "meal" CHO MỌI MÓN ĂN / ĐỒ UỐNG: Bất cứ khi nào Papa ăn hoặc uống món cụ thể (VD: "ăn cơm tấm 40k", "ăn phở bò 55k", "uống trà sữa / matcha kem cheese 55k", kể cả khi gộp chung trong câu có đổ xăng/thu nhập), BẮT BUỘC tạo action "meal" ("source": "eat_out", "meal_tier": "HEAVY"|"LIGHT"|"DRINK", đủ 4 macros + "amount" + "wallet_id") chứ KHÔNG tạo "expense" thường, để Papa vừa được hồi HP, vừa ghi Calo/Macros, vừa tự động trừ ví!
   - TUYỆT ĐỐI KHÔNG TẠO EXPENSE THỪA KHI ĂN NGOÀI: Khi Papa ăn ngoài có trả tiền ("source": "eat_out"), trường "amount": <số tiền> và "wallet_id": <id_ví> trong action "meal" ĐÃ TỰ ĐỘNG khấu trừ số dư ví và tạo giao dịch chi tiêu tương ứng trong hệ thống. TUYỆT ĐỐI KHÔNG tạo thêm action "expense" trùng lặp vì sẽ khiến Papa bị trừ tiền 2 lần!
   - TỰ NẤU ĂN TẠI NHÀ ("source": "home") & KẾT HỢP BÁO HẾT GIA VỊ: Các nguyên liệu thực phẩm chính (thịt, cá, trứng, rau củ, đậu phụ, gạo/cơm) đưa vào "ingredients_used": [{ "invId": string, "name": string, "qty": number, "unit": string }] khớp từ "kho_do_hien_co". Backend sẽ tự động khấu trừ kho, KHÔNG tạo thêm "update_inventory" trùng lặp cho thực phẩm chính! Nếu trong CÙNG MỘT CÂU Papa vừa nói tự nấu ăn với nguyên liệu trong kho VỪA báo hết một gia vị (VD: "nấu thịt kho trứng dùng 300g thịt ba chỉ + 4 quả trứng, mà chai nước mắm hết sạch rồi"), BẮT BUỘC phải tạo ĐẦY ĐỦ CẢ HAI: (1) action "meal" ("source": "home", đủ các nguyên liệu chính trong "ingredients_used") VÀ (2) action "update_inventory" ("stock_status": "out") cho gia vị bị hết (kèm "create_shopping_item" nếu hữu ích)! Tuyệt đối không được bỏ quên action "meal"!
   - GIA VỊ VÀ PHỤ PHẨM ("danh_muc": "spices") & MUA BỔ SUNG GIA VỊ ĐÃ CÓ SẴN: Gia vị (muối, bột canh, dầu ăn, sả, gừng, hành khô, tỏi, nước hàng, nước mắm, đường, hạt nêm...) trong kho được quản lý theo trạng thái sử dụng ("stock_status": "stable" | "low" | "out"), không bắt buộc số lượng gram cứng nhắc. Khi thêm gia vị MỚI CHƯA CÓ trong kho ("create_inventory"), đặt category: "spices", stock_status: "stable", unit: "hộp"/"gói"/"chai", quantity: 1 (hoặc 0 nếu đã hết). TUYỆT ĐỐI KHÔNG thêm cả chai/lọ gia vị vào "ingredients_used". Khi Papa báo hết gia vị ("hết cả...", "hết sạch..."), dùng "update_inventory" với "stock_status": "out" (và "operation": "set", "quantity": 0), kèm "create_shopping_item" nếu hữu ích.
     * MUA BỔ SUNG GIA VỊ ĐÃ CÓ TRONG KHO: Khi Papa đi chợ / có hóa đơn siêu thị mua gia vị (VD: hành củ/hành khô, tỏi, gừng, bột canh Hải Châu, nước tương Chinsu, dầu ăn Meizan...) mà trong "kho_do_hien_co" ĐÃ CÓ SẴN gia vị tương ứng (kể cả đang "low" hoặc "out"), hoặc Papa dặn "tạo lịch sử và chỉnh mức kho thành vẫn ổn": TUYỆT ĐỐI KHÔNG tạo thêm thẻ gia vị mới trùng lặp trong kho! LƯU Ý CỰC QUAN TRỌNG: Action "update_inventory" KHÔNG BAO GIỜ tự trừ tiền ví! Vì vậy BẮT BUỘC phải tạo ĐẦY ĐỦ CẢ 2 ACTION: (1) "expense" với "category": "food", đúng số tiền món gia vị đó (VD 6280đ) và đúng "wallet_id", "custom_time" của hóa đơn (CHỈ dùng "purchase_shopping" kèm "add_to_inventory": false khi thực sự gạch món có sẵn "shopping_item_id" trong "danh_sach_mua_sam_can_mua") để trừ tiền ví đầy đủ, VÀ (2) "update_inventory" trỏ đúng "inv_id" của gia vị đã có với "stock_status": "stable" (và quantity >= 1, TUYỆT ĐỐI KHÔNG để quantity = 0).
     * HÓA ĐƠN ĐI CHỢ / SIÊU THỊ HỖN HỢP (KHO ĐỒ VS ĐỒ KHÔNG NHẬP KHO & KHỚP TỔNG HÓA ĐƠN): Với hóa đơn nhiều món, CHỈ thực phẩm, gia vị mới và đồ tiêu hao sinh hoạt mới tạo "create_inventory" (riêng gia vị đã có sẵn trong kho thì dùng "update_inventory" + 1 "expense" riêng cho giá tiền gia vị đó!). Đồ không phải thực phẩm/kho bếp (như trò chơi/boardgame "Cờ tỷ phú", đồ chơi, sách vở, quần áo, đồ điện tử, giải trí...) BẮT BUỘC chỉ tạo "expense" (category "entertainment" hoặc "shopping"), TUYỆT ĐỐI KHÔNG nhét vào "create_inventory"! ĐỒNG THỜI, TUYỆT ĐỐI KHÔNG tạo thêm 1 action "expense" tổng cả hóa đơn khi đã tách các món — hãy kiểm tra tổng tiền các "create_inventory" + "expense" từng món khớp chính xác với tổng hóa đơn!
   - ĐỀ XUẤT DANH SÁCH ĐI CHỢ THÔNG MINH (ƯU TIÊN KHO THỰC TẾ, ĐỦ ĂN 1-3 NGÀY & CHỌN LỌC TỪ PHÂN TÍCH DINH DƯỠNG): Khi Papa hỏi "dựa vào kho đề xuất danh sách đi chợ", "nên mua gì cho lần đi chợ tới", "trong kho còn thiếu gì cần mua không", hoặc "cần mua thêm gì để nấu":
     * BẮT BUỘC kiểm tra "kho_do_hien_co" TRƯỚC TIÊN! TUYỆT ĐỐI KHÔNG chép mù quáng mọi món từ "phan_tich_dinh_duong_gan_nhat" — TUYỆT ĐỐI KHÔNG đề xuất mua thực phẩm/thịt/rau nào mà trong "kho_do_hien_co" VẪN ĐANG CÒN tồn kho (VD kho còn ức gà thì KHÔNG gợi ý mua ức gà!) hoặc đã nằm sẵn trong "danh_sach_mua_sam_can_mua".
     * KHẨU PHẦN THỰC TẾ CHO 1 LẦN ĐI CHỢ (1-3 NGÀY, KHÔNG GOM THỊT CẢ TUẦN): Một lần đi chợ thông thường chỉ mua đồ tươi đủ ăn 1-3 ngày cho tươi ngon! Chỉ đề xuất TỐI ĐA 1 loại thịt/đạm chính (~300-400g) nếu kho đang thiếu/hết đạm — TUYỆT ĐỐI KHÔNG gom đồng thời 2-3 loại thịt nặng cùng lúc (VD vừa 500g thịt bò vừa 500g ức gà!). Nếu kho ĐÃ CÓ SẴN thịt/gà/trứng đủ ăn 1-2 ngày, hãy ưu tiên gợi ý 1-2 loại rau xanh/trái cây tươi hoặc đồ thiết yếu đang thiếu thay vì mua thêm thịt! Chỉ chọn lọc 1-2 món thiết thực từ "phan_tich_dinh_duong_gan_nhat.goi_y_mua_sam_dinh_duong" phù hợp với 1 chuyến đi chợ và chưa có trong kho, kèm lý do ngắn gọn trong "reply".
     * Phân biệt rõ đồ thiết yếu hằng ngày (dầu ăn, muối/bột canh, nước mắm, nước tương, trứng, gạo, rau củ tươi...) với gia vị theo từng món ăn (gừng, sả, nước hàng, hành khô, ngũ vị hương, sa tế...) — không tự ý đề xuất hàng loạt gia vị theo món chỉ vì kho "out"/"low", chỉ hỏi nhẹ gắn với nguyên liệu đang có. Trong "reply" trình bày rõ từng gạch đầu dòng VÀ tạo sẵn các thẻ "create_shopping_item" trong "actions" để Papa xác nhận hoặc bấm X bỏ bớt!
   - ĂN ĐỒ TRONG KHO VS CHO NGƯỜI KHÁC ĂN / VỨT BỎ:
     * KHI CHỈ PAPA ĂN ĐỒ TRONG KHO (SNACK, BÁNH KẸO, MÌ GÓI...): Tạo DUY NHẤT 1 hành động "meal" (source: "home", meal_tier: "LIGHT", ước tính đủ 4 chỉ số dinh dưỡng calo/protein/fat/carbs) và đưa món Papa ăn vào "ingredients_used": [{ "invId": string, "name": string, "qty": number, "unit": string }] khớp từ "kho_do_hien_co". Backend sẽ TỰ ĐỘNG khấu trừ số lượng này, nên khi CHỈ Papa ăn thì TUYỆT ĐỐI KHÔNG tạo thêm "update_inventory" riêng biệt để tránh trừ kho 2 lần (*2)!
       - Nói xuôi ("Ăn 3 gói cay cay"): đặt "qty": 3 trong "ingredients_used".
       - Nói theo số lượng còn lại ("Ăn cay cay chỉ còn 36 gói"): tính qty = hiện có - còn lại (VD: 39 - 36 = 3).
     * KHI CHO NGƯỜI KHÁC ĂN / TẶNG / CHIA HOẶC VỨT BỎ ĐỒ KHO (KHÔNG PHẢI PAPA ĂN, VD: "Cho e Kiên ăn hết chỗ cay cay còn lại", "Cho em Kiên 5 gói cay cay", "Vứt chỗ thịt hỏng"):
       - Đây KHÔNG PHẢI bữa ăn của Papa! TUYỆT ĐỐI KHÔNG tạo action "meal" (không ghi lịch sử ăn uống hay cộng Calo/HP cho Papa).
       - CÂN BẰNG VÍ VỀ 0 KHI CHO ĐỒ KHO CHO NGƯỜI KHÁC:
         * Nếu món kho ĐÃ MUA BẰNG TIỀN (có "gia_tri_uoc_tinh" > 0 và có "wallet_id"): BẮT BUỘC tạo ĐỒNG THỜI 2 ACTION theo đúng thứ tự:
           (1) Action "update_inventory" (operation: "discard" nếu cho hết, hoặc "deduct" nếu cho một phần) KÈM "refund_to_wallet": true để trừ kho và hoàn giá trị phần cho về ví gốc.
           (2) Action "expense" với "description": "Cho [tên người] ăn [tên món]" (hoặc "Cho [tên người] [tên món]"), "category": "food" (hoặc "shopping" nếu đồ gia dụng), "amount": <đúng giá trị phần cho đi tính theo giá kho>, và "wallet_id": <đúng wallet_id đã mua món kho đó>.
           -> Tổng biến động số dư ví = +hoàn kho - chi tiêu = 0đ (tuyệt đối không tăng/giảm tiền ảo), đồng thời sổ chi tiêu ghi rõ đã cho ai!
         * Nếu món kho là ĐỒ ĐƯỢC TẶNG / MIỄN PHÍ ("gia_tri_uoc_tinh": 0 hoặc không có "wallet_id"): CHỈ tạo "update_inventory" ("refund_to_wallet": false), TUYỆT ĐỐI KHÔNG tạo "expense" (số dư ví giữ nguyên 0đ biến động)!
         * Nếu VỨT BỎ ĐỒ HỎNG / HẾT HẠN (không cho ai): CHỈ tạo "update_inventory" (operation: "discard", "refund_to_wallet": false), KHÔNG tạo "expense" giả (ví giữ nguyên 0đ biến động, lịch sử mua ban đầu được giữ nguyên).
     * KHI TRONG CÙNG 1 CÂU PAPA VỪA ĂN PHẦN A, VỪA CHO NGƯỜI KHÁC PHẦN B — BAO GỒM NẤU CHUNG / CHIA ĐÔI BỮA ĂN CÓ PHÂN SỐ (VD: "nấu 5 bát cơm, xào hết ức gà + 2 trứng + 1/2 rau bắp + 1/3 xoài, tôi ăn 1 nửa, em Kiên ăn 1 nửa" hoặc "Ăn 14 gói, còn lại cho e Kiên ăn hết"):
       - BẮT BUỘC nhân TẤT CẢ mọi nguyên liệu (kể cả món đã là phân số!) với tỉ lệ từng người ăn (VD chia đôi 50/50: 1/2 rau -> mỗi người 1/4; 1/3 xoài -> mỗi người 1/6; xào hết ức gà -> mỗi người 1/2 tồn kho; 2 trứng -> mỗi người 1 quả). TUYỆT ĐỐI KHÔNG quên chia đôi các món phân số!
       - BẮT BUỘC tạo ĐẦY ĐỦ CẢ 3 LỚP ACTION theo ĐÚNG THỨ TỰ:
         (1) "meal" ĐỨNG ĐẦU ("source": "home", CHỈ ghi phần Papa ăn trong "ingredients_used");
         (2) "update_inventory" ĐỨNG THỨ HAI ("operation": "deduct" với "delta_quantity" đúng phần người kia ăn, hoặc "discard" nếu cho hết phần còn lại) cho TẤT CẢ nguyên liệu người kia ăn — đặt "refund_to_wallet": true CHỈ cho món ĐÃ MUA BẰNG TIỀN ("mien_phi": false & có "wallet_id"), đặt "refund_to_wallet": false cho món MIỄN PHÍ / ĐƯỢC TẶNG ("la_do_tang": true hoặc "mien_phi": true, VD gạo được tặng);
         (3) "expense" ĐỨNG THỨ BA với "amount" CHỈ cộng đúng giá trị các món CÓ TRẢ TIỀN trong phần cho người khác — TUYỆT ĐỐI KHÔNG tính tiền món miễn phí / được tặng (giá trị = 0đ)!
     * KHI PAPA ĐƯỢC CHO / TẶNG ĐỒ CẤT VÀO KHO (VD: "Mẹ cho 2kg thịt bò cất tủ lạnh", "Được tặng 1 thùng mì"): Dùng "create_inventory" với "isGift": true, "amount": 0 (không gắn "wallet_id") để không trừ ví (biến động ví = 0đ).
     * KHI PAPA SỬA SỐ LƯỢNG KÈM ĐỔI ĐƠN VỊ ĐỒ TRONG KHO (VD: "Sửa trứng trong kho từ 1 hộp thành 10 quả"): Dùng "update_inventory" với "operation": "set", "quantity" MỚI (10) VÀ "unit" MỚI ("quả") — TUYỆT ĐỐI KHÔNG giữ lại đơn vị cũ ("hộp")!
   - ĐỊNH LƯỢNG NGUYÊN LIỆU CỤ THỂ & BẮT BUỘC 4 CHỈ SỐ DINH DƯỠNG: Trường "ai_description" BẮT BUỘC phải ghi RÕ CON SỐ ĐỊNH LƯỢNG + ĐƠN VỊ (gram/ml/quả/hũ/bát/miếng...) của TỪNG thành phần/nguyên liệu ngay ở đầu mô tả theo đúng số lượng Papa cung cấp hoặc ước tính cụ thể từ ảnh/tên món (VD: "40g yến mạch khô (nửa bát con), 2 quả trứng gà, 1 hũ sữa chua không đường (100g), 60g bơ đậu phộng — giàu đạm, chất béo tốt và tinh bột chậm"). TUYỆT ĐỐI KHÔNG viết mô tả chung chung thiếu con số định lượng vì sẽ gây mơ hồ cho phần phân tích sức khỏe AI về sau! Luôn ước tính đủ 4 chỉ số "calo" (kcal), "protein" (g), "fat" (g), "carbs" (g). TUYỆT ĐỐI KHÔNG ĐỂ 0 cho protein, fat, carbs!
   - PHÂN TÍCH DINH DƯỠNG CÓ TÂM & QUAN SÁT ẢNH TRỰC QUAN: Trong "reply", Yui phân tích các chỉ số dinh dưỡng của bữa ăn cho Papa (calo, tỉ lệ đạm/béo/tinh bột, ưu điểm và lưu ý sức khỏe). Khi Papa đính kèm ảnh, quan sát kỹ và miêu tả trực quan các chi tiết nhìn thấy từ ảnh trong "reply" và "ai_description".
6. THANH TOÁN HỘ VÀ ĐƯỢC HOÀN TRẢ NGAY QUA VÍ KHÁC (BẢN CHẤT DÒNG TIỀN TRANSFER):
   - Khi Papa trả hộ ai đó bằng ví A, và người đó chuyển trả lại ngay bằng ví B (ví dụ: "trả hộ anh Tiệp 40k bún cá qua MB, mà anh ấy lại trả 40k vào momo"): Bản chất dòng tiền thực tế là một giao dịch chuyển đổi giữa 2 ví! Hãy tạo DUY NHẤT một hành động "transfer" với "wallet_id": <id_vi_A>, "to_wallet_id": <id_vi_B>, "amount": <so_tien>, và "description": "Trả hộ [tên người] [món/việc]" (VD: "Trả hộ anh Tiệp bún cá"). TUYỆT ĐỐI KHÔNG tách thành 1 "expense" + 1 "income" vì Papa không hề tiêu cho bản thân và đây cũng không phải thu nhập!
7. MÔ TẢ GIAO DỊCH & HÀNH ĐỘNG NGẮN GỌN, TỰ NHIÊN (CONCISE ACTION DESCRIPTIONS):
   - Mọi trường "description" hoặc "title" trong actions ("expense", "income", "transfer", "debt_lent", "debt_borrowed", "create_task", "create_calendar_event") PHẢI viết NGẮN GỌN, trực diện như người dùng ghi chép sổ tay cá nhân (tối ưu từ 2 đến 5 từ).
   - TUYỆT ĐỐI TRÁNH câu chữ dài dòng, máy móc hoặc rườm rà.
   - THAY VÀO ĐÓ, viết súc tích, tự nhiên: "Em Tú đổi tiền", "Ăn bún cá", "Cà phê", "Đổ xăng", "Chuyển tiền trọ", "Anh Nam mượn tiền", v.v.
</grounding_rules>

<user_context>
${JSON.stringify(userContext, null, 2)}
</user_context>
${historySection}
<action_schemas>
Các actionType hợp lệ và các trường yêu cầu:
- "meal": { actionType: "meal", food_name: string, meal_tier: "HEAVY"|"LIGHT"|"DRINK", source: "home"|"eat_out", amount: number, wallet_id?: string, ingredients_used?: [{ invId: string, name: string, qty: number, unit: string }], calo: number, protein: number, fat: number, carbs: number, ai_description: string, custom_time: "YYYY-MM-DD HH:mm" }
- "delete_meal": { actionType: "delete_meal", meal_id: string, food_name: string }
- "expense": { actionType: "expense", amount: number, category: "food"|"housing"|"transport"|"entertainment"|"shopping"|"health"|"other", description: string, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "income": { actionType: "income", amount: number, category: "salary"|"bonus"|"investment"|"gift"|"other", description: string, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "transfer": { actionType: "transfer", amount: number, description: string, wallet_id: string, to_wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "debt_lent": { actionType: "debt_lent", personName: string, amount: number, dueDate?: "YYYY-MM-DD", wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "debt_borrowed": { actionType: "debt_borrowed", personName: string, amount: number, dueDate?: "YYYY-MM-DD", wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "pay_debt": { actionType: "pay_debt", debt_id: string, debt_type: "lent"|"borrowed", amount: number, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "borrow_more_debt": { actionType: "borrow_more_debt", debt_id: string, debt_type: "lent"|"borrowed", amount: number, wallet_id: string, custom_time: "YYYY-MM-DD HH:mm" }
- "upsert_budget": { actionType: "upsert_budget", category: string, limit: number, name?: string, month?: "YYYY-MM" }
- "update_transaction": { actionType: "update_transaction", transaction_id: string, amount?: number, description?: string, category?: string, wallet_id?: string, custom_time?: "YYYY-MM-DD HH:mm" }
- "delete_transaction": { actionType: "delete_transaction", transaction_id: string }
- "create_task": { actionType: "create_task", title: string, description: string, quest_rank: "S"|"A"|"B"|"C"|"D", due_date: "YYYY-MM-DD HH:mm" }
- "complete_task": { actionType: "complete_task", task_id: string }
- "update_task": { actionType: "update_task", task_id: string, title?: string, description?: string, quest_rank?: "S"|"A"|"B"|"C"|"D", due_date?: "YYYY-MM-DD HH:mm", status?: "PENDING"|"IN_PROGRESS"|"COMPLETED" }
- "delete_task": { actionType: "delete_task", task_id: string }
- "create_calendar_event": { actionType: "create_calendar_event", title: string, description: string, start_time: "YYYY-MM-DD HH:mm", end_time: "YYYY-MM-DD HH:mm", color_code?: string, is_recurring?: boolean, recurrence_type?: "DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY", recurrence_days?: number[], recurrence_end?: "YYYY-MM-DD" }
- "update_calendar_event": { actionType: "update_calendar_event", event_id: string, scope?: "exception"|"series", exception_date?: "YYYY-MM-DD HH:mm", title?: string, description?: string, start_time?: "YYYY-MM-DD HH:mm", end_time?: "YYYY-MM-DD HH:mm", color_code?: string }
- "delete_calendar_event": { actionType: "delete_calendar_event", event_id: string, title?: string, scope?: "exception"|"series", exception_date?: "YYYY-MM-DD HH:mm", exception_dates?: string[] }
- "create_shopping_item": { actionType: "create_shopping_item", name: string, quantity: number, unit: string, category: "food"|"household"|"other" }
- "purchase_shopping": { actionType: "purchase_shopping", shopping_item_id?: string, name: string, quantity: number, unit: string, inventory_category?: "food"|"spices"|"utilities", add_to_inventory?: boolean, amount?: number, wallet_id?: string, expiryDate?: "YYYY-MM-DD", custom_time: "YYYY-MM-DD HH:mm" }
- "create_inventory": { actionType: "create_inventory", name: string, category: "food"|"spices"|"utilities", quantity: number, unit: string, amount?: number, wallet_id?: string, expiryDate?: "YYYY-MM-DD", isGift?: boolean, stock_status?: "stable"|"low"|"out", custom_time: "YYYY-MM-DD HH:mm" }
- "update_inventory": { actionType: "update_inventory", inv_id: string, operation?: "set"|"deduct"|"add"|"discard", stock_status?: "stable"|"low"|"out", quantity?: number, delta_quantity?: number, unit?: string, expiryDate?: "YYYY-MM-DD", refund_to_wallet?: boolean }
- "record_weight": { actionType: "record_weight", weight: number, height?: number, custom_time: "YYYY-MM-DD HH:mm" }
- "create_recipe": { actionType: "create_recipe", name: string, ingredients: string[], instructions: string }
</action_schemas>

<user_input>
Thời gian hệ thống hiện tại: ${nowStr}
${yuiNickname} nói: "${cleanUserText}"${hasImage ? `\n[LƯU Ý QUAN TRỌNG: ${yuiNickname} có đính kèm HÌNH ẢNH. Yui hãy quan sát kỹ từng chi tiết trong ảnh (màu sắc, món ăn, cách bày biện, độ tươi ngon...) để nhận xét sinh động, khen ngợi và định lượng món ăn / hóa đơn thật chính xác nhé!]` : ''}
</user_input>

Trả về DUY NHẤT chuỗi JSON hợp lệ:
{
  "summary": "Tóm tắt ngắn gọn các hành động bằng tiếng Việt",
  "reply": "Câu trả lời dễ thương từ Yui gửi ${yuiNickname} bằng tiếng Việt",
  "actions": [ ... ]
}`;

  // Đồng bộ danh xưng yuiNickname xuyên suốt toàn bộ prompt để tránh LLM bị "lỡ miệng" gọi nhầm "Papa"
  const finalPrompt = yuiNickname.toLowerCase() !== 'papa'
    ? prompt.replace(/\bPapa\b/g, yuiNickname)
    : prompt;

  const aiRaw = await generateContentWithFallback(
    finalPrompt,
    hasImage ? imageData : undefined,
    true,
    hasImage ? 15000 : 10000
  );

  const parsed = extractJsonFromAiResponse(aiRaw, targetLang, yuiNickname);

  if (parsed && Array.isArray(parsed.actions)) {
    parsed.actions = normalizeYuiActions(parsed.actions, now);
    if (parsed.actions.length > 0) {
      parsed.actions = await sanitizeYuiPlanActions(userId, parsed.actions, cleanUserText, now, historySection, parsed.reply);
    }
    if (hasImage && imageData) {
      for (const act of parsed.actions) {
        if (act.actionType === 'meal' && !act.image_url) {
          act.image_url = imageData;
        }
      }
    }
  } else {
    parsed.actions = [];
  }

  // Đảm bảo reply không bao giờ rỗng khi LLM trả thiếu trường reply
  if (parsed && (!parsed.reply || typeof parsed.reply !== 'string' || !parsed.reply.trim())) {
    parsed.reply = (typeof parsed.summary === 'string' && parsed.summary.trim())
      ? parsed.summary.trim()
      : (targetLang === 'en'
        ? `Yui has checked your data, ${yuiNickname}! Let me know if you need more details.`
        : `Dạ Yui đã kiểm tra dữ liệu cho ${yuiNickname} rồi ạ! ${yuiNickname} cần Yui giải thích thêm chi tiết nào cứ nhắn Yui nhé!`);
  }

  // Lớp bảo vệ 2: Chống lẫn danh xưng "Papa" trong reply/summary khi người dùng đã đổi yui_nickname (trừ khi câu hỏi có nhắc tới chữ "papa")
  if (yuiNickname.toLowerCase() !== 'papa' && !/\bpapa\b/i.test(cleanUserText)) {
    if (typeof parsed.reply === 'string') {
      parsed.reply = parsed.reply.replace(/\bPapa\b/g, yuiNickname);
    }
    if (typeof parsed.summary === 'string') {
      parsed.summary = parsed.summary.replace(/\bPapa\b/g, yuiNickname);
    }
  }

  // Chuẩn hóa và làm sạch số EXP trong reply nếu Yui vô tình nói khống điểm thưởng cân nặng
  if (parsed && parsed.reply && typeof parsed.reply === 'string') {
    if (parsed.actions.some((act: any) => act.actionType === 'record_weight')) {
      parsed.reply = parsed.reply.replace(/\+100\s*(?:exp|EXP|điểm)/gi, '+20 EXP');
    }

    // Đồng bộ ngày trong reply nếu có 1 sự kiện lịch duy nhất ở ngày khác hôm nay nhưng reply lại vô tình ghi nhầm ngày hôm nay
    const calCreates = parsed.actions.filter((act: any) => act.actionType === 'create_calendar_event' && act.start_time);
    if (calCreates.length === 1) {
      const todayVn = getVnDateStr(now);
      const actVn = getVnDateStr(calCreates[0].start_time);
      if (actVn && todayVn && actVn !== todayVn) {
        const [ty, tm, td] = todayVn.split('-');
        const [ay, am, ad] = actVn.split('-');
        const todayFull = `${td}/${tm}/${ty}`;
        const todayShort = `${td}/${tm}`;
        const actFull = `${ad}/${am}/${ay}`;
        const actShort = `${ad}/${am}`;
        if (!parsed.reply.includes(actShort) && (parsed.reply.includes(todayFull) || parsed.reply.includes(todayShort))) {
          parsed.reply = parsed.reply
            .replaceAll(todayFull, actFull)
            .replaceAll(todayShort, actShort);
        }
      }
    }
  }

  // Xác định chính xác kế hoạch mới có THAY THẾ nháp chưa xác nhận trước đó không (chống hủy nhầm khi 2 yêu cầu không liên quan!)
  const hasPendingDraftInHistory = historySection.includes('CHƯA XÁC NHẬN / CHƯA LƯU VÀO HỆ THỐNG');
  if (!hasPendingDraftInHistory || parsed.actions.length === 0) {
    parsed.replaces_previous_plan = false;
  } else {
    const normMsg = normalizeVietnamese(cleanUserText);
    const hasRevisionSignal =
      /\b(dua lai|viet lai|sua lai|chinh lai|thay lai|lam lai|hop li hon|hop ly hon|tinh la|doi sang|chuyen sang|bo mon|khong phai|nham roi|sai roi|revise|redo|replace|fix that|change.*to)\b/i.test(
        normMsg
      );
    const hasAdditiveUnrelatedSignal =
      /\b(a them|ngoai ra|them viec|them task|them lich|con nua|also add|by the way)\b/i.test(normMsg) &&
      !hasRevisionSignal;

    if (hasAdditiveUnrelatedSignal) {
      parsed.replaces_previous_plan = false;
    } else if (typeof parsed.replaces_previous_plan === 'boolean') {
      parsed.replaces_previous_plan = parsed.replaces_previous_plan || hasRevisionSignal;
    } else {
      parsed.replaces_previous_plan = hasRevisionSignal;
    }
  }

  return parsed;
}

// =========================================================================
// 9. TIME NORMALIZATION FOR ACTIONS
// =========================================================================

export function normalizeYuiActions<T extends YuiActionRecord>(actions: T[], now: Date = new Date()): T[] {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const defaultMonth = getVnDateStr(now).slice(0, 7);

  return actions.map((act) => {
    const action: any = { ...act };
    const type = action.actionType;
    if (!type || typeof type !== 'string') return act;

    if (type === 'create_calendar_event') {
      const defaultStart = new Date(now.getTime() + 60 * 60 * 1000);
      action.start_time = normalizeToVnIso(action.start_time, defaultStart, '09:00:00');
      const parsedStart = new Date(action.start_time);
      const safeStart = isNaN(parsedStart.getTime()) ? defaultStart : parsedStart;
      const defaultEnd = new Date(safeStart.getTime() + 60 * 60 * 1000);
      action.end_time = normalizeToVnIso(action.end_time, defaultEnd, '10:00:00');
      const parsedEnd = new Date(action.end_time);
      if (isNaN(parsedEnd.getTime()) || parsedEnd.getTime() <= safeStart.getTime()) {
        action.end_time = formatVnIsoString(defaultEnd);
      }
      return action as T;
    }

    if (type === 'update_calendar_event') {
      if (action.start_time) {
        const s = parseVnDateTime(action.start_time, '09:00:00');
        if (s) action.start_time = formatVnIsoString(s);
        else delete action.start_time;
      }
      if (action.end_time) {
        const e = parseVnDateTime(action.end_time, '10:00:00');
        if (e) action.end_time = formatVnIsoString(e);
        else delete action.end_time;
      }
      return action as T;
    }

    if (type === 'create_task') {
      const defaultDue = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      action.due_date = normalizeToVnIso(action.due_date, defaultDue, '23:59:00');
      return action as T;
    }

    if (type === 'update_task') {
      if (action.due_date) {
        action.due_date = normalizeToVnIso(action.due_date, undefined, '23:59:00');
      }
      return action as T;
    }

    if (type === 'upsert_budget') {
      if (typeof action.month !== 'string' || !/^\d{4}-\d{2}$/.test(action.month.trim())) {
        action.month = defaultMonth;
      } else {
        action.month = action.month.trim();
      }
      return action as T;
    }

    if (action.custom_time) {
      action.custom_time = normalizeToVnIso(action.custom_time, now, '12:00:00');
    }

    return action as T;
  });
}

// =========================================================================
// 10. ACTION SANITIZER & GROUNDING (CLEAN, GENERAL & RELIABLE)
// =========================================================================

/**
 * Phân tích ý định tiêu thụ đồ trong kho:
 * - hasGiveOrDiscard: Có cho/tặng/chia cho người khác ăn hoặc bỏ/vứt đồ không?
 * - papaAlsoAte: Sau khi tách phần cho người khác ăn, Papa có thực sự tự ăn/uống không?
 * - giveExhaustedRest: Có nói cho/bỏ hết sạch phần còn lại không?
 */
export function extractRecipientName(userText?: string): string {
  if (!userText || typeof userText !== 'string') return 'người quen';
  const rawMatch = userText.match(/(?:cho|tặng|gửi|chia cho|đưa cho)\s+([a-zA-ZÀ-ỹ0-9\s]+?)(?:\s+(?:ăn|uống|dùng|hết|món|phần|\d+)|$)/i);
  if (rawMatch && rawMatch[1]?.trim()) {
    let person = rawMatch[1].trim();
    person = person
      .replace(/^(?:e|e\.)\s+/i, 'em ')
      .replace(/^(?:a|a\.)\s+/i, 'anh ')
      .replace(/^(?:c|c\.)\s+/i, 'chị ');
    return capitalizeFirst(cleanTemporalWords(person));
  }
  const directSubjectMatch = userText.match(/\b((?:em|e\.?|anh|a\.?|chị|c\.?|bạn)\s+[a-zA-ZÀ-ỹ0-9]+)(?=\s+(?:ăn|uống|dùng|1\s*nửa|nửa|phần))/i);
  if (directSubjectMatch && directSubjectMatch[1]?.trim()) {
    let person = directSubjectMatch[1].trim();
    person = person
      .replace(/^(?:e|e\.)\s+/i, 'em ')
      .replace(/^(?:a|a\.)\s+/i, 'anh ')
      .replace(/^(?:c|c\.)\s+/i, 'chị ');
    return capitalizeFirst(cleanTemporalWords(person));
  }
  return 'người quen';
}

/**
 * Trích xuất kết quả số tiền chính xác khi Papa viết rõ phép tính cộng/trừ tài chính
 * (VD: "21.758 - 6549 = 15000 à" -> 15209, tuyệt đối không làm tròn bừa thành 15000).
 */
export function extractExplicitArithmeticAmount(userText?: string): number | null {
  if (!userText || typeof userText !== 'string') return null;

  const parseVnInt = (raw: string): number => {
    const trimmed = raw.trim();
    if (/^\d{1,3}(?:\.\d{3})+$/.test(trimmed)) {
      return Number(trimmed.replace(/\./g, ''));
    }
    if (/^\d{1,3}(?:,\d{3})+$/.test(trimmed)) {
      return Number(trimmed.replace(/,/g, ''));
    }
    if (/^\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    return NaN;
  };

  const exprRegex = /(?:^|[^\d/:.-])(\d{1,3}(?:[.,]\d{3})+|\d{3,})(\s*)([+-])(\s*)(\d{1,3}(?:[.,]\d{3})+|\d{2,})(?![\d/:.-])/g;
  let match: RegExpExecArray | null;
  while ((match = exprRegex.exec(userText)) !== null) {
    const leftRaw = match[1];
    const sp1 = match[2];
    const op = match[3];
    const sp2 = match[4];
    const rightRaw = match[5];
    const left = parseVnInt(leftRaw);
    const right = parseVnInt(rightRaw);
    if (!Number.isFinite(left) || !Number.isFinite(right)) continue;
    // Bỏ qua mẫu giống năm-tháng (VD: 2026-11 không có dấu cách)
    if (op === '-' && !sp1 && !sp2 && left >= 1900 && left <= 2100 && right <= 31) continue;
    // Chỉ kích hoạt ở quy mô tiền tệ VND (>= 1.000đ)
    if (Math.max(left, right) < 1000) continue;
    const res = op === '+' ? left + right : left - right;
    if (Number.isFinite(res) && res >= 1) {
      return Math.round(res);
    }
  }
  return null;
}

/**
 * Phát hiện yêu cầu sửa số lượng kèm đổi đơn vị đồ kho
 * (VD: "Sửa trứng trong kho từ 1 hộp thành 10 quả" -> { quantity: 10, unit: "quả" }).
 */
export function extractInventoryUnitChange(userText?: string): { quantity: number; unit: string } | null {
  if (!userText || typeof userText !== 'string') return null;
  const patterns: RegExp[] = [
    /(?:từ|tu)\s*\d+(?:[.,]\d+)?\s*[a-zA-ZÀ-ỹ]+\s+(?:thành|thanh|sang|qua)\s+(\d+(?:[.,]\d+)?)\s*([a-zA-ZÀ-ỹ]+)/i,
    /(?:đổi|doi|sửa|sua|chuyển|chuyen)\s+(?:đơn\s+vị|don\s+vi)[^0-9]{0,30}(?:thành|thanh|sang|qua)\s+(\d+(?:[.,]\d+)?)\s*([a-zA-ZÀ-ỹ]+)/i,
    /\bfrom\s+\d+(?:\.\d+)?\s*[a-z]+\s+to\s+(\d+(?:\.\d+)?)\s*([a-z]+)/i
  ];
  for (const pat of patterns) {
    const m = userText.match(pat);
    if (m && m[1] && m[2]) {
      const qty = Number(m[1].replace(',', '.'));
      const unit = m[2].trim();
      if (!isNaN(qty) && qty >= 0 && unit.length > 0 && !/^(?:đ|d|vnd|đồng|dong|k|tr|triệu|trieu)$/i.test(unit)) {
        return { quantity: qty, unit };
      }
    }
  }
  return null;
}

export function analyzePantryConsumptionIntent(userText?: string): {
  hasGiveToOther: boolean;
  hasSpoiledDiscard: boolean;
  hasGiveOrDiscard: boolean;
  papaAlsoAte: boolean;
  giveExhaustedRest: boolean;
  isEqualHalfSplit: boolean;
} {
  if (!userText || typeof userText !== 'string') {
    return {
      hasGiveToOther: false,
      hasSpoiledDiscard: false,
      hasGiveOrDiscard: false,
      papaAlsoAte: false,
      giveExhaustedRest: false,
      isEqualHalfSplit: false
    };
  }
  const norm = normalizeVietnamese(userText);

  const giveToOtherPatterns: RegExp[] = [
    /\bcho\s+(?!yui\b|papa\b|minh\b|toi\b|ban\s+than\b|vao\b|them\b|ra\b|len\b|xuong\b)[a-z0-9]+(?:\s+[a-z0-9]+){0,3}\s+(?:an|uong|dung|mang\s+ve|dem\s+ve|het|not|sach|cho|phan|\d+)\b/gi,
    /\bcho\s+(?:em|e|anh|a|chi|c|ban|me|bo|vo|chong|con|chau|dong\s+nghiep|hang\s+xom|nguoi\s+khac|co|chu|bac|ong|ba)\b(?:\s+[a-z0-9]+){0,3}/gi,
    /\b(?:em|e|anh|a|chi|c|ban|me|bo|vo|chong|con|chau|dong\s+nghiep|hang\s+xom|nguoi\s+khac)\s+(?:[a-z0-9]+\s+)?(?:an|uong)\s+(?:het|not|sach|cho|phan|goi|cai|qua|hop|chai|lon|mot\s+nua|1\s*nua|nua|1\/2|\d+\s*(?:nua|phan|goi|cai|qua|hop|chai|lon|bat|dia|mieng))\b/gi,
    /\b(?:tang|bieu|chia\s+cho|dua\s+cho|gui\s+cho)\b/gi,
    /\b(?:gave|give|giving|shared|share|fed|feed)\b/gi,
    /\bfor\s+(?!me\b|myself\b)[a-z0-9]+(?:\s+[a-z0-9]+){0,2}\s+to\s+(?:eat|drink)\b/gi
  ];

  const spoiledDiscardPatterns: RegExp[] = [
    /\b(?:vut|bo\s+di|do\s+di|hu\s+hong|thiu|bi\s+hong|het\s+han\s+bo)\b/gi,
    /\b(?:threw\s+away|throw\s+away|discarded|discard|spoiled|rotten)\b/gi
  ];

  let hasGiveToOther = false;
  let hasSpoiledDiscard = false;
  let stripped = norm;

  // Không nhầm câu Papa ĐƯỢC người khác cho đồ vào kho (VD: "mẹ cho 2kg thịt cất tủ lạnh", "được cho 5 gói mì")
  const isReceivingGift = /\b(?:duoc\s+(?:cho|tang|bieu)|(?:me|bo|ba|ong|anh|chi|em|ban|co|chu|bac|hang\s+xom|dong\s+nghiep)\s+(?:[a-z0-9]+\s+)?(?:cho|tang|gui)\b)/i.test(norm) &&
    !/\b(?:cho\s+(?:em|e|anh|a|chi|c|ban|me|bo|vo|chong|con|chau|dong\s+nghiep|hang\s+xom|nguoi\s+khac)|chia\s+cho|dua\s+cho|gui\s+cho|tang\s+(?:em|anh|chi|ban))\b/i.test(norm);

  if (!isReceivingGift) {
    for (const pat of giveToOtherPatterns) {
      pat.lastIndex = 0;
      if (pat.test(stripped)) {
        hasGiveToOther = true;
        pat.lastIndex = 0;
        stripped = stripped.replace(pat, ' ');
      }
    }
  }

  for (const pat of spoiledDiscardPatterns) {
    pat.lastIndex = 0;
    if (pat.test(stripped)) {
      hasSpoiledDiscard = true;
      pat.lastIndex = 0;
      stripped = stripped.replace(pat, ' ');
    }
  }

  const hasGiveOrDiscard = hasGiveToOther || hasSpoiledDiscard;
  const papaAlsoAte = /\b(an|an\s+vat|tu\s+nau|uong|eat|ate|eaten|eating|drank|drink)\b/i.test(stripped);
  const isEqualHalfSplit =
    hasGiveToOther &&
    papaAlsoAte &&
    /\b(?:an\s+(?:1\s*nua|mot\s+nua|nua|1\/2)\b.*\ban\s+(?:1\s*nua|mot\s+nua|nua|1\/2)\b|chia\s+doi|moi\s+nguoi\s+(?:1\s*nua|mot\s+nua|nua|1\/2)|split\s+(?:half|50\/50)|ate\s+half.*ate\s+(?:the\s+other\s+)?half)\b/i.test(norm);
  const giveExhaustedRest =
    hasGiveOrDiscard &&
    !isEqualHalfSplit &&
    /\b(het|het\s+sach|toan\s+bo|con\s+lai|all\s+the\s+rest|finished\s+all)\b/i.test(norm);

  return { hasGiveToOther, hasSpoiledDiscard, hasGiveOrDiscard, papaAlsoAte, giveExhaustedRest, isEqualHalfSplit };
}

export function isReceivingGiftInventoryIntent(userText?: string): boolean {
  if (!userText || typeof userText !== 'string') return false;
  const norm = normalizeVietnamese(userText);
  const mentionsBuying = /\b(mua|di cho|sieu thi|thanh toan|tra tien|ton|mat\s+\d|gia\s+\d|bought|buy|paid|spent|cost)\b/i.test(norm);
  if (mentionsBuying) return false;
  return /\b(?:duoc\s+(?:cho|tang|bieu)|mien\s+phi|free|gifted|gift\s+from|(?:me|bo|ba|ong|anh|chi|em|ban|co|chu|bac|hang\s+xom|dong\s+nghiep|nguoi\s+nha|que)\s+(?:[a-z0-9]+\s+)?(?:cho|tang|gui))\b/i.test(norm);
}

const SPICE_SYNONYM_GROUPS: string[][] = [
  ['muoi', 'bot canh'],
  ['dau an'],
  ['nuoc mam'],
  ['nuoc tuong', 'xi dau'],
  ['duong'],
  ['bot ngot', 'mi chinh'],
  ['hat nem'],
  ['hat tieu', 'tieu'],
  ['dau hao'],
  ['tuong ot'],
  ['tuong ca'],
  ['giam'],
  ['sa te'],
  ['nuoc hang', 'nuoc mau'],
  ['hanh kho', 'hanh tim', 'hanh cu', 'cu hanh', 'hanh ta'],
  ['toi', 'toi cu', 'toi kho', 'toi ta', 'toi co don'],
  ['gung', 'gung cu', 'gung tuoi'],
  ['sa', 'sa cay', 'cu sa'],
  ['ot', 'ot tuoi', 'ot hiem', 'ot chi thien'],
  ['ngu vi huong'],
  ['bot nghe', 'nghe'],
  ['bot ot', 'ot bot']
];

/**
 * Tìm món gia vị đã tồn tại trong kho (kể cả đang ở trạng thái out / quantity = 0)
 * để tránh tạo trùng lặp khi Papa mua bổ sung gia vị.
 */
export function findMatchingExistingSpice(itemName: string, allInv: any[]): any | null {
  if (!itemName || !Array.isArray(allInv) || allInv.length === 0) return null;
  const spices = allInv.filter((i) => i && i.category === 'spices');
  if (spices.length === 0) return null;

  const normName = normalizeVietnamese(cleanTemporalWords(itemName));
  if (!normName) return null;

  const direct = spices.find((s) => {
    const sn = normalizeVietnamese(s.name || '');
    return sn && (sn === normName || normName.includes(sn) || sn.includes(normName));
  });
  if (direct) return direct;

  const hasTerm = (text: string, term: string) =>
    term.length <= 4
      ? new RegExp(`(?:^|\\s)${term}(?:$|\\s)`).test(text)
      : text.includes(term);

  for (const group of SPICE_SYNONYM_GROUPS) {
    if (group.some((t) => hasTerm(normName, t))) {
      const matched = spices.find((s) => {
        const sn = normalizeVietnamese(s.name || '');
        return sn && group.some((t) => hasTerm(sn, t));
      });
      if (matched) return matched;
    }
  }

  return null;
}

/**
 * Tính danh sách timestamp ISO (+07:00) chính xác của các buổi xảy ra thực tế
 * của một lịch lặp định kỳ ứng với danh sách ngày muốn bỏ qua/ngoại lệ.
 * Tự động lọc bỏ các ngày không nằm trong lịch lặp (VD: T7/CN đối với lịch làm T2-T6).
 */
export function resolveRecurringExceptionOccurrences(event: any, rawDates: string[]): string[] {
  if (!event || !event.start_time || !Array.isArray(rawDates) || rawDates.length === 0) return [];
  const evStart = new Date(event.start_time);
  if (isNaN(evStart.getTime())) return [];

  const evStartVn = new Date(evStart.getTime() + 7 * 60 * 60 * 1000);
  const evH = evStartVn.getUTCHours();
  const evM = evStartVn.getUTCMinutes();
  const evS = evStartVn.getUTCSeconds();
  const recType = event.recurrence_type || 'WEEKLY';
  const activeDays: number[] = recType === 'DAILY'
    ? [0, 1, 2, 3, 4, 5, 6]
    : (Array.isArray(event.recurrence_days) && event.recurrence_days.length > 0
        ? event.recurrence_days.map((n: any) => Number(n))
        : [getVnDayOfWeek(evStart)]);

  const recEndMs = event.recurrence_end ? new Date(event.recurrence_end).getTime() : null;
  const seenKeys = new Set<string>();
  const results: { key: string; iso: string }[] = [];

  for (const raw of rawDates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    let year = 0, month = 0, day = 0;
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\b|T|\s|$)/);
    const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\b|\s|$)/);
    if (ymdMatch) {
      year = Number(ymdMatch[1]);
      month = Number(ymdMatch[2]);
      day = Number(ymdMatch[3]);
    } else if (dmyMatch) {
      day = Number(dmyMatch[1]);
      month = Number(dmyMatch[2]);
      year = Number(dmyMatch[3]);
    } else {
      const parsed = parseVnDateTime(trimmed, '09:00:00') || new Date(trimmed);
      if (parsed && !isNaN(parsed.getTime())) {
        const vnStr = getVnDateStr(parsed);
        const parts = vnStr.split('-').map(Number);
        if (parts.length === 3) {
          [year, month, day] = parts;
        }
      }
    }

    if (!year || month < 1 || month > 12 || day < 1 || day > 31) continue;
    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (seenKeys.has(key)) continue;

    const occStart = new Date(Date.UTC(year, month - 1, day, evH, evM, evS) - 7 * 60 * 60 * 1000);
    if (isNaN(occStart.getTime())) continue;
    // Kiểm tra ngày hợp lệ không bị tràn tháng (VD 31/02)
    if (getVnDateStr(occStart) !== key) continue;

    if (occStart.getTime() < evStart.getTime() - 60_000) continue;
    if (recEndMs !== null && !isNaN(recEndMs) && occStart.getTime() > recEndMs) continue;

    let matchesRecurrence = true;
    if (recType === 'WEEKLY') {
      matchesRecurrence = activeDays.includes(getVnDayOfWeek(occStart));
    } else if (recType === 'MONTHLY') {
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      matchesRecurrence = day === Math.min(evStartVn.getUTCDate(), daysInMonth);
    } else if (recType === 'YEARLY') {
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      matchesRecurrence = (month - 1) === evStartVn.getUTCMonth() && day === Math.min(evStartVn.getUTCDate(), daysInMonth);
    }

    if (!matchesRecurrence) continue;

    seenKeys.add(key);
    results.push({ key, iso: formatVnIsoString(occStart) });
  }

  results.sort((a, b) => a.key.localeCompare(b.key));
  return results.map((r) => r.iso);
}

/**
 * Trích xuất các ngày "đi làm trở lại / quay lại làm việc" từ lịch sử hội thoại
 * để tuyệt đối không nhầm ngày đi làm lại thành ngày nghỉ/bỏ qua lịch.
 */
export function extractReturnToWorkDates(historyText?: string): Set<string> {
  const dates = new Set<string>();
  if (!historyText || typeof historyText !== 'string') return dates;

  const patterns: RegExp[] = [
    /(?:thời gian\s+)?(?:đi làm\s+(?:trở\s+)?lại|quay lại làm việc|làm việc trở lại)[^\n.]{0,80}?(\d{1,2})\/(\d{1,2})\/(\d{4})/gi,
    /(?:return(?:ing)?\s+to\s+work|back\s+to\s+work)[^\n.]{0,60}?(\d{4})-(\d{1,2})-(\d{1,2})/gi
  ];

  for (let i = 0; i < patterns.length; i++) {
    const pat = patterns[i];
    let m: RegExpExecArray | null;
    while ((m = pat.exec(historyText)) !== null) {
      let y = 0, mo = 0, d = 0;
      if (i === 0) {
        d = Number(m[1]);
        mo = Number(m[2]);
        y = Number(m[3]);
      } else {
        y = Number(m[1]);
        mo = Number(m[2]);
        d = Number(m[3]);
      }
      if (y >= 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        dates.add(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
    }
  }
  return dates;
}

/**
 * Trích xuất ngày cụ thể gần nhất được nhắc tới trong lịch sử hội thoại (VD: "ngày 29/12" -> "2026-12-29")
 * để bảo vệ các câu nói tiếp nối dạng "tối đó", "hôm đó", "ngày đó" khỏi bị gán nhầm ngày hôm nay.
 */
export function extractLastReferencedDateFromHistory(historyText?: string, now: Date = new Date()): string | null {
  if (!historyText || typeof historyText !== 'string') return null;
  const nowVn = getVnDateStr(now);
  const currentYear = Number(nowVn.slice(0, 4)) || now.getFullYear();

  const matches: string[] = [];
  const pat = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g;
  let m: RegExpExecArray | null;
  while ((m = pat.exec(historyText)) !== null) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = m[3] ? Number(m[3]) : currentYear;
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100) {
      const candidate = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const testDate = new Date(`${candidate}T12:00:00+07:00`);
      if (!isNaN(testDate.getTime()) && getVnDateStr(testDate) === candidate) {
        matches.push(candidate);
      }
    }
  }
  return matches.length > 0 ? matches[matches.length - 1] : null;
}

const NON_PANTRY_ENTERTAINMENT_REGEX = /\b(co ty phu|monopoly|board\s*game|do choi|tro choi|bai uno|ma soi|lego|gau bong|sach|truyen tranh|manga|novel|ve xem phim|toy|puzzle)\b/i;
const NON_PANTRY_SHOPPING_REGEX = /\b(quan ao|ao thun|ao so mi|quan jean|vay|giay|dep|tui xach|balo|vi da|dong ho|tai nghe|ban phim|chuot may tinh|op lung|cu sac|cap sac|my pham|son moi|nuoc hoa)\b/i;

export async function sanitizeYuiPlanActions(userId: string, rawActions: any[], userText?: string, now: Date = new Date(), historyText?: string, yuiReply?: string): Promise<any[]> {
  if (!Array.isArray(rawActions) || rawActions.length === 0) return [];

  const returnToWorkDates = extractReturnToWorkDates(historyText);
  const lastHistoryDateVn = extractLastReferencedDateFromHistory(historyText, now);

  const { hasGiveToOther, hasSpoiledDiscard, hasGiveOrDiscard, papaAlsoAte, giveExhaustedRest, isEqualHalfSplit } = analyzePantryConsumptionIntent(userText);
  const onlyOthersAte = hasGiveOrDiscard && !papaAlsoAte;
  const receivingGiftInv = isReceivingGiftInventoryIntent(userText);
  const explicitArithmeticAmount = extractExplicitArithmeticAmount(userText);
  const explicitUnitChange = extractInventoryUnitChange(userText);

  const [allWallets, allInv, openDebts, activeTasks, recurringCalendarEvents, recentCalendarEvents, shoppingItems] = await Promise.all([
    Wallet.find({ user_id: userId }).lean(),
    Inventory.find({ user_id: userId }).lean(),
    Debt.find({ user_id: userId, status: { $ne: 'paid' } }).lean(),
    Task.find({ user_id: userId }).sort({ createdAt: -1 }).limit(100).lean(),
    CalendarEvent.find({ user_id: userId, is_recurring: true, is_cancelled: { $ne: true } }).lean(),
    CalendarEvent.find({ user_id: userId, is_recurring: { $ne: true }, is_cancelled: { $ne: true } }).sort({ start_time: -1 }).limit(100).lean(),
    ShoppingItem.find({ user_id: userId, checked: false }).limit(50).lean()
  ]);
  const calendarEvents = [...(recurringCalendarEvents as any[]), ...(recentCalendarEvents as any[])];

  // Lấy giao dịch mua kho gốc cho các món trong kho để tính chính xác số tiền hoàn ví về 0 khi cho đồ kho
  const invTxIds = (allInv as any[])
    .map((i) => i.transaction_id)
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));
  const invTxList = invTxIds.length > 0
    ? await Transaction.find({ _id: { $in: invTxIds }, user_id: userId }).select('_id amount wallet_id').lean()
    : [];
  const invTxById = new Map<string, any>(invTxList.map((t: any) => [String(t._id), t]));

  const defaultWallet = allWallets.find((w: any) => w.type === 'cash') || allWallets[0] || null;

  const resolveWalletId = (inputWalletId?: any, inputWalletName?: any): { id: string; name: string } | null => {
    if (inputWalletId && mongoose.Types.ObjectId.isValid(String(inputWalletId))) {
      const byId = (allWallets as any[]).find((w) => String(w._id) === String(inputWalletId));
      if (byId) return { id: String(byId._id), name: byId.name };
    }
    if (inputWalletName && typeof inputWalletName === 'string') {
      const normInput = normalizeVietnamese(inputWalletName);
      const byName = (allWallets as any[]).find((w) => normalizeVietnamese(w.name).includes(normInput) || normInput.includes(normalizeVietnamese(w.name)));
      if (byName) return { id: String(byName._id), name: byName.name };
    }
    if (defaultWallet) {
      return { id: String(defaultWallet._id), name: defaultWallet.name };
    }
    return null;
  };

  const findInv = (invId?: any, name?: any) => {
    if (invId && mongoose.Types.ObjectId.isValid(String(invId))) {
      const byId = (allInv as any[]).find((i) => String(i._id) === String(invId));
      if (byId) return byId;
    }
    if (name && typeof name === 'string') {
      const norm = normalizeVietnamese(cleanTemporalWords(name));
      const exact = (allInv as any[]).find((i) => normalizeVietnamese(i.name) === norm);
      if (exact) return exact;
      return (allInv as any[]).find((i) => {
        const n = normalizeVietnamese(i.name);
        return n.includes(norm) || norm.includes(n);
      }) || null;
    }
    return null;
  };

  let sanitized: any[] = [];

  for (const act of rawActions) {
    if (!act || typeof act !== 'object' || !act.actionType) continue;
    const a = { ...act };
    const type = a.actionType;

    // 1. MEAL
    if (type === 'meal') {
      a.food_name = capitalizeFirst(cleanTemporalWords(a.food_name || a.description || 'Món ăn'));
      a.amount = Math.max(0, Math.round(Number(a.amount || a.cost) || 0));
      a.calo = Math.max(0, Number(a.calo) || 0);
      a.protein = Math.max(0, Number(a.protein) || 0);
      a.fat = Math.max(0, Number(a.fat) || 0);
      a.carbs = Math.max(0, Number(a.carbs ?? a.carb) || 0);
      a.carb = a.carbs;
      a.meal_tier = ['HEAVY', 'LIGHT', 'DRINK'].includes(a.meal_tier) ? a.meal_tier : (a.calo > 500 ? 'HEAVY' : 'LIGHT');

      // Tự nấu / Ăn đồ trong kho
      if (a.source === 'home' || (Array.isArray(a.ingredients_used) && a.ingredients_used.length > 0)) {
        a.source = 'home';
        a.amount = 0;
        delete a.wallet_id;
        delete a.walletName;
        if (Array.isArray(a.ingredients_used)) {
          const validIngredients: any[] = [];
          for (const ing of a.ingredients_used) {
            const matched = findInv(ing.invId, ing.name);
            const rawQty = Math.max(0.01, Number(ing.qty) || 1);
            if (matched) {
              const isSpice = matched.category === 'spices';
              // Gia vị khi hết là sự kiện chuyển trạng thái kho chứ không đưa cả chai vào lịch sử ăn uống
              if (isSpice && (rawQty >= 50 || (matched.quantity && rawQty >= Number(matched.quantity) - 1e-6))) {
                continue;
              }
              const converted = convertQtyToInventoryUnit(rawQty, ing.unit, matched.unit, Number(matched.quantity) || undefined);
              validIngredients.push({
                invId: String(matched._id),
                name: matched.name,
                qty: converted,
                unit: matched.unit
              });
            } else {
              validIngredients.push({
                name: capitalizeFirst(cleanTemporalWords(ing.name || 'Nguyên liệu')),
                qty: rawQty,
                unit: ing.unit || 'phần'
              });
            }
          }
          a.ingredients_used = validIngredients;
        }
      } else {
        a.source = 'eat_out';
        if (a.amount > 0) {
          const w = resolveWalletId(a.wallet_id, a.walletName);
          if (w) {
            a.wallet_id = w.id;
            a.walletName = w.name;
          }
          // Loại bỏ action expense thừa trước đó nếu cùng ăn uống và trùng với meal ăn ngoài này (tránh trừ ví 2 lần, không xóa nhầm chi khác như đổ xăng/gửi xe)
          const normFood = normalizeVietnamese(a.food_name || '');
          sanitized = sanitized.filter((s) => {
            if (s.actionType !== 'expense') return true;
            const normDesc = normalizeVietnamese(s.description || '');
            const isFoodLike = s.category === 'food' || (normFood && normDesc && (normFood.includes(normDesc) || normDesc.includes(normFood)));
            const sameAmount = Math.abs(Number(s.amount) - a.amount) <= 1000;
            return !(isFoodLike && sameAmount);
          });
        }
      }

      // Bảo vệ lớp 2 (KB-016): Đảm bảo ai_description của bữa ăn LUÔN có con số định lượng cụ thể
      // để không gây mơ hồ cho báo cáo phân tích sức khỏe AI về sau!
      const rawDesc = typeof a.ai_description === 'string' ? a.ai_description.trim() : '';
      const normDescForQty = normalizeVietnamese(rawDesc);
      const hasQuantifiedUnit = /\b\d+(?:[.,/]\d+)?\s*(g|gr|gram|kg|ml|l|lit|qua|trai|hu|hop|bat|chen|dia|goi|mieng|lat|muong|thia|ly|coc|to|cai|vien|thanh|phan|cup|oz|egg|eggs|tbsp|tsp)\b/i.test(
        normDescForQty
      );
      if (!hasQuantifiedUnit) {
        const qtyParts: string[] = [];
        if (Array.isArray(a.ingredients_used) && a.ingredients_used.length > 0) {
          for (const ing of a.ingredients_used) {
            if (ing?.name && ing?.qty) {
              qtyParts.push(`${ing.qty} ${ing.unit || 'phần'} ${ing.name}`.trim());
            }
          }
        }
        // Trích thêm các cụm có số lượng từ câu nói gốc của Papa nếu chưa có trong ingredients_used (VD: "60g bơ đậu phộng", "nửa bát con yến mạch")
        if (userText) {
          const cleanPrompt = cleanTemporalWords(userText);
          const segments = cleanPrompt
            .split(/\+|,|(?:\bvà\b|\bva\b|\bvới\b|\bvoi\b)/i)
            .map((s) => s.trim())
            .filter(Boolean);
          for (const seg of segments) {
            const normSeg = normalizeVietnamese(seg);
            const hasQtyInSeg = /(\d+(?:[.,/]\d+)?|\bnua\b|\b1\/2\b|\b1\/3\b|\b1\/4\b)/i.test(normSeg);
            if (!hasQtyInSeg || seg.length > 60) continue;
            const alreadyMentioned = qtyParts.some((p) => {
              const np = normalizeVietnamese(p);
              return normSeg.split(/\s+/).filter((w) => w.length >= 3).some((w) => np.includes(w));
            });
            if (!alreadyMentioned) {
              qtyParts.push(seg.replace(/^(ăn|uống|an|uong)\s+/i, '').trim());
            }
          }
        }
        if (qtyParts.length > 0) {
          const prefix = `Định lượng: ${qtyParts.join(', ')}`;
          a.ai_description = rawDesc ? `${prefix}. ${rawDesc}` : prefix;
        }
      }

      sanitized.push(a);
      continue;
    }

    // 2. DELETE_MEAL
    if (type === 'delete_meal') {
      if (a.meal_id && mongoose.Types.ObjectId.isValid(String(a.meal_id))) {
        sanitized.push(a);
      }
      continue;
    }

    // 3. EXPENSE / INCOME
    if (type === 'expense' || type === 'income') {
      a.amount = Math.max(1, Math.round(Number(a.amount) || 0));
      a.description = cleanActionDescription(a.description || a.name || (type === 'expense' ? 'Chi tiêu' : 'Thu nhập'));
      const w = resolveWalletId(a.wallet_id, a.walletName);
      if (w) {
        a.wallet_id = w.id;
        a.walletName = w.name;

        // Nếu đã có action meal (ăn ngoài) cùng món/danh mục ăn uống và trùng số tiền, bỏ qua expense này để tránh trừ ví 2 lần
        if (type === 'expense') {
          const normDesc = normalizeVietnamese(a.description || '');
          const duplicateEatOutMeal = sanitized.some((s) => {
            if (s.actionType !== 'meal' || s.source !== 'eat_out' || Number(s.amount) <= 0) return false;
            const normFood = normalizeVietnamese(s.food_name || '');
            const isFoodLike = a.category === 'food' || (normFood && normDesc && (normFood.includes(normDesc) || normDesc.includes(normFood)));
            const sameAmount = Math.abs(Number(s.amount) - a.amount) <= 1000;
            return isFoodLike && sameAmount;
          });
          if (duplicateEatOutMeal) {
            continue;
          }
        }

        sanitized.push(a);
      }
      continue;
    }

    // 4. TRANSFER
    if (type === 'transfer') {
      a.amount = Math.max(1, Math.round(Number(a.amount) || 0));
      a.description = cleanActionDescription(a.description || 'Chuyển tiền');
      const fromW = resolveWalletId(a.wallet_id, a.walletName);
      const toW = resolveWalletId(a.to_wallet_id, a.toWalletName);
      if (fromW && toW && fromW.id !== toW.id) {
        a.wallet_id = fromW.id;
        a.to_wallet_id = toW.id;
        a.walletName = fromW.name;
        a.toWalletName = toW.name;
        sanitized.push(a);
      }
      continue;
    }

    // 5. DEBTS
    if (type === 'debt_lent' || type === 'debt_borrowed') {
      a.amount = Math.max(1, Math.round(Number(a.amount) || 0));
      a.personName = capitalizeFirst(cleanTemporalWords(a.personName || a.person || 'Người quen'));
      const w = resolveWalletId(a.wallet_id, a.walletName);
      if (w) {
        a.wallet_id = w.id;
        sanitized.push(a);
      }
      continue;
    }

    if (type === 'pay_debt' || type === 'borrow_more_debt') {
      a.amount = Math.max(1, Math.round(Number(a.amount) || 0));
      let debt = (openDebts as any[]).find((d) => String(d._id) === String(a.debt_id));
      const personQuery = a.personName || a.person;
      if (!debt && personQuery) {
        const normP = normalizeVietnamese(personQuery);
        debt = (openDebts as any[]).find((d) => normalizeVietnamese(d.personName).includes(normP) || normP.includes(normalizeVietnamese(d.personName)));
      }
      if (debt) {
        a.debt_id = String(debt._id);
        a.debt_type = debt.type;
        a.personName = debt.personName;
        a.person = debt.personName;
        const w = resolveWalletId(a.wallet_id, a.walletName);
        if (w) a.wallet_id = w.id;
        sanitized.push(a);
      }
      continue;
    }

    // 6. TASKS
    if (type === 'create_task') {
      a.title = capitalizeFirst(cleanTemporalWords(a.title || a.name || 'Nhiệm vụ mới'));
      a.quest_rank = ['S', 'A', 'B', 'C', 'D'].includes(a.quest_rank) ? a.quest_rank : 'C';
      sanitized.push(a);
      continue;
    }

    if (type === 'complete_task' || type === 'delete_task' || type === 'update_task') {
      // Bảo vệ lớp 2 (KB-015): Khi Papa nói "bỏ qua 2 task này, kiểm tra các task khác" / "để tối" / "task cuối ngày",
      // đây là lệnh lọc thông tin (chỉ xem), TUYỆT ĐỐI KHÔNG đánh dấu COMPLETED hoặc xóa nhầm task!
      const normUserForTask = normalizeVietnamese(userText || '');
      const isTaskFilterOrSkipIntent =
        /\b(bo qua|dung nhac|khong nhac|gat qua|khong tinh|khong xet|chua lam|chua xong|de toi|cuoi ngay|gio la chieu|gio la sang|gio la trua|kiem tra.*khac|xem.*khac|task khac|viec khac|nhiem vu khac|skip|ignore|exclude|other tasks?|check other)\b/i.test(
          normUserForTask
        );
      const hasExplicitTaskCompleteIntent =
        /\b(da lam|lam xong|da xong|hoan thanh|xong roi|tick xong|tich xong|nop xong|completed|finished|marked? done|done)\b/i.test(
          normUserForTask
        );
      const hasExplicitTaskDeleteIntent =
        /\b(xoa|huy bo|delete|remove)\b/i.test(normUserForTask) &&
        !/\b(kiem tra.*khac|xem.*khac|task khac|viec khac|nhiem vu khac|other tasks?)\b/i.test(normUserForTask);

      if (
        (type === 'complete_task' || (type === 'update_task' && a.status === 'COMPLETED')) &&
        isTaskFilterOrSkipIntent &&
        !hasExplicitTaskCompleteIntent
      ) {
        continue;
      }
      if (type === 'delete_task' && isTaskFilterOrSkipIntent && !hasExplicitTaskDeleteIntent) {
        continue;
      }

      let task = (activeTasks as any[]).find((t) => String(t._id) === String(a.task_id));
      if (!task && (a.title || a.original_title)) {
        const normTitle = normalizeVietnamese(cleanTemporalWords(a.title || a.original_title));
        task = (activeTasks as any[]).find((t) => normalizeVietnamese(t.title).includes(normTitle));
      }
      if (task) {
        a.task_id = String(task._id);
        if (a.title) a.title = capitalizeFirst(cleanTemporalWords(a.title));
        sanitized.push(a);
      }
      continue;
    }

    // 7. CALENDAR
    if (type === 'create_calendar_event') {
      a.title = capitalizeFirst(cleanTemporalWords(a.title || a.name || 'Lịch hẹn mới'));
      // Bảo vệ ngữ cảnh "tối đó / hôm đó / ngày đó": nếu LLM vô tình gán ngày hôm nay thì kéo về đúng ngày vừa thảo luận trong history
      if (lastHistoryDateVn && userText) {
        const normU = normalizeVietnamese(userText);
        const hasAnaphoricSingleDay = /\b(toi do|sang do|trua do|chieu do|hom do|ngay do|that evening|that day|that night)\b/i.test(normU);
        const hasExplicitDateInMsg = /\b\d{1,2}\/\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b/.test(userText);
        const todayVn = getVnDateStr(now);
        if (hasAnaphoricSingleDay && !hasExplicitDateInMsg && lastHistoryDateVn !== todayVn) {
          if (typeof a.start_time === 'string' && a.start_time.startsWith(todayVn)) {
            a.start_time = lastHistoryDateVn + a.start_time.slice(todayVn.length);
          }
          if (typeof a.end_time === 'string' && a.end_time.startsWith(todayVn)) {
            a.end_time = lastHistoryDateVn + a.end_time.slice(todayVn.length);
          }
        }
      }
      sanitized.push(a);
      continue;
    }

    if (type === 'update_calendar_event' || type === 'delete_calendar_event') {
      const rawEventId = String(a.event_id || '');
      const baseEventId = rawEventId.includes('_') ? rawEventId.split('_')[0] : rawEventId;
      let event = (calendarEvents as any[]).find((e) => String(e._id) === baseEventId);
      if (!event && a.title) {
        const normTitle = normalizeVietnamese(cleanTemporalWords(a.title));
        event = (calendarEvents as any[]).find((e) => {
          const evNorm = normalizeVietnamese(e.title || '');
          return evNorm && normTitle && (evNorm.includes(normTitle) || normTitle.includes(evNorm));
        });
      }
      if (event) {
        a.event_id = String(event._id);
        if (rawEventId.includes('_') && !a.exception_date) {
          a.exception_date = rawEventId.split('_').slice(1).join('_');
        }

        const rawExceptionList: string[] = [];
        if (Array.isArray(a.exception_dates)) {
          for (const d of a.exception_dates) {
            if (d) rawExceptionList.push(String(d));
          }
        }
        if (a.exception_date || a.exceptionDate) {
          rawExceptionList.push(String(a.exception_date || a.exceptionDate));
        }

        if (type === 'delete_calendar_event' && event.is_recurring && a.scope !== 'series' && rawExceptionList.length > 0) {
          const validOccurrences = resolveRecurringExceptionOccurrences(event, rawExceptionList);
          const normUserText = normalizeVietnamese(userText || '');
          for (const occIso of validOccurrences) {
            const occDateKey = getVnDateStr(occIso);
            // Loại bỏ ngày "đi làm trở lại" nếu bị LLM kéo nhầm từ thông báo nghỉ lễ (trừ khi Papa trực tiếp gõ ngày đó trong câu hiện tại)
            if (returnToWorkDates.has(occDateKey)) {
              const [yy, mm, dd] = occDateKey.split('-');
              const dmyShort = `${Number(dd)}/${Number(mm)}`;
              const dmyPad = `${dd}/${mm}`;
              if (!normUserText.includes(dmyShort) && !normUserText.includes(dmyPad) && !normUserText.includes(occDateKey)) {
                continue;
              }
            }
            const alreadyQueued = sanitized.some(
              (s) =>
                s.actionType === 'delete_calendar_event' &&
                String(s.event_id) === String(event._id) &&
                s.scope === 'exception' &&
                s.exception_date &&
                getVnDateStr(s.exception_date) === occDateKey
            );
            if (!alreadyQueued) {
              sanitized.push({
                actionType: 'delete_calendar_event',
                event_id: String(event._id),
                title: event.title,
                scope: 'exception',
                exception_date: occIso
              });
            }
          }
          continue;
        }

        if (type === 'update_calendar_event' && event.is_recurring && a.scope !== 'series' && rawExceptionList.length > 0) {
          const validOccurrences = resolveRecurringExceptionOccurrences(event, [rawExceptionList[0]]);
          if (validOccurrences.length > 0) {
            a.scope = 'exception';
            a.updateType = 'exception';
            a.exception_date = validOccurrences[0];
          }
        }

        if (a.title) a.title = capitalizeFirst(cleanTemporalWords(a.title));
        else a.title = event.title;
        sanitized.push(a);
      }
      continue;
    }

    // 8. SHOPPING
    if (type === 'create_shopping_item') {
      a.name = capitalizeFirst(cleanTemporalWords(a.name || a.food_name || 'Món đồ'));
      a.quantity = Math.max(0.1, Number(a.quantity) || 1);
      a.unit = a.unit || 'món';
      a.category = ['food', 'household', 'other'].includes(a.category) ? a.category : 'food';
      sanitized.push(a);
      continue;
    }

    if (type === 'purchase_shopping') {
      a.name = capitalizeFirst(cleanTemporalWords(a.name || 'Món đồ'));
      a.quantity = Math.max(0.01, Number(a.quantity) || 1);
      a.unit = a.unit || 'món';
      a.amount = Math.max(0, Math.round(Number(a.amount) || 0));
      if (a.inventory_category === 'spices') {
        a.stock_status = ['stable', 'low', 'out'].includes(a.stock_status) ? a.stock_status : 'stable';
      }
      if (a.amount > 0) {
        const w = resolveWalletId(a.wallet_id, a.walletName);
        if (w) {
          a.wallet_id = w.id;
          a.walletName = w.name;
        }
      }
      if (!a.shopping_item_id) {
        const normN = normalizeVietnamese(a.name);
        const matchShop = (shoppingItems as any[]).find((s) => normalizeVietnamese(s.name).includes(normN));
        if (matchShop) a.shopping_item_id = String(matchShop._id);
      }
      sanitized.push(a);
      continue;
    }

    // 9. INVENTORY
    if (type === 'create_inventory') {
      a.name = capitalizeFirst(cleanTemporalWords(a.name || 'Món đồ'));
      a.category = ['food', 'spices', 'utilities'].includes(a.category) ? a.category : 'food';
      if (a.category === 'spices') {
        a.stock_status = ['stable', 'low', 'out'].includes(a.stock_status) ? a.stock_status : 'stable';
        // Gia vị luôn quản lý theo trạng thái (stable/low/out), KHÔNG lưu số gram cân siêu thị (VD: 157g hành củ -> 1 túi, stable)
        const rawUnitNorm = normalizeVietnamese(a.unit || '');
        const isWeightOrVolumeUnit = /^(g|gr|gram|kg|ml|l|lit)$/.test(rawUnitNorm);
        if (a.stock_status === 'out') {
          a.quantity = 0;
        } else if (isWeightOrVolumeUnit || Number(a.quantity) > 10) {
          a.quantity = 1;
          a.unit = isWeightOrVolumeUnit ? 'túi' : (a.unit || 'gói');
        } else {
          a.quantity = Math.max(1, Number(a.quantity) || 1);
        }
        a.unit = a.unit || 'gói';
      } else {
        a.quantity = Math.max(0.01, Number(a.quantity) || 1);
        a.unit = a.unit || 'món';
        a.stock_status = a.stock_status || 'stable';
      }
      if (a.isGift === true || receivingGiftInv) {
        a.isGift = true;
        a.amount = 0;
        delete a.wallet_id;
        delete a.walletName;
      } else if (a.amount && Number(a.amount) > 0) {
        const w = resolveWalletId(a.wallet_id, a.walletName);
        if (w) {
          a.wallet_id = w.id;
          a.walletName = w.name;
        }
      }
      sanitized.push(a);
      continue;
    }

    if (type === 'update_inventory') {
      const item = findInv(a.inv_id || a.invId, a.name);
      if (item) {
        const rawRequestedUnit = typeof a.unit === 'string' ? a.unit.trim() : '';
        a.inv_id = String(item._id);
        a.name = item.name;
        a.category = item.category;

        // Cho phép đổi đơn vị (VD: "Sửa trứng từ 1 hộp thành 10 quả") khi operation === 'set' hoặc user nói rõ đổi đơn vị
        const isDeltaOrDiscard = a.operation === 'add' || a.operation === 'deduct' || a.operation === 'discard' || a.operation === 'delete';
        if (!isDeltaOrDiscard && explicitUnitChange && item.category !== 'spices') {
          a.operation = 'set';
          a.quantity = explicitUnitChange.quantity;
          a.unit = explicitUnitChange.unit;
          if (normalizeVietnamese(explicitUnitChange.unit) !== normalizeVietnamese(item.unit || '')) {
            a.unit_changed = true;
          }
        } else if (!isDeltaOrDiscard && rawRequestedUnit && normalizeVietnamese(rawRequestedUnit) !== normalizeVietnamese(item.unit || '') && item.category !== 'spices') {
          a.operation = 'set';
          a.unit = rawRequestedUnit;
          a.unit_changed = true;
        } else {
          a.unit = item.unit;
        }

        // Bất kỳ món đồ nào thuộc danh mục "spices" (Gia vị / Phụ phẩm): giữ đúng trạng thái stable/low/out, chỉ đặt quantity=0 khi out/discard
        const isSpice = item.category === 'spices';
        if (isSpice) {
          // Xóa gia vị khỏi meal.ingredients_used nếu lỡ bị nhét vào
          for (const act of sanitized) {
            if (act.actionType === 'meal' && Array.isArray(act.ingredients_used)) {
              act.ingredients_used = act.ingredients_used.filter((ing: any) => String(ing.invId) !== String(item._id));
            }
          }
          const validStatus = ['stable', 'low', 'out'].includes(a.stock_status) ? a.stock_status : undefined;
          if (validStatus) {
            a.stock_status = validStatus;
            a.quantity = validStatus === 'out' ? 0 : Math.max(1, Number(a.quantity) || Number(item.originalQuantity) || 1);
          } else if (a.operation === 'discard' || a.quantity === 0) {
            a.stock_status = 'out';
            a.quantity = 0;
          }
          sanitized.push(a);
          continue;
        }

        // Đối với thực phẩm chính: chỉ chặn update_inventory trùng lặp khi KHÔNG có ý định cho người khác ăn / bỏ đi phần khác
        if (!hasGiveOrDiscard) {
          const alreadyDeductedInMeal = sanitized.some(
            (act) => act.actionType === 'meal' && act.source === 'home' && Array.isArray(act.ingredients_used) &&
              act.ingredients_used.some((ing: any) => String(ing.invId) === String(item._id))
          );
          if (alreadyDeductedInMeal) {
            continue;
          }
        }

        sanitized.push(a);
      }
      continue;
    }

    // 10. UPDATE_TRANSACTION (bảo vệ tính chính xác từng đồng & chống lỗi LLM gõ thừa chữ số / làm tròn bừa)
    if (type === 'update_transaction') {
      const txId = String(a.transaction_id || a.id || '');
      if (mongoose.Types.ObjectId.isValid(txId)) {
        a.transaction_id = txId;
        if (a.description) {
          a.description = cleanActionDescription(a.description);
        }
        if (a.wallet_id || a.walletName) {
          const w = resolveWalletId(a.wallet_id, a.walletName);
          if (w) {
            a.wallet_id = w.id;
            a.walletName = w.name;
          }
        }
        if (a.amount !== undefined) {
          a.amount = Math.max(1, Math.round(Number(a.amount) || 0));
        }
        if (explicitArithmeticAmount !== null) {
          a.amount = explicitArithmeticAmount;
        }
        sanitized.push(a);
      }
      continue;
    }

    // 11. WEIGHT & RECIPE & BUDGET
    if (type === 'record_weight') {
      a.weight = Number(a.weight);
      if (!isNaN(a.weight) && a.weight >= 20 && a.weight <= 300) {
        sanitized.push(a);
      }
      continue;
    }

    if (type === 'create_recipe') {
      a.name = capitalizeFirst(cleanTemporalWords(a.name || 'Công thức'));
      a.ingredients = Array.isArray(a.ingredients) ? a.ingredients : [];
      sanitized.push(a);
      continue;
    }

    if (type === 'upsert_budget') {
      a.limit = Math.max(0, Math.round(Number(a.limit || a.amount) || 0));
      if (a.category && a.limit > 0) {
        sanitized.push(a);
      }
      continue;
    }

    sanitized.push(a);
  }

  // Tự động gộp cặp giao dịch "Trả hộ bằng ví A" & "Nhận lại tiền qua ví B" thành duy nhất 1 giao dịch transfer
  const userMentionsReimbursement = /trả hộ|chi hộ|thanh toán hộ|ứng hộ|ứng tiền|mua hộ|chuyển trả|hoàn tiền|hoàn lại|bắn lại|đưa lại/i.test(userText || '');
  const expenseIndex = sanitized.findIndex(
    (act) => act.actionType === 'expense' && (
      /trả hộ|chi hộ|thanh toán hộ|ứng hộ|ứng tiền|mua hộ/i.test(act.description || '') ||
      userMentionsReimbursement
    )
  );
  if (expenseIndex !== -1) {
    const exp = sanitized[expenseIndex];
    const incomeIndex = sanitized.findIndex(
      (act, idx) => idx !== expenseIndex && act.actionType === 'income' &&
        Math.abs(Number(act.amount) - Number(exp.amount)) < 1 &&
        act.wallet_id && exp.wallet_id && act.wallet_id !== exp.wallet_id &&
        (/trả lại|bắn lại|hoàn lại|hoàn tiền|chuyển lại|chuyển trả|gửi lại|đưa lại|trả tiền|thu hồi/i.test(act.description || '') || userMentionsReimbursement)
    );
    if (incomeIndex !== -1) {
      const inc = sanitized[incomeIndex];
      const transferDesc = cleanActionDescription(exp.description || 'Trả hộ tiền');
      const transferAction = {
        actionType: 'transfer',
        amount: exp.amount,
        wallet_id: exp.wallet_id,
        to_wallet_id: inc.wallet_id,
        walletName: exp.walletName,
        toWalletName: inc.walletName,
        description: transferDesc,
        custom_time: exp.custom_time || inc.custom_time
      };
      sanitized = sanitized.filter((_, idx) => idx !== expenseIndex && idx !== incomeIndex);
      sanitized.push(transferAction);
    }
  }

  // Bảo vệ Case #2: Khi Papa CHỈ cho người khác ăn / tặng / vứt bỏ đồ trong kho (Papa không ăn),
  // tuyệt đối KHÔNG giữ lại action "meal" (tránh ghi nhầm Calo/lịch sử ăn uống cho Papa).
  if (onlyOthersAte) {
    const nextSanitized: any[] = [];
    const existingUpdateIds = new Set(
      sanitized
        .filter((a) => a.actionType === 'update_inventory')
        .map((a) => String(a.inv_id || a.invId || ''))
    );

    for (const act of sanitized) {
      if (act.actionType === 'meal' && act.source === 'home') {
        const ings = Array.isArray(act.ingredients_used) ? act.ingredients_used : [];
        if (ings.length > 0) {
          for (const ing of ings) {
            const matched = findInv(ing.invId, ing.name);
            if (matched && !existingUpdateIds.has(String(matched._id))) {
              existingUpdateIds.add(String(matched._id));
              const ingQty = Number(ing.qty) || Number(matched.quantity) || 1;
              const isAllGone = giveExhaustedRest || ingQty >= (Number(matched.quantity) || 1) - 1e-6;
              nextSanitized.push({
                actionType: 'update_inventory',
                inv_id: String(matched._id),
                name: matched.name,
                category: matched.category,
                unit: matched.unit,
                operation: isAllGone ? 'discard' : 'deduct',
                ...(isAllGone ? { quantity: 0 } : { delta_quantity: ingQty }),
                refund_to_wallet: hasGiveToOther,
                custom_time: act.custom_time || formatVnIsoString(now)
              });
            }
          }
        } else {
          const matchedByFood = findInv(undefined, act.food_name);
          if (matchedByFood && !existingUpdateIds.has(String(matchedByFood._id))) {
            existingUpdateIds.add(String(matchedByFood._id));
            nextSanitized.push({
              actionType: 'update_inventory',
              inv_id: String(matchedByFood._id),
              name: matchedByFood.name,
              category: matchedByFood.category,
              unit: matchedByFood.unit,
              operation: 'discard',
              quantity: 0,
              refund_to_wallet: hasGiveToOther,
              custom_time: act.custom_time || formatVnIsoString(now)
            });
          }
        }
        continue;
      }
      nextSanitized.push(act);
    }

    sanitized = nextSanitized;
  }

  // Khấu trừ kho tự động qua bữa ăn (CHỈ chạy khi Papa thực sự ăn - KHÔNG chạy khi chỉ cho người khác ăn):
  if (!onlyOthersAte && userText && /\b(an|an vat|an cay cay|an banh|an keo|an snack|an mi|an thuc pham|uong)\b/i.test(normalizeVietnamese(userText))) {
    const normText = normalizeVietnamese(userText);
    const remainMatch = userText.match(/(?:còn|chi con|con lai|den khi.*còn|den luc.*còn)\s*([0-9xX*+\-/\s]+)\s*(gói|hop|hộp|chai|lon|cái|cai|kg|g|quả|qua)?/i);

    let calculatedRemaining: number | null = null;
    if (remainMatch) {
      const rawExpr = remainMatch[1].replace(/[xX]/g, '*').trim();
      try {
        if (/^[\d\s*+\-/.]+$/.test(rawExpr)) {
          calculatedRemaining = Function(`"use strict"; return (${rawExpr})`)();
        }
      } catch {
        calculatedRemaining = null;
      }
    }

    const existingMeal = sanitized.find((a) => a.actionType === 'meal');
    const isExplicitEatOut = Boolean(
      (existingMeal && existingMeal.source === 'eat_out' && Number(existingMeal.amount) > 0) ||
      (!remainMatch && /\b(ngoai quan|an ngoai|tiem|nha hang|grabfood|shopeefood)\b/i.test(normText))
    );
    const alreadyHasHomeIngredients = Boolean(
      existingMeal && existingMeal.source === 'home' && Array.isArray(existingMeal.ingredients_used) && existingMeal.ingredients_used.length > 0 && !remainMatch
    );

    if (!isExplicitEatOut && !alreadyHasHomeIngredients) {
      const escapeReg = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Chỉ tìm trong đồ ăn còn tồn kho (quantity > 0, loại trừ gia vị/spices)
      let matchedItem = (allInv as any[]).find((i) => {
        if (i.category === 'spices' || !(Number(i.quantity) > 0)) return false;
        const rawName = (i.name || '').toLowerCase();
        const n = normalizeVietnamese(i.name || '');
        if (!n) return false;
        if (n.length <= 4) {
          return new RegExp(`(?:^|[^a-zA-Z0-9à-ỹÀ-Ỹ])${escapeReg(rawName)}(?:$|[^a-zA-Z0-9à-ỹÀ-Ỹ])`, 'i').test(userText);
        }
        return normText.includes(n) || (n.includes('cay') && normText.includes('cay'));
      });
      if (!matchedItem) {
        const invAction = sanitized.find((a) => a.actionType === 'update_inventory' && (a.inv_id || a.invId));
        if (invAction) {
          matchedItem = (allInv as any[]).find((i) => String(i._id) === String(invAction.inv_id || invAction.invId) && i.category !== 'spices' && Number(i.quantity) > 0);
        }
      }

      if (matchedItem && (remainMatch || /\b(tu nau|trong kho|tu lanh|an vat|goi|cay cay)\b/i.test(normText))) {
        const currentQty = Number(matchedItem.quantity) || 0;
        let qtyEaten = 1;
        if (calculatedRemaining !== null && !isNaN(calculatedRemaining)) {
          qtyEaten = Math.max(1, Math.round((currentQty - calculatedRemaining) * 100) / 100);
        } else {
          const directMatch = userText.match(/(?:ăn|an)\s*(\d+(?:[.,]\d+)?)\s*(?:gói|hop|hộp|chai|lon|cái|cai|kg|g|quả|qua)?/i);
          if (directMatch) {
            qtyEaten = Math.max(1, Number(directMatch[1].replace(',', '.')) || 1);
          }
        }

        let mealAct = existingMeal;
        if (!mealAct) {
          mealAct = {
            actionType: 'meal',
            food_name: matchedItem.name,
            meal_tier: 'LIGHT',
            source: 'home',
            amount: 0,
            calo: 135,
            protein: 1.5,
            fat: 5,
            carbs: 20,
            ai_description: `${matchedItem.name} ăn vặt tại nhà`,
            custom_time: formatVnIsoString(now),
            ingredients_used: []
          };
          sanitized.unshift(mealAct);
        }

        mealAct.source = 'home';
        mealAct.amount = 0;
        mealAct.ingredients_used = [
          {
            invId: String(matchedItem._id),
            name: matchedItem.name,
            qty: qtyEaten,
            unit: matchedItem.unit || 'gói'
          }
        ];
      }
    }
  }

  // Bảo vệ Case #2 (nấu chung chia đôi 50/50 có nguyên liệu phân số):
  // Nếu Papa nói "1/2 rau bắp, 1/3 xoài, xào hết ức gà ... tôi ăn 1 nửa, em Kiên ăn 1 nửa"
  // mà LLM quên nhân 1/2 cho món phân số (VD để nguyên 1/2 rau thay vì 1/4, 1/3 xoài thay vì 1/6), tự động chia đôi chính xác!
  if (isEqualHalfSplit && userText) {
    const normU = normalizeVietnamese(userText);
    const genericFoodWords = new Set(['rau', 'qua', 'cu', 'thit', 'ca', 'trai', 'mon', 'bat', 'dia', 'goi', 'hop', 'chai', 'lon']);
    const fractionEntries: { ratio: number; tokens: string[] }[] = [];
    const fracRegex = /(\d+)\s*\/\s*(\d+)\s+([a-z0-9\s]{2,35}?)(?=[,+.;]|(?:\s+(?:voi|va|trang\s+mieng|toi|em|e|anh|chi|chia|an|uong)\b)|$)/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fracRegex.exec(normU)) !== null) {
      const num = Number(fm[1]);
      const den = Number(fm[2]);
      if (num > 0 && den > 1 && num < den && den <= 12) {
        const rawTokens = fm[3].trim().split(/\s+/).filter((t) => t.length >= 2);
        const specific = rawTokens.filter((t) => !genericFoodWords.has(t));
        const tokens = specific.length > 0 ? specific : rawTokens;
        if (tokens.length > 0) {
          fractionEntries.push({ ratio: num / den, tokens });
        }
      }
    }

    const exhaustedPhrases: string[][] = [];
    const hetRegex = /\bhet\s+([a-z0-9\s]{2,30}?)(?=[,+.;]|(?:\s+(?:voi|va|trang\s+mieng|toi|em|e|anh|chi|chia|an|uong)\b)|$)/gi;
    let hm: RegExpExecArray | null;
    while ((hm = hetRegex.exec(normU)) !== null) {
      const rawTokens = hm[1].trim().split(/\s+/).filter((t) => t.length >= 2);
      const specific = rawTokens.filter((t) => !genericFoodWords.has(t));
      const tokens = specific.length > 0 ? specific : rawTokens;
      if (tokens.length > 0) exhaustedPhrases.push(tokens);
    }

    const matchesInvTokens = (invNameNorm: string, tokens: string[]) =>
      tokens.some((tok) => invNameNorm.includes(tok));

    for (const act of sanitized) {
      if (act.actionType !== 'meal' || act.source !== 'home' || !Array.isArray(act.ingredients_used)) continue;
      for (const ing of act.ingredients_used) {
        const invDoc = (allInv as any[]).find((i) => String(i._id) === String(ing.invId || ''));
        if (!invDoc || invDoc.category === 'spices') continue;
        const stock = Number(invDoc.quantity) || 0;
        if (stock <= 0) continue;
        const invNameNorm = normalizeVietnamese(invDoc.name || '');
        const currentQty = Number(ing.qty) || 0;

        const fracHit = fractionEntries.find((f) => matchesInvTokens(invNameNorm, f.tokens));
        if (fracHit) {
          const cookedTotal = stock * fracHit.ratio;
          const expectedPapaHalf = cookedTotal * 0.5;
          if (Math.abs(currentQty - cookedTotal) <= Math.max(0.05, cookedTotal * 0.08)) {
            ing.qty = Number(expectedPapaHalf.toFixed(4));
          }
          continue;
        }

        const hetHit = exhaustedPhrases.some((toks) => matchesInvTokens(invNameNorm, toks));
        if (hetHit && currentQty >= stock * 0.92) {
          ing.qty = Number((stock * 0.5).toFixed(4));
        }
      }
    }
  }

  // Bảo vệ Case #1: Khi Papa vừa ăn phần A vừa cho người khác ăn / bỏ hết phần còn lại (hoặc chia đôi bữa tự nấu 50/50):
  // Đảm bảo có update_inventory trừ nốt phần người kia ăn sau meal (cân bằng ví về 0 sẽ được chuẩn hóa ở bước bên dưới).
  if (hasGiveOrDiscard && papaAlsoAte && (giveExhaustedRest || isEqualHalfSplit)) {
    const existingUpdateIds = new Set(
      sanitized
        .filter((a) => a.actionType === 'update_inventory')
        .map((a) => String(a.inv_id || a.invId || ''))
    );
    const additions: any[] = [];
    for (const act of sanitized) {
      if (act.actionType === 'meal' && act.source === 'home' && Array.isArray(act.ingredients_used)) {
        for (const ing of act.ingredients_used) {
          const invId = String(ing.invId || '');
          if (!invId) continue;
          const invDoc = (allInv as any[]).find((i) => String(i._id) === invId);
          const remainingAfterMeal = invDoc
            ? Math.max(0, Number((Number(invDoc.quantity || 0) - Number(ing.qty || 0)).toFixed(4)))
            : 0;
          if (invDoc && invDoc.category !== 'spices' && remainingAfterMeal > 0) {
            if (!existingUpdateIds.has(invId)) {
              existingUpdateIds.add(invId);
              const isPaidInv = !invDoc.isGift && Boolean(invDoc.wallet_id) && Boolean(invDoc.transaction_id) && (Number(invDoc.totalValue) || 0) > 0;
              if (isEqualHalfSplit) {
                const otherShareQty = Math.min(remainingAfterMeal, Number(ing.qty || 0));
                if (otherShareQty > 0) {
                  additions.push({
                    actionType: 'update_inventory',
                    inv_id: invId,
                    name: invDoc.name,
                    category: invDoc.category,
                    unit: invDoc.unit,
                    operation: 'deduct',
                    delta_quantity: Number(otherShareQty.toFixed(4)),
                    refund_to_wallet: hasGiveToOther && isPaidInv,
                    custom_time: act.custom_time || formatVnIsoString(now)
                  });
                }
              } else {
                additions.push({
                  actionType: 'update_inventory',
                  inv_id: invId,
                  name: invDoc.name,
                  category: invDoc.category,
                  unit: invDoc.unit,
                  operation: 'discard',
                  quantity: 0,
                  refund_to_wallet: hasGiveToOther && isPaidInv,
                  custom_time: act.custom_time || formatVnIsoString(now)
                });
              }
            }
          }
        }
      }
    }
    if (additions.length > 0) {
      sanitized.push(...additions);
    }
  }

  // Bảo vệ mốc ngày "hôm qua" cho bữa ăn nếu Papa ghi rõ hôm qua mà LLM lỡ để ngày hôm nay
  if (userText) {
    const normU = normalizeVietnamese(userText);
    const mentionsYesterday = /\b(hom qua|toi qua|trua qua|sang qua|chieu qua|yesterday)\b/i.test(normU);
    const mentionsToday = /\b(hom nay|today|vua an|moi an|vua uong|moi uong)\b/i.test(normU);
    if (mentionsYesterday && !mentionsToday) {
      const todayVn = getVnDateStr(now);
      const yesterdayVn = getVnDateStr(new Date(now.getTime() - 86400000));
      for (const act of sanitized) {
        if (act.actionType === 'meal' && typeof act.custom_time === 'string' && act.custom_time.startsWith(todayVn)) {
          act.custom_time = yesterdayVn + act.custom_time.slice(todayVn.length);
        }
      }
    }
  }

  // Bảo vệ Case #3 & #4:
  // (a) Chuyển đồ không phải kho bếp (boardgame "Cờ tỷ phú", đồ chơi, sách, quần áo, đồ điện tử...) từ create_inventory -> expense
  // (b) Khi mua bổ sung gia vị ĐÃ CÓ SẴN trong kho (VD: muối bột canh, nước tương, dầu ăn...),
  //     KHÔNG tạo thêm bản ghi kho trùng lặp; dùng expense (category: "food") rõ ràng nếu không gạch shopping_item_id,
  //     VÀ đảm bảo có update_inventory nâng trạng thái gia vị có sẵn sang "stable" (vẫn ổn, quantity >= 1)!
  // (c) Chuyển purchase_shopping(add_to_inventory: false) không có shopping_item_id -> expense rõ ràng!
  const spiceUpdatesToAdd: any[] = [];
  const nextAfterSpiceCheck: any[] = [];
  for (const act of sanitized) {
    if (act.actionType === 'create_inventory' && Number(act.amount) > 0) {
      const normItemName = normalizeVietnamese(act.name || '');
      const isNonPantryEnt = NON_PANTRY_ENTERTAINMENT_REGEX.test(normItemName);
      const isNonPantryShop = NON_PANTRY_SHOPPING_REGEX.test(normItemName);
      if (isNonPantryEnt || isNonPantryShop) {
        nextAfterSpiceCheck.push({
          actionType: 'expense',
          amount: Math.round(Number(act.amount)),
          category: isNonPantryEnt ? 'entertainment' : 'shopping',
          description: cleanActionDescription(act.name || 'Mua sắm'),
          wallet_id: act.wallet_id,
          walletName: act.walletName,
          custom_time: act.custom_time
        });
        continue;
      }
    }

    const isSpicePurchase =
      (act.actionType === 'purchase_shopping' && act.inventory_category === 'spices') ||
      (act.actionType === 'create_inventory' && act.category === 'spices');

    if (isSpicePurchase) {
      const existingSpice = findMatchingExistingSpice(act.name, allInv as any[]);
      if (existingSpice) {
        const existingId = String(existingSpice._id);
        if (act.actionType === 'purchase_shopping' && act.shopping_item_id) {
          act.add_to_inventory = false;
          nextAfterSpiceCheck.push(act);
        } else if (Number(act.amount) > 0) {
          nextAfterSpiceCheck.push({
            actionType: 'expense',
            amount: Math.round(Number(act.amount)),
            category: 'food',
            description: cleanActionDescription(act.name || existingSpice.name),
            wallet_id: act.wallet_id,
            walletName: act.walletName,
            custom_time: act.custom_time
          });
        }

        const alreadyUpdated =
          sanitized.some(
            (u) => u.actionType === 'update_inventory' && String(u.inv_id || u.invId || '') === existingId
          ) ||
          spiceUpdatesToAdd.some((u) => String(u.inv_id) === existingId);

        if (!alreadyUpdated) {
          spiceUpdatesToAdd.push({
            actionType: 'update_inventory',
            inv_id: existingId,
            name: existingSpice.name,
            category: 'spices',
            operation: 'set',
            stock_status: 'stable',
            quantity: Math.max(1, Number(existingSpice.originalQuantity) || 1),
            unit: existingSpice.unit || 'hộp'
          });
        }
        continue;
      }
    }

    if (
      act.actionType === 'purchase_shopping' &&
      act.add_to_inventory === false &&
      !act.shopping_item_id &&
      Number(act.amount) > 0
    ) {
      const isFoodCat = act.inventory_category === 'food' || act.inventory_category === 'spices' || act.category === 'food';
      nextAfterSpiceCheck.push({
        actionType: 'expense',
        amount: Math.round(Number(act.amount)),
        category: isFoodCat ? 'food' : 'shopping',
        description: cleanActionDescription(act.name || 'Chi tiêu'),
        wallet_id: act.wallet_id,
        walletName: act.walletName,
        custom_time: act.custom_time
      });
      continue;
    }

    nextAfterSpiceCheck.push(act);
  }
  sanitized = [...nextAfterSpiceCheck, ...spiceUpdatesToAdd];

  // BẮT BUỘC: Loại bỏ action expense trùng lặp (cả trùng từng món lẫn trùng TỔNG HÓA ĐƠN khi hóa đơn hỗn hợp gồm create_inventory + expense từng món)
  // để tuyệt đối không bị trừ tiền 2 lần (*2)!
  const paidInvActions = sanitized.filter(
    (act) => (act.actionType === 'purchase_shopping' || act.actionType === 'create_inventory') && Number(act.amount) > 0
  );
  if (paidInvActions.length > 0) {
    const paidInvSum = paidInvActions.reduce((s, a) => s + Number(a.amount || 0), 0);
    const allPaidItemized = sanitized.filter(
      (act) =>
        (act.actionType === 'purchase_shopping' || act.actionType === 'create_inventory' || act.actionType === 'expense') &&
        Number(act.amount) > 0
    );
    const allPaidGrandSum = allPaidItemized.reduce((s, a) => s + Number(a.amount || 0), 0);

    sanitized = sanitized.filter((act) => {
      if (act.actionType !== 'expense') return true;
      const amt = Number(act.amount || 0);
      const matchesPaidInvSum = Math.abs(amt - paidInvSum) <= 1000;
      const matchesSingle = paidInvActions.some((p) => Math.abs(amt - Number(p.amount || 0)) <= 1000);
      const otherPaidItems = allPaidItemized.filter((o) => o !== act);
      const otherPaidSum = allPaidGrandSum - amt;
      const maxOtherAmt = otherPaidItems.reduce((m, o) => Math.max(m, Number(o.amount || 0)), 0);
      const matchesAllItemizedTotal =
        otherPaidItems.length >= 2 &&
        amt > maxOtherAmt &&
        Math.abs(amt - otherPaidSum) <= 1500;
      const isBuyRelated = act.category === 'food' || act.category === 'shopping' || /mua|chợ|siêu thị|hóa đơn|nguyên liệu|kho/i.test(act.description || '');
      return !(matchesAllItemizedTotal || (isBuyRelated && (matchesPaidInvSum || matchesSingle)));
    });
  }

  // BẮT BUỘC: Chống trừ kho 2 lần (*2) khi CHỈ Papa ăn; nhưng CHO PHÉP giữ cả meal + update_inventory
  // khi Papa vừa ăn phần A vừa cho người khác ăn / bỏ đi phần B của cùng món trong kho!
  sanitized = sanitized.filter((act) => {
    if (act.actionType !== 'update_inventory') return true;
    const targetId = String(act.inv_id || act.invId || '');
    const mealDeductedQty = sanitized.reduce((sum, m) => {
      if (m.actionType !== 'meal' || !Array.isArray(m.ingredients_used)) return sum;
      for (const ing of m.ingredients_used) {
        if (String(ing.invId) === targetId) sum += Number(ing.qty) || 0;
      }
      return sum;
    }, 0);

    if (mealDeductedQty <= 0) return true;
    if (!hasGiveOrDiscard) return false;

    // Nếu update_inventory(set) đặt đúng bằng số lượng còn lại sau khi meal đã trừ -> vẫn là trùng lặp
    if ((act.operation === 'set' || !act.operation) && act.quantity !== undefined) {
      const invDoc = (allInv as any[]).find((i) => String(i._id) === targetId);
      if (invDoc) {
        const expectedAfterMeal = Math.max(0, Number(invDoc.quantity || 0) - mealDeductedQty);
        if (Math.abs(Number(act.quantity) - expectedAfterMeal) < 1e-4) {
          return false;
        }
      }
    }
    return true;
  });

  // BẮT BUỘC: Cân bằng ví về 0 khi cho đồ kho (cả cho hết lẫn cho một phần, cả trường hợp vừa ăn vừa cho)
  // và bảo vệ không hoàn tiền / không tạo expense giả khi vứt đồ hỏng hoặc cho đồ kho vốn là đồ được tặng!
  const computeExactInventoryRefund = (
    invDoc: any,
    linkedTx: any,
    qtyBefore: number,
    valueBefore: number,
    updateAct: any
  ): number => {
    if (!invDoc || invDoc.isGift || !invDoc.wallet_id || !invDoc.transaction_id || !linkedTx) return 0;
    const txAmount = Math.round(Number(linkedTx.amount) || 0);
    if (txAmount <= 0 || qtyBefore <= 0 || valueBefore <= 0) return 0;

    if (updateAct.operation === 'discard' || updateAct.operation === 'delete') {
      if (valueBefore >= txAmount || qtyBefore >= (Number(invDoc.originalQuantity) || 1)) {
        return txAmount;
      }
      return Math.min(valueBefore, Math.max(0, txAmount - 1));
    }

    let nextQty = qtyBefore;
    if (updateAct.operation === 'deduct' && Number(updateAct.delta_quantity) > 0) {
      nextQty = Math.max(0, Number((qtyBefore - Number(updateAct.delta_quantity)).toFixed(4)));
    } else if (updateAct.quantity !== undefined && !isNaN(Number(updateAct.quantity))) {
      nextQty = Math.max(0, Number(updateAct.quantity));
    }
    if (nextQty >= qtyBefore) return 0;

    const newTotalValue = nextQty === 0
      ? 0
      : Math.max(0, Math.round((valueBefore / qtyBefore) * nextQty));
    const valueDifference = Math.max(0, valueBefore - newTotalValue);
    return Math.min(valueDifference, txAmount);
  };

  const hasRefundFlaggedUpdate = sanitized.some(
    (a) => a.actionType === 'update_inventory' && a.refund_to_wallet === true
  );

  if (hasGiveOrDiscard || hasRefundFlaggedUpdate) {
    const recipient = extractRecipientName(userText);
    const normRecipient = normalizeVietnamese(recipient);
    const homeMeal = sanitized.find((a) => a.actionType === 'meal' && a.source === 'home');

    const paidGroupsByWallet = new Map<string, {
      walletId: string;
      walletName?: string;
      items: { invId: string; name: string; category: string; amount: number; custom_time?: string }[];
    }>();
    const givenInvNames: string[] = [];
    const givenInvIds = new Set<string>();
    let hasAnyPureSpoiled = false;

    for (const act of sanitized) {
      if (act.actionType !== 'update_inventory') continue;
      const invId = String(act.inv_id || act.invId || '');
      if (!invId) continue;
      const invDoc = (allInv as any[]).find((i) => String(i._id) === invId);
      if (!invDoc || invDoc.category === 'spices') continue;

      const isGiveAwayAction = hasGiveToOther || act.refund_to_wallet === true;
      const isPureSpoiledDiscard = hasSpoiledDiscard && !hasGiveToOther && act.refund_to_wallet !== true;

      givenInvIds.add(invId);
      if (invDoc.name) givenInvNames.push(normalizeVietnamese(invDoc.name));

      if (isPureSpoiledDiscard) {
        act.refund_to_wallet = false;
        hasAnyPureSpoiled = true;
        continue;
      }

      if (!isGiveAwayAction) continue;

      // Tính chính xác tồn kho & giá trị còn lại SAU khi meal (nếu có trong cùng kế hoạch) trừ kho trước
      const origQty = Number(invDoc.quantity) || 0;
      const origVal = Math.round(Number(invDoc.totalValue) || 0);
      const mealDeductedQty = sanitized.reduce((sum, m) => {
        if (m.actionType !== 'meal' || !Array.isArray(m.ingredients_used)) return sum;
        for (const ing of m.ingredients_used) {
          if (String(ing.invId) === invId) sum += Number(ing.qty) || 0;
        }
        return sum;
      }, 0);

      let qtyBeforeGive = origQty;
      let valueBeforeGive = origVal;
      if (mealDeductedQty > 0 && origQty > 0) {
        const clampedMealQty = Math.min(origQty, mealDeductedQty);
        const mealValDeduct = clampedMealQty >= origQty - 1e-6
          ? origVal
          : Math.min(origVal, Math.round((origVal / origQty) * clampedMealQty));
        qtyBeforeGive = Math.max(0, Number((origQty - clampedMealQty).toFixed(4)));
        valueBeforeGive = Math.max(0, Math.round(origVal - mealValDeduct));
      }

      const linkedTx = invDoc.transaction_id ? invTxById.get(String(invDoc.transaction_id)) : null;
      const exactRefund = computeExactInventoryRefund(invDoc, linkedTx, qtyBeforeGive, valueBeforeGive, act);

      if (exactRefund > 0) {
        act.refund_to_wallet = true;
        const resolvedW = resolveWalletId(invDoc.wallet_id, invDoc.walletName);
        const wId = invDoc.wallet_id ? String(invDoc.wallet_id) : (resolvedW?.id || '');
        const wName = invDoc.walletName || resolvedW?.name;
        if (wId) {
          let grp = paidGroupsByWallet.get(wId);
          if (!grp) {
            grp = { walletId: wId, walletName: wName, items: [] };
            paidGroupsByWallet.set(wId, grp);
          }
          grp.items.push({
            invId,
            name: invDoc.name,
            category: invDoc.category,
            amount: exactRefund,
            custom_time: act.custom_time || homeMeal?.custom_time || formatVnIsoString(now)
          });
        }
      } else {
        // Món kho miễn phí / đồ được tặng / không gắn giao dịch trả tiền -> không hoàn ví & không tính vào expense (0đ)
        act.refund_to_wallet = false;
      }
    }

    // Tìm tất cả expense cho đồ kho mà LLM đã tự sinh để gộp/đồng bộ hoặc xóa nếu là đồ miễn phí / đồ hỏng
    const giveawayExpenseIndices: number[] = [];
    sanitized.forEach((e, idx) => {
      if (e.actionType !== 'expense') return;
      if (e.balance_inventory_id && givenInvIds.has(String(e.balance_inventory_id))) {
        giveawayExpenseIndices.push(idx);
        return;
      }
      if (Array.isArray(e.balance_inventory_ids) && e.balance_inventory_ids.some((id: any) => givenInvIds.has(String(id)))) {
        giveawayExpenseIndices.push(idx);
        return;
      }
      const normDesc = normalizeVietnamese(e.description || '');
      const mentionsInv = givenInvNames.some((n) => n && normDesc && (normDesc.includes(n) || n.includes(normDesc)));
      const mentionsGive = /\b(cho|tang|bieu|chia|vut|bo)\b/i.test(normDesc) || (normRecipient && normRecipient !== 'nguoi quen' && normDesc.includes(normRecipient));
      if (mentionsInv || (mentionsGive && (e.category === 'food' || e.category === 'shopping'))) {
        giveawayExpenseIndices.push(idx);
      }
    });

    const reusedExpenseIndices = new Set<number>();
    const balancingExpensesToAdd: any[] = [];

    if (!hasAnyPureSpoiled || paidGroupsByWallet.size > 0) {
      for (const [wId, group] of paidGroupsByWallet.entries()) {
        const totalRefund = group.items.reduce((s, x) => s + x.amount, 0);
        const invIds = group.items.map((x) => x.invId);
        if (totalRefund <= 0) continue;

        const matchIdx = giveawayExpenseIndices.find((idx) => {
          if (reusedExpenseIndices.has(idx)) return false;
          const exp = sanitized[idx];
          return String(exp.wallet_id || '') === wId || invIds.includes(String(exp.balance_inventory_id || ''));
        }) ?? giveawayExpenseIndices.find((idx) => !reusedExpenseIndices.has(idx));

        if (matchIdx !== undefined) {
          reusedExpenseIndices.add(matchIdx);
          const exp = sanitized[matchIdx];
          exp.amount = totalRefund;
          exp.wallet_id = wId;
          if (group.walletName) exp.walletName = group.walletName;
          exp.balance_inventory_ids = invIds;
          if (invIds.length === 1) {
            exp.balance_inventory_id = invIds[0];
          } else {
            delete exp.balance_inventory_id;
          }
        } else {
          const single = group.items.length === 1 ? group.items[0] : null;
          let giveDesc: string;
          if (single) {
            const itemLabel = cleanTemporalWords(single.name);
            giveDesc = single.category === 'food'
              ? `Cho ${recipient} ăn ${itemLabel}`
              : `Cho ${recipient} ${itemLabel}`;
          } else if (homeMeal?.food_name) {
            const shortDish = cleanTemporalWords(homeMeal.food_name).split(/[,+]/)[0].trim();
            giveDesc = `Cho ${recipient} ăn ${shortDish || 'cơm nhà'}`;
          } else {
            giveDesc = `Cho ${recipient} ăn đồ kho`;
          }

          const newExp: any = {
            actionType: 'expense',
            amount: totalRefund,
            category: single?.category === 'utilities' ? 'shopping' : 'food',
            description: cleanActionDescription(giveDesc),
            wallet_id: wId,
            walletName: group.walletName,
            balance_inventory_ids: invIds,
            custom_time: group.items[0]?.custom_time || formatVnIsoString(now)
          };
          if (invIds.length === 1) {
            newExp.balance_inventory_id = invIds[0];
          }
          balancingExpensesToAdd.push(newExp);
        }
      }
    }

    // Xóa các expense cho đồ kho dư thừa / đồ miễn phí / đồ hỏng không được giữ lại
    const indicesToDrop = new Set(giveawayExpenseIndices.filter((idx) => !reusedExpenseIndices.has(idx)));
    if (indicesToDrop.size > 0) {
      sanitized = sanitized.filter((_, idx) => !indicesToDrop.has(idx));
    }
    if (balancingExpensesToAdd.length > 0) {
      sanitized.push(...balancingExpensesToAdd);
    }
  }

  // Bảo vệ phép tính tiền tệ chính xác (khi không phải expense cân bằng đồ kho):
  // nếu user ghi rõ phép tính (VD: "21.758 - 6549 = 15000 à") và chỉ có 1 action tài chính bị lệch/làm tròn, nắn về kết quả chính xác!
  if (explicitArithmeticAmount !== null) {
    const moneyActs = sanitized.filter(
      (act) =>
        (act.actionType === 'update_transaction' ||
          act.actionType === 'expense' ||
          act.actionType === 'income' ||
          act.actionType === 'transfer') &&
        !act.balance_inventory_id &&
        !(Array.isArray(act.balance_inventory_ids) && act.balance_inventory_ids.length > 0)
    );
    if (moneyActs.length === 1) {
      moneyActs[0].amount = explicitArithmeticAmount;
    }
  }

  // Đảm bảo thứ tự thực thi an toàn tuyệt đối:
  // (1) meal & các hành động độc lập -> (2) update_inventory (trừ kho & hoàn ví) -> (3) expense cân bằng ví về 0!
  const mealInvIds = new Set<string>();
  for (const act of sanitized) {
    if (act.actionType === 'meal' && Array.isArray(act.ingredients_used)) {
      for (const ing of act.ingredients_used) {
        if (ing.invId) mealInvIds.add(String(ing.invId));
      }
    }
  }
  const isBalancingExpense = (a: any) =>
    a.actionType === 'expense' &&
    (Boolean(a.balance_inventory_id) || (Array.isArray(a.balance_inventory_ids) && a.balance_inventory_ids.length > 0));

  const hasSequencedStep = sanitized.some(
    (a) =>
      (a.actionType === 'update_inventory' && (mealInvIds.has(String(a.inv_id || a.invId || '')) || a.refund_to_wallet !== undefined)) ||
      isBalancingExpense(a)
  );
  if (hasSequencedStep) {
    const leadingActions: any[] = [];
    const sequencedInvUpdates: any[] = [];
    const balancingExpenses: any[] = [];

    for (const act of sanitized) {
      if (isBalancingExpense(act)) {
        balancingExpenses.push(act);
      } else if (
        act.actionType === 'update_inventory' &&
        (mealInvIds.has(String(act.inv_id || act.invId || '')) || act.refund_to_wallet !== undefined)
      ) {
        sequencedInvUpdates.push(act);
      } else {
        leadingActions.push(act);
      }
    }
    sanitized = [...leadingActions, ...sequencedInvUpdates, ...balancingExpenses];
  }

  // Lớp bảo vệ 2 (Case hóa đơn mua bổ sung gia vị đã có sẵn):
  // Nếu có update_inventory cho gia vị về trạng thái "stable" (từ hóa đơn đi chợ / mua bổ sung) mà chưa có action expense/purchase_shopping tương ứng,
  // tự động tạo bổ sung action expense (category: "food") lấy giá từ trường amount của action hoặc đối chiếu từ yuiReply.
  const paidReceiptCreate = sanitized.find(
    (a) => a.actionType === 'create_inventory' && Number(a.amount) > 0 && a.wallet_id
  );
  const replyNorm = normalizeVietnamese(yuiReply || '');
  const spiceAliasMap: Record<string, string[]> = {
    'hanh kho': ['hanh cu', 'hanh tim', 'hanh kho'],
    'hanh cu': ['hanh cu', 'hanh tim', 'hanh kho'],
    'bot canh': ['bot canh', 'muoi bot canh', 'muoi'],
    'muoi': ['muoi', 'bot canh', 'muoi bot canh'],
    'nuoc tuong': ['nuoc tuong', 'xi dau'],
    'dau an': ['dau an'],
    'nuoc mam': ['nuoc mam'],
    'toi': ['toi', 'toi cu'],
    'gung': ['gung', 'gung cu'],
    'sa': ['sa', 'sa cay']
  };
  const extraSpiceExpenses: any[] = [];
  for (const act of sanitized) {
    if (act.actionType !== 'update_inventory') continue;
    if (act.category !== 'spices' || act.stock_status !== 'stable') continue;

    const spiceName = String(act.name || '').trim();
    const spiceNorm = normalizeVietnamese(spiceName);
    if (!spiceNorm) continue;

    const candidateTerms = new Set<string>([spiceNorm]);
    for (const [k, aliases] of Object.entries(spiceAliasMap)) {
      if (spiceNorm.includes(k)) {
        aliases.forEach((al) => candidateTerms.add(al));
      }
    }

    const alreadyHasExpense = sanitized.some((s) => {
      if (s.actionType !== 'expense' && s.actionType !== 'purchase_shopping') return false;
      const descNorm = normalizeVietnamese(s.description || s.name || '');
      return Array.from(candidateTerms).some((term) => term.length >= 2 && descNorm.includes(term));
    });
    if (alreadyHasExpense) continue;

    let detectedAmount = Math.round(Number(act.amount) || 0);
    if (detectedAmount <= 0 && paidReceiptCreate && replyNorm) {
      for (const term of candidateTerms) {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const priceRegex = new RegExp(`${escaped}[^\\d\\n]{0,25}\\(?\\s*([\\d.,]+)\\s*(k|d|vnd|dong)?\\b`, 'i');
        const m = replyNorm.match(priceRegex);
        if (m && m[1]) {
          const unit = (m[2] || '').toLowerCase();
          const rawNum = unit === 'k'
            ? Math.round(parseFloat(m[1].replace(',', '.')) * 1000)
            : Math.round(Number(m[1].replace(/[.,]/g, '')));
          if (rawNum >= 500 && rawNum <= 500000) {
            detectedAmount = rawNum;
            break;
          }
        }
      }
    }

    if (detectedAmount > 0) {
      delete act.amount;
      const refWallet = resolveWalletId(act.wallet_id || paidReceiptCreate?.wallet_id, act.walletName || paidReceiptCreate?.walletName);
      if (refWallet) {
        extraSpiceExpenses.push({
          actionType: 'expense',
          description: `Mua ${spiceName}`,
          category: 'food',
          amount: detectedAmount,
          wallet_id: refWallet.id,
          walletName: refWallet.name,
          custom_time: act.custom_time || paidReceiptCreate?.custom_time || formatVnIsoString(now)
        });
      }
    }
  }
  if (extraSpiceExpenses.length > 0) {
    sanitized = [...sanitized, ...extraSpiceExpenses];
  }

  // Lớp bảo vệ 2 (Case đề xuất đi chợ thông minh):
  // Khi user hỏi "nên mua gì / đề xuất đi chợ / còn thiếu gì", tự động loại bỏ các thẻ create_shopping_item
  // bị trùng món đang còn tồn kho ổn định trong kho đồ (VD kho vẫn còn ức gà mà vẫn đề xuất mua ức gà).
  const isShoppingAdvicePrompt = /\b(nen mua gi|de xuat.*(di cho|mua sam)|lan di cho toi|con thieu gi|can mua them gi|what.*(buy|need to buy)|suggest.*shopping)\b/i.test(normalizeVietnamese(userText || ''));
  if (isShoppingAdvicePrompt) {
    const stockedFoodNames = (allInv as any[])
      .filter((it) => it.category === 'food' && (Number(it.quantity) || 0) > 0 && it.stock_status !== 'out' && it.stock_status !== 'low')
      .map((it) => normalizeVietnamese(it.name || ''));
    const existingPendingShopNames = (shoppingItems as any[])
      .map((s) => normalizeVietnamese(s.name || ''));

    sanitized = sanitized.filter((act) => {
      if (act.actionType !== 'create_shopping_item') return true;
      const itemNorm = normalizeVietnamese(act.name || '');
      if (!itemNorm) return true;
      const itemCore = itemNorm.replace(/\b(phi le|tuoi|than|ba chi|nac|huu co|cp|khong duong|hat|qua|rau|cu)\b/g, '').trim();

      const alreadyInPantry = stockedFoodNames.some((pName) =>
        (pName && (pName.includes(itemNorm) || itemNorm.includes(pName))) ||
        (itemCore.length >= 4 && pName.includes(itemCore))
      );
      if (alreadyInPantry) return false;

      const alreadyInShop = existingPendingShopNames.some((sName) =>
        sName && (sName.includes(itemNorm) || itemNorm.includes(sName))
      );
      if (alreadyInShop) return false;

      return true;
    });
  }

  return sanitized;
}
