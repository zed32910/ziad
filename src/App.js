import React, { useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ref, get } from 'firebase/database';
import { auth, db } from './firebase/config';
import { logoutPlayer } from './firebase/authService';
import { subscribeToRoom } from './firebase/roomService';
import AuthScreen from './components/AuthScreen';
import LobbyScreen from './components/LobbyScreen';
import RoomScreen from './components/RoomScreen';
import GameBoard from './components/GameBoard';
import { Loader2 } from 'lucide-react';

export default function App() {
  const [player, setPlayer] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [roomCode, setRoomCode] = useState(null);
  const [activeRoom, setActiveRoom] = useState(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const snap = await get(ref(db, `users/${user.uid}`));
          const savedName = snap.exists()
            ? snap.val().username
            : user.displayName || user.email?.split('@')[0] || 'لاعب';

          setPlayer({ uid: user.uid, username: savedName });
        } catch (err) {
          console.error(err);
          setPlayer({ uid: user.uid, username: user.displayName || 'لاعب' });
        }
      } else {
        setPlayer(null);
        setRoomCode(null);
        setActiveRoom(null);
      }
      setCheckingAuth(false);
    });

    return () => unsubscribe();
  }, []);

  // مزامنة بيانات الغرفة لحظياً بمجرد دخول غرفة
  useEffect(() => {
    if (!roomCode) {
      setActiveRoom(null);
      return;
    }

    const unsubscribe = subscribeToRoom(roomCode, (data) => {
      setActiveRoom(data);
    });

    return () => unsubscribe();
  }, [roomCode]);

  const handleLogout = async () => {
    await logoutPlayer();
    setPlayer(null);
    setRoomCode(null);
    setActiveRoom(null);
  };

  const handleGameStart = useCallback((roomData) => {
    setActiveRoom(roomData);
  }, []);

  const handleExitRoom = useCallback(() => {
    setRoomCode(null);
    setActiveRoom(null);
  }, []);

  if (checkingAuth) {
    return (
      <div style={styles.loadingScreen}>
        <Loader2 size={32} />
        <span>جاري التحقق من الحساب...</span>
      </div>
    );
  }

  if (!player) {
    return <AuthScreen onAuthSuccess={(userData) => setPlayer(userData)} />;
  }

  if (
    roomCode &&
    activeRoom &&
    (activeRoom.status === 'playing' ||
      activeRoom.status === 'round_over' ||
      activeRoom.status === 'finished')
  ) {
    return (
      <GameBoard
        room={activeRoom}
        player={player}
        onExitToLobby={handleExitRoom}
      />
    );
  }

  if (roomCode) {
    return (
      <RoomScreen
        roomCode={roomCode}
        player={player}
        onLeaveRoom={handleExitRoom}
        onGameStart={handleGameStart}
      />
    );
  }

  return (
    <LobbyScreen
      player={player}
      onEnterRoom={(code) => setRoomCode(code)}
      onLogout={handleLogout}
    />
  );
}

const styles = {
  loadingScreen: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#081c15',
    color: '#d8f3dc',
    fontFamily: 'system-ui, sans-serif',
    direction: 'rtl',
  },
};