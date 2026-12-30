import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ref, update, onValue, set, remove } from 'firebase/database';
import { db } from '../firebase/config';
import { startNewRound, drawTileFromBoneyardTx } from '../firebase/roomService';
import {
  canPlayTile,
  sumHandPoints,
  calculateRoundScore,
} from '../game/dominoLogic';
import { playTone } from '../utils/soundEffects';
import {
  ArrowRight,
  SkipForward,
  Layers,
  Trophy,
  Sparkles,
  Hand,
  X,
  RotateCcw,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
} from 'lucide-react';

const PIP_POSITIONS = {
  0: [],
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function PipFace({ value }) {
  const active = new Set(PIP_POSITIONS[value] || []);
  const dotColor = value === 6 || value === 1 ? '#b5179e' : '#1b1b1b';

  return (
    <div style={styles.pipGrid}>
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          style={{
            ...styles.pipDot,
            opacity: active.has(idx) ? 1 : 0,
            backgroundColor: dotColor,
          }}
        />
      ))}
    </div>
  );
}

function DominoTile({
  tile,
  onClick,
  disabled,
  highlight,
  dimmed,
  lastPlayed,
  rotated = false,
  faceDown = false,
  className = '',
  style = {},
}) {
  if (faceDown) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={className}
        style={{
          ...styles.tile,
          ...styles.tileBack,
          cursor: disabled ? 'default' : 'pointer',
          ...style,
        }}
      >
        <span style={styles.backPattern}>❖</span>
      </button>
    );
  }

  if (!tile) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={className}
      style={{
        ...styles.tile,
        ...(rotated ? styles.tileRotated : {}),
        ...(highlight ? styles.tileHighlight : {}),
        ...(dimmed ? styles.tileDimmed : {}),
        ...(lastPlayed ? styles.tileLastPlayed : {}),
        cursor: disabled ? 'default' : 'pointer',
        ...style,
      }}
    >
      <PipFace value={tile.left} />
      <span
        style={{
          ...styles.divider,
          ...(rotated ? styles.dividerRotated : {}),
        }}
      />
      <PipFace value={tile.right} />
    </button>
  );
}

function orientTileForSide(tile, side, sideValue) {
  if (sideValue === null || sideValue === undefined) {
    return { ...tile };
  }
  if (side === 'left') {
    if (tile.right === sideValue) return { left: tile.left, right: tile.right };
    if (tile.left === sideValue) return { left: tile.right, right: tile.left };
  } else {
    if (tile.left === sideValue) return { left: tile.left, right: tile.right };
    if (tile.right === sideValue) return { left: tile.right, right: tile.left };
  }
  return null;
}

