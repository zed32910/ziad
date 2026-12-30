import React, { useEffect, useState } from 'react';
import { subscribeToRoom, leaveRoom, startNewRound } from '../firebase/roomService';
import { Copy, Check, ArrowRight, Play, Users, Loader2 } from 'lucide-react';

export default function RoomScreen({ roomCode, player, onLeaveRoom, onGameStart }) {
  const [room, setRoom] = useState(null);
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToRoom(roomCode, (data) => {
      setRoom(data);
      if (data && data.status === 'playing' && data.game) {
        onGameStart(data);
      }
    });
    return () => unsubscribe();
  }, [roomCode, onGameStart]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      console.error(err);
    }
  };

  const playersArray = room ? Object.values(room.players || {}) : [];
  const mySeat = playersArray.find((p) => p.uid === player.uid)?.seat;
  const isHost = room?.hostUid === player.uid;

  const handleLeave = async () => {
    if (mySeat !== undefined) {
      await leaveRoom(roomCode, mySeat);
    }
    onLeaveRoom();
  };

  const handleManualStart = async () => {
    if (!room) return;
    setStarting(true);
    try {
      await startNewRound(roomCode, room);
    } finally {
      setStarting(false);
    }
  };

  if (!room) {
    return (
      <div style={styles.center}>
        <Loader2 size={30} />
        <span>جاري تحميل بيانات الغرفة...</span>
      </div>
    );
  }

  const seats = Array.from({ length: room.maxPlayers }, (_, idx) =>
    playersArray.find((p) => Number(p.seat) === idx) || null
  );

  return (
    <div style={styles.page}>
      <div style={styles.box}>
        <div style={styles.header}>
          <button onClick={handleLeave} style={styles.backBtn}>
            <ArrowRight size={17} /> خروج للوبي
          </button>

          <div style={styles.codeBox}>
            <span>كود الغرفة: <strong>{room.code}</strong></span>
            <button onClick={handleCopy} style={styles.copyBtn} title="نسخ الكود">
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'تم النسخ' : 'نسخ'}
            </button>
          </div>
        </div>

        <div style={styles.meta}>
          <span>النظام: {room.mode === 'doubles' ? 'زوجي (4 لاعبين)' : 'فردي (2 لاعبين)'}</span>
          <span>•</span>
          <span>الاسكور المطلوب: {room.targetScore}</span>
          <span>•</span>
          <span>
            اللاعبون: {playersArray.length} / {room.maxPlayers}
          </span>
        </div>

        <div style={styles.seatsGrid}>
          {seats.map((seatPlayer, idx) => (
            <div
              key={idx}
              style={{
                ...styles.seatCard,
                ...(seatPlayer ? styles.seatOccupied : styles.seatEmpty),
              }}
            >
              <div style={styles.seatLabel}>
                مقعد {idx + 1} {room.mode === 'doubles' ? `(فريق ${idx % 2 === 0 ? 'A' : 'B'})` : ''}
              </div>
              {seatPlayer ? (
                <div style={styles.playerName}>
                  <Users size={16} />
                  <span>{seatPlayer.username}</span>
                  {seatPlayer.uid === room.hostUid && (
                    <span style={styles.hostTag}>المضيف</span>
                  )}
                </div>
              ) : (
                <div style={styles.waitingText}>في انتظار لاعب...</div>
              )}
            </div>
          ))}
        </div>

        <div style={styles.footer}>
          {isHost ? (
            <button
              onClick={handleManualStart}
              disabled={starting || playersArray.length < 2}
              style={{
                ...styles.startBtn,
                opacity: playersArray.length < 2 ? 0.5 : 1,
              }}
            >
              {starting ? <Loader2 size={18} /> : <Play size={18} />}
              بدء الجيم الآن
            </button>
          ) : (
            <div style={styles.waitingMsg}>
              منتظرين المضيف يبدأ الجيم أو العدد يكتمل...
            </div>
          )}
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
    fontFamily: 'system-ui, sans-serif',
    direction: 'rtl',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
  },
  center: {
    minHeight: '100vh',
    display: 'flex',
    gap: '10px',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#081c15',
    color: '#d8f3dc',
    fontFamily: 'system-ui, sans-serif',
  },
  box: {
    width: '100%',
    maxWidth: '640px',
    backgroundColor: 'rgba(255,255,255,0.06)',
    border: '1px solid rgba(255,255,255,0.14)',
    borderRadius: '20px',
    padding: '24px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '16px',
  },
  backBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: 'rgba(255,255,255,0.12)',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '8px 14px',
    cursor: 'pointer',
  },
  codeBox: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
    backgroundColor: 'rgba(64,145,108,0.25)',
    border: '1px solid rgba(149,213,178,0.4)',
    padding: '8px 14px',
    borderRadius: '10px',
    fontSize: '15px',
  },
  copyBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    backgroundColor: '#40916c',
    color: '#fff',
    border: 'none',
    borderRadius: '7px',
    padding: '5px 10px',
    cursor: 'pointer',
    fontSize: '13px',
  },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    justifyContent: 'center',
    color: '#b7e4c7',
    fontSize: '14px',
    marginBottom: '20px',
  },
  seatsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
    gap: '12px',
    marginBottom: '22px',
  },
  seatCard: {
    borderRadius: '14px',
    padding: '16px',
    border: '1px solid rgba(255,255,255,0.14)',
  },
  seatOccupied: {
    backgroundColor: 'rgba(64,145,108,0.2)',
    borderColor: 'rgba(149,213,178,0.5)',
  },
  seatEmpty: {
    backgroundColor: 'rgba(0,0,0,0.2)',
    borderStyle: 'dashed',
  },
  seatLabel: { fontSize: '12px', color: '#b7e4c7', marginBottom: '6px' },
  playerName: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '16px',
    fontWeight: '700',
  },
  hostTag: {
    marginRight: 'auto',
    fontSize: '11px',
    backgroundColor: '#ffb703',
    color: '#081c15',
    padding: '2px 8px',
    borderRadius: '999px',
  },
  waitingText: { color: '#95d5b2', fontSize: '14px' },
  footer: { textAlign: 'center' },
  startBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    backgroundColor: '#40916c',
    color: '#fff',
    border: 'none',
    borderRadius: '12px',
    padding: '12px 24px',
    fontSize: '16px',
    fontWeight: '700',
    cursor: 'pointer',
  },
  waitingMsg: { color: '#d8f3dc', fontSize: '14px' },
};