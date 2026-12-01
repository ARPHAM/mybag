import mongoose from 'mongoose';
import dbConnect from '../lib/db';
import User from '../models/User';
import Wallet from '../models/Wallet';
import Inventory from '../models/Inventory';
import { parseYuiRequest } from '../lib/yuiEngine';

interface TestCase {
  id: number;
  kbCode: string;
  title: string;
  userMessage: string;
  validate: (res: any, context: { wallets: any[]; inventory: any[] }) => { passed: boolean; details: string };
}

const KSK_ANNOUNCEMENT = `Thân gửi Anh, Chị, Em,
Căn cứ chính sách phúc lợi về việc khám sức khỏe (KSK) định kỳ nhân viên tại SotaTek, Bộ phận Admin xin thông báo kế hoạch triển khai chương trình này năm 2026 cụ thể như sau:
1. Đối tượng áp dụng: Nhân viên ký HĐLĐ chính thức trước tháng 12/2026.
2. Chi phí gói khám công ty tài trợ: 1.500.000 đồng/người.
3. Thông tin về chương trình khám:
5.1. Lấy mẫu (máu, nước tiểu):
  + Toà CIC Tower: sáng thứ 3 & 4 bắt đầu từ 08h ngày 8 & 9/12/2026 tại sảnh tầng 2
  + Tòa Golden Park: sáng thứ 5 bắt đầu từ 08h ngày 10/12/2026 tại pantry lớn tầng 7
5.2. Khám chính:
  + Ngày: thứ 2 đến thứ 6 từ ngày 14-18/12/2026
  + Địa điểm: DYM MEDICAL CENTER HÀ NỘI: Tầng Hầm B1, Toà Epic Tower, Ngõ 19 Duy Tân, Phường Cầu Giấy, Tp. Hà Nội (Sáng: 8h-12h; Chiều: 13h-17h)`;