export default function GameBoard({ room, player, onExitToLobby }) {
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [showBoneyardPicker, setShowBoneyardPicker] = useState(false);
  const [introPhase, setIntroPhase] = useState('none');
  const [muted, setMuted] = useState(false);
  const [dismissedSummary, setDismissedSummary] = useState(false);

  // حالة المايك والصوت الجماعي (WebRTC + Firebase)
  const [micEnabled, setMicEnabled] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [speakingUids, setSpeakingUids] = useState({});
  const [voiceStatus, setVoiceStatus] = useState({});

  const lastAnimatedRoundRef = useRef(null);
  const autoOpenedTurnRef = useRef(null);
  const playedRoundSoundRef = useRef(null);

  const localStreamRef = useRef(null);
  const peersRef = useRef({});
  const audioElsRef = useRef({});
  const processedSignalsRef = useRef(new Set());
  const analyserIntervalRef = useRef(null);
  const analyserCtxRef = useRef(null);

  const isSolo = room.mode === 'solo';
  const playersArray = useMemo(
    () => Object.values(room.players || {}),
    [room.players]
  );
  const myPlayer = playersArray.find((p) => p.uid === player.uid);
  const mySeat = myPlayer ? Number(myPlayer.seat) : 0;
  const isHost = room.hostUid === player.uid;

  const game = room.game || {};
  const roundNumber = Number(game.round || 1);
  const board = useMemo(
    () => (Array.isArray(game.board) ? game.board : []),
    [game.board]
  );
  const boardEnds = useMemo(
    () => game.boardEnds || { left: null, right: null },
    [game.boardEnds]
  );
  const handsMap = useMemo(() => game.hands || {}, [game.hands]);
  const myHand = useMemo(
    () => (Array.isArray(handsMap[mySeat]) ? handsMap[mySeat] : []),
    [handsMap, mySeat]
  );
  const boneyard = useMemo(
    () => (Array.isArray(game.boneyard) ? game.boneyard : []),
    [game.boneyard]
  );
  const currentTurn = Number(game.currentTurn ?? 0);
  const isMyTurn = currentTurn === mySeat && room.status === 'playing';
  const isRoundOver = room.status === 'round_over' || room.status === 'finished';

  const currentTurnPlayer = playersArray.find(
    (p) => Number(p.seat) === currentTurn
  );

  const playableIndices = useMemo(() => {
    const set = new Set();
    myHand.forEach((tile, idx) => {
      if (canPlayTile(tile, boardEnds).canPlay) {
        set.add(idx);
      }
    });
    return set;
  }, [myHand, boardEnds]);

  const hasPlayableTile = playableIndices.size > 0;

  // مزامنة حالة المايك في Firebase لكل لاعب
  const syncVoiceState = async (enabled, speaking = false) => {
    await update(ref(db), {
      [`rooms/${room.code}/voice/${player.uid}`]: {
        uid: player.uid,
        username: player.username,
        micEnabled: enabled,
        speaking,
        updatedAt: Date.now(),
      },
    });
  };

  const cleanupAnalyser = async () => {
    if (analyserIntervalRef.current) {
      clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    if (analyserCtxRef.current) {
      try {
        await analyserCtxRef.current.close();
      } catch (_) {}
      analyserCtxRef.current = null;
    }
  };

  // إنشاء أو إرجاع PeerConnection مع لاعب آخر
  const getOrCreatePeer = async (peerUid) => {
    if (peersRef.current[peerUid]) {
      return peersRef.current[peerUid];
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current[peerUid] = pc;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current);
      });
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (!remoteStream) return;

      let audioEl = audioElsRef.current[peerUid];
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.playsInline = true;
        audioElsRef.current[peerUid] = audioEl;
      }
      audioEl.srcObject = remoteStream;
      audioEl.play().catch(() => {});
    };

    pc.onicecandidate = async (event) => {
      if (!event.candidate || !room?.code) return;
      const newKey = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await set(
        ref(
          db,
          `rooms/${room.code}/voiceSignals/${peerUid}/${player.uid}/candidates/${newKey}`
        ),
        event.candidate.toJSON()
      ).catch((err) => console.error('ICE candidate error:', err));
    };

    return pc;
  };

  // تشغيل / إيقاف المايك المحلي
  const toggleMic = async () => {
    if (micBusy) return;
    setMicBusy(true);
    setStatusMsg('');

    try {
      if (!micEnabled) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });

        localStreamRef.current = stream;
        setMicEnabled(true);
        await syncVoiceState(true, false);

        for (const p of playersArray) {
          if (p.uid === player.uid) continue;
          const pc = await getOrCreatePeer(p.uid);
          stream.getTracks().forEach((track) => {
            const already = pc.getSenders().some((s) => s.track === track);
            if (!already) pc.addTrack(track, stream);
          });

          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await set(
            ref(db, `rooms/${room.code}/voiceSignals/${p.uid}/${player.uid}/offer`),
            { sdp: offer.sdp, type: offer.type, at: Date.now() }
          );
        }

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          await cleanupAnalyser();
          const ctx = new AudioCtx();
          analyserCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          let lastSpeaking = false;
          analyserIntervalRef.current = setInterval(() => {
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            const isSpeaking = avg > 18;
            setSpeakingUids((prev) => ({ ...prev, [player.uid]: isSpeaking }));
            if (isSpeaking !== lastSpeaking) {
              lastSpeaking = isSpeaking;
              syncVoiceState(true, isSpeaking).catch(() => {});
            }
          }, 220);
        }
      } else {
        await cleanupAnalyser();
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }
        setMicEnabled(false);
        setSpeakingUids((prev) => ({ ...prev, [player.uid]: false }));
        await syncVoiceState(false, false);
      }
    } catch (err) {
      console.error(err);
      setStatusMsg('تعذر الوصول للمايك — تأكد من إعطاء صلاحية المايك في المتصفح.');
    } finally {
      setMicBusy(false);
    }
  };

  useEffect(() => {
    const voiceRef = ref(db, `rooms/${room.code}/voice`);
    const unsub = onValue(voiceRef, (snap) => {
      const val = snap.val() || {};
      setVoiceStatus(val);
      const nextSpeaking = {};
      Object.entries(val).forEach(([uid, item]) => {
        nextSpeaking[uid] = Boolean(item?.micEnabled && item?.speaking);
      });
      setSpeakingUids(nextSpeaking);
    });

    return () => unsub();
  }, [room.code]);

  useEffect(() => {
    const signalsRef = ref(db, `rooms/${room.code}/voiceSignals/${player.uid}`);
    const unsub = onValue(signalsRef, async (snap) => {
      const bySender = snap.val() || {};

      for (const [senderUid, payload] of Object.entries(bySender)) {
        if (senderUid === player.uid || !payload) continue;

        const pc = await getOrCreatePeer(senderUid);

        if (payload.offer) {
          const offerKey = `offer-${senderUid}-${payload.offer.at || payload.offer.sdp.slice(-20)}`;
          if (!processedSignalsRef.current.has(offerKey)) {
            processedSignalsRef.current.add(offerKey);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await set(
              ref(db, `rooms/${room.code}/voiceSignals/${senderUid}/${player.uid}/answer`),
              { sdp: answer.sdp, type: answer.type, at: Date.now() }
            );
          }
        }

        if (payload.answer) {
          const ansKey = `ans-${senderUid}-${payload.answer.at || payload.answer.sdp.slice(-20)}`;
          if (
            !processedSignalsRef.current.has(ansKey) &&
            pc.signalingState === 'have-local-offer'
          ) {
            processedSignalsRef.current.add(ansKey);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.answer));
          }
        }

        if (payload.candidates) {
          for (const [candKey, cand] of Object.entries(payload.candidates)) {
            const fullKey = `cand-${senderUid}-${candKey}`;
            if (!processedSignalsRef.current.has(fullKey) && cand) {
              processedSignalsRef.current.add(fullKey);
              try {
                await pc.addIceCandidate(new RTCIceCandidate(cand));
              } catch (_) {}
            }
          }
        }
      }
    });

    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.code, player.uid]);

  useEffect(() => {
    return () => {
      cleanupAnalyser();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      Object.values(peersRef.current).forEach((pc) => pc.close());
      peersRef.current = {};
      Object.values(audioElsRef.current).forEach((el) => {
        el.srcObject = null;
      });
      audioElsRef.current = {};
      remove(ref(db, `rooms/${room.code}/voice/${player.uid}`)).catch(() => {});
      remove(ref(db, `rooms/${room.code}/voiceSignals/${player.uid}`)).catch(
        () => {}
      );
    };
  }, [room.code, player.uid]);

  useEffect(() => {
    if (room.status !== 'playing') return;
    const hasHands = Object.keys(handsMap).length > 0;
    if (!hasHands) return;
    if (lastAnimatedRoundRef.current === roundNumber) return;

    lastAnimatedRoundRef.current = roundNumber;
    autoOpenedTurnRef.current = null;
    setIntroPhase('shuffling');
    setShowBoneyardPicker(false);
    setSelectedIndex(null);
    setStatusMsg('');
    setDismissedSummary(false);

    const dealTimer = setTimeout(() => setIntroPhase('dealing'), 1100);
    const doneTimer = setTimeout(() => setIntroPhase('none'), 1900);
    const safetyTimer = setTimeout(() => setIntroPhase('none'), 3500);

    return () => {
      clearTimeout(dealTimer);
      clearTimeout(doneTimer);
      clearTimeout(safetyTimer);
    };
  }, [roundNumber, room.status, handsMap]);

  useEffect(() => {
    if (!isRoundOver) return;
    const key = `${roundNumber}-${room.status}`;
    if (playedRoundSoundRef.current !== key) {
      playedRoundSoundRef.current = key;
      playTone('win', muted);
    }
  }, [isRoundOver, roundNumber, room.status, muted]);

  useEffect(() => {
    if (!isMyTurn || introPhase !== 'none') return;

    if (hasPlayableTile) {
      setShowBoneyardPicker(false);
      return;
    }

    const turnKey = `${roundNumber}-${board.length}-${myHand.length}-${boneyard.length}`;
    if (isSolo && boneyard.length > 0 && autoOpenedTurnRef.current !== turnKey) {
      autoOpenedTurnRef.current = turnKey;
      setShowBoneyardPicker(true);
    }
  }, [
    isMyTurn,
    introPhase,
    hasPlayableTile,
    isSolo,
    roundNumber,
    board.length,
    myHand.length,
    boneyard.length,
  ]);

  const advanceTurn = (seat) => {
    const seats = playersArray
      .map((p) => Number(p.seat))
      .sort((a, b) => a - b);
    if (!seats.length) return 0;
    const pos = seats.indexOf(seat);
    return seats[(pos + 1) % seats.length];
  };

  const applyScoreToRoom = (baseScores, roundResult) => {
    const nextScores = { ...(baseScores || {}) };
    if (room.mode === 'doubles') {
      const team = roundResult.winningTeam || 'A';
      nextScores[team] = (nextScores[team] || 0) + roundResult.pointsEarned;
    } else {
      const key = roundResult.winnerSeat;
      nextScores[key] = (nextScores[key] || 0) + roundResult.pointsEarned;
    }
    return nextScores;
  };

  const placeTile = async (tileIndex, side) => {
    if (!isMyTurn || busy || !playableIndices.has(tileIndex)) return;
    const tile = myHand[tileIndex];
    if (!tile) return;

    const { sides } = canPlayTile(tile, boardEnds);
    const chosenSide =
      board.length === 0 ? 'right' : side || (sides.length === 1 ? sides[0] : null);

    if (!chosenSide || (board.length > 0 && !sides.includes(chosenSide))) {
      setStatusMsg('الحجر ده مش راكب على الطرف ده.');
      return;
    }

    setBusy(true);
    setStatusMsg('');
    try {
      let nextBoard = [...board];
      let nextEnds = { ...boardEnds };

      if (board.length === 0) {
        nextBoard = [{ ...tile }];
        nextEnds = { left: tile.left, right: tile.right };
      } else if (chosenSide === 'left') {
        const oriented = orientTileForSide(tile, 'left', boardEnds.left);
        if (!oriented) return;
        nextBoard = [oriented, ...nextBoard];
        nextEnds.left = oriented.left;
      } else {
        const oriented = orientTileForSide(tile, 'right', boardEnds.right);
        if (!oriented) return;
        nextBoard = [...nextBoard, oriented];
        nextEnds.right = oriented.right;
      }

      const nextHand = myHand.filter((_, idx) => idx !== tileIndex);
      const nextHandsMap = { ...handsMap, [mySeat]: nextHand };

      const updates = {
        [`rooms/${room.code}/game/board`]: nextBoard,
        [`rooms/${room.code}/game/boardEnds`]: nextEnds,
        [`rooms/${room.code}/game/hands/${mySeat}`]: nextHand,
        [`rooms/${room.code}/game/passesInRow`]: 0,
        [`rooms/${room.code}/game/lastMove`]: {
          seat: mySeat,
          username: player.username,
          tile,
          side: chosenSide,
          at: Date.now(),
        },
      };

      if (nextHand.length === 0) {
        const roundResult = calculateRoundScore(playersArray, nextHandsMap, {
          mode: 'empty_hand',
          winnerSeat: mySeat,
          gameMode: room.mode,
        });

        const nextScores = applyScoreToRoom(room.scores, roundResult);
        const reachedTarget = Object.values(nextScores).some(
          (sc) => Number(sc) >= Number(room.targetScore || 100)
        );

        updates[`rooms/${room.code}/scores`] = nextScores;
        updates[`rooms/${room.code}/game/winner`] = {
          seat: roundResult.winnerSeat,
          username: roundResult.winnerUsername,
          team: roundResult.winningTeam,
          pointsEarned: roundResult.pointsEarned,
          reason: 'empty_hand',
        };
        updates[`rooms/${room.code}/status`] = reachedTarget
          ? 'finished'
          : 'round_over';
      } else {
        updates[`rooms/${room.code}/game/currentTurn`] = advanceTurn(mySeat);
      }

      await update(ref(db), updates);
      playTone('place', muted);
      setSelectedIndex(null);
      setShowBoneyardPicker(false);
    } catch (err) {
      console.error(err);
      setStatusMsg('حصل خطأ أثناء لعب الحجر.');
    } finally {
      setBusy(false);
    }
  };

  const handleTileClick = async (idx) => {
    if (!isMyTurn || busy || !playableIndices.has(idx)) return;
    const tile = myHand[idx];
    if (!tile) return;

    playTone('tap', muted);

    // الطاولة فاضية -> نزل فوراً
    if (board.length === 0) {
      await placeTile(idx, 'right');
      return;
    }

    const { sides } = canPlayTile(tile, boardEnds);

    // طرف واحد بس متاح -> نزل في مكانه الصح فوراً بدون سؤال
    if (sides.length === 1) {
      await placeTile(idx, sides[0]);
      return;
    }

    // طرفان متاحان -> افتح اختيار اليسار / اليمين
    setSelectedIndex(selectedIndex === idx ? null : idx);
  };

  const handleOpenBoneyard = () => {
    if (!isMyTurn || busy) return;
    if (hasPlayableTile) {
      setStatusMsg('معاك لعب بالفعل، مينفعش تسحب.');
      return;
    }
    if (boneyard.length === 0) {
      setStatusMsg('مفيش كروت سحب متبقية.');
      return;
    }
    playTone('tap', muted);
    setStatusMsg('');
    setShowBoneyardPicker(true);
  };

  const handlePickFromBoneyard = async (pickIndex) => {
    if (!isMyTurn || busy || hasPlayableTile) return;
    const expectedTile = boneyard[pickIndex];
    if (!expectedTile) return;

    setBusy(true);
    setStatusMsg('');
    try {
      const pickedTile = await drawTileFromBoneyardTx(
        room.code,
        mySeat,
        pickIndex
      );

      if (!pickedTile) {
        setShowBoneyardPicker(false);
        setStatusMsg('الكارت ده اتسحب قبلك أو البوني يارد خلص — جرّب تاني.');
        return;
      }

      const nowHasPlay = canPlayTile(pickedTile, boardEnds).canPlay;
      const remainingAfterPick = Math.max(0, boneyard.length - 1);

      playTone('draw', muted);
      if (nowHasPlay) {
        setShowBoneyardPicker(false);
        setStatusMsg('تمام! طلعلك كارت ينفع يتلعب — اختاره ونزّله.');
      } else if (remainingAfterPick === 0) {
        setShowBoneyardPicker(false);
        setStatusMsg('البوني يارد خلص ولسه مفيش لعب.');
      } else {
        setShowBoneyardPicker(true);
        setStatusMsg('الكارت ده مش راكب — اختار كارت تاني من السحب.');
      }
    } catch (err) {
      console.error(err);
      setStatusMsg('حصل خطأ أثناء السحب من قاعدة البيانات.');
    } finally {
      setBusy(false);
    }
  };

  const handleNextTurn = async () => {
    if (!isMyTurn || busy || hasPlayableTile) return;

    setBusy(true);
    setStatusMsg('');
    setShowBoneyardPicker(false);
    try {
      const nextPasses = (game.passesInRow || 0) + 1;
      const nextTurn = advanceTurn(mySeat);

      if (nextPasses >= playersArray.length) {
        const roundResult = calculateRoundScore(playersArray, handsMap, {
          mode: 'blocked',
          gameMode: room.mode,
        });

        const nextScores = applyScoreToRoom(room.scores, roundResult);
        const reachedTarget = Object.values(nextScores).some(
          (sc) => Number(sc) >= Number(room.targetScore || 100)
        );

        await update(ref(db), {
          [`rooms/${room.code}/scores`]: nextScores,
          [`rooms/${room.code}/game/passesInRow`]: nextPasses,
          [`rooms/${room.code}/game/winner`]: {
            seat: roundResult.winnerSeat,
            username: roundResult.winnerUsername,
            team: roundResult.winningTeam,
            pointsEarned: roundResult.pointsEarned,
            reason: 'blocked',
          },
          [`rooms/${room.code}/status`]: reachedTarget
            ? 'finished'
            : 'round_over',
        });
      } else {
        await update(ref(db), {
          [`rooms/${room.code}/game/passesInRow`]: nextPasses,
          [`rooms/${room.code}/game/currentTurn`]: nextTurn,
        });
      }
      playTone('tap', muted);
    } finally {
      setBusy(false);
    }
  };

  const handleStartNextRound = async (resetScores = false) => {
    if (!isHost || busy) return;
    setBusy(true);
    try {
      const roomPayload = resetScores ? { ...room, scores: {} } : room;
      await startNewRound(room.code, roomPayload);
      setDismissedSummary(false);
    } finally {
      setBusy(false);
    }
  };

  const selectedTile =
    selectedIndex !== null && playableIndices.has(selectedIndex)
      ? myHand[selectedIndex]
      : null;
  const selectedSides = selectedTile
    ? canPlayTile(selectedTile, boardEnds).sides
    : [];
  const showSideChoice = Boolean(selectedTile && isMyTurn && selectedSides.length > 1);
  const canLeft = selectedSides.includes('left');
  const canRight = selectedSides.includes('right');

  const lastMove = game.lastMove || null;
  const showSoloBoneyardEmptyEnd =
    isSolo && isMyTurn && !hasPlayableTile && boneyard.length === 0 && !isRoundOver;

  return (
    <div style={styles.page}>
      {introPhase !== 'none' && (
        <div style={styles.introOverlay}>
          <div style={styles.introCard}>
            <h3 style={styles.introTitle}>
              {introPhase === 'shuffling'
                ? 'جاري خلط 28 ورقة...'
                : 'جاري توزيع 7 ورقات لكل لاعب...'}
            </h3>
            <div style={styles.introTilesWrap}>
              {Array.from({ length: 28 }).map((_, i) => (
                <DominoTile
                  key={i}
                  faceDown
                  disabled
                  className={
                    introPhase === 'shuffling'
                      ? 'domino-shuffle-tile'
                      : 'domino-deal-tile'
                  }
                  style={{
                    width: '26px',
                    height: '44px',
                    animationDelay: `${(i % 7) * 0.04}s`,
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIntroPhase('none')}
              style={styles.skipIntroBtn}
            >
              تخطي الأنيميشن
            </button>
          </div>
        </div>
      )}

      {isRoundOver && !dismissedSummary && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalCard}>
            <div style={styles.modalHeader}>
              <h3 style={{ margin: 0 }}>
                <Sparkles size={18} />{' '}
                {room.status === 'finished' ? 'انتهت المباراة!' : 'ملخص الجولة'}
              </h3>
              <button
                type="button"
                onClick={() => setDismissedSummary(true)}
                style={styles.closePickerBtn}
              >
                <X size={16} />
              </button>
            </div>
            <p style={styles.modalWinner}>
              الفائز: <strong>{game.winner?.username}</strong>
              {room.mode === 'doubles' && game.winner?.team
                ? ` (فريق ${game.winner.team})`
                : ''}{' '}
              • +{game.winner?.pointsEarned} نقطة (
              {game.winner?.reason === 'blocked' ? 'قفلة' : 'إنهاء الورق'})
            </p>
            <div style={styles.breakdownList}>
              {playersArray.map((p) => (
                <div key={p.uid} style={styles.breakdownRow}>
                  <span>
                    {p.username}
                    {room.mode === 'doubles'
                      ? ` (${p.team || (p.seat % 2 === 0 ? 'A' : 'B')})`
                      : ''}
                  </span>
                  <span>
                    {(handsMap[Number(p.seat)] || []).length} حجر •{' '}
                    {sumHandPoints(handsMap[Number(p.seat)] || [])} نقطة
                  </span>
                </div>
              ))}
            </div>
            {isHost ? (
              <button
                onClick={() => handleStartNextRound(room.status === 'finished')}
                disabled={busy}
                style={{
                  ...styles.sideBtn,
                  width: '100%',
                  justifyContent: 'center',
                }}
              >
                <RotateCcw size={16} />
                {room.status === 'finished'
                  ? 'مباراة جديدة من الصفر'
                  : 'بدء جولة جديدة'}
              </button>
            ) : (
              <div style={styles.waitingHost}>
                في انتظار المضيف لبدء الجولة...
              </div>
            )}
          </div>
        </div>
      )}

      <div style={styles.topBar}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button onClick={onExitToLobby} style={styles.exitBtn}>
            <ArrowRight size={16} /> خروج
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            style={styles.exitBtn}
            title={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button
            type="button"
            onClick={toggleMic}
            disabled={micBusy}
            style={{
              ...styles.exitBtn,
              backgroundColor: micEnabled
                ? 'rgba(64,145,108,0.55)'
                : 'rgba(239,68,68,0.28)',
              border: micEnabled
                ? '1px solid #95d5b2'
                : '1px solid rgba(239,68,68,0.5)',
            }}
          >
            {micEnabled ? <Mic size={16} /> : <MicOff size={16} />}
            {micEnabled ? 'المايك شغال' : 'فتح المايك'}
          </button>
        </div>

        <div style={styles.roomInfo}>
          <strong>{room.code}</strong> • {isSolo ? 'فردي' : 'زوجي'} • جولة{' '}
          {roundNumber} • أطراف: {boardEnds.left ?? '-'} | {boardEnds.right ?? '-'}
        </div>

        <div style={styles.scoresBox}>
          <Trophy size={16} />
          {room.mode === 'doubles' ? (
            <span>
              A: {room.scores?.A || 0} | B: {room.scores?.B || 0} (هدف{' '}
              {room.targetScore})
            </span>
          ) : (
            playersArray.map((p) => (
              <span key={p.uid}>
                {p.username}: {room.scores?.[p.seat] || 0}{' '}
              </span>
            ))
          )}
        </div>
      </div>

      <div style={styles.playersStrip}>
        {playersArray.map((p) => {
          const active =
            Number(p.seat) === currentTurn && room.status === 'playing';
          const count = (handsMap[Number(p.seat)] || []).length;
          const isOnline = p.online !== false;
          const pMicOn = Boolean(voiceStatus?.[p.uid]?.micEnabled);
          const isSpeaking = Boolean(speakingUids?.[p.uid]);

          return (
            <div
              key={p.uid}
              style={{
                ...styles.playerChip,
                ...(active ? styles.playerActive : {}),
                ...(isSpeaking ? styles.playerSpeaking : {}),
                opacity: isOnline ? 1 : 0.6,
              }}
            >
              <span
                style={{
                  ...styles.onlineDot,
                  backgroundColor: isOnline ? '#52b788' : '#adb5bd',
                }}
              />
              <span>
                {p.username}
                {room.mode === 'doubles'
                  ? ` (${p.team || (p.seat % 2 === 0 ? 'A' : 'B')})`
                  : ''}
              </span>
              <span style={styles.micBadge}>
                {pMicOn ? <Mic size={12} /> : <MicOff size={12} />}
              </span>
              <span style={styles.tileCount}>{count} حجر</span>
            </div>
          );
        })}
      </div>

      <div style={styles.table}>
        <div style={styles.turnBanner}>
          {isRoundOver ? (
            <span>
              انتهت الجولة — الفائز: <strong>{game.winner?.username}</strong> (+
              {game.winner?.pointsEarned})
            </span>
          ) : isMyTurn ? (
            <strong style={{ color: '#95d5b2' }}>
              {hasPlayableTile
                ? playableIndices.size > 1
                  ? `دورك! معاك ${playableIndices.size} كروت منورين — اختار اللي يعجبك`
                  : 'دورك! الكارت المنور هو اللي ينفع يتلعب'
                : isSolo
                  ? 'مفيش كارت راكب — اختار من قائمة السحب لحد ما يجيلك لعب'
                  : 'مفيش كارت راكب — اضغط «باص» للدور اللي بعده'}
            </strong>
          ) : (
            <span>دور {currentTurnPlayer?.username || 'لاعب آخر'}...</span>
          )}
        </div>

        {lastMove && (
          <div style={styles.lastMoveHint}>
            آخر حركة: <strong>{lastMove.username}</strong> نزل [{lastMove.tile?.left}|
            {lastMove.tile?.right}]
          </div>
        )}

        <div style={styles.boardRow}>
          {board.length === 0 ? (
            <div style={styles.emptyBoard}>الطاولة فاضية — ابدأ بأول حجر</div>
          ) : (
            board.map((tile, idx) => (
              <DominoTile
                key={`${idx}-${tile.left}-${tile.right}`}
                tile={tile}
                disabled
                rotated={tile.left !== tile.right}
                lastPlayed={idx === board.length - 1}
                className="domino-deal-tile"
              />
            ))
          )}
        </div>

        {isRoundOver && dismissedSummary && isHost && (
          <button
            onClick={() => handleStartNextRound(room.status === 'finished')}
            disabled={busy}
            style={styles.sideBtn}
          >
            <RotateCcw size={16} />
            {room.status === 'finished' ? 'مباراة جديدة' : 'جولة جديدة'}
          </button>
        )}

        {showSideChoice && (
          <div style={styles.sideActions}>
            <button
              onClick={() => placeTile(selectedIndex, 'left')}
              disabled={!canLeft || busy}
              style={{ ...styles.sideBtn, opacity: canLeft ? 1 : 0.4 }}
            >
              نزل يسار ({boardEnds.left ?? 'أي'})
            </button>
            <button
              onClick={() => placeTile(selectedIndex, 'right')}
              disabled={!canRight || busy}
              style={{ ...styles.sideBtn, opacity: canRight ? 1 : 0.4 }}
            >
              نزل يمين ({boardEnds.right ?? 'أي'})
            </button>
          </div>
        )}

        {showBoneyardPicker && isMyTurn && !hasPlayableTile && boneyard.length > 0 && (
          <div style={styles.pickerBox}>
            <div style={styles.pickerHeader}>
              <span>
                <Hand size={16} /> قائمة السحب ({boneyard.length} كارت متاح) — اختار كارت
              </span>
              {!isSolo && (
                <button
                  type="button"
                  onClick={() => setShowBoneyardPicker(false)}
                  style={styles.closePickerBtn}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <div style={styles.pickerGrid}>
              {boneyard.map((_, idx) => (
                <DominoTile
                  key={idx}
                  faceDown
                  disabled={busy}
                  onClick={() => handlePickFromBoneyard(idx)}
                  style={{ width: '38px', height: '64px' }}
                />
              ))}
            </div>
          </div>
        )}

        {showSoloBoneyardEmptyEnd && (
          <button
            onClick={handleNextTurn}
            disabled={busy}
            style={styles.passBtn}
          >
            <SkipForward size={16} /> قفل الجولة وحساب النقط
          </button>
        )}

        {statusMsg && <div style={styles.errorMsg}>{statusMsg}</div>}
      </div>

      <div style={styles.handSection}>
        <div style={styles.handControls}>
          {isSolo ? (
            <button
              onClick={handleOpenBoneyard}
              disabled={!isMyTurn || busy || hasPlayableTile || boneyard.length === 0}
              style={{
                ...styles.actionBtn,
                opacity:
                  !isMyTurn || busy || hasPlayableTile || boneyard.length === 0
                    ? 0.45
                    : 1,
              }}
            >
              <Layers size={16} />
              {hasPlayableTile
                ? 'معاك لعب (ممنوع السحب)'
                : `قائمة السحب (${boneyard.length})`}
            </button>
          ) : (
            <button
              onClick={handleNextTurn}
              disabled={!isMyTurn || busy || hasPlayableTile}
              style={{
                ...styles.passBtn,
                opacity: !isMyTurn || busy || hasPlayableTile ? 0.45 : 1,
              }}
            >
              <SkipForward size={16} /> باص (الدور اللي بعده)
            </button>
          )}
        </div>

        <div style={styles.handTiles}>
          {myHand.map((tile, idx) => {
            const playable = playableIndices.has(idx);
            const shouldDim = isMyTurn && !playable;
            const shouldGlow = isMyTurn && playable;

            return (
              <DominoTile
                key={`${idx}-${tile.left}-${tile.right}`}
                tile={tile}
                highlight={selectedIndex === idx || (shouldGlow && selectedIndex === null)}
                dimmed={shouldDim}
                disabled={!isMyTurn || busy || !playable}
                onClick={() => handleTileClick(idx)}
                className="domino-deal-tile"
                style={{ animationDelay: `${idx * 0.05}s` }}
              />
            );
          })}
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
    flexDirection: 'column',
    justifyContent: 'space-between',
    padding: '14px',
    gap: '12px',
    position: 'relative',
  },
  introOverlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(6, 20, 15, 0.92)',
    backdropFilter: 'blur(6px)',
    zIndex: 50,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
  },
  introCard: {
    maxWidth: '560px',
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.07)',
    border: '1px solid rgba(149,213,178,0.35)',
    borderRadius: '22px',
    padding: '24px',
    textAlign: 'center',
  },
  introTitle: { margin: '0 0 18px', fontSize: '20px', color: '#d8f3dc' },
  introTilesWrap: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
    justifyContent: 'center',
    marginBottom: '16px',
  },
  skipIntroBtn: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#d8f3dc',
    border: 'none',
    borderRadius: '10px',
    padding: '7px 14px',
    cursor: 'pointer',
    fontSize: '13px',
  },
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(0,0,0,0.65)',
    zIndex: 40,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
  },
  modalCard: {
    maxWidth: '420px',
    width: '100%',
    backgroundColor: '#0f2d22',
    border: '1px solid rgba(149,213,178,0.45)',
    borderRadius: '20px',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalWinner: { margin: 0, color: '#d8f3dc', fontSize: '15px' },
  breakdownList: { display: 'flex', flexDirection: 'column', gap: '6px' },
  breakdownRow: {
    display: 'flex',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.25)',
    padding: '8px 12px',
    borderRadius: '10px',
    fontSize: '13px',
  },
  waitingHost: {
    textAlign: 'center',
    color: '#b7e4c7',
    fontSize: '13px',
    padding: '6px',
  },
  topBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '10px',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    padding: '10px 14px',
    borderRadius: '14px',
  },
  exitBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    padding: '7px 12px',
    cursor: 'pointer',
    fontSize: '13px',
  },
  roomInfo: { fontSize: '13px', color: '#d8f3dc' },
  scoresBox: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    backgroundColor: 'rgba(64,145,108,0.25)',
    padding: '6px 12px',
    borderRadius: '999px',
  },
  playersStrip: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    justifyContent: 'center',
  },
  playerChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 12px',
    borderRadius: '999px',
    backgroundColor: 'rgba(255,255,255,0.08)',
    border: '1px solid rgba(255,255,255,0.14)',
    fontSize: '13px',
    transition: 'box-shadow 0.2s ease, border-color 0.2s ease',
  },
  playerActive: {
    backgroundColor: '#2d6a4f',
    borderColor: '#b7e4c7',
    fontWeight: '700',
  },
  playerSpeaking: {
    borderColor: '#ffb703',
    boxShadow: '0 0 0 2px rgba(255,183,3,0.65)',
  },
  micBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    color: '#d8f3dc',
  },
  onlineDot: { width: '8px', height: '8px', borderRadius: '50%' },
  tileCount: {
    fontSize: '11px',
    backgroundColor: 'rgba(0,0,0,0.3)',
    padding: '2px 7px',
    borderRadius: '999px',
  },
  table: {
    flex: 1,
    minHeight: '260px',
    backgroundColor: 'rgba(20, 83, 45, 0.35)',
    border: '2px solid rgba(149, 213, 178, 0.25)',
    borderRadius: '22px',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '12px',
  },
  turnBanner: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: 'rgba(0,0,0,0.32)',
    padding: '6px 16px',
    borderRadius: '999px',
    fontSize: '14px',
  },
  lastMoveHint: { fontSize: '12px', color: '#d8f3dc', opacity: 0.85 },
  boardRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
  },
  emptyBoard: { color: '#b7e4c7', fontSize: '15px' },
  sideActions: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  sideBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: '#40916c',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '9px 16px',
    fontWeight: '700',
    cursor: 'pointer',
  },
  pickerBox: {
    width: '100%',
    maxWidth: '620px',
    backgroundColor: 'rgba(8, 28, 21, 0.94)',
    border: '1px solid rgba(183, 228, 199, 0.45)',
    borderRadius: '16px',
    padding: '12px',
  },
  pickerHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
    fontSize: '14px',
    color: '#d8f3dc',
  },
  closePickerBtn: {
    background: 'rgba(255,255,255,0.12)',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    padding: '4px 8px',
    cursor: 'pointer',
  },
  pickerGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    justifyContent: 'center',
  },
  errorMsg: {
    backgroundColor: 'rgba(239,68,68,0.25)',
    color: '#fecaca',
    padding: '6px 12px',
    borderRadius: '8px',
    fontSize: '13px',
  },
  handSection: {
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderRadius: '18px',
    padding: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  handControls: {
    display: 'flex',
    gap: '10px',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  actionBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: '#1d3557',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '8px 14px',
    cursor: 'pointer',
    fontWeight: '600',
  },
  passBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    backgroundColor: '#b5651d',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '8px 14px',
    cursor: 'pointer',
    fontWeight: '600',
  },
  handTiles: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    justifyContent: 'center',
  },
  tile: {
    display: 'inline-flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '46px',
    height: '82px',
    padding: '5px',
    backgroundColor: '#fefae0',
    color: '#1b1b1b',
    border: '2px solid #d4a373',
    borderRadius: '10px',
    boxShadow: '0 4px 10px rgba(0,0,0,0.35)',
    transition: 'transform 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease',
  },
  tileBack: {
    justifyContent: 'center',
    background: 'linear-gradient(135deg, #1b4332, #081c15)',
    borderColor: '#95d5b2',
    color: '#b7e4c7',
  },
  backPattern: { fontSize: '18px', opacity: 0.85 },
  tileRotated: {
    flexDirection: 'row',
    width: '82px',
    height: '46px',
  },
  tileHighlight: {
    transform: 'translateY(-10px)',
    borderColor: '#ffb703',
    boxShadow:
      '0 0 0 3px rgba(255,183,3,0.65), 0 10px 20px rgba(255,183,3,0.28)',
  },
  tileDimmed: {
    opacity: 0.35,
    filter: 'grayscale(0.65)',
    transform: 'scale(0.96)',
  },
  tileLastPlayed: {
    borderColor: '#52b788',
    boxShadow: '0 0 0 2px rgba(82,183,136,0.75)',
  },
  pipGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gridTemplateRows: 'repeat(3, 1fr)',
    width: '32px',
    height: '32px',
    placeItems: 'center',
  },
  pipDot: {
    width: '6px',
    height: '6px',
    borderRadius: '50%',
  },
  divider: {
    width: '78%',
    height: '2px',
    backgroundColor: '#6c757d',
  },
  dividerRotated: {
    width: '2px',
    height: '78%',
  },
};