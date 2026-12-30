import {
  ref,
  set,
  get,
  update,
  onValue,
  remove,
  runTransaction,
  onDisconnect,
} from 'firebase/database';
import { db } from './config';
import { dealDominoes, findDoubleSixStarter } from '../game/dominoLogic';

function generateRoomCode() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `DOM-${num}`;
}

export async function createRoom(player, options = {}) {
  const mode = options.mode === 'solo' ? 'solo' : 'doubles';
  const targetScore = Number(options.targetScore) || 100;
  const maxPlayers = mode === 'solo' ? 2 : 4;

  let roomCode = generateRoomCode();
  let snap = await get(ref(db, `rooms/${roomCode}`));
  while (snap.exists()) {
    roomCode = generateRoomCode();
    snap = await get(ref(db, `rooms/${roomCode}`));
  }

  const roomData = {
    code: roomCode,
    hostUid: player.uid,
    mode,
    maxPlayers,
    targetScore,
    status: 'waiting', // waiting | playing | round_over | finished
    createdAt: Date.now(),
    players: {
      0: {
        uid: player.uid,
        username: player.username,
        seat: 0,
        team: mode === 'doubles' ? 'A' : 'P1',
        ready: true,
        online: true,
      },
    },
    scores: mode === 'doubles' ? { A: 0, B: 0 } : {},
    game: null,
  };

  await set(ref(db, `rooms/${roomCode}`), roomData);
  bindPlayerPresence(roomCode, player.uid, 0);
  return roomCode;
}

export async function joinRoom(roomCode, player) {
  const code = roomCode.trim().toUpperCase();
  const roomRef = ref(db, `rooms/${code}`);
  const snap = await get(roomRef);

  if (!snap.exists()) {
    throw new Error('الغرفة دي مش موجودة، تأكد من الكود.');
  }

  const initialRoom = snap.val();
  const existingEntry = Object.entries(initialRoom.players || {}).find(
    ([, p]) => p?.uid === player.uid
  );

  if (existingEntry) {
    const existingSeat = Number(existingEntry[0]);
    await update(ref(db, `rooms/${code}/players/${existingSeat}`), {
      online: true,
    });
    bindPlayerPresence(code, player.uid, existingSeat);
    return code;
  }

  let assignedSeat = -1;
  let joinError = null;

  const txResult = await runTransaction(
    ref(db, `rooms/${code}/players`),
    (currentPlayers) => {
      const players = currentPlayers ? { ...currentPlayers } : {};
      const entries = Object.entries(players).filter(([, p]) => Boolean(p));

      const alreadyInside = entries.find(([, p]) => p.uid === player.uid);
      if (alreadyInside) {
        assignedSeat = Number(alreadyInside[0]);
        players[assignedSeat] = { ...alreadyInside[1], online: true };
        return players;
      }

      if (entries.length >= initialRoom.maxPlayers) {
        joinError = 'الغرفة مكتملة بالفعل.';
        return currentPlayers;
      }

      let seatIndex = 0;
      while (players[seatIndex]) {
        seatIndex++;
      }

      assignedSeat = seatIndex;
      players[seatIndex] = {
        uid: player.uid,
        username: player.username,
        seat: seatIndex,
        team:
          initialRoom.mode === 'doubles'
            ? seatIndex % 2 === 0
              ? 'A'
              : 'B'
            : `P${seatIndex + 1}`,
        ready: true,
        online: true,
      };
      return players;
    }
  );

  if (joinError) {
    throw new Error(joinError);
  }

  if (!txResult.committed || assignedSeat === -1) {
    throw new Error('تعذر الانضمام للغرفة، جرّب تاني.');
  }

  bindPlayerPresence(code, player.uid, assignedSeat);

  // لو العدد اكتمل، نبدأ الجيم الأول تلقائياً
  const updatedSnap = await get(roomRef);
  const updatedRoom = updatedSnap.val();
  const count = Object.values(updatedRoom.players || {}).filter(Boolean).length;

  if (count === updatedRoom.maxPlayers && updatedRoom.status === 'waiting') {
    await startNewRound(code, updatedRoom);
  }

  return code;
}

