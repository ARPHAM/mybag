import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import Inventory from '@/models/Inventory';
import MealLog from '@/models/MealLog';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';

export const dynamic = 'force-dynamic';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }
    let body: any = null;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ hoặc bị trống' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }
    const { name, type, balance, color } = body;

    const wallet = await Wallet.findOne({ _id: id, user_id: decoded.userId });
    if (!wallet) {
      return NextResponse.json({ error: 'Không tìm thấy ví' }, { status: 404 });
    }

    if (name) wallet.name = name;
    if (type) wallet.type = type;
    if (balance !== undefined) {
      if (balance < 0) return NextResponse.json({ error: 'Số dư không được âm' }, { status: 400 });
      wallet.balance = balance;
    }
    if (color) wallet.color = color;

    await wallet.save();

    return NextResponse.json(wallet, { status: 200 });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }
    const totalWallets = await Wallet.countDocuments({ user_id: decoded.userId });
    if (totalWallets <= 1) {
      return NextResponse.json({ error: 'Không thể xóa ví duy nhất còn lại của bạn' }, { status: 400 });
    }

    let targetWalletId: string | null = null;
    try {
      const body = await req.json();
      targetWalletId = body?.target_wallet_id || null;
    } catch {
      // Body is optional in DELETE
    }

    if (!targetWalletId) {
      const url = new URL(req.url);
      targetWalletId = url.searchParams.get('target_wallet_id') || url.searchParams.get('transfer_to');
    }

    let targetWallet: any = null;
    if (targetWalletId) {
      if (!mongoose.Types.ObjectId.isValid(targetWalletId)) {
        return NextResponse.json({ error: 'ID ví nhận không hợp lệ' }, { status: 400 });
      }
      if (targetWalletId === id) {
        return NextResponse.json({ error: 'Ví nhận không thể trùng với ví bị xóa' }, { status: 400 });
      }
      targetWallet = await Wallet.findOne({ _id: targetWalletId, user_id: decoded.userId });
      if (!targetWallet) {
        return NextResponse.json({ error: 'Ví chuyển nhượng đích không tồn tại' }, { status: 404 });
      }
    }

    // Xóa ví nguyên tử TRƯỚC khi chuyển số dư để chống race condition nhân đôi tiền khi gọi DELETE song song
    const deleteFilter: Record<string, any> = { _id: id, user_id: decoded.userId };
    if (!targetWallet) {
      deleteFilter.balance = { $lte: 0 };
    }

    const wallet = await Wallet.findOneAndDelete(deleteFilter);
    if (!wallet) {
      const stillExists = await Wallet.findOne({ _id: id, user_id: decoded.userId }).select('balance').lean();
      if (!stillExists) {
        return NextResponse.json({ error: 'Không tìm thấy ví' }, { status: 404 });
      }
      return NextResponse.json({
        error: 'Ví hiện tại còn số dư. Vui lòng chọn ví đích để chuyển tiền và dữ liệu trước khi xóa'
      }, { status: 400 });
    }

    if (targetWallet) {
      // 1. Chuyển số dư sang ví nhận (nếu có số dư)
      let closingTransferId: any = null;
      if (wallet.balance > 0) {
        const transferAmount = Math.round(wallet.balance);
        await Wallet.updateOne(
          { _id: targetWallet._id, user_id: decoded.userId },
          { $inc: { balance: transferAmount } }
        );

        const closingTx = await Transaction.create({
          user_id: decoded.userId,
          type: 'transfer',
          amount: transferAmount,
          date: getRequestNow(req),
          description: `Chuyển số dư khi đóng ví: ${wallet.name} -> ${targetWallet.name}`,
          category: 'transfer',
          wallet_id: wallet._id,
          to_wallet_id: targetWallet._id,
          walletName: `${wallet.name} -> ${targetWallet.name}`
        });
        closingTransferId = closingTx._id;
      }

      // 2 & 3. Chuyển nhượng tham chiếu Kho, Bữa ăn & Lịch sử giao dịch song song
      await Promise.all([
        Inventory.updateMany(
          { user_id: decoded.userId, wallet_id: wallet._id },
          { $set: { wallet_id: targetWallet._id, walletName: targetWallet.name } }
        ),
        MealLog.updateMany(
          { user_id: decoded.userId, wallet_id: wallet._id },
          { $set: { wallet_id: targetWallet._id } }
        ),
        Transaction.updateMany(
          {
            user_id: decoded.userId,
            wallet_id: wallet._id,
            to_wallet_id: { $ne: targetWallet._id },
            ...(closingTransferId ? { _id: { $ne: closingTransferId } } : {})
          },
          { $set: { wallet_id: targetWallet._id } }
        ),
        Transaction.updateMany(
          {
            user_id: decoded.userId,
            to_wallet_id: wallet._id,
            wallet_id: { $ne: targetWallet._id },
            ...(closingTransferId ? { _id: { $ne: closingTransferId } } : {})
          },
          { $set: { to_wallet_id: targetWallet._id } }
        ),
      ]);
    } else {
      // Số dư = 0 và không chỉ định ví đích: tự động tìm 1 ví khác của user để chuyển nhượng tham chiếu
      const fallbackWallet = await Wallet.findOne({ _id: { $ne: wallet._id }, user_id: decoded.userId });
      if (fallbackWallet) {
        await Promise.all([
          Inventory.updateMany(
            { user_id: decoded.userId, wallet_id: wallet._id },
            { $set: { wallet_id: fallbackWallet._id, walletName: fallbackWallet.name } }
          ),
          MealLog.updateMany(
            { user_id: decoded.userId, wallet_id: wallet._id },
            { $set: { wallet_id: fallbackWallet._id } }
          ),
          Transaction.updateMany(
            { user_id: decoded.userId, wallet_id: wallet._id, to_wallet_id: { $ne: fallbackWallet._id } },
            { $set: { wallet_id: fallbackWallet._id } }
          ),
          Transaction.updateMany(
            { user_id: decoded.userId, to_wallet_id: wallet._id, wallet_id: { $ne: fallbackWallet._id } },
            { $set: { to_wallet_id: fallbackWallet._id } }
          ),
        ]);
      }
    }

    return NextResponse.json({ message: 'Xóa ví và chuyển nhượng dữ liệu thành công' }, { status: 200 });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
