import React, { useState } from 'react';
import { createRoom, joinRoom } from '../firebase/roomService';
import { PlusCircle, LogIn, LogOut, Users, Trophy, Loader2 } from 'lucide-react';

export default function LobbyScreen({ player, onEnterRoom, onLogout }) {
  const [mode, setMode] = useState('doubles'); // 'solo' | 'doubles'
  const [targetScore, setTargetScore] = useState(100);
  const [joinCode, setJoinCode] = useState('');
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [loadingJoin, setLoadingJoin] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async () => {
    setError('');
    setLoadingCreate(true);
    try {
      const code = await createRoom(player, { mode, targetScore });
      onEnterRoom(code);
    } catch (err) {
      console.error(err);
      setError('مقدرناش ننشئ الغرفة دلوقتي، جرب تاني.');
    } finally {
      setLoadingCreate(false);
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');
    if (!joinCode.trim()) {
      setError('اكتب كود الغرفة الأول.');
      return;
    }
    setLoadingJoin(true);
    try {
      const code = await joinRoom(joinCode, player);
      onEnterRoom(code);
    } catch (err) {
      setError(err.message || 'تعذر الانضمام للغرفة.');
    } finally {
      setLoadingJoin(false);
    }
  };

  return (
    <div style={styles.page}>
      <div style={styles.wrapper}>
        <div style={styles.topBar}>
          <div style={styles.playerBadge}>
            <Users size={18} />
            <span>{player.username}</span>
          </div>
          <button onClick={onLogout} style={styles.logoutBtn}>
            <LogOut size={16} /> خروج
          </button>
        </div>

        <h1 style={styles.title}>🎲 قعدة الدومينو</h1>
        <p style={styles.subtitle}>اعمل غرفة لصحابك أو ادخل بكود الغرفة</p>

        {error && <div style={styles.error}>{error}</div>}

        <div style={styles.grid}>
          {/* إنشاء غرفة */}
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>
              <PlusCircle size={20} /> إنشاء غرفة جديدة
            </h2>

            <label style={styles.label}>نظام اللعب</label>
            <div style={styles.optionRow}>
              <button
                type="button"
                onClick={() => setMode('solo')}
                style={{
                  ...styles.optionBtn,
                  ...(mode === 'solo' ? styles.optionActive : {}),
                }}
              >
                فردي (2 لاعبين)
              </button>
              <button
                type="button"
                onClick={() => setMode('doubles')}
                style={{
                  ...styles.optionBtn,
                  ...(mode === 'doubles' ? styles.optionActive : {}),
                }}
              >
                زوجي (4 لاعبين)
              </button>
            </div>

            <label style={styles.label}>
              <Trophy size={15} style={{ verticalAlign: 'middle' }} /> الاسكور المطلوب
            </label>
            <div style={styles.optionRow}>
              {[100, 150, 200].map((score) => (
                <button
                  key={score}
                  type="button"
                  onClick={() => setTargetScore(score)}
                  style={{
                    ...styles.optionBtn,
                    ...(targetScore === score ? styles.optionActive : {}),
                  }}
                >
                  {score} نقطة
                </button>
              ))}
            </div>

            <button
              onClick={handleCreate}
              disabled={loadingCreate}
              style={styles.primaryBtn}
            >
              {loadingCreate ? <Loader2 size={18} /> : 'إنشاء وفتح الغرفة'}
            </button>
          </div>

          {/* الانضمام لغرفة */}
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>
              <LogIn size={20} /> الانضمام بكود الغرفة
            </h2>
            <p style={styles.hint}>اكتب الكود اللي بعتهولك صاحبك (مثال: DOM-4829).</p>

            <form onSubmit={handleJoin} style={styles.form}>
              <input
                type="text"
                placeholder="DOM-1234"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                style={styles.input}
              />
              <button
                type="submit"
                disabled={loadingJoin}
                style={styles.secondaryBtn}
              >
                {loadingJoin ? <Loader2 size={18} /> : 'دخول الغرفة'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    background: 'radial-gradient(circle at top, #1b4332, #081c15)',
    color: '#fff',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    direction: 'rtl',
    padding: '24px 16px',
  },
  wrapper: { maxWidth: '820px', margin: '0 auto' },
  topBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '20px',
  },
  playerBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    backgroundColor: 'rgba(64, 145, 108, 0.25)',
    border: '1px solid rgba(149, 213, 178, 0.3)',
    padding: '8px 14px',
    borderRadius: '999px',
    fontSize: '14px',
  },
  logoutBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: 'rgba(193, 18, 31, 0.85)',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '8px 14px',
    cursor: 'pointer',
    fontSize: '14px',
  },
  title: { margin: '0 0 6px', fontSize: '30px', textAlign: 'center' },
  subtitle: { margin: '0 0 24px', color: '#b7e4c7', textAlign: 'center' },
  error: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    border: '1px solid rgba(239, 68, 68, 0.5)',
    color: '#fecaca',
    padding: '10px 14px',
    borderRadius: '10px',
    marginBottom: '16px',
    textAlign: 'center',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
    gap: '18px',
  },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    borderRadius: '18px',
    padding: '22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  cardTitle: {
    margin: 0,
    fontSize: '18px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  label: { fontSize: '13px', color: '#d8f3dc' },
  hint: { margin: 0, fontSize: '13px', color: '#b7e4c7' },
  optionRow: { display: 'flex', gap: '8px' },
  optionBtn: {
    flex: 1,
    padding: '10px 8px',
    borderRadius: '10px',
    border: '1px solid rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(0,0,0,0.2)',
    color: '#fff',
    cursor: 'pointer',
    fontSize: '13px',
  },
  optionActive: {
    backgroundColor: '#2d6a4f',
    borderColor: '#95d5b2',
    fontWeight: '700',
  },
  form: { display: 'flex', flexDirection: 'column', gap: '12px', marginTop: 'auto' },
  input: {
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1px solid rgba(255,255,255,0.25)',
    backgroundColor: 'rgba(0,0,0,0.25)',
    color: '#fff',
    fontSize: '16px',
    textAlign: 'center',
    letterSpacing: '2px',
    outline: 'none',
  },
  primaryBtn: {
    marginTop: '6px',
    padding: '12px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#40916c',
    color: '#fff',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
  },
  secondaryBtn: {
    padding: '12px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#1d3557',
    color: '#fff',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
  },
};