export async function startNewRound(roomCode, roomData) {
  const { hands, boneyard } = dealDominoes(roomData.mode);
  const starterIndex = findDoubleSixStarter(hands);
  const currentTurn = starterIndex !== -1 ? starterIndex : 0;

  const handsMap = {};
  hands.forEach((h) => {
    handsMap[h.playerIndex] = h.tiles;
  });

  const initialScores =
    roomData.scores && Object.keys(roomData.scores).length > 0
      ? roomData.scores
      : roomData.mode === 'doubles'
        ? { A: 0, B: 0 }
        : Object.fromEntries(
            Object.keys(roomData.players || {}).map((seat) => [seat, 0])
          );

  await update(ref(db, `rooms/${roomCode}`), {
    status: 'playing',
    scores: initialScores,
    voiceSignals: null,
    game: {
      round: (roomData.game?.round || 0) + 1,
      board: [],
      boardEnds: { left: null, right: null },
      hands: handsMap,
      boneyard,
      currentTurn,
      passesInRow: 0,
      lastMove: null,
      winner: null,
    },
  });
}

/**
 * سحب آمن لكارت من البوني يارد باستخدام Transaction
 * لمنع تضارب السحب بين اللاعبين في نفس اللحظة
 */
export async function drawTileFromBoneyardTx(roomCode, seat, pickIndex) {
  const gameRef = ref(db, `rooms/${roomCode}/game`);
  let pickedTileResult = null;

  const result = await runTransaction(gameRef, (currentGame) => {
    if (!currentGame) return currentGame;

    const boneyard = Array.isArray(currentGame.boneyard)
      ? [...currentGame.boneyard]
      : [];
    if (boneyard.length === 0) {
      pickedTileResult = null;
      return currentGame;
    }

    const safeIdx =
      typeof pickIndex === 'number' && pickIndex >= 0 && pickIndex < boneyard.length
        ? pickIndex
        : 0;

    const [pickedTile] = boneyard.splice(safeIdx, 1);
    pickedTileResult = pickedTile;

    const hands = currentGame.hands ? { ...currentGame.hands } : {};
    const seatKey = String(seat);
    const seatHand = Array.isArray(hands[seatKey])
      ? [...hands[seatKey]]
      : Array.isArray(hands[seat])
        ? [...hands[seat]]
        : [];

    seatHand.push(pickedTile);
    hands[seatKey] = seatHand;

    return {
      ...currentGame,
      boneyard,
      hands,
      lastDrawn: {
        seat: Number(seat),
        tileId: pickedTile?.id || null,
        at: Date.now(),
      },
    };
  });

  if (!result.committed) {
    return null;
  }

  return pickedTileResult;
}

export function bindPlayerPresence(roomCode, uid, seatIndex) {
  if (!roomCode || !uid) return;
  const onlineRef = ref(db, `rooms/${roomCode}/players/${seatIndex}/online`);
  const voiceRef = ref(db, `rooms/${roomCode}/voice/${uid}`);

  update(ref(db, `rooms/${roomCode}/players/${seatIndex}`), {
    online: true,
  }).catch(() => {});

  onDisconnect(onlineRef).set(false).catch(() => {});
  onDisconnect(voiceRef).remove().catch(() => {});
}

export function subscribeToRoom(roomCode, callback) {
  const roomRef = ref(db, `rooms/${roomCode}`);
  return onValue(roomRef, (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}

export async function leaveRoom(roomCode, seatIndex) {
  const roomRef = ref(db, `rooms/${roomCode}`);
  const snap = await get(roomRef);
  if (!snap.exists()) return;

  const room = snap.val();
  const leavingPlayer = room.players?.[seatIndex];

  await remove(ref(db, `rooms/${roomCode}/players/${seatIndex}`));
  if (leavingPlayer?.uid) {
    await remove(ref(db, `rooms/${roomCode}/voice/${leavingPlayer.uid}`)).catch(
      () => {}
    );
    await remove(
      ref(db, `rooms/${roomCode}/voiceSignals/${leavingPlayer.uid}`)
    ).catch(() => {});
  }

  const remainingPlayers = Object.entries(room.players || {}).filter(
    ([idx, p]) => Number(idx) !== Number(seatIndex) && Boolean(p)
  );

  if (remainingPlayers.length === 0) {
    await remove(roomRef);
    return;
  }

  if (leavingPlayer?.uid && room.hostUid === leavingPlayer.uid) {
    const nextHost = remainingPlayers[0][1];
    await update(roomRef, { hostUid: nextHost.uid });
  }
}