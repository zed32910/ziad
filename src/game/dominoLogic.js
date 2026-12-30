// إنشاء مجموعة ورق الدومينو الكاملة (28 قطعة)
export function createDominoSet() {
  const tiles = [];
  let id = 1;

  for (let left = 0; left <= 6; left++) {
    for (let right = left; right <= 6; right++) {
      tiles.push({
        id: `tile-${id++}`,
        left,
        right,
        isDouble: left === right,
        value: left + right,
      });
    }
  }

  return tiles;
}

// لخبطة الورق (Fisher-Yates Shuffle)
export function shuffleTiles(tiles) {
  const copy = [...tiles];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// توزيع الورق حسب النظام: فردي (2 لاعبين) أو زوجي (4 لاعبين)
export function dealDominoes(mode = 'doubles') {
  const shuffled = shuffleTiles(createDominoSet());
  const playerCount = mode === 'solo' ? 2 : 4;
  const tilesPerPlayer = 7;

  const hands = Array.from({ length: playerCount }, (_, index) => ({
    playerIndex: index,
    team: mode === 'doubles' ? (index % 2 === 0 ? 'A' : 'B') : `P${index + 1}`,
    tiles: shuffled.slice(index * tilesPerPlayer, (index + 1) * tilesPerPlayer),
  }));

  const boneyard = shuffled.slice(playerCount * tilesPerPlayer);

  return { hands, boneyard };
}

// تحديد اللاعب اللي معاه الدبل شيش (6|6) في أول جيم
export function findDoubleSixStarter(hands) {
  return hands.findIndex((hand) =>
    hand.tiles.some((tile) => tile.left === 6 && tile.right === 6)
  );
}

// التحقق هل الورقة صالحة للعب على الطرف اليمين أو الشمال
export function canPlayTile(tile, boardEnds) {
  if (!tile) return { canPlay: false, sides: [] };
  if (!boardEnds || (boardEnds.left === null && boardEnds.right === null)) {
    return { canPlay: true, sides: ['left', 'right'] };
  }

  const sides = [];
  if (tile.left === boardEnds.left || tile.right === boardEnds.left) {
    sides.push('left');
  }
  if (tile.left === boardEnds.right || tile.right === boardEnds.right) {
    sides.push('right');
  }

  return { canPlay: sides.length > 0, sides };
}

// حساب مجموع النقط المتبقية في يد لاعب أو فريق
export function sumHandPoints(tiles = []) {
  return tiles.reduce((sum, tile) => sum + (tile.left || 0) + (tile.right || 0), 0);
}

// حساب نتيجة الجولة في الزوجي (4 لاعبين) والفردي (2 لاعبين)
export function calculateRoundScore(players, handsMap, options = {}) {
  const { mode, winnerSeat, gameMode = 'doubles' } = options;

  const totalsBySeat = players.map((p) => {
    const seat = Number(p.seat);
    const tiles = Array.isArray(handsMap[seat]) ? handsMap[seat] : [];
    return {
      seat,
      username: p.username,
      team: p.team || (seat % 2 === 0 ? 'A' : 'B'),
      points: sumHandPoints(tiles),
      tilesCount: tiles.length,
    };
  });

  let winner;

  if (mode === 'empty_hand') {
    winner =
      totalsBySeat.find((p) => p.seat === Number(winnerSeat)) || totalsBySeat[0];
  } else {
    // حالة القفلة: أقل واحد في مجموع النقط هو الفائز
    const sorted = [...totalsBySeat].sort((a, b) => {
      if (a.points !== b.points) return a.points - b.points;
      return a.tilesCount - b.tilesCount;
    });
    winner = sorted[0];
  }

  // في الزوجي: جمع نقط الـ 3 لاعبين التانيين وإضافتها لفريق الفائز
  // في الفردي: جمع نقط باقي اللاعبين وإضافتها للفائز
  const pointsEarned = totalsBySeat
    .filter((p) => p.seat !== winner.seat)
    .reduce((sum, p) => sum + p.points, 0);

  return {
    winnerSeat: winner.seat,
    winnerUsername: winner.username,
    winningTeam: gameMode === 'doubles' ? winner.team : null,
    pointsEarned,
    reason: mode,
    breakdown: totalsBySeat,
  };
}