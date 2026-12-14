import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import CalendarEvent from '@/models/CalendarEvent';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { getVnDateKey } from '@/lib/calendarHelper';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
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
    let body: any = null;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ hoặc bị trống' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }
    const { updateType } = body;
    const resolvedExceptionDate = body.exceptionDate || body.exception_date;
    // updateType: 'single' (normal event), 'series' (update parent), 'exception' (update one virtual instance)

    // Whitelist allowed fields to prevent Mass Assignment & IDOR
    const allowedFields = [
      'title', 'description', 'start_time', 'end_time', 'color_code',
      'is_recurring', 'recurrence_type', 'recurrence_days', 'recurrence_end', 'is_cancelled'
    ];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (body[key] !== undefined) {
        updateData[key] = body[key];
      }
    }

    if (updateData.title !== undefined) {
      const titleStr = String(updateData.title).trim();
      if (!titleStr || titleStr.length > 200) {
        return NextResponse.json({ error: 'Tiêu đề sự kiện không hợp lệ (1-200 ký tự)' }, { status: 400 });
      }
      updateData.title = titleStr;
    }

    if (updateData.start_time && updateData.end_time) {
      const start = new Date(updateData.start_time);
      const end = new Date(updateData.end_time);
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || start >= end) {
        return NextResponse.json({ error: 'Thời gian kết thúc phải sau thời gian bắt đầu' }, { status: 400 });
      }
    }

    if (updateData.recurrence_end !== undefined) {
      if (updateData.recurrence_end === null || updateData.recurrence_end === '') {
        updateData.recurrence_end = null;
      } else {
        const rawEnd = String(updateData.recurrence_end).trim();
        const parsedRecEnd = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd)
          ? new Date(`${rawEnd}T23:59:59.999+07:00`)
          : new Date(rawEnd);
        if (isNaN(parsedRecEnd.getTime())) {
          return NextResponse.json({ error: 'Ngày kết thúc lặp không hợp lệ' }, { status: 400 });
        }
        updateData.recurrence_end = parsedRecEnd;
      }
    }

    if (updateType === 'exception') {
      if (!resolvedExceptionDate) {
        return NextResponse.json({ error: 'Thiếu ngày ngoại lệ (exceptionDate)' }, { status: 400 });
      }
      const parsedExDate = new Date(resolvedExceptionDate);
      if (isNaN(parsedExDate.getTime())) {
        return NextResponse.json({ error: 'Ngày ngoại lệ không hợp lệ' }, { status: 400 });
      }
      // Xác minh sự kiện cha thực sự thuộc về user hiện tại
      const parentEvent = await CalendarEvent.findOne({ _id: id, user_id: decoded.userId });
      if (!parentEvent) {
        return NextResponse.json({ error: 'Sự kiện cha không tồn tại' }, { status: 404 });
      }

      // Tránh tạo trùng exception nếu ngày ngoại lệ này đã có bản ghi exception trước đó -> cập nhật trực tiếp
      const targetVnKey = getVnDateKey(parsedExDate);
      const existingExceptions = await CalendarEvent.find({
        user_id: decoded.userId,
        parent_event_id: id
      });
      const existingEx = existingExceptions.find(
        (ex: any) => ex.exception_date && getVnDateKey(ex.exception_date) === targetVnKey
      );
      if (existingEx) {
        existingEx.title = updateData.title ?? existingEx.title;
        existingEx.description = updateData.description ?? existingEx.description;
        if (updateData.start_time) existingEx.start_time = new Date(updateData.start_time);
        if (updateData.end_time) existingEx.end_time = new Date(updateData.end_time);
        if (updateData.color_code) existingEx.color_code = updateData.color_code;
        if (updateData.is_cancelled !== undefined) existingEx.is_cancelled = Boolean(updateData.is_cancelled);
        await existingEx.save();
        return NextResponse.json({ message: 'Exception updated', event: existingEx });
      }

      // Create an exception event that overrides the virtual event on exceptionDate
      const exceptionEvent = await CalendarEvent.create({
        title: updateData.title ?? parentEvent.title,
        description: updateData.description ?? parentEvent.description ?? '',
        start_time: updateData.start_time ? new Date(updateData.start_time) : parentEvent.start_time,
        end_time: updateData.end_time ? new Date(updateData.end_time) : parentEvent.end_time,
        color_code: updateData.color_code ?? parentEvent.color_code ?? '#f97316',
        user_id: decoded.userId,
        is_recurring: false,
        parent_event_id: id, // id of the parent recurring event
        exception_date: parsedExDate,
        is_cancelled: updateData.is_cancelled || false
      });
      return NextResponse.json({ message: 'Exception created', event: exceptionEvent });
    } else if (updateType === 'series') {
      const parentEvent = await CalendarEvent.findOne({ _id: id, user_id: decoded.userId });
      if (!parentEvent) return NextResponse.json({ error: 'Not found' }, { status: 404 });

      // Khi cập nhật cả chuỗi từ 1 ngày ảo giữa chuỗi: giữ nguyên ngày bắt đầu gốc của chuỗi cha
      // để không làm mất lịch sử các ngày đã qua, chỉ áp dụng khung giờ bắt đầu/kết thúc mới (nếu đổi)
      if (body.preserveStartDate !== false && parentEvent.is_recurring && updateData.start_time && updateData.end_time) {
        const newStart = new Date(updateData.start_time);
        const newEnd = new Date(updateData.end_time);
        const durationMs = newEnd.getTime() - newStart.getTime();
        const origStartVn = new Date(new Date(parentEvent.start_time).getTime() + 7 * 60 * 60 * 1000);
        const newStartVn = new Date(newStart.getTime() + 7 * 60 * 60 * 1000);
        const mergedStart = new Date(
          Date.UTC(
            origStartVn.getUTCFullYear(),
            origStartVn.getUTCMonth(),
            origStartVn.getUTCDate(),
            newStartVn.getUTCHours(),
            newStartVn.getUTCMinutes(),
            newStartVn.getUTCSeconds()
          ) - 7 * 60 * 60 * 1000
        );
        updateData.start_time = mergedStart;
        updateData.end_time = new Date(mergedStart.getTime() + durationMs);
      }

      const updated = await CalendarEvent.findOneAndUpdate(
        { _id: id, user_id: decoded.userId },
        { $set: updateData },
        { new: true }
      );
      if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 });

      // Dọn sạch các bản ghi ngoại lệ (exception) nằm SAU hạn lặp mới để không bị rơi rớt thành lịch 1 lần
      if (updateData.recurrence_end instanceof Date) {
        await CalendarEvent.deleteMany({
          user_id: decoded.userId,
          parent_event_id: id,
          exception_date: { $gt: updateData.recurrence_end }
        });
      } else if (updateData.is_recurring === false) {
        await CalendarEvent.deleteMany({
          user_id: decoded.userId,
          parent_event_id: id
        });
      }

      return NextResponse.json({ message: 'Series updated', event: updated });
    } else {
      // Normal event update
      const updated = await CalendarEvent.findOneAndUpdate(
        { _id: id, user_id: decoded.userId },
        { $set: updateData },
        { new: true }
      );
      if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      if (updateData.recurrence_end instanceof Date) {
        await CalendarEvent.deleteMany({
          user_id: decoded.userId,
          parent_event_id: id,
          exception_date: { $gt: updateData.recurrence_end }
        });
      }
      return NextResponse.json({ message: 'Event updated', event: updated });
    }
  } catch (error) {
    console.error(error);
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
    const { searchParams } = new URL(req.url);
    const deleteType = searchParams.get('type');
    const exceptionDate = searchParams.get('date');

    if (deleteType === 'exception' && exceptionDate) {
      const parsedExDate = new Date(exceptionDate);
      if (isNaN(parsedExDate.getTime())) {
        return NextResponse.json({ error: 'Ngày ngoại lệ không hợp lệ' }, { status: 400 });
      }
      // Xác minh sự kiện cha thực sự thuộc về user hiện tại
      const parentEvent = await CalendarEvent.findOne({ _id: id, user_id: decoded.userId });
      if (!parentEvent) {
        return NextResponse.json({ error: 'Sự kiện cha không tồn tại' }, { status: 404 });
      }
      // Tránh tạo trùng exception nếu ngày này đã được tạm nghỉ trước đó
      const targetVnKey = getVnDateKey(parsedExDate);
      const existingExceptions = await CalendarEvent.find({
        user_id: decoded.userId,
        parent_event_id: id,
        is_cancelled: true
      }).lean();
      const alreadyPaused = existingExceptions.find(
        (ex: any) => ex.exception_date && getVnDateKey(ex.exception_date) === targetVnKey
      );
      if (alreadyPaused) {
        return NextResponse.json({ message: 'Day already paused (Exception exists)', event: alreadyPaused });
      }
      // Tạm nghỉ (Pause) 1 ngày: tạo exception với cờ is_cancelled = true
      const exceptionEvent = await CalendarEvent.create({
        user_id: decoded.userId,
        title: "Cancelled Exception",
        start_time: parsedExDate,
        end_time: parsedExDate,
        is_recurring: false,
        parent_event_id: id,
        exception_date: parsedExDate,
        is_cancelled: true
      });
      return NextResponse.json({ message: 'Day paused (Exception created)', event: exceptionEvent });
    } else {
      // Delete the whole series or normal event
      const eventToDel = await CalendarEvent.findOne({ _id: id, user_id: decoded.userId });
      if (!eventToDel) return NextResponse.json({ error: 'Not found' }, { status: 404 });

      if (eventToDel.is_recurring) {
        // If it's a recurring event, we don't delete it physically immediately.
        // We set recurrence_end to now (or yesterday) to stop it from generating future instances.
        const yesterday = getRequestNow(req);
        yesterday.setDate(yesterday.getDate() - 1);
        eventToDel.recurrence_end = yesterday;
        await eventToDel.save();
        return NextResponse.json({ message: 'Recurring event stopped' });
      } else {
        // Normal event, delete directly
        await CalendarEvent.findOneAndDelete({ _id: id, user_id: decoded.userId });
        
        // Also delete all exceptions related to this series just in case
        await CalendarEvent.deleteMany({ parent_event_id: id, user_id: decoded.userId });
        return NextResponse.json({ message: 'Event deleted' });
      }
    }
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
