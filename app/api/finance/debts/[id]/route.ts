import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Debt from '@/models/Debt';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }
    const { action, actionAmount, wallet_id, personName, dueDate, date, budget_category, category } = body;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }

    const debt = await Debt.findOne({ _id: id, user_id: decoded.userId });
    if (!debt) return NextResponse.json({ error: 'Không tìm thấy sổ nợ' }, { status: 404 });

    // Handle Action (Pay back / Borrow more)
    if (action) {
      if (!['pay_back', 'borrow_more'].includes(action)) {
        return NextResponse.json({ error: 'Loại thao tác nợ không hợp lệ' }, { status: 400 });
      }
      const cleanActionAmount = Math.round(Number(actionAmount));
      if (!cleanActionAmount || cleanActionAmount <= 0 || !wallet_id || !mongoose.Types.ObjectId.isValid(String(wallet_id))) {
        return NextResponse.json({ error: 'Thông tin giao dịch không hợp lệ' }, { status: 400 });
      }

      const actionDate = date ? new Date(date) : getRequestNow(req);
      if (isNaN(actionDate.getTime())) {
        return NextResponse.json({ error: 'Ngày giao dịch không hợp lệ' }, { status: 400 });
      }

      // Khấu trừ nguyên tử remainingAmount TRƯỚC khi động vào ví để chống double pay_back khi gọi song song
      let payBackReserved = false;
      let reservedRemainingAfter = debt.remainingAmount;
      if (action === 'pay_back') {
        const reservedDebt = await Debt.findOneAndUpdate(
          { _id: id, user_id: decoded.userId, remainingAmount: { $gte: cleanActionAmount } },
          { $inc: { remainingAmount: -cleanActionAmount } },
          { returnDocument: 'after' }
        );
        if (!reservedDebt) {
          return NextResponse.json({ error: 'Số tiền trả không thể lớn hơn số nợ còn lại' }, { status: 400 });
        }
        payBackReserved = true;
        reservedRemainingAfter = Math.max(0, reservedDebt.remainingAmount);
      }

      const releasePayBackReservation = async () => {
        if (payBackReserved) {
          payBackReserved = false;
          await Debt.findOneAndUpdate(
            { _id: id, user_id: decoded.userId },
            { $inc: { remainingAmount: cleanActionAmount } }
          );
        }
      };

      let wallet;
      let transactionType: 'income' | 'expense';
      let description = '';

      if (action === 'pay_back') {
        if (debt.type === 'lent') {
          // Người ta trả tiền cho mình => Mình nhận thu nhập (cộng tiền vào ví an toàn)
          wallet = await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId },
            { $inc: { balance: cleanActionAmount } },
            { returnDocument: 'after' }
          );
          if (!wallet) {
            await releasePayBackReservation();
            return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
          }
          transactionType = 'income';
          description = `${debt.personName} trả tiền nợ`;
        } else {
          // Mình trả tiền cho người ta => Chi tiêu (trừ tiền atomic có kiểm tra số dư)
          wallet = await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId, balance: { $gte: cleanActionAmount } },
            { $inc: { balance: -cleanActionAmount } },
            { returnDocument: 'after' }
          );
          if (!wallet) {
            await releasePayBackReservation();
            return NextResponse.json({ error: 'Số dư ví không đủ để thanh toán nợ' }, { status: 400 });
          }
          transactionType = 'expense';
          description = `Trả tiền nợ cho ${debt.personName}`;
        }
      } else {
        // borrow_more
        if (debt.type === 'lent') {
          // Mình cho người ta vay thêm => Chi tiêu (trừ tiền atomic có kiểm tra số dư)
          wallet = await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId, balance: { $gte: cleanActionAmount } },
            { $inc: { balance: -cleanActionAmount } },
            { returnDocument: 'after' }
          );
          if (!wallet) return NextResponse.json({ error: 'Số dư ví không đủ để cho vay thêm' }, { status: 400 });
          transactionType = 'expense';
          description = `Cho ${debt.personName} vay thêm`;
        } else {
          // Mình vay thêm người ta => Thu nhập (cộng tiền vào ví)
          wallet = await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId },
            { $inc: { balance: cleanActionAmount } },
            { returnDocument: 'after' }
          );
          if (!wallet) return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
          transactionType = 'income';
          description = `Vay thêm của ${debt.personName}`;
        }
      }

      const allowedDebtCategories = ['debt_loan', 'housing', 'transport', 'food', 'shopping', 'entertainment', 'health', 'utilities', 'education', 'other'];
      const requestedCat = typeof (budget_category ?? category) === 'string' ? String(budget_category ?? category).trim() : '';
      const resolvedCategory = allowedDebtCategories.includes(requestedCat) ? requestedCat : 'debt_loan';

      let txId;
      try {
        const tx = await Transaction.create({
          user_id: decoded.userId,
          type: transactionType,
          amount: cleanActionAmount,
          date: actionDate,
          description,
          category: resolvedCategory,
          wallet_id,
          walletName: wallet.name
        });
        txId = tx._id;

        const historyEntry = {
          date: actionDate,
          amount: cleanActionAmount,
          type: action,
          walletName: wallet.name
        };

        let updatedDebt;
        if (action === 'pay_back') {
          const nextStatus = reservedRemainingAfter <= 0 ? 'paid' : 'partial';
          const setFields: Record<string, any> = {
            remainingAmount: reservedRemainingAfter,
            status: nextStatus,
          };
          if (reservedRemainingAfter <= 0) {
            setFields.completedDate = actionDate;
          }
          updatedDebt = await Debt.findOneAndUpdate(
            { _id: id, user_id: decoded.userId },
            { $set: setFields, $push: { history: historyEntry } },
            { returnDocument: 'after' }
          );
        } else {
          const incrementedDebt = await Debt.findOneAndUpdate(
            { _id: id, user_id: decoded.userId },
            {
              $inc: { totalAmount: cleanActionAmount, remainingAmount: cleanActionAmount },
              $push: { history: historyEntry }
            },
            { returnDocument: 'after' }
          );
          if (incrementedDebt) {
            const nextStatus = incrementedDebt.remainingAmount < incrementedDebt.totalAmount ? 'partial' : 'unpaid';
            if (incrementedDebt.status !== nextStatus) {
              incrementedDebt.status = nextStatus;
              await incrementedDebt.save();
            }
          }
          updatedDebt = incrementedDebt;
        }

        return NextResponse.json(updatedDebt);
      } catch (err: any) {
        // Rollback ví, giữ chỗ nợ và transaction nếu lưu thất bại
        await releasePayBackReservation();
        if (action === 'pay_back') {
          if (debt.type === 'lent') {
            await Wallet.findOneAndUpdate({ _id: wallet_id, user_id: decoded.userId }, { $inc: { balance: -cleanActionAmount } });
          } else {
            await Wallet.findOneAndUpdate({ _id: wallet_id, user_id: decoded.userId }, { $inc: { balance: cleanActionAmount } });
          }
        } else {
          if (debt.type === 'lent') {
            await Wallet.findOneAndUpdate({ _id: wallet_id, user_id: decoded.userId }, { $inc: { balance: cleanActionAmount } });
          } else {
            await Wallet.findOneAndUpdate({ _id: wallet_id, user_id: decoded.userId }, { $inc: { balance: -cleanActionAmount } });
          }
        }
        if (txId) {
          await Transaction.findByIdAndDelete(txId);
        }
        throw err;
      }
    }

    // Handle Normal Update (Edit details)
    else {
      if (personName) debt.personName = personName;
      if (dueDate) {
        const parsedDue = new Date(dueDate);
        if (isNaN(parsedDue.getTime())) {
          return NextResponse.json({ error: 'Ngày đáo hạn không hợp lệ' }, { status: 400 });
        }
        debt.dueDate = parsedDue;
      }
      await debt.save();
      return NextResponse.json(debt);
    }

  } catch (error: any) {
    console.error('Finance debt [id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }

    // Chỉ xóa record sổ nợ, KHÔNG rollback transactions để tránh sai lệch ví nếu transactions đã cũ
    const debt = await Debt.findOneAndDelete({ _id: id, user_id: decoded.userId });

    if (!debt) {
      return NextResponse.json({ error: 'Không tìm thấy sổ nợ' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Finance debt [id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
