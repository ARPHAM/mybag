import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import MealLog from '@/models/MealLog';
import Inventory from '@/models/Inventory';
import Recipe from '@/models/Recipe';
import '@/models/User'; // Tránh lỗi MissingSchemaError cho User
import { verifyToken } from '@/lib/auth';
import { isSafeImageUrl } from '@/lib/s3';
import { convertQtyToInventoryUnit } from '@/lib/unitHelper';
import { parseVnDateTime } from '@/lib/vnTime';
import { getRequestNow } from '@/lib/simClock';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

function getTodayVnDateStr(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
}

function resolveConsumedAtDate(consumed_at?: string, now: Date = new Date()): Date {
  if (!consumed_at) return now;
  const trimmed = String(consumed_at).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const todayVn = getTodayVnDateStr(now);
    if (trimmed === todayVn) {
      return now;
    }
    return new Date(`${trimmed}T12:00:00+07:00`);
  }
  const parsed = parseVnDateTime(trimmed, '12:00:00');
  return parsed || now;
}

function cleanManualIngredientsNote(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let cleaned = raw.trim();
  if (!cleaned) return undefined;
  if (cleaned.includes('. Bổ sung: ')) {
    const parts = cleaned.split('. Bổ sung: ');
    cleaned = parts[parts.length - 1].trim();
  }
  return cleaned || undefined;
}

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim();
    const daysParam = searchParams.get('days');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const sourceFilter = searchParams.get('source');
    const maxSugarParam = searchParams.get('maxSugar');

    const query: any = { user_id: decoded.userId };
    if (sourceFilter === 'home' || sourceFilter === 'eat_out') {
      query.source = sourceFilter;
    }
    if (maxSugarParam !== null && maxSugarParam !== '') {
      const maxSugarNum = Number(maxSugarParam);
      if (!isNaN(maxSugarNum) && maxSugarNum >= 0) {
        query.sugar = { $lte: maxSugarNum };
      }
    }

    // Tìm kiếm từ khóa theo tên món, nguyên liệu, ghi chú AI, hoặc ghi chú chỉnh sửa
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escaped, 'i');
      query.$or = [
        { food_name: { $regex: searchRegex } },
        { ingredients_text: { $regex: searchRegex } },
        { ai_description: { $regex: searchRegex } },
        { edit_note: { $regex: searchRegex } },
        { 'ingredients_used.name': { $regex: searchRegex } }
      ];
    }

    // Lọc theo khoảng ngày hoặc số ngày (Mặc định 7 ngày gần nhất để tối ưu query)
    if (startDate || endDate) {
      const dateCond: any = {};
      if (startDate) {
        dateCond.$gte = new Date(`${startDate}T00:00:00+07:00`);
      }
      if (endDate) {
        dateCond.$lte = new Date(`${endDate}T23:59:59.999+07:00`);
      }
      query.consumed_at = dateCond;
    } else if (daysParam !== 'all') {
      const numDays = daysParam ? parseInt(daysParam, 10) : 7;
      const validDays = isNaN(numDays) || numDays <= 0 ? 7 : numDays;

      // Tính mốc 00:00:00 của (validDays - 1) ngày trước theo giờ Việt Nam (UTC+7)
      const now = getRequestNow(req);
      const vnDateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(now);
      const [y, m, d] = vnDateStr.split('-').map(Number);
      const startVn = new Date(Date.UTC(y, m - 1, d - (validDays - 1), -7, 0, 0, 0));
      query.consumed_at = { $gte: startVn };
    }

    const includeSummary = searchParams.get('includeSummary') === 'true';
    const meals = await MealLog.find(query).populate('recipe_id').sort({ consumed_at: -1 }).limit(500).lean();
    if (includeSummary) {
      let totalCalo = 0, totalProtein = 0, totalFat = 0, totalCarbs = 0, totalSugar = 0;
      const distinctDays = new Set<string>();
      for (const m of meals) {
        totalCalo += Number(m.calo) || 0;
        totalProtein += Number(m.protein) || 0;
        totalFat += Number(m.fat) || 0;
        totalCarbs += Number(m.carbs) || 0;
        totalSugar += Number(m.sugar) || 0;
        if (m.consumed_at) distinctDays.add(getTodayVnDateStr(new Date(m.consumed_at)));
      }
      const dayDivisor = Math.max(1, distinctDays.size);
      return NextResponse.json(
        {
          meals,
          summary: {
            count: meals.length,
            distinctDays: distinctDays.size,
            totalCalo: Math.round(totalCalo),
            totalProtein: Math.round(totalProtein * 10) / 10,
            totalFat: Math.round(totalFat * 10) / 10,
            totalCarbs: Math.round(totalCarbs * 10) / 10,
            totalSugar: Math.round(totalSugar * 10) / 10,
            avgCaloPerDay: Math.round(totalCalo / dayDivisor),
            avgSugarPerDay: Math.round((totalSugar / dayDivisor) * 10) / 10
          }
        },
        {
          headers: {
            'Cache-Control': 'private, no-cache, no-store, must-revalidate',
          }
        }
      );
    }
    return NextResponse.json(meals, {
      headers: {
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      }
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
    }

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `meals:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const {
      food_name,
      consumed_at,
      recipe_id,
      source,
      ingredients_used,
      cost,
      ingredients_text,
      wallet_id,
      image_url,
      calo,
      protein,
      fat,
      carb,
      carbs,
      sugar,
      meal_tier: inputMealTier,
      hp_restored: inputHp,
      ai_description
    } = body;

    if (!food_name) {
      return NextResponse.json({ error: 'Thiếu tên món ăn' }, { status: 400 });
    }

    if (image_url !== undefined && image_url !== null && image_url !== '') {
      if (typeof image_url !== 'string' || !isSafeImageUrl(image_url)) {
        return NextResponse.json({ error: 'URL hình ảnh không hợp lệ' }, { status: 400 });
      }
    }

    let validatedRecipeId: string | undefined = undefined;
    if (recipe_id !== undefined && recipe_id !== null && String(recipe_id).trim() !== '') {
      const cleanRecipeId = String(recipe_id).trim();
      if (!mongoose.Types.ObjectId.isValid(cleanRecipeId)) {
        return NextResponse.json({ error: 'recipe_id không hợp lệ' }, { status: 400 });
      }
      const ownedRecipe = await Recipe.exists({ _id: cleanRecipeId, user_id: decoded.userId });
      if (!ownedRecipe) {
        return NextResponse.json({ error: 'Công thức không tồn tại hoặc không thuộc quyền sở hữu của bạn' }, { status: 404 });
      }
      validatedRecipeId = cleanRecipeId;
    }

    if (source === 'eat_out' && wallet_id && !mongoose.Types.ObjectId.isValid(String(wallet_id))) {
      return NextResponse.json({ error: 'wallet_id không hợp lệ' }, { status: 400 });
    }

    const resolvedDate = resolveConsumedAtDate(consumed_at, getRequestNow(req));
    let calculatedCost = 0;
    let transaction_id: any = undefined;
    const processedIngredientsUsed: {
      invId: string;
      qty: number;
      cost: number;
      name: string;
      unit: string;
    }[] = [];

    if (source === 'home' && ingredients_used && Array.isArray(ingredients_used)) {
      // Gộp các dòng trùng invId và lọc qty > 0 (kèm quy đổi đơn vị g <-> kg, ml <-> l về đúng đơn vị gốc của Kho)
      const rawByInvId = new Map<string, { qty: number; unit?: string }[]>();
      for (const ing of ingredients_used) {
        const qtyNum = Number(ing?.qty);
        if (ing?.invId && !isNaN(qtyNum) && qtyNum > 0) {
          const list = rawByInvId.get(ing.invId) || [];
          list.push({ qty: qtyNum, unit: ing.unit });
          rawByInvId.set(ing.invId, list);
        }
      }

      // Bước 1: Batch-fetch toàn bộ nguyên liệu kho trong 1 truy vấn thay vì N+1 query
      const invIds = Array.from(rawByInvId.keys());
      for (const invId of invIds) {
        if (!mongoose.Types.ObjectId.isValid(invId)) {
          return NextResponse.json({ error: 'ID nguyên liệu kho không hợp lệ' }, { status: 400 });
        }
      }
      const fetchedItems = invIds.length > 0
        ? await Inventory.find({ _id: { $in: invIds }, user_id: decoded.userId })
        : [];
      const invMap = new Map<string, any>(fetchedItems.map((it) => [it._id.toString(), it]));

      const itemsToDeduct: { item: any; qty: number }[] = [];
      for (const [invId, rawList] of rawByInvId.entries()) {
        const item = invMap.get(invId);
        if (!item) {
          return NextResponse.json({ error: 'Một nguyên liệu được chọn không còn tồn tại trong kho' }, { status: 400 });
        }
        if (item.quantity <= 0) {
          return NextResponse.json({ error: `Nguyên liệu "${item.name}" trong kho đã dùng hết!` }, { status: 400 });
        }
        let qty = 0;
        for (const r of rawList) {
          qty += convertQtyToInventoryUnit(r.qty, r.unit, item.unit, item.quantity);
        }
        qty = Number(qty.toFixed(4));
        if (qty > item.quantity + 1e-6) {
          return NextResponse.json(
            { error: `Nguyên liệu "${item.name}" trong kho chỉ còn ${item.quantity} ${item.unit} (không đủ ${qty} ${item.unit})` },
            { status: 400 }
          );
        }
        itemsToDeduct.push({ item, qty: Math.min(item.quantity, qty) });
      }

          // Bước 2: Khấu trừ số lượng và giá trị kho chính xác (lưu song song)
          for (const { item, qty } of itemsToDeduct) {
            if (!item.originalValue && item.totalValue && item.totalValue > 0 && item.quantity === item.originalQuantity) {
              item.originalValue = item.totalValue;
            }

            let valueToDeduct = 0;
            if (item.totalValue && item.totalValue > 0 && item.quantity > 0) {
              if (qty >= item.quantity - 1e-6) {
                // Dùng hết sạch phần còn lại -> khấu trừ toàn bộ giá trị còn lại (tránh sai số làm tròn)
                valueToDeduct = Math.round(item.totalValue);
              } else {
                const valuePerUnit = item.totalValue / item.quantity;
                valueToDeduct = Math.min(Math.round(item.totalValue), Math.round(valuePerUnit * qty));
              }
              item.totalValue = Math.max(0, Math.round(item.totalValue - valueToDeduct));
              calculatedCost += valueToDeduct;
            }

            item.quantity = Math.max(0, Number((item.quantity - qty).toFixed(4)));

            processedIngredientsUsed.push({
              invId: item._id.toString(),
              qty,
              cost: valueToDeduct,
              name: item.name,
              unit: item.unit
            });
          }
          if (itemsToDeduct.length > 0) {
            await Promise.all(itemsToDeduct.map(({ item }) => item.save()));
          }
        } else if (source === 'eat_out' && cost > 0 && wallet_id) {
          const Wallet = (await import('@/models/Wallet')).default;
          const Transaction = (await import('@/models/Transaction')).default;

          const wallet = await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId, balance: { $gte: cost } },
            { $inc: { balance: -cost } },
            { returnDocument: 'after' }
          );
          if (!wallet) {
            return NextResponse.json({ error: 'Số dư ví không đủ hoặc ví không tồn tại' }, { status: 400 });
          }

          const newTx = await Transaction.create({
            user_id: decoded.userId,
            type: 'expense',
            amount: cost,
            date: resolvedDate,
            description: `[Ăn ngoài] ${food_name}`,
            category: 'food',
            wallet_id: wallet._id,
            walletName: wallet.name
          });
          transaction_id = newTx._id;
        }

        // Determine hp_restored and meal_tier
        const numCalo = Number(calo) || 0;
        const numProtein = Number(protein) || 0;
        const numFat = Number(fat) || 0;
        const numCarb = Number(carbs ?? carb) || 0;
        const numSugar = Number(sugar) || 0;
        const cleanAiDesc = typeof ai_description === 'string' ? ai_description.trim() : undefined;
        // Không cộng tạm 200-300 HP ảo khi đang chờ AI tính calo (tránh bug bữa phụ ít calo làm tụt HP khi HP vốn đã gần max)
        const parsedInputHp = Number(inputHp);
        const hp_restored = parsedInputHp > 0
          ? Math.floor(parsedInputHp)
          : (numCalo > 0 ? Math.floor(numCalo * 1.0) : 0);
        const meal_tier = ['HEAVY', 'LIGHT', 'DRINK'].includes(inputMealTier) ? inputMealTier : 'LIGHT';
        const ai_status = numCalo > 0 ? 'completed' : 'pending';

        // Cộng máu cho User và ghi nhận chính xác lượng HP thực sự đã cộng sau khi bị chặn trần max_hp
        let hp_applied = 0;
        if (hp_restored > 0) {
          const User = (await import('@/models/User')).default;
          const user = await User.findById(decoded.userId);
          if (user) {
            const prevHp = Number(user.current_hp) || 0;
            const nextHp = Math.min(user.max_hp, prevHp + hp_restored);
            hp_applied = Math.max(0, nextHp - prevHp);
            user.current_hp = nextHp;
            await user.save();
          }
        }

        const newMealLog = await MealLog.create({
          user_id: decoded.userId,
          food_name,
          meal_tier,
          hp_restored,
          hp_applied,
          consumed_at: resolvedDate,
          ai_status,
          recipe_id: validatedRecipeId,
          source: source || 'home',
          ingredients_text: cleanManualIngredientsNote(ingredients_text),
          image_url: image_url || undefined,
          cost: source === 'home' ? calculatedCost : (Number(cost) || 0),
          ingredients_used: source === 'home' ? processedIngredientsUsed : undefined,
          transaction_id: transaction_id,
          wallet_id: source === 'eat_out' ? wallet_id : undefined,
          calo: numCalo,
          protein: numProtein,
          fat: numFat,
          carbs: numCarb,
          sugar: numSugar,
          ai_description: cleanAiDesc
        });

        return NextResponse.json({ message: 'Đã lưu bữa ăn!', mealLog: newMealLog }, { status: 201 });
      } catch (error) {
        console.error(error);
        return NextResponse.json({ error: 'Server Error' }, { status: 500 });
      }
    }
