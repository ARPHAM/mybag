import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import dbConnect from '@/lib/db';
import User from '@/models/User';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { copyS3Object, deleteS3Object, BUCKET_NAME, extractOwnedS3Key, isAppS3Url, isSafeImageUrl } from '@/lib/s3';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const user = await User.findById(decoded.userId).select('-password_hash -refresh_tokens');
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const now = getRequestNow(req);
    
    // 1. Tối ưu read-path: đọc gọn 1 lần các task chưa hoàn thành, chỉ updateMany khi thực sự có task mới quá hạn
    const Task = (await import('@/models/Task')).default;
    const openTasks = await Task.find({
      user_id: user._id,
      status: { $in: ['PENDING', 'IN_PROGRESS', 'OVERDUE'] }
    }).select('_id status due_date').lean();

    const newlyOverdueIds: any[] = [];
    let overdueCount = 0;
    for (const t of openTasks as any[]) {
      if (t.status === 'OVERDUE') {
        overdueCount += 1;
      } else if (t.due_date && new Date(t.due_date) < now) {
        newlyOverdueIds.push(t._id);
        overdueCount += 1;
      }
    }
    if (newlyOverdueIds.length > 0) {
      await Task.updateMany(
        { _id: { $in: newlyOverdueIds }, user_id: user._id },
        { $set: { status: 'OVERDUE' } }
      );
    }

    // 2. Tính toán HP/MP theo thời gian (cân bằng v1.1: dịu nhịp tụt HP/MP và giới hạn mức phạt mỗi phiên check-in)
    const lastUpdate = user.last_hp_mp_update || user.last_active_at || now;
    const hoursPassed = (now.getTime() - new Date(lastUpdate).getTime()) / (1000 * 60 * 60);

    if (hoursPassed >= (5 / 60)) {
      const hpLoss = Math.min(600, Math.floor(hoursPassed * 20));
      user.current_hp = Math.max(0, Math.round(user.current_hp - hpLoss));

      if (overdueCount > 0) {
        const mpRatePerHour = Math.min(40, 8 * overdueCount);
        const mpLoss = Math.min(250, Math.floor(hoursPassed * mpRatePerHour));
        user.current_mp = Math.max(0, Math.round(user.current_mp - mpLoss));
      } else {
        const mpRegen = Math.floor(hoursPassed * 30);
        user.current_mp = Math.min(user.max_mp, Math.round(user.current_mp + mpRegen));
      }

      user.last_hp_mp_update = now;
      user.last_active_at = now;
      await user.save();
    }

    return NextResponse.json({ user, overdueCount }, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      }
    });
  } catch (error) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const profileLimited = enforceRateLimit(RATE_LIMIT_PRESETS.profileUpdate, decoded.userId);
    if (profileLimited) return profileLimited;

    const user = await User.findById(decoded.userId);
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }
    
    if (body.username !== undefined) {
      const cleanUsername = String(body.username).trim();
      if (cleanUsername.length < 2 || cleanUsername.length > 30) {
        return NextResponse.json({ error: 'Tên nhân vật phải từ 2 đến 30 ký tự' }, { status: 400 });
      }
      user.username = cleanUsername;
    }
    
    let oldAvatarKeyToDelete: string | null = null;
    if (body.avatar_url && body.avatar_url !== user.avatar_url) {
      if (typeof body.avatar_url !== 'string' || !isSafeImageUrl(body.avatar_url)) {
        return NextResponse.json({ error: 'URL ảnh đại diện không hợp lệ' }, { status: 400 });
      }
      let finalAvatarUrl = body.avatar_url.trim();
      const userIdStr = String(user._id);

      // 1. Nếu ảnh mới nằm trong thư mục temp/ trên S3 của hệ thống, bắt buộc phải thuộc sở hữu user hiện tại rồi mới copy sang avatars/
      if (BUCKET_NAME && isAppS3Url(finalAvatarUrl) && finalAvatarUrl.includes('/temp/')) {
        const tempKey = extractOwnedS3Key(finalAvatarUrl, userIdStr, ['temp/']);
        if (!tempKey) {
          return NextResponse.json({ error: 'Không có quyền sử dụng tệp tạm này' }, { status: 403 });
        }
        try {
          const filename = tempKey.slice('temp/'.length);
          const newKey = `avatars/${userIdStr}-${Date.now()}-${filename.replace(/[^a-zA-Z0-9.-]/g, '_').replace(/\.{2,}/g, '_')}`;
          const copied = await copyS3Object(tempKey, newKey);
          if (!copied) {
            return NextResponse.json({ error: 'Không thể lưu ảnh đại diện lên S3, vui lòng thử lại' }, { status: 502 });
          }
          const region = process.env.AWS_REGION || 'ap-southeast-2';
          finalAvatarUrl = `https://${BUCKET_NAME}.s3.${region}.amazonaws.com/${newKey}`;
        } catch (e) {
          console.error("Lỗi khi copy ảnh từ temp sang avatars:", e);
          return NextResponse.json({ error: 'Không thể lưu ảnh đại diện lên S3, vui lòng thử lại' }, { status: 502 });
        }
      }

      // 2. Ghi nhận ảnh cũ trên S3 để xóa SAU khi lưu DB thành công (chỉ xóa nếu đúng key thuộc user hiện tại)
      if (user.avatar_url) {
        const ownedOldKey = extractOwnedS3Key(user.avatar_url, userIdStr, ['avatars/']);
        if (ownedOldKey) {
          oldAvatarKeyToDelete = ownedOldKey;
        }
      }

      user.avatar_url = finalAvatarUrl;
    }
    
    const oldPassword = body.password ?? body.current_password;
    if (oldPassword && body.new_password) {
      const pwLimited = enforceRateLimit(RATE_LIMIT_PRESETS.passwordChange, decoded.userId);
      if (pwLimited) return pwLimited;

      if (typeof body.new_password !== 'string' || body.new_password.length < 6) {
        return NextResponse.json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự' }, { status: 400 });
      }
      const isMatch = await bcrypt.compare(String(oldPassword), user.password_hash);
      if (!isMatch) {
        return NextResponse.json({ error: 'Mật khẩu cũ không chính xác' }, { status: 400 });
      }
      user.password_hash = await bcrypt.hash(body.new_password, 10);
      // Thu hồi toàn bộ refresh tokens cũ trên các thiết bị khi đổi mật khẩu
      user.refresh_tokens = [];
    }

    // Nâng cấp phân hệ hình nền đa thiết bị (Desktop vs Mobile) + lưu bền vững từ temp/ -> wallpapers/
    const oldWallpaperKeysToDelete: string[] = [];
    const userIdStr = String(user._id);
    const persistWallpaperFromTemp = async (rawUrl: string, slot: 'desktop' | 'mobile', previousUrl?: string): Promise<{ url?: string; error?: string; status?: number }> => {
      const cleanUrl = rawUrl.trim();
      if (!isSafeImageUrl(cleanUrl)) {
        return { error: `URL ảnh nền ${slot} không hợp lệ`, status: 400 };
      }
      let finalUrl = cleanUrl;

      if (BUCKET_NAME && cleanUrl && isAppS3Url(cleanUrl) && cleanUrl.includes('/temp/')) {
        const tempKey = extractOwnedS3Key(cleanUrl, userIdStr, ['temp/']);
        if (!tempKey) {
          return { error: `Không có quyền sử dụng tệp ảnh nền tạm (${slot})`, status: 403 };
        }
        const filename = tempKey.slice('temp/'.length);
        const newKey = `wallpapers/${userIdStr}-${slot}-${Date.now()}-${filename.replace(/[^a-zA-Z0-9.-]/g, '_').replace(/\.{2,}/g, '_')}`;
        const copied = await copyS3Object(tempKey, newKey);
        if (!copied) {
          return { error: `Không thể lưu ảnh nền ${slot} lên S3, vui lòng thử lại`, status: 502 };
        }
        const region = process.env.AWS_REGION || 'ap-southeast-2';
        finalUrl = `https://${BUCKET_NAME}.s3.${region}.amazonaws.com/${newKey}`;
      }

      if (previousUrl && previousUrl !== finalUrl) {
        const ownedOldKey = extractOwnedS3Key(previousUrl, userIdStr, ['wallpapers/']);
        if (ownedOldKey) {
          oldWallpaperKeysToDelete.push(ownedOldKey);
        }
      }

      return { url: finalUrl };
    };

    if (body.custom_wallpapers) {
      const rawDesktop = typeof body.custom_wallpapers.desktop === 'string'
        ? body.custom_wallpapers.desktop
        : (user.custom_wallpapers?.desktop || '');
      const rawMobile = typeof body.custom_wallpapers.mobile === 'string'
        ? body.custom_wallpapers.mobile
        : (user.custom_wallpapers?.mobile || '');

      const desktopRes = await persistWallpaperFromTemp(rawDesktop, 'desktop', user.custom_wallpapers?.desktop);
      if (desktopRes.error) {
        return NextResponse.json({ error: desktopRes.error }, { status: desktopRes.status || 400 });
      }
      const mobileRes = await persistWallpaperFromTemp(rawMobile, 'mobile', user.custom_wallpapers?.mobile);
      if (mobileRes.error) {
        return NextResponse.json({ error: mobileRes.error }, { status: mobileRes.status || 400 });
      }
      const overlay_dim = typeof body.custom_wallpapers.overlay_dim === 'number'
        ? Math.max(0.1, Math.min(0.99, body.custom_wallpapers.overlay_dim))
        : (user.custom_wallpapers?.overlay_dim ?? 0.6);

      user.custom_wallpapers = { desktop: desktopRes.url ?? '', mobile: mobileRes.url ?? '', overlay_dim };
    }

    // Đồng bộ màu chủ đề (theme_color) & cỡ chữ hỗ trợ đọc (font_scale) đa thiết bị (v1.2)
    if (body.theme_color !== undefined) {
      const allowedThemes = ['cyan', 'yellow', 'red', 'green', 'purple', 'magenta', 'orange', 'white'];
      if (!allowedThemes.includes(String(body.theme_color))) {
        return NextResponse.json({ error: 'Màu chủ đề không hợp lệ' }, { status: 400 });
      }
      user.theme_color = String(body.theme_color);
    }

    if (body.font_scale !== undefined) {
      const allowedScales = ['normal', 'large', 'xlarge'];
      if (!allowedScales.includes(String(body.font_scale))) {
        return NextResponse.json({ error: 'Cỡ chữ hiển thị không hợp lệ' }, { status: 400 });
      }
      user.font_scale = body.font_scale;
    }

    // Tùy biến danh xưng của Yui (v1.3: Papa / Chị / Anh / Bạn / tùy chọn)
    if (body.yui_nickname !== undefined) {
      const cleanNick = String(body.yui_nickname).trim();
      if (!cleanNick || cleanNick.length > 20) {
        return NextResponse.json({ error: 'Danh xưng Yui phải từ 1 đến 20 ký tự' }, { status: 400 });
      }
      user.yui_nickname = cleanNick;
    }

    await user.save();

    if (oldAvatarKeyToDelete) {
      try {
        await deleteS3Object(oldAvatarKeyToDelete);
      } catch (e) {
        console.error("Lỗi khi xóa ảnh cũ trên S3:", e);
      }
    }

    for (const oldWpKey of oldWallpaperKeysToDelete) {
      // Chỉ xóa nếu slot còn lại không đang dùng chung ảnh đó
      const stillUsed =
        (user.custom_wallpapers?.desktop && user.custom_wallpapers.desktop.includes(oldWpKey)) ||
        (user.custom_wallpapers?.mobile && user.custom_wallpapers.mobile.includes(oldWpKey));
      if (!stillUsed) {
        try {
          await deleteS3Object(oldWpKey);
        } catch (e) {
          console.error("Lỗi khi xóa ảnh nền cũ trên S3:", e);
        }
      }
    }
    
    const userResponse = user.toObject();
    delete userResponse.password_hash;
    delete userResponse.refresh_tokens;

    return NextResponse.json({ user: userResponse, message: 'Cập nhật thành công' });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
