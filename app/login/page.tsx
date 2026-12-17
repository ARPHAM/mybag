"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from './page.module.css';

export default function LoginPage() {
  const router = useRouter();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    const url = isLogin ? '/api/auth/login' : '/api/auth/register';
    const body = isLogin 
      ? { email, password } 
      : { email, username, password };

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Có lỗi xảy ra');
      }

      // Success - Redirect to Dashboard
      router.push('/');
      router.refresh();
      
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={styles.loginContainer}>
      <div className={styles.loginCard}>
        <h1 className={styles.title}>MYBAG</h1>
        <div className={styles.subtitle}>{isLogin ? 'Đăng nhập tài khoản' : 'Tạo tài khoản mới'}</div>
        
        {error && <div className={styles.errorMessage}>{error}</div>}

        <form onSubmit={handleSubmit}>
          {!isLogin && (
            <div className={styles.formGroup}>
              <label className={styles.inputLabel}>Tên hiển thị</label>
              <input 
                type="text" 
                className={styles.inputField} 
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="VD: Minh Anh"
                required={!isLogin}
              />
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.inputLabel}>Email</label>
            <input 
              type="email" 
              className={styles.inputField}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required 
            />
          </div>

          <div className={styles.formGroup}>
            <label className={styles.inputLabel}>Mật khẩu</label>
            <input 
              type="password" 
              className={styles.inputField}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu..."
              required 
            />
          </div>

          <button type="submit" className={styles.linkStartBtn} disabled={isLoading}>
            {isLoading ? 'Đang xử lý...' : (isLogin ? 'Đăng nhập' : 'Tạo tài khoản')}
          </button>
        </form>

        <div className={styles.toggleMode}>
          {isLogin ? (
            <span>
              Chưa có tài khoản?{' '}
              <button
                type="button"
                className={styles.toggleLink}
                onClick={() => setIsLogin(false)}
                style={{ background: 'none', border: 'none', padding: 0, font: 'inherit' }}
              >
                Đăng ký ngay
              </button>
            </span>
          ) : (
            <span>
              Đã có tài khoản?{' '}
              <button
                type="button"
                className={styles.toggleLink}
                onClick={() => setIsLogin(true)}
                style={{ background: 'none', border: 'none', padding: 0, font: 'inherit' }}
              >
                Đăng nhập
              </button>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