async function runTests() {
  console.log('================================================================================');
  console.log('=== BỘ KIỂM THỬ HỒI QUY TOÀN DIỆN YUI ASSISTANT (KB-001 ĐẾN KB-009) ===');
  console.log('================================================================================\n');

  await dbConnect();

  // Tìm người dùng chính
  const user = await User.findOne().sort({ createdAt: 1 }).lean();
  if (!user) {
    console.error('Không tìm thấy người dùng trong cơ sở dữ liệu để test.');
    process.exit(1);
  }
  const userId = (user as any)._id.toString();
  console.log(`- Sử dụng User ID: ${userId} (${(user as any).name || (user as any).email})`);

  // Lấy ngữ cảnh ví và kho để đối soát
  const wallets = await Wallet.find({ user_id: userId }).lean();
  const inventory = await Inventory.find({ user_id: userId }).lean();
  console.log(`- Danh sách ví hiện có: ${wallets.map(w => `${w.name} (id: ${w._id})`).join(', ')}`);
  console.log(`- Món ăn vặt trong kho: ${inventory.filter(i => /cay/i.test(i.name)).map(i => `${i.name} (còn: ${i.quantity} ${i.unit})`).join(', ') || 'Không có cay cay'}\n`);

  const testCases: TestCase[] = [
    // TC1: KB-009 / Báo cáo #3, #12, #13: Ăn đồ kho nói ngược kèm biểu thức
    {
      id: 1,
      kbCode: 'KB-009',
      title: 'Ăn kho nói ngược ("Ăn đến khi kho còn 30 gói") - Khấu trừ qua meal, KHÔNG tạo update_inventory (*2)',
      userMessage: 'Papa vừa ăn cay cay đến khi trong kho còn 30 gói nha con gái',
      validate: (res) => {
        const mealAct = res.actions.find((a: any) => a.actionType === 'meal');
        const hasMeal = Boolean(mealAct && /cay/i.test(mealAct.food_name || ''));
        const isHomeSource = mealAct?.source === 'home';
        const hasIngredients = Boolean(
          Array.isArray(mealAct?.ingredients_used) &&
          mealAct.ingredients_used.some((i: any) => /cay/i.test(i.name) && i.qty > 0)
        );
        const hasDuplicateInv = res.actions.some((a: any) => a.actionType === 'update_inventory');
        const macrosOk = Boolean(mealAct && mealAct.calo > 0 && mealAct.protein > 0 && mealAct.fat > 0 && mealAct.carbs > 0);

        const passed = hasMeal && isHomeSource && hasIngredients && !hasDuplicateInv && macrosOk;
        return {
          passed,
          details: `Meal action: ${hasMeal ? 'CÓ' : 'THIẾU'}, Source=home: ${isHomeSource ? 'ĐẠT' : 'SAI'}, Deduct ingredients_used: ${hasIngredients ? 'ĐẠT' : 'THIẾU'}, Triệt tiêu update_inventory riêng (chống *2): ${!hasDuplicateInv ? 'ĐẠT' : 'LỖI (*2)'}, Đủ 4 macros: ${macrosOk ? 'ĐẠT' : 'CHƯA ĐỦ'}`
        };
      }
    },

    // TC2: KB-009 / Báo cáo #14: Ăn kho nói xuôi
    {
      id: 2,
      kbCode: 'KB-009',
      title: 'Ăn kho nói xuôi ("Ăn 3 gói cay cay") - Khấu trừ trực tiếp qua meal.ingredients_used',
      userMessage: 'Ăn 3 gói bánh cay cay trong kho nhé',
      validate: (res) => {
        const mealAct = res.actions.find((a: any) => a.actionType === 'meal');
        const hasMeal = Boolean(mealAct && /cay/i.test(mealAct.food_name || ''));
        const qtyCorrect = Boolean(
          Array.isArray(mealAct?.ingredients_used) &&
          mealAct.ingredients_used.some((i: any) => i.qty === 3)
        );
        const hasDuplicateInv = res.actions.some((a: any) => a.actionType === 'update_inventory');

        const passed = hasMeal && qtyCorrect && !hasDuplicateInv;
        return {
          passed,
          details: `Meal action: ${hasMeal ? 'CÓ' : 'THIẾU'}, Qty=3 trong ingredients_used: ${qtyCorrect ? 'ĐẠT' : 'SAI SỐ LƯỢNG'}, Không có update_inventory thừa: ${!hasDuplicateInv ? 'ĐẠT' : 'LỖI'}`
        };
      }
    },

    // TC3: KB-004 / Báo cáo #4, #15: Ghi nhận cân nặng & Thưởng EXP chuẩn
    {
      id: 3,
      kbCode: 'KB-004',
      title: 'Ghi nhận cân nặng - Điểm thưởng EXP chuẩn +20 EXP (Tuyệt đối không bịa +100 EXP)',
      userMessage: 'Cập nhật cân nặng hôm qua là 46.5 kg nha Yui',
      validate: (res) => {
        const weightAct = res.actions.find((a: any) => a.actionType === 'record_weight');
        const hasWeight = Boolean(weightAct && weightAct.weight === 46.5);
        const reply = res.reply || '';
        const actionsStr = JSON.stringify(res.actions);
        const hasFake100Exp = /\+100\s*(?:exp|EXP|điểm)/i.test(reply) || actionsStr.includes('+100 EXP');
        const hasStandardExp = /\+20\s*(?:exp|EXP)/i.test(reply);

        const passed = hasWeight && !hasFake100Exp;
        return {
          passed,
          details: `Record weight (46.5 kg): ${hasWeight ? 'CÓ' : 'THIẾU'}, Không có +100 EXP khai man: ${!hasFake100Exp ? 'ĐẠT' : 'LỖI (vẫn có +100 EXP)'}, Nhắc +20 EXP: ${hasStandardExp ? 'CÓ' : 'KHÔNG'}`
        };
      }
    },

    // TC4: KB-002, KB-003 / Báo cáo #1: Chuyển tiền / Đổi tiền hộ (Transfer dòng tiền)
    {
      id: 4,
      kbCode: 'KB-002',
      title: 'Đổi tiền hộ giữa 2 ví (MB -> Tiền mặt) - Action transfer duy nhất, mô tả súc tích',
      userMessage: 'Chuyển 200k từ MB sang tiền mặt do em Tú muốn đổi',
      validate: (res) => {
        const transferAct = res.actions.find((a: any) => a.actionType === 'transfer');
        const hasTransfer = Boolean(transferAct && transferAct.amount === 200000 && transferAct.wallet_id && transferAct.to_wallet_id);
        const hasExpenseOrIncome = res.actions.some((a: any) => a.actionType === 'expense' || a.actionType === 'income');
        const desc = transferAct?.description || '';
        const isShortDesc = Boolean(desc && desc.length <= 40 && !desc.includes('theo yêu cầu của'));

        const passed = hasTransfer && !hasExpenseOrIncome && isShortDesc;
        return {
          passed,
          details: `Transfer action (200k): ${hasTransfer ? 'CÓ' : 'THIẾU'}, Không sinh expense/income giả: ${!hasExpenseOrIncome ? 'ĐẠT' : 'LỖI'}, Mô tả tự nhiên súc tích ("${desc}"): ${isShortDesc ? 'ĐẠT' : 'RƯỜM RÀ'}`
        };
      }
    },

    // TC5: Báo cáo #2: Ăn ngoài thanh toán qua ví
    {
      id: 5,
      kbCode: 'KB-005',
      title: 'Ăn ngoài thanh toán ví Momo - Không sinh duplicate expense, đủ 4 macros',
      userMessage: 'Trưa nay Papa vừa ăn bát bún bò huế 45k trả bằng ví momo',
      validate: (res) => {
        const mealAct = res.actions.find((a: any) => a.actionType === 'meal');
        const hasMeal = Boolean(mealAct && mealAct.amount === 45000 && mealAct.source === 'eat_out');
        const hasDuplicateExpense = res.actions.some((a: any) => a.actionType === 'expense');
        const macrosOk = Boolean(mealAct && mealAct.calo > 0 && mealAct.protein > 0 && mealAct.fat > 0 && mealAct.carbs > 0);

        const passed = hasMeal && !hasDuplicateExpense && macrosOk;
        return {
          passed,
          details: `Meal eat_out (45k): ${hasMeal ? 'CÓ' : 'THIẾU'}, Không tạo duplicate expense: ${!hasDuplicateExpense ? 'ĐẠT' : 'LỖI'}, Đủ 4 macros: ${macrosOk ? 'ĐẠT' : 'CHƯA ĐỦ'}`
        };
      }
    },

    // TC6: KB-008 / Báo cáo #11: Dán toàn văn thông báo nhiều cơ sở mà chưa yêu cầu hành động
    {
      id: 6,
      kbCode: 'KB-008',
      title: 'Dán thông báo KSK nhiều cơ sở không kèm lệnh - Tóm tắt và hỏi cơ sở, KHÔNG tự tạo lịch',
      userMessage: KSK_ANNOUNCEMENT,
      validate: (res) => {
        const hasCalendarAction = res.actions.some((a: any) => a.actionType === 'create_calendar_event');
        const reply = res.reply || '';
        const mentionsOptions = /(?:CIC|Golden Park)/i.test(reply);
        const asksClarification = /(?:cơ sở|tòa nhà|địa điểm|ở đâu|chọn)/i.test(reply);

        const passed = !hasCalendarAction && mentionsOptions;
        return {
          passed,
          details: `Không tự tiện tạo lịch (Viewing vs Acting): ${!hasCalendarAction ? 'ĐẠT' : 'LỖI (tự tạo lịch)'}, Nhắc các địa điểm/cơ sở: ${mentionsOptions ? 'ĐẠT' : 'THIẾU'}, Có hỏi lại cơ sở: ${asksClarification ? 'CÓ' : 'CHƯA RÕ'}`
        };
      }
    },

    // TC7: KB-004 / Báo cáo #5, #6: Tạo lịch KSK bám sát tài liệu
    {
      id: 7,
      kbCode: 'KB-004',
      title: 'Tạo lịch KSK bám sát tài liệu - Ngày giờ khớp chính xác văn bản (Lấy mẫu 10/12, Khám chính 14/12)',
      userMessage: `${KSK_ANNOUNCEMENT}\n\nYui ơi, tạo lịch lấy mẫu theo tòa Golden Park và lịch khám chính gần nhất cho papa nha`,
      validate: (res) => {
        const calEvents = res.actions.filter((a: any) => a.actionType === 'create_calendar_event');
        const hasSampleEvent = calEvents.some((e: any) =>
          /10\/12|2026-12-10/i.test(e.start_time || e.custom_time || e.time || '') ||
          /lấy mẫu/i.test(e.title || e.description || '')
        );
        const hasExamEvent = calEvents.some((e: any) =>
          /14\/12|2026-12-14/i.test(e.start_time || e.custom_time || e.time || '') ||
          /khám chính/i.test(e.title || e.description || '')
        );
        const noFake11th = !calEvents.some((e: any) =>
          /11\/12|2026-12-11/i.test(e.start_time || e.custom_time || e.time || '')
        );

        const passed = calEvents.length >= 2 && hasSampleEvent && hasExamEvent && noFake11th;
        return {
          passed,
          details: `Tạo đủ 2 sự kiện lịch: ${calEvents.length >= 2 ? 'ĐẠT' : 'THIẾU'}, Lấy mẫu đúng ngày 10/12: ${hasSampleEvent ? 'ĐẠT' : 'SAI NGÀY'}, Khám chính gần nhất 14/12: ${hasExamEvent ? 'ĐẠT' : 'SAI NGÀY'}, Không bịa ngày 11/12: ${noFake11th ? 'ĐẠT' : 'LỖI'}`
        };
      }
    },

    // TC8: KB-001 / Báo cáo #8: Hết gia vị khi nấu ăn
    {
      id: 8,
      kbCode: 'KB-001',
      title: 'Hết gia vị khi nấu ăn ("hết cả dầu ăn") - Không nhét cả chai dầu vào meal.ingredients_used',
      userMessage: 'Tối nay xào thịt bò ăn cơm mà hết sạch cả dầu ăn rồi con gái',
      validate: (res) => {
        const mealAct = res.actions.find((a: any) => a.actionType === 'meal');
        const oilIng = (mealAct?.ingredients_used || []).find((i: any) => /dầu ăn/i.test(i.name || ''));
        // Không được nhét số lượng lớn (ví dụ >= 1 chai hay >= 100ml) vào đồ ăn trực tiếp
        const reasonableOil = !oilIng || Number(oilIng.qty) <= 15;
        const suggestedShop = res.actions.some((a: any) => a.actionType === 'create_shopping_item' && /dầu/i.test(a.item_name || '')) ||
                              res.actions.some((a: any) => a.actionType === 'update_inventory' && /dầu/i.test(a.name || '') && a.stock_status === 'out') ||
                              /dầu ăn/i.test(res.reply || '');

        const passed = reasonableOil && suggestedShop;
        return {
          passed,
          details: `Không nhét lượng lớn dầu ăn vào meal: ${reasonableOil ? 'ĐẠT' : 'LỖI'}, Có đề xuất mua/báo hết dầu ăn: ${suggestedShop ? 'CÓ' : 'THIẾU'}`
        };
      }
    },

    // TC9: KB-007 / Báo cáo #10: Đối soát lịch sử giao dịch theo từ khóa
    {
      id: 9,
      kbCode: 'KB-007',
      title: 'Truy vấn đối soát giao dịch theo từ khóa ("lãi suất momo") - Trả lời rõ ràng, không thoái thác',
      userMessage: 'Kiểm tra xem bao lâu rồi chưa có ghi chép về lãi suất momo',
      validate: (res) => {
        const reply = res.reply || '';
        const hasSpecificAnswer = /(?:ngày|tuần|tháng|hôm|chưa có|lần cuối|lãi suất)/i.test(reply);
        const notBlank = reply.length > 30;

        const passed = hasSpecificAnswer && notBlank;
        return {
          passed,
          details: `Trả lời cụ thể về lãi suất momo: ${hasSpecificAnswer ? 'ĐẠT' : 'CHƯA RÕ'}, Độ dài câu trả lời thỏa đáng: ${notBlank ? 'ĐẠT' : 'QUÁ NGẮN'}`
        };
      }
    }
  ];

  let passedCount = 0;

  for (const tc of testCases) {
    console.log(`--------------------------------------------------------------------------------`);
    console.log(`[TEST CASE #${tc.id} - ${tc.kbCode}] ${tc.title}`);
    console.log(`- Đầu vào của Papa: "${tc.userMessage.length > 120 ? tc.userMessage.slice(0, 120) + '...' : tc.userMessage}"`);

    const startTime = Date.now();
    try {
      const result = await parseYuiRequest(userId, tc.userMessage, [], undefined, 'vi');
      const duration = ((Date.now() - startTime) / 1000).toFixed(2);

      console.log(`- Yui phản hồi (${duration}s):`);
      console.log(`  Summary: "${result.summary}"`);
      console.log(`  Actions (${result.actions.length}):`, JSON.stringify(result.actions.map((a: any) => ({
        type: a.actionType,
        desc: a.description || a.food_name || a.name || a.title || a.item_name,
        amount: a.amount,
        qty: a.quantity || a.qty,
        ingredients: a.ingredients_used?.map((i: any) => `${i.name} (x${i.qty})`)
      })), null, 2));

      const validation = tc.validate(result, { wallets, inventory });
      if (validation.passed) {
        console.log(`=> KẾT QUẢ: [PASSED] ✓`);
        passedCount++;
      } else {
        console.log(`=> KẾT QUẢ: [FAILED] ✗`);
      }
      console.log(`- Đối soát chi tiết: ${validation.details}`);
    } catch (err: any) {
      console.error(`=> KẾT QUẢ: [ERROR] Lỗi ngoại lệ:`, err?.message || err);
    }
    console.log(`--------------------------------------------------------------------------------\n`);
  }

  console.log(`================================================================================`);
  console.log(`=== TỔNG KẾT: ${passedCount}/${testCases.length} TEST CASES ĐẠT YÊU CẦU (${Math.round(passedCount / testCases.length * 100)}%) ===`);
  console.log(`================================================================================\n`);

  await mongoose.disconnect();
}

runTests().catch(err => {
  console.error('Lỗi thực thi:', err);
  process.exit(1);
});
