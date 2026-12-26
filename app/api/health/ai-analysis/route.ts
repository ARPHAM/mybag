import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import HealthAnalysis from '@/models/HealthAnalysis';
import Inventory from '@/models/Inventory';
import MealLog from '@/models/MealLog';
import User from '@/models/User';
import WeightLog from '@/models/WeightLog';
import { verifyToken } from '@/lib/auth';
import { generateContentWithFallback } from '@/lib/ai';
import { getRequestNow } from '@/lib/simClock';
import { RATE_LIMIT_PRESETS, acquireConcurrencySlot, enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const latest = await HealthAnalysis.findOne({ user_id: decoded.userId }).sort({ analyzed_at: -1 }).lean();
    return NextResponse.json(latest || null, {
      status: 200,
      headers: {
        'Cache-Control': 'private, max-age=60, stale-while-revalidate=120', // Cache 1 phút
      }
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let slot: { release: () => void } | null = null;
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.aiHealthAnalysis, decoded.userId);
    if (rateLimited) return rateLimited;

    const slotOrRes = acquireConcurrencySlot('ai:health-analysis', decoded.userId, 1, 'Hệ thống đang phân tích sức khỏe cho bạn. Vui lòng chờ hoàn tất.');
    if (slotOrRes instanceof NextResponse) return slotOrRes;
    slot = slotOrRes;

    const now = getRequestNow(req);

    // Kiểm tra cooldown chỉ dựa trên lượt phân tích THÀNH CÔNG đã lưu trước đó (tránh chặn khi AI gặp sự cố/quá tải)
    const latestAnalysis = await HealthAnalysis.findOne({ user_id: decoded.userId }).select('analyzed_at').sort({ analyzed_at: -1 }).lean();
    if (latestAnalysis && latestAnalysis.analyzed_at) {
      const elapsedMs = now.getTime() - new Date(latestAnalysis.analyzed_at).getTime();
      const COOLDOWN_MS = 10 * 60 * 1000; // 10 phút cooldown
      if (elapsedMs >= 0 && elapsedMs < COOLDOWN_MS) {
        const remainingMinutes = Math.ceil((COOLDOWN_MS - elapsedMs) / 60000);
        return NextResponse.json(
          { error: `Hệ thống vừa phân tích thành công. Vui lòng thử lại sau ${remainingMinutes} phút.` },
          { status: 429 }
        );
      }
    }

    const vnDateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const todayVnStr = vnDateFormatter.format(now);
    const todayStartVn = new Date(`${todayVnStr}T00:00:00+07:00`);
    const end_date = now;
    const start_date = new Date(todayStartVn.getTime() - 6 * 24 * 60 * 60 * 1000);
    const prev_week_start = new Date(start_date.getTime() - 7 * 24 * 60 * 60 * 1000);

    const todayEndVn = new Date(`${todayVnStr}T23:59:59.999+07:00`);
    const [meals, prevWeekMeals, user, recentWeights, pantryItems] = await Promise.all([
      MealLog.find({
        user_id: decoded.userId,
        consumed_at: { $gte: start_date, $lte: end_date }
      }).sort({ consumed_at: 1 }).lean(),
      MealLog.find({
        user_id: decoded.userId,
        consumed_at: { $gte: prev_week_start, $lt: start_date }
      }).select('calo protein fat carbs sugar source consumed_at ai_status').lean(),
      User.findById(decoded.userId).select('height').lean(),
      WeightLog.find({ user_id: decoded.userId, date: { $lte: todayEndVn } })
        .sort({ date: -1 })
        .limit(10)
        .lean(),
      Inventory.find({
        user_id: decoded.userId,
        category: { $in: ['food', 'spices'] },
        quantity: { $gt: 0 }
      }).select('name quantity unit category stock_status expiryDate').limit(40).lean()
    ]);

    if (meals.length === 0) {
      return NextResponse.json({ error: 'Không có dữ liệu ăn uống trong 7 ngày qua để phân tích' }, { status: 400 });
    }

    const vnTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });

    // Aggregate current 7-day data (daily breakdown + meal patterns + macros)
    const startVnLabel = vnDateFormatter.format(start_date).split('-').reverse().join('/');
    const endVnLabel = todayVnStr.split('-').reverse().join('/');
    let historyText = `Chi tiết các bữa ăn 7 ngày qua (từ ${startVnLabel} đến ${endVnLabel}):\n`;
    let totalCalo = 0, totalProtein = 0, totalFat = 0, totalCarbs = 0, totalSugar = 0;
    let homeMealsCount = 0, eatOutMealsCount = 0, lateNightMealsCount = 0;
    const activeDays = new Set<string>();
    const dailyTotals = new Map<string, { calo: number; protein: number; fat: number; carbs: number; sugar: number; meals: number; home: number; eatOut: number }>();

    meals.forEach(meal => {
      const mealCalo = Number(meal.calo) || 0;
      const mealProtein = Number(meal.protein) || 0;
      const mealFat = Number(meal.fat) || 0;
      const mealCarbs = Number(meal.carbs) || 0;
      const mealSugar = Number(meal.sugar) || 0;
      const consumedDate = new Date(meal.consumed_at);
      const mealVnDate = vnDateFormatter.format(consumedDate);
      const timeStr = vnTimeFormatter.format(consumedDate);
      const [hh, mm] = timeStr.split(':').map(Number);
      if (hh > 21 || (hh === 21 && mm >= 30) || hh < 4) {
        lateNightMealsCount += 1;
      }

      if (meal.source === 'home') homeMealsCount += 1;
      else eatOutMealsCount += 1;

      if (mealCalo > 0 || meal.ai_status === 'completed') {
        activeDays.add(mealVnDate);
      }

      const dayAgg = dailyTotals.get(mealVnDate) || { calo: 0, protein: 0, fat: 0, carbs: 0, sugar: 0, meals: 0, home: 0, eatOut: 0 };
      dayAgg.calo += mealCalo;
      dayAgg.protein += mealProtein;
      dayAgg.fat += mealFat;
      dayAgg.carbs += mealCarbs;
      dayAgg.sugar += mealSugar;
      dayAgg.meals += 1;
      if (meal.source === 'home') dayAgg.home += 1;
      else dayAgg.eatOut += 1;
      dailyTotals.set(mealVnDate, dayAgg);

      const date = mealVnDate.split('-').reverse().join('/');
      historyText += `- ${date} ${timeStr}: ${meal.food_name} (${meal.source === 'home' ? 'Nấu tại nhà' : 'Ăn ngoài'}). `;
      if (Array.isArray(meal.ingredients_used) && meal.ingredients_used.length > 0) {
        const usedStr = meal.ingredients_used.map((i: any) => `${i.qty}${i.unit || ''} ${i.name}`).join(', ');
        historyText += `Kho dùng: ${usedStr}. `;
      }
      if (meal.ingredients_text) {
        historyText += `Ghi chú nguyên liệu: ${meal.ingredients_text}. `;
      }
      if (meal.ai_description) {
        historyText += `Chi tiết AI: ${meal.ai_description}. `;
      }
      historyText += `Macro: ${mealCalo} Kcal, ${mealProtein}g đạm, ${mealFat}g béo, ${mealCarbs}g tinh bột, ${mealSugar}g đường.\n`;

      totalCalo += mealCalo;
      totalProtein += mealProtein;
      totalFat += mealFat;
      totalCarbs += mealCarbs;
      totalSugar += mealSugar;
    });

    const loggedDaysCount = Math.max(1, activeDays.size);
    const avgCalo = Math.round(totalCalo / loggedDaysCount);
    const avgProtein = Math.round(totalProtein / loggedDaysCount);
    const avgFat = Math.round(totalFat / loggedDaysCount);
    const avgCarbs = Math.round(totalCarbs / loggedDaysCount);
    const avgSugar = Math.round(totalSugar / loggedDaysCount);
    const homeMealRatio = Math.round((homeMealsCount / Math.max(1, meals.length)) * 100);

    // Macro energy distribution (%)
    const macroKcalSum = Math.max(1, totalProtein * 4 + totalFat * 9 + totalCarbs * 4);
    const proteinPct = Math.round(((totalProtein * 4) / macroKcalSum) * 100);
    const fatPct = Math.round(((totalFat * 9) / macroKcalSum) * 100);
    const carbsPct = Math.round(((totalCarbs * 4) / macroKcalSum) * 100);

    // Daily summary block
    let dailySummaryText = `Tổng hợp theo từng ngày (${loggedDaysCount}/7 ngày có ghi nhận):\n`;
    Array.from(dailyTotals.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([dKey, st]) => {
        const dLabel = dKey.split('-').reverse().join('/');
        dailySummaryText += `- ${dLabel}: ${Math.round(st.calo)} Kcal | ${Math.round(st.protein)}g đạm, ${Math.round(st.fat)}g béo, ${Math.round(st.carbs)}g tinh bột, ${Math.round(st.sugar)}g đường (${st.meals} bữa: ${st.home} nhà / ${st.eatOut} ngoài)\n`;
      });

    // Previous week comparison
    let prevWeekAvgCalo: number | null = null;
    let prevWeekCompareText = 'Tuần trước đó: Chưa đủ dữ liệu để so sánh.';
    if (prevWeekMeals.length > 0) {
      let pCalo = 0, pProtein = 0, pSugar = 0, pHome = 0;
      const pDays = new Set<string>();
      prevWeekMeals.forEach((m: any) => {
        const c = Number(m.calo) || 0;
        pCalo += c;
        pProtein += Number(m.protein) || 0;
        pSugar += Number(m.sugar) || 0;
        if (m.source === 'home') pHome += 1;
        if (c > 0 || m.ai_status === 'completed') {
          pDays.add(vnDateFormatter.format(new Date(m.consumed_at)));
        }
      });
      const pActiveDays = Math.max(1, pDays.size);
      prevWeekAvgCalo = Math.round(pCalo / pActiveDays);
      const pAvgProtein = Math.round(pProtein / pActiveDays);
      const pAvgSugar = Math.round(pSugar / pActiveDays);
      const pHomeRatio = Math.round((pHome / prevWeekMeals.length) * 100);
      prevWeekCompareText = `So sánh với 7 ngày liền trước (${pDays.size} ngày ghi nhận, ${prevWeekMeals.length} bữa): TB ${prevWeekAvgCalo} Kcal/ngày (tuần này ${avgCalo >= prevWeekAvgCalo ? '+' : ''}${avgCalo - prevWeekAvgCalo}), Đạm TB ${pAvgProtein}g/ngày, Đường TB ${pAvgSugar}g/ngày, Tự nấu ${pHomeRatio}%.`;
    }

    // Body stats & multi-point weight trend
    const latestWeight = recentWeights[0] || null;
    const prevWeight = recentWeights[1] || null;
    const oldestRecentWeight = recentWeights.length > 1 ? recentWeights[recentWeights.length - 1] : null;
    let bodyStatsStr = "Thông tin thể trạng: Chưa rõ (Khuyên người dùng cập nhật trên ứng dụng).";
    if (user && latestWeight && user.height > 0) {
      const heightInM = user.height / 100;
      const bmi = (latestWeight.weight / (heightInM * heightInM)).toFixed(1);
      const shortDelta = prevWeight
        ? `, So với lần cân trước: ${(latestWeight.weight - prevWeight.weight) >= 0 ? '+' : ''}${(latestWeight.weight - prevWeight.weight).toFixed(1)}kg`
        : '';
      const longDelta = oldestRecentWeight && recentWeights.length > 2
        ? `, Xu hướng ${recentWeights.length} lần cân gần nhất: ${(latestWeight.weight - oldestRecentWeight.weight) >= 0 ? '+' : ''}${(latestWeight.weight - oldestRecentWeight.weight).toFixed(1)}kg (từ ${oldestRecentWeight.weight}kg)`
        : '';
      bodyStatsStr = `Thông tin thể trạng: Cao ${user.height}cm, Nặng ${latestWeight.weight}kg, BMI = ${bmi}${shortDelta}${longDelta}.`;
    }

    // Pantry context so food recommendations don't suggest things already well-stocked
    const pantrySummary = pantryItems.length > 0
      ? `Thực phẩm/gia vị hiện còn trong kho nhà (${pantryItems.length} món): ` +
        pantryItems.map((it: any) => `${it.name} (${it.quantity} ${it.unit || ''})`).join(', ')
      : 'Kho thực phẩm hiện đang trống hoặc chưa cập nhật.';

    const prompt = `Bạn là một chuyên gia dinh dưỡng và sức khỏe cá nhân sắc bén, khách quan nhưng tận tâm.
Hãy phân tích tổng quan dinh dưỡng 7 ngày gần nhất của người dùng dựa trên bộ dữ liệu đầy đủ dưới đây:

${bodyStatsStr}
Thống kê tổng quan tuần này (${loggedDaysCount}/7 ngày có ghi nhận, ${meals.length} bữa):
- Trung bình/ngày: ${avgCalo} Kcal | Đạm ${avgProtein}g (${proteinPct}%) | Béo ${avgFat}g (${fatPct}%) | Tinh bột ${avgCarbs}g (${carbsPct}%) | Đường ${avgSugar}g/ngày.
- Tỷ lệ tự nấu tại nhà: ${homeMealRatio}% (${homeMealsCount} bữa nhà / ${eatOutMealsCount} bữa ngoài).
- Số bữa ăn muộn (sau 21h30): ${lateNightMealsCount} bữa.
- ${prevWeekCompareText}
- ${pantrySummary}

${dailySummaryText}
${historyText}

YÊU CẦU ĐẦU RA (BẮT BUỘC TRẢ VỀ JSON HỢP LỆ, KHÔNG THÊM TEXT NGOÀI JSON):
{
  "analysis_markdown": "string (Markdown tiếng Việt rõ ràng, dùng ### cho tiêu đề nhỏ, gồm đủ 4 mục: ### Tổng quan & Xu hướng tuần này, ### Điểm tốt tuần này, ### Điểm xấu & Cần khắc phục, ### Đề xuất thực đơn & mua sắm tuần tới. Đối chiếu cụ thể số liệu calo/macro/đường/BMI/so sánh tuần trước/thói quen nấu ăn & ăn đêm)",
  "strengths": ["3-4 gạch đầu dòng ngắn gọn nêu rõ điểm tốt của tuần này kèm số liệu/món cụ thể"],
  "weaknesses": ["3-4 gạch đầu dòng ngắn gọn nêu rõ điểm xấu, thiếu hụt dinh dưỡng hoặc thói quen cần sửa kèm số liệu cụ thể"],
  "shopping_recommendations": [
    {
      "item": "Tên thực phẩm cụ thể nên mua bổ sung cho tuần tới (VD: Rau cải bó xôi, Ức gà, Sữa chua không đường, Yến mạch)",
      "reason": "Lý do ngắn gọn gắn trực tiếp với điểm thiếu hụt của tuần này (tránh trùng món đã có nhiều trong kho)",
      "priority": "high | medium"
    }
  ]
}
Lưu ý: shopping_recommendations cần 3-6 thực phẩm thiết thực, dễ mua ở chợ/siêu thị Việt Nam để khắc phục trực tiếp các điểm yếu dinh dưỡng tuần này và tránh đề xuất trùng món kho đang có sẵn nhiều.`;

    let analysisText = '';
    let strengths: string[] = [];
    let weaknesses: string[] = [];
    let shoppingRecommendations: { item: string; reason: string; priority: 'high' | 'medium' }[] = [];

    const rawText = await generateContentWithFallback(prompt, undefined, true);
    try {
      const parsed = JSON.parse(rawText);
      analysisText = typeof parsed?.analysis_markdown === 'string' && parsed.analysis_markdown.trim()
        ? parsed.analysis_markdown.trim()
        : rawText;
      if (Array.isArray(parsed?.strengths)) {
        strengths = parsed.strengths.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 6);
      }
      if (Array.isArray(parsed?.weaknesses)) {
        weaknesses = parsed.weaknesses.map((w: any) => String(w || '').trim()).filter(Boolean).slice(0, 6);
      }
      if (Array.isArray(parsed?.shopping_recommendations)) {
        shoppingRecommendations = parsed.shopping_recommendations
          .filter((r: any) => r && typeof r.item === 'string' && r.item.trim())
          .map((r: any) => ({
            item: r.item.trim(),
            reason: typeof r.reason === 'string' && r.reason.trim() ? r.reason.trim() : 'Bổ sung cân bằng dinh dưỡng tuần tới',
            priority: r.priority === 'high' ? 'high' as const : 'medium' as const
          }))
          .slice(0, 8);
      }
    } catch {
      analysisText = rawText;
    }

    const newAnalysis = await HealthAnalysis.create({
      user_id: decoded.userId,
      analysis_text: analysisText,
      strengths,
      weaknesses,
      shopping_recommendations: shoppingRecommendations,
      metrics_snapshot: {
        avg_calo: avgCalo,
        avg_protein: avgProtein,
        avg_fat: avgFat,
        avg_carbs: avgCarbs,
        avg_sugar: avgSugar,
        home_meal_ratio: homeMealRatio,
        late_night_meals: lateNightMealsCount,
        logged_days: loggedDaysCount,
        prev_week_avg_calo: prevWeekAvgCalo
      },
      analyzed_at: now,
      start_date,
      end_date
    });

    return NextResponse.json(newAnalysis, { status: 201 });
  } catch (error) {
    console.error("AI Analysis Error:", error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  } finally {
    slot?.release();
  }
}
