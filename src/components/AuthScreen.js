import React, { useState } from 'react';
import { registerPlayer, loginPlayer } from '../firebase/authService';
import { LogIn, UserPlus, Loader2 } from 'lucide-react';

export default function AuthScreen({ onAuthSuccess }) {
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (username.trim().length < 3) {
      setError('اسم اللاعب لازم يكون 3 حروف على الأقل.');
      return;
    }
    if (password.length < 6) {
      setError('كلمة السر لازم تكون 6 أرقام أو حروف على الأقل.');
      return;
    }

    setLoading(true);
    try {
      if (isRegister) {
        const user = await registerPlayer(username, password);
        onAuthSuccess({ uid: user.uid, username: username.trim() });
      } else {
        const { user, username: savedName } = await loginPlayer(username, password);
        onAuthSuccess({ uid: user.uid, username: savedName });
      }
    } catch (err) {
      console.error(err);
      if (err.code === 'auth/email-already-in-use') {
        setError('الاسم ده مستخدم قبل كده، جرب اسم تاني أو سجل دخول.');
      } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found') {
        setError('اسم اللاعب أو كلمة السر غلط.');
      } else {
        setError('حصل خطأ، تأكد من البيانات وجرب تاني.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <h1 style={styles.title}>🎲 دومينو أونلاين</h1>
        <p style={styles.subtitle}>
          {isRegister ? 'اعمل حساب جديد وابدأ اللعب' : 'سجل دخولك وادخل القعدة'}
        </p>

        <form onSubmit={handleSubmit} style={styles.form}>
          <input
            type="text"
            placeholder="اسم اللاعب (مثلاً: زياد)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            style={styles.input}
            required
          />
          <input
            type="password"
            placeholder="كلمة السر (6 حروف/أرقام على الأقل)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={styles.input}
            required
          />

          {error && <div style={styles.error}>{error}</div>}

          <button type="submit" disabled={loading} style={styles.button}>
            {loading ? (
              <Loader2 size={18} className="animate-spin" />
            ) : isRegister ? (
              <>
                <UserPlus size={18} /> إنشاء حساب
              </>
            ) : (
              <>
                <LogIn size={18} /> دخول
              </>
            )}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setIsRegister(!isRegister);
            setError('');
          }}
          style={styles.toggleBtn}
        >
          {isRegister
            ? 'عندك حساب بالفعل؟ سجل دخول'
            : 'معندكش حساب؟ اعمل حساب جديد'}
        </button>
      </div>
    </div>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'radial-gradient(circle at top, #1b4332, #081c15)',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    direction: 'rtl',
    padding: '16px',
  },
  card: {
    width: '100%',
    maxWidth: '380px',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    backdropFilter: 'blur(12px)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    borderRadius: '20px',
    padding: '32px 24px',
    textAlign: 'center',
    color: '#fff',
    boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
  },
  title: { margin: '0 0 8px', fontSize: '28px', fontWeight: '700' },
  subtitle: { margin: '0 0 24px', fontSize: '14px', color: '#b7e4c7' },
  form: { display: 'flex', flexDirection: 'column', gap: '12px' },
  input: {
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1px solid rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(0,0,0,0.25)',
    color: '#fff',
    fontSize: '15px',
    outline: 'none',
  },
  error: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    border: '1px solid rgba(239, 68, 68, 0.5)',
    color: '#fecaca',
    padding: '8px 12px',
    borderRadius: '8px',
    fontSize: '13px',
  },
  button: {
    marginTop: '8px',
    padding: '12px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#40916c',
    color: '#fff',
    fontSize: '16px',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
  },
  toggleBtn: {
    marginTop: '16px',
    background: 'none',
    border: 'none',
    color: '#95d5b2',
    fontSize: '14px',
    cursor: 'pointer',
    textDecoration: 'underline',
  },
};