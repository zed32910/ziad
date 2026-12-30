import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { ref, set, get } from 'firebase/database';
import { auth, db } from './config';

function usernameToEmail(username) {
  const clean = username.trim().toLowerCase().replace(/\s+/g, '_');
  return `${clean}@domino.local`;
}

export async function registerPlayer(username, password) {
  const trimmedName = username.trim();
  const email = usernameToEmail(trimmedName);

  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName: trimmedName });

  await set(ref(db, `users/${credential.user.uid}`), {
    username: trimmedName,
    createdAt: Date.now(),
  });

  return credential.user;
}

export async function loginPlayer(username, password) {
  const email = usernameToEmail(username);
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const snap = await get(ref(db, `users/${credential.user.uid}`));

  return {
    user: credential.user,
    username: snap.exists() ? snap.val().username : credential.user.displayName || username,
  };
}

export async function logoutPlayer() {
  await signOut(auth);
